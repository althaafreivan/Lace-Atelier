import { describe, expect, it } from 'vitest';
import type { BezierAnchor } from '../document/schema';
import { buildArcLengthLUT, sampleAtArcLength, sampleUniformBySpacing } from '../geometry/pathSampler';

describe('pathSampler', () => {
  it('builds exact Arc-Length LUT for straight and curved paths', () => {
    const lineAnchors: BezierAnchor[] = [
      { id: 'a', pos: { x: 0, y: 0 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: 'b', pos: { x: 300, y: 400 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ];
    const lut = buildArcLengthLUT(lineAnchors, false, 32);
    expect(lut.totalLength).toBeCloseTo(500, 4);

    const mid = sampleAtArcLength(lut, 250)!;
    expect(mid.pos.x).toBeCloseTo(150, 3);
    expect(mid.pos.y).toBeCloseTo(200, 3);
    expect(mid.tangent.x).toBeCloseTo(0.6, 4);
    expect(mid.tangent.y).toBeCloseTo(0.8, 4);
    expect(mid.normal.x).toBeCloseTo(-0.8, 4);
    expect(mid.normal.y).toBeCloseTo(0.6, 4);

    const samples = sampleUniformBySpacing(lut, 100, true);
    expect(samples).toHaveLength(6); // 0, 100, 200, 300, 400, 500
  });

  it('produces uniform arc-length samples along non-uniformly parameterized cubic curve', () => {
    const curveAnchors: BezierAnchor[] = [
      { id: 'a', pos: { x: 0, y: 0 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 20, y: 180 }, mode: 'corner' },
      { id: 'b', pos: { x: 200, y: 0 }, handleIn: { x: -20, y: 180 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ];
    const lut = buildArcLengthLUT(curveAnchors, false, 32);
    const samples = sampleUniformBySpacing(lut, 40, false);
    expect(samples.length).toBeGreaterThan(5);

    for (let i = 1; i < samples.length; i++) {
      const chord = Math.hypot(
        samples[i].pos.x - samples[i - 1].pos.x,
        samples[i].pos.y - samples[i - 1].pos.y,
      );
      expect(chord).toBeGreaterThan(35);
      expect(chord).toBeLessThanOrEqual(40.5);
      // Unit normal orthogonal to unit tangent
      const dot =
        samples[i].tangent.x * samples[i].normal.x +
        samples[i].tangent.y * samples[i].normal.y;
      expect(Math.abs(dot)).toBeLessThan(1e-6);
    }
  });
});
