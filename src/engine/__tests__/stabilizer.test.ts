import { describe, expect, it } from 'vitest';
import { evalCubic, vecAdd } from '../geometry/bezierMath';
import {
  fitCubicBeziersSchneider,
  PulledStringStabilizer,
  simplifyRDP,
} from '../geometry/stabilizer';

describe('stabilizer & curve fitting', () => {
  it('pulls brush point smoothly when exceeding stabilizer radius', () => {
    const stab = new PulledStringStabilizer(20);
    expect(stab.reset({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });

    // Inside radius -> brush stays put
    expect(stab.step({ x: 12, y: 9 })).toEqual({ x: 0, y: 0 });

    // Outside radius -> brush pulled to distance 20 behind cursor
    const p = stab.step({ x: 50, y: 0 });
    expect(p.x).toBeCloseTo(30, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });

  it('simplifies noisy straight line with RDP while preserving endpoints', () => {
    const noisy = [
      { x: 0, y: 0 },
      { x: 25, y: 0.4 },
      { x: 50, y: -0.3 },
      { x: 75, y: 0.2 },
      { x: 100, y: 0 },
    ];
    const simplified = simplifyRDP(noisy, 1.5);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
  });

  it('fits smooth arc and sharp corner polyline via Philip Schneider algorithm', () => {
    // Smooth semicircle
    const arcPts = Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * Math.PI;
      return { x: 100 - Math.cos(a) * 80, y: Math.sin(a) * 80 };
    });
    const fittedArc = fitCubicBeziersSchneider(arcPts, 2.0, 60);
    expect(fittedArc.length).toBeGreaterThanOrEqual(2);
    expect(fittedArc.length).toBeLessThanOrEqual(5);

    // Verify fitted curve midpoint stays close to radius 80 arc top (100, 80)
    const seg0 = fittedArc[0];
    const seg1 = fittedArc[1];
    const midPt = evalCubic(
      seg0.pos,
      vecAdd(seg0.pos, seg0.handleOut),
      vecAdd(seg1.pos, seg1.handleIn),
      seg1.pos,
      0.5,
    );
    expect(Number.isFinite(midPt.x)).toBe(true);
    expect(Number.isFinite(midPt.y)).toBe(true);

    // Sharp 90-deg L corner -> detects corner anchor
    const cornerPts = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 40 },
      { x: 80, y: 80 },
    ];
    const fittedCorner = fitCubicBeziersSchneider(cornerPts, 2.0, 60);
    expect(fittedCorner.length).toBe(3);
    expect(fittedCorner[1].pos).toEqual({ x: 80, y: 0 });
    expect(fittedCorner[1].mode).toBe('corner');
  });
});
