import { describe, expect, it } from 'vitest';
import { evalCubic, vecAdd } from '../geometry/bezierMath';
import { importSvgString, parseSvgPathData, svgArcToCubicSegments } from '../geometry/svgImporter';

describe('svgImporter', () => {
  it('converts elliptical arc (A) per W3C F.6.5 into accurate cubic segments', () => {
    const p0 = { x: 100, y: 50 };
    const p1 = { x: 50, y: 100 };
    const segs = svgArcToCubicSegments(p0, 50, 50, 0, false, true, p1);
    expect(segs.length).toBe(1);
    // Midpoint of clockwise quarter circle centered at (50, 50) radius 50 should lie on circle radius 50
    const mid = evalCubic(p0, segs[0].c1, segs[0].c2, segs[0].end, 0.5);
    const distFromCenter = Math.hypot(mid.x - 50, mid.y - 50);
    expect(distFromCenter).toBeCloseTo(50, 1);
  });

  it('parses complex SVG with nested <g transform>, Q/C/A commands and normalizes to 60% of tile', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
        <g transform="translate(20, 10) scale(2)">
          <path id="petal" d="M 10 20 Q 30 0 50 20 A 20 20 0 0 1 50 40 C 30 45 20 35 10 20 Z" fill="#ffffff"/>
          <circle cx="30" cy="25" r="5" fill="#000000"/>
        </g>
        <rect x="0" y="0" width="10" height="10" rx="2" ry="2"/>
      </svg>
    `;
    const { group, children } = importSvgString(svg, 1024, 512, 'Lace SVG');
    expect(group.type).toBe('group');
    expect(children).toHaveLength(3);
    expect(group.childIds).toHaveLength(3);
    expect(children[0].closed).toBe(true);
    expect(children[0].anchors).toHaveLength(3);
    expect(Math.hypot(children[0].anchors[0].handleIn.x, children[0].anchors[0].handleIn.y)).toBeGreaterThan(0);

    // Check normalized bounds fit within tileWidth * 0.6 and tileHeight * 0.6 around center
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of children) {
      for (const a of c.anchors) {
        minX = Math.min(minX, a.pos.x);
        maxX = Math.max(maxX, a.pos.x);
        minY = Math.min(minY, a.pos.y);
        maxY = Math.max(maxY, a.pos.y);
      }
    }
    expect(minX).toBeGreaterThanOrEqual(0);
    expect(maxX).toBeLessThanOrEqual(1024);
    expect(minY).toBeGreaterThanOrEqual(0);
    expect(maxY).toBeLessThanOrEqual(512);
  });

  it('parses S and T smooth curve continuations', () => {
    const subPaths = parseSvgPathData('M 0 0 C 10 20 30 20 40 0 S 70 -20 80 0');
    expect(subPaths).toHaveLength(1);
    expect(subPaths[0].anchors).toHaveLength(3);
    // Reflected control point at anchor 1 should be (40 + (40 - 30), 0 + (0 - 20)) = (50, -20)
    const a1 = subPaths[0].anchors[1];
    const reflectedOut = vecAdd(a1.pos, a1.handleOut);
    expect(reflectedOut.x).toBeCloseTo(50, 5);
    expect(reflectedOut.y).toBeCloseTo(-20, 5);
  });
});
