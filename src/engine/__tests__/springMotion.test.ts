import { describe, expect, it, vi } from 'vitest';
import {
  MAX_GLASS_SURFACES,
  MotionDriver,
  SPRING_DETENT,
  SPRING_FLUID,
  SPRING_GENTLE,
  SPRING_SHEET,
  SPRING_SNAPPY,
  VIBRANCY_DEGRADE_FRAME_MS,
  VIBRANCY_RECOVER_SAMPLES,
  VibrancyController,
  computeFlipTransition,
  createSpringState,
  getSpringDampingRatio,
  retargetSpring,
  stepSpring,
  type MotionScheduler,
  type MotionStyleElement,
  type SpringConfig,
} from '../../ui/motion';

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

  function pendingCount(): number {
    return queue.size;
  }

  return { scheduler, advanceFrame, pendingCount };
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

function runUntilSettled(config: SpringConfig, from = 0, to = 100, dt = 1 / 60, maxFrames = 600) {
  let state = createSpringState(from, to, 0, config);
  let minPos = state.position;
  let maxPos = state.position;
  let frames = 0;

  while (!state.settled && frames < maxFrames) {
    state = stepSpring(state, config, dt);
    minPos = Math.min(minPos, state.position);
    maxPos = Math.max(maxPos, state.position);
    frames += 1;
  }

  return { state, frames, minPos, maxPos };
}

describe('analytical spring solver (src/ui/motion/spring.ts)', () => {
  it('exposes the calibrated V8 spring presets with exact parameters', () => {
    expect(SPRING_SNAPPY).toEqual({ mass: 0.8, stiffness: 460, damping: 34 });
    expect(SPRING_FLUID).toEqual({ mass: 1.0, stiffness: 320, damping: 30 });
    expect(SPRING_GENTLE).toEqual({ mass: 1.1, stiffness: 210, damping: 26 });
    expect(SPRING_DETENT).toEqual({ mass: 0.7, stiffness: 560, damping: 30 });
    expect(SPRING_SHEET).toEqual({ mass: 0.95, stiffness: 360, damping: 35 });

    for (const preset of [SPRING_SNAPPY, SPRING_FLUID, SPRING_GENTLE, SPRING_DETENT, SPRING_SHEET]) {
      const result = runUntilSettled(preset, 0, 200);
      expect(result.state.settled).toBe(true);
      expect(result.state.position).toBe(200);
      expect(result.state.velocity).toBe(0);
      expect(result.frames).toBeLessThan(240);
    }
  });

  it('converges accurately across underdamped, critically damped, and overdamped regimes', () => {
    const underdamped: SpringConfig = { mass: 1, stiffness: 300, damping: 10 };
    const critical: SpringConfig = { mass: 1, stiffness: 400, damping: 40 }; // zeta = 1
    const overdamped: SpringConfig = { mass: 1, stiffness: 100, damping: 40 }; // zeta = 2

    expect(getSpringDampingRatio(underdamped)).toBeLessThan(1);
    expect(getSpringDampingRatio(critical)).toBeCloseTo(1, 6);
    expect(getSpringDampingRatio(overdamped)).toBeGreaterThan(1);

    const u = runUntilSettled(underdamped, 0, 100);
    expect(u.state.settled).toBe(true);
    expect(u.maxPos).toBeGreaterThan(101); // genuine overshoot

    const c = runUntilSettled(critical, 0, 100);
    expect(c.state.settled).toBe(true);
    expect(c.maxPos).toBeLessThanOrEqual(100.001); // zero overshoot

    const o = runUntilSettled(overdamped, 0, 100, 1 / 60, 800);
    expect(o.state.settled).toBe(true);
    expect(o.maxPos).toBeLessThanOrEqual(100.001); // zero overshoot
  });

  it('preserves exact position and velocity when retargeted mid-flight (zero jump)', () => {
    let state = createSpringState(0, 100);
    for (let i = 0; i < 6; i++) {
      state = stepSpring(state, SPRING_FLUID, 1 / 60);
    }

    const posBefore = state.position;
    const velBefore = state.velocity;
    expect(posBefore).toBeGreaterThan(0);
    expect(posBefore).toBeLessThan(100);
    expect(velBefore).toBeGreaterThan(0);

    const retargeted = retargetSpring(state, -50);
    expect(retargeted.position).toBe(posBefore);
    expect(retargeted.velocity).toBe(velBefore);
    expect(retargeted.target).toBe(-50);
    expect(retargeted.settled).toBe(false);

    // First step after retargeting stays continuous (still moving smoothly from inertia)
    const next = stepSpring(retargeted, SPRING_FLUID, 1 / 60);
    expect(Number.isFinite(next.position)).toBe(true);
    expect(Number.isFinite(next.velocity)).toBe(true);
    expect(Math.abs(next.position - posBefore)).toBeLessThan(25);

    // Converges cleanly to new target
    let cur = next;
    for (let i = 0; i < 300 && !cur.settled; i++) {
      cur = stepSpring(cur, SPRING_FLUID, 1 / 60);
    }
    expect(cur.settled).toBe(true);
    expect(cur.position).toBe(-50);
    expect(cur.velocity).toBe(0);
  });

  it('remains numerically stable on huge dt values without NaN or explosion', () => {
    const start = createSpringState(0, 120, 450);

    for (const dt of [0.5, 2.0, 10.0]) {
      const clamped = stepSpring(start, SPRING_SNAPPY, dt);
      expect(Number.isFinite(clamped.position)).toBe(true);
      expect(Number.isFinite(clamped.velocity)).toBe(true);
      expect(Math.abs(clamped.position)).toBeLessThan(1000);

      const unclamped = stepSpring(start, SPRING_SNAPPY, dt, { maxDt: 10.0 });
      expect(Number.isFinite(unclamped.position)).toBe(true);
      expect(Number.isFinite(unclamped.velocity)).toBe(true);
      if (dt >= 2.0) {
        expect(unclamped.settled).toBe(true);
        expect(unclamped.position).toBe(120);
      }
    }
  });

  it('snaps instantaneously when reducedMotion is enabled', () => {
    const moving = createSpringState(10, 200, 350);
    const snappedStep = stepSpring(moving, SPRING_FLUID, 1 / 60, { reducedMotion: true });
    expect(snappedStep).toEqual({
      position: 200,
      velocity: 0,
      target: 200,
      settled: true,
    });

    const snappedRetarget = retargetSpring(moving, -80, true);
    expect(snappedRetarget).toEqual({
      position: -80,
      velocity: 0,
      target: -80,
      settled: true,
    });
  });
});

