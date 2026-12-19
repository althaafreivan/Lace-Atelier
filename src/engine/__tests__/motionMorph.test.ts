import { describe, expect, it } from 'vitest';
import {
  MotionDriver,
  SPRING_PIP_MORPH,
  SPRING_SNAPPY,
  computeMorphDirection,
  computePiPFlipDelta,
  computeRowHighlightTarget,
  computeTransformOrigin,
  computeVelocityStretch,
  type MotionScheduler,
  type MotionStyleElement,
} from '../../ui/motion';
import { computeDockWavePose } from '../../ui/chrome/FloatingDock';
import { computeSliderRubberBand } from '../../ui/primitives/FillSlider';

function createVirtualScheduler() {
  let now = 0;
  let nextId = 1;
  const queue = new Map<number, (ts: number) => void>();

  const scheduler: MotionScheduler = {
    raf(cb) {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    },
    cancelRaf(id) {
      queue.delete(id);
    },
    now() {
      return now;
    },
  };

  function advanceFrame(dtMs: number): boolean {
    if (queue.size === 0) return false;
    now += dtMs;
    const entries = Array.from(queue.entries());
    queue.clear();
    for (const [, cb] of entries) {
      cb(now);
    }
    return true;
  }

  return { scheduler, advanceFrame };
}

function makeStyleElement(): MotionStyleElement {
  return {
    style: {
      transform: '',
      opacity: '',
      willChange: 'auto',
    },
  };
}

