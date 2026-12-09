import { describe, expect, it } from 'vitest';
import { clipSegmentExactToPolygon } from '../geometry/procedural';
import {
  buildEllipseAnchors,
  buildLineAnchors,
  buildRectAnchors,
  computePrimitiveBounds,
  constrainAngle15,
  constrainAngle45,
  constrainAxisMove,
} from '../tools/constraints';

describe('manual tool constraints & exact tulle clipping', () => {
  it('locks angles to exact 0, 45, 90, 135, 180 degrees under constrainAngle45', () => {
    const origin = { x: 100, y: 200 };

    // Slight tilt (+200, +18) -> exact horizontal (dy === 0)
    const horiz = constrainAngle45(origin, { x: 300, y: 218 });
    expect(horiz.angleDeg).toBe(0);
    expect(horiz.point.y).toBe(origin.y);
    expect(horiz.point.x).toBeGreaterThan(300);

    // Slight tilt (+12, +150) -> exact vertical (dx === 0)
    const vert = constrainAngle45(origin, { x: 112, y: 350 });
    expect(vert.angleDeg).toBe(90);
    expect(vert.point.x).toBe(origin.x);
    expect(vert.point.y).toBeGreaterThan(350);

    // Near 45 deg (+100, +90) -> exact |dx| === |dy|
    const diag = constrainAngle45(origin, { x: 200, y: 290 });
    expect(diag.angleDeg).toBe(45);
    expect(Math.abs(diag.point.x - origin.x)).toBeCloseTo(
      Math.abs(diag.point.y - origin.y),
      10,
    );

    // constrainAngle15 preserves exact axis too
    const c15 = constrainAngle15(origin, { x: 105, y: 50 });
    expect(c15.angleDeg).toBe(270);
    expect(c15.point.x).toBe(origin.x);
  });

  it('locks translation strictly along X or Y axis with constrainAxisMove', () => {
    expect(constrainAxisMove({ x: 42, y: -7 })).toEqual({ x: 42, y: 0 });
    expect(constrainAxisMove({ x: -5, y: 63 })).toEqual({ x: 0, y: 63 });
  });

  it('computes exact primitive bounds for Shift (square/circle) and Alt (center)', () => {
    const sq = computePrimitiveBounds({ x: 100, y: 100 }, { x: 220, y: 150 }, true, false);
    expect(sq.width).toBe(120);
    expect(sq.height).toBe(120);

    const centered = computePrimitiveBounds({ x: 200, y: 200 }, { x: 260, y: 230 }, false, true);
    expect(centered.cx).toBe(200);
    expect(centered.cy).toBe(200);
    expect(centered.width).toBe(120);
    expect(centered.height).toBe(60);

    expect(buildLineAnchors({ x: 0, y: 0 }, { x: 100, y: 0 })).toHaveLength(2);
    expect(buildRectAnchors(10, 20, 80, 40)).toHaveLength(4);
    const ell = buildEllipseAnchors(50, 50, 30, 30);
    expect(ell).toHaveLength(4);
    expect(ell[0].pos).toEqual({ x: 50, y: 20 });
  });

  it('clips segments strictly inside polygon with zero exterior bleed', () => {
    const triangle = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 50, y: 100 },
    ];
    // Horizontal chord across y = 50 -> triangle spans x in [25, 75]
    const segs = clipSegmentExactToPolygon({ x: -20, y: 50 }, { x: 120, y: 50 }, triangle);
    expect(segs).toHaveLength(1);
    expect(segs[0][0].x).toBeCloseTo(25, 4);
    expect(segs[0][1].x).toBeCloseTo(75, 4);

    // Completely outside segment -> empty
    expect(clipSegmentExactToPolygon({ x: -20, y: 120 }, { x: 120, y: 120 }, triangle)).toHaveLength(0);
  });
});