describe('MotionDriver centralized rAF loop (src/ui/motion/motionDriver.ts)', () => {
  it('runs a single rAF loop, sleeps when settled, manages will-change, and fires onSettle', () => {
    const virtual = createVirtualScheduler();
    const driver = new MotionDriver({
      scheduler: virtual.scheduler,
      getReducedMotion: () => false,
    });

    const el = makeStyleElement();
    const onSettle = vi.fn();

    driver.register('panel', el, { x: 0, y: 0, opacity: 0 }, { spring: SPRING_SNAPPY });
    expect(driver.isRunning()).toBe(false);
    expect(virtual.pendingCount()).toBe(0);
    expect(el.style.willChange).toBe('auto');

    driver.animateTo('panel', { x: 100, y: 20, opacity: 1 }, { onSettle });
    expect(driver.isRunning()).toBe(true);
    expect(virtual.pendingCount()).toBe(1);
    expect(el.style.willChange).toBe('transform, opacity');

    // Retarget mid-flight: must NOT spawn duplicate rAF loops
    for (let i = 0; i < 4; i++) {
      virtual.advanceFrame(16.667);
    }
    const midVel = driver.getTrackVelocities('panel');
    expect(midVel).not.toBeNull();
    expect(midVel!.x).toBeGreaterThan(0);

    driver.animateTo('panel', { x: 40, y: 0, opacity: 1 }, { onSettle });
    expect(virtual.pendingCount()).toBe(1);
    expect(driver.getTrackVelocities('panel')!.x).toBe(midVel!.x);

    // Run until idle sleep
    let safety = 0;
    while (driver.isRunning() && safety < 400) {
      virtual.advanceFrame(16.667);
      safety += 1;
    }

    expect(driver.isRunning()).toBe(false);
    expect(virtual.pendingCount()).toBe(0);
    expect(driver.getActiveCount()).toBe(0);
    expect(el.style.willChange).toBe('auto');
    expect(el.style.transform).toContain('translate3d(40.000px, 0.000px, 0)');
    expect(el.style.opacity).toBe('1.0000');
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it('bypasses rAF loop completely in reducedMotion mode', () => {
    const virtual = createVirtualScheduler();
    const driver = new MotionDriver({
      scheduler: virtual.scheduler,
      getReducedMotion: () => true,
    });
    const el = makeStyleElement();
    const onSettle = vi.fn();

    driver.register('sheet', el, { y: 40, opacity: 0 });
    driver.animateTo('sheet', { y: 0, opacity: 1 }, { onSettle });

    expect(driver.isRunning()).toBe(false);
    expect(virtual.pendingCount()).toBe(0);
    expect(el.style.transform).toContain('translate3d(0.000px, 0.000px, 0)');
    expect(el.style.opacity).toBe('1.0000');
    expect(el.style.willChange).toBe('auto');
    expect(onSettle).toHaveBeenCalledTimes(1);
  });
});

describe('computeFlipTransition (SharedPillIndicator)', () => {
  it('computes exact scale3d ratios without layout width/left animation', () => {
    const initial = computeFlipTransition(null, { x: 10, y: 2, width: 80, height: 24 });
    expect(initial.startScaleX).toBe(1);
    expect(initial.startScaleY).toBe(1);
    expect(initial.targetX).toBe(10);

    const moved = computeFlipTransition(
      { x: 10, y: 2, width: 80, height: 24 },
      { x: 100, y: 2, width: 160, height: 24 },
    );
    expect(moved.startX).toBe(10);
    expect(moved.targetX).toBe(100);
    expect(moved.startScaleX).toBeCloseTo(0.5, 6);
    expect(moved.startScaleY).toBeCloseTo(1, 6);
    expect(moved.width).toBe(160);
  });
});

describe('VibrancyController (src/ui/motion/vibrancy.ts)', () => {
  it('enforces max 4 concurrent outermost glass surfaces', () => {
    const ctrl = new VibrancyController();
    expect(MAX_GLASS_SURFACES).toBe(4);
    expect(ctrl.registerSurface('top-bar')).toBe(true);
    expect(ctrl.registerSurface('dock')).toBe(true);
    expect(ctrl.registerSurface('inspector')).toBe(true);
    expect(ctrl.registerSurface('context-menu')).toBe(true);
    expect(ctrl.registerSurface('extra-fifth')).toBe(false);
    expect(ctrl.getActiveCount()).toBe(4);

    // Re-registering existing id is idempotent
    expect(ctrl.registerSurface('dock')).toBe(true);

    ctrl.unregisterSurface('context-menu');
    expect(ctrl.registerSurface('extra-fifth')).toBe(true);
    expect(ctrl.getActiveCount()).toBe(4);
  });

  it('auto-degrades when rolling frame time > 28ms and recovers after sustained smooth frames', () => {
    const ctrl = new VibrancyController();
    const events: boolean[] = [];
    ctrl.subscribe((degraded) => events.push(degraded));

    // Normal 60fps frames stay crisp
    for (let i = 0; i < 6; i++) {
      expect(ctrl.recordFrameTime(16.6)).toBe(false);
    }

    // Slow frames push rolling average above 28ms
    for (let i = 0; i < 12; i++) {
      ctrl.recordFrameTime(VIBRANCY_DEGRADE_FRAME_MS + 10);
    }
    expect(ctrl.isDegraded()).toBe(true);
    expect(events).toEqual([true]);

    // Sustained fast frames recover vibrancy
    for (let i = 0; i < VIBRANCY_RECOVER_SAMPLES + 14; i++) {
      ctrl.recordFrameTime(14);
    }
    expect(ctrl.isDegraded()).toBe(false);
    expect(events).toEqual([true, false]);

    // Reduced transparency overrides healthy frame budget
    ctrl.setReducedTransparency(true);
    expect(ctrl.isDegraded()).toBe(true);
    ctrl.setReducedTransparency(false);
    expect(ctrl.isDegraded()).toBe(false);
  });
});