describe('V8.1 Phase B motion choreography helpers', () => {
  it('computes velocity-coupled elastic stretch capped at 1.14 and settling to exact (1, 1)', () => {
    expect(computeVelocityStretch(0)).toEqual({ stretchX: 1, squashY: 1 });
    expect(computeVelocityStretch(0.0005)).toEqual({ stretchX: 1, squashY: 1 });
    expect(computeVelocityStretch(900, true)).toEqual({ stretchX: 1, squashY: 1 });

    const mid = computeVelocityStretch(450);
    expect(mid.stretchX).toBeGreaterThan(1.0);
    expect(mid.stretchX).toBeLessThanOrEqual(1.14);
    expect(mid.squashY).toBeLessThan(1.0);
    // Approximate area/volume conservation: stretchX * squashY^2 === 1
    expect(mid.stretchX * mid.squashY * mid.squashY).toBeCloseTo(1, 5);

    const capped = computeVelocityStretch(999999);
    expect(capped.stretchX).toBeCloseTo(1.14, 6);
    expect(capped.squashY).toBeCloseTo(1 / Math.sqrt(1.14), 6);

    // End-to-end with MotionDriver: stretches mid-flight, settles to exact (1, 1)
    const virtual = createVirtualScheduler();
    const driver = new MotionDriver({
      scheduler: virtual.scheduler,
      getReducedMotion: () => false,
    });
    const el = makeStyleElement();
    let maxStretch = 1;
    let lastStretch = 1;
    let lastSquash = 1;

    driver.register(
      'pill',
      el,
      { x: 0, scaleX: 1, scaleY: 1 },
      {
        spring: SPRING_SNAPPY,
        composeTransform: (v, vel) => {
          const { stretchX, squashY } = computeVelocityStretch(vel.x);
          maxStretch = Math.max(maxStretch, stretchX);
          lastStretch = stretchX;
          lastSquash = squashY;
          return `translate3d(${v.x.toFixed(2)}px, 0, 0) scale3d(${stretchX.toFixed(5)}, ${squashY.toFixed(5)}, 1)`;
        },
      },
    );
    driver.animateTo('pill', { x: 160 }, { from: { x: 0 }, spring: SPRING_SNAPPY });

    let steps = 0;
    while (driver.isRunning() && steps < 400) {
      virtual.advanceFrame(16.667);
      steps += 1;
    }

    expect(maxStretch).toBeGreaterThan(1.02);
    expect(maxStretch).toBeLessThanOrEqual(1.14);
    expect(lastStretch).toBe(1);
    expect(lastSquash).toBe(1);
    expect(el.style.transform).toContain('scale3d(1.00000, 1.00000, 1)');
  });

  it('computes directional mode morph signs and PiP <-> Full 3D FLIP deltas safely', () => {
    expect(computeMorphDirection('canvas', 'lace')).toBe(1);
    expect(computeMorphDirection('lace', 'botanical')).toBe(1);
    expect(computeMorphDirection('botanical', '3d')).toBe(1);
    expect(computeMorphDirection('canvas', '3d')).toBe(1);

    expect(computeMorphDirection('3d', 'botanical')).toBe(-1);
    expect(computeMorphDirection('botanical', 'lace')).toBe(-1);
    expect(computeMorphDirection('lace', 'canvas')).toBe(-1);
    expect(computeMorphDirection('3d', 'canvas')).toBe(-1);

    expect(computeMorphDirection('canvas', 'canvas')).toBe(0);
    expect(computeMorphDirection('botanical', 'botanical')).toBe(0);

    expect(SPRING_PIP_MORPH).toEqual({ mass: 1.05, stiffness: 250, damping: 28 });

    const pipRect = { left: 938, top: 664, width: 206, height: 224 };
    const heroRect = { left: 0, top: 0, width: 1440, height: 900 };
    const toHero = computePiPFlipDelta(pipRect, heroRect);
    expect(toHero.dx).toBe(938);
    expect(toHero.dy).toBe(664);
    expect(toHero.sx).toBeCloseTo(206 / 1440, 6);
    expect(toHero.sy).toBeCloseTo(224 / 900, 6);

    const zeroGuard = computePiPFlipDelta(
      { left: 0, top: 0, width: 0, height: 0 },
      { left: 10, top: 20, width: 0, height: 0 },
    );
    expect(Number.isFinite(zeroGuard.sx)).toBe(true);
    expect(Number.isFinite(zeroGuard.sy)).toBe(true);
  });

  it('supports origin-anchored transform-origin clamping and rapid MotionDriver retargeting/impulse', () => {
    const elRect = { left: 100, top: 200, width: 220, height: 180 };
    expect(
      computeTransformOrigin(elRect, { left: 150, top: 170, width: 40, height: 24 }),
    ).toBe('70.0px -18.0px');
    expect(computeTransformOrigin(elRect, null, { x: 180, y: 260 })).toBe('80.0px 60.0px');
    expect(computeTransformOrigin(elRect, null, null, '0% 100%')).toBe('0% 100%');
    // Clamps far-away origin points within [-48, dim+48]
    expect(computeTransformOrigin(elRect, null, { x: -500, y: 1200 })).toBe('-48.0px 228.0px');

    const virtual = createVirtualScheduler();
    const driver = new MotionDriver({
      scheduler: virtual.scheduler,
      getReducedMotion: () => false,
    });
    const el = makeStyleElement();
    driver.register('box', el, { x: 0, opacity: 1 });
    driver.impulse('box', { x: 300 }, { spring: SPRING_SNAPPY });
    expect(driver.isRunning()).toBe(true);
    virtual.advanceFrame(16.667);
    expect(driver.getTrackValues('box')!.x).toBeGreaterThan(0);

    // Rapid bounce-back retargeting must keep element alive and settle to 1
    driver.animateTo('box', { opacity: 0 }, { spring: SPRING_SNAPPY });
    virtual.advanceFrame(16.667);
    driver.animateTo('box', { x: 0, opacity: 1 }, { spring: SPRING_SNAPPY });
    let steps = 0;
    while (driver.isRunning() && steps < 400) {
      virtual.advanceFrame(16.667);
      steps += 1;
    }
    expect(driver.getTrackValues('box')!.opacity).toBe(1);
    expect(driver.getTrackValues('box')!.x).toBe(0);
  });

  it('computes restrained dock magnification wave, row highlights, and slider rubber-band bounds', () => {
    expect(computeDockWavePose(2, 2, null)).toEqual({ scale: 1.13, y: -2.5 });
    expect(computeDockWavePose(1, 2, null)).toEqual({ scale: 1.05, y: -1 });
    expect(computeDockWavePose(3, 2, null)).toEqual({ scale: 1.05, y: -1 });
    expect(computeDockWavePose(0, 2, null)).toEqual({ scale: 1, y: 0 });
    expect(computeDockWavePose(2, 2, 2)).toEqual({ scale: 0.94, y: 0 });
    expect(computeDockWavePose(2, 2, null, true)).toEqual({ scale: 1, y: 0 });

    const row = computeRowHighlightTarget(140, 26, 100, 32, 28);
    expect(row.y).toBe(72);
    expect(row.scaleY).toBeCloseTo(26 / 28, 5);

    expect(computeSliderRubberBand(50, 0, 100)).toEqual({
      scaleX: 1,
      x: 0,
      origin: '50% 50%',
    });
    const low = computeSliderRubberBand(-25, 0, 100);
    expect(low.scaleX).toBeCloseTo(1.02, 5);
    expect(low.x).toBeCloseTo(-1.5, 5);
    expect(low.origin).toBe('100% 50%');

    const high = computeSliderRubberBand(125, 0, 100);
    expect(high.scaleX).toBeCloseTo(1.02, 5);
    expect(high.x).toBeCloseTo(1.5, 5);
    expect(high.origin).toBe('0% 50%');

    expect(computeSliderRubberBand(150, 0, 100, true)).toEqual({
      scaleX: 1,
      x: 0,
      origin: '50% 50%',
    });
  });
});
