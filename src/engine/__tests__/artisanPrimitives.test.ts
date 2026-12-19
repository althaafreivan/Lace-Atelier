import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../document/schema';
import {
  evalCubic,
  evalCubicDerivative,
  flattenSubPathToPolyline,
  type SubPathData,
} from '../geometry/bezierMath';
import {
  breakMirrorSymmetry,
  buildAcanthusLeaf,
  buildBellflower,
  buildClothoidSprig,
  buildLayeredBlossom,
  buildLotusCluster,
  buildPeriodicC1Scallop,
  evaluateCalligraphicWidth,
  expandCalligraphicRibbon,
  generateCurvilinearHatch,
  generateOrganicBride,
  jitterPetalParams,
  pointInPolygonStrict,
} from '../procedural/artisan';
import { createPRNG } from '../procedural/shared/prng';

function assertZeroNaNSubPaths(subPaths: SubPathData[], label: string): void {
  for (let s = 0; s < subPaths.length; s++) {
    const sp = subPaths[s];
    for (let i = 0; i < sp.anchors.length; i++) {
      const a = sp.anchors[i];
      expect(Number.isFinite(a.pos.x), `${label} sp[${s}].a[${i}].pos.x`).toBe(true);
      expect(Number.isFinite(a.pos.y), `${label} sp[${s}].a[${i}].pos.y`).toBe(true);
      expect(Number.isFinite(a.handleIn.x), `${label} sp[${s}].a[${i}].handleIn.x`).toBe(true);
      expect(Number.isFinite(a.handleIn.y), `${label} sp[${s}].a[${i}].handleIn.y`).toBe(true);
      expect(Number.isFinite(a.handleOut.x), `${label} sp[${s}].a[${i}].handleOut.x`).toBe(true);
      expect(Number.isFinite(a.handleOut.y), `${label} sp[${s}].a[${i}].handleOut.y`).toBe(true);
    }
  }
}

function signedArea(poly: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function makeTestPetalContour(cx: number, cy: number, length: number, halfW: number): {
  contour: Vec2[];
  spine: Vec2[];
} {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  const spine: Vec2[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = cx + t * length;
    const bend = Math.sin(Math.PI * t) * 8;
    const w =
      i === 0
        ? halfW * 0.14
        : i === steps
          ? 0
          : halfW * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.65)), 0.72);
    spine.push({ x, y: cy + bend });
    left.push({ x, y: cy + bend + w });
    if (i < steps) right.push({ x, y: cy + bend - w });
  }
  return {
    contour: [...left, ...right.reverse()],
    spine,
  };
}

function makeTestLeafContour(cx: number, cy: number, length: number, halfW: number): {
  contour: Vec2[];
  spine: Vec2[];
} {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  const spine: Vec2[] = [];
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = cx + t * length;
    const bend = Math.sin(Math.PI * t) * 5;
    const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.8);
    const lobe = 1 + 0.25 * Math.abs(Math.sin(Math.PI * 3 * t));
    const w = i === 0 ? halfW * 0.15 : i === steps ? 0 : halfW * env * lobe;
    spine.push({ x, y: cy + bend });
    left.push({ x, y: cy + bend + w });
    if (i < steps) right.push({ x, y: cy + bend - w });
  }
  return {
    contour: [...left, ...right.reverse()],
    spine,
  };
}

describe('Artisan Geometry Primitives (SPEC V7 Phase 3)', () => {
  describe('curvilinearHatch', () => {
    it('keeps every hatch endpoint and flattened interior sample strictly inside the petal contour', () => {
      const { contour, spine } = makeTestPetalContour(40, 120, 110, 34);
      const { contour: leafContour, spine: leafSpine } = makeTestLeafContour(40, 240, 125, 32);

      const cases = [
        { mode: 'fan-longitudinal' as const, contour, spine },
        { mode: 'chevron-vein' as const, contour: leafContour, spine: leafSpine },
        { mode: 'contour-inset' as const, contour, spine },
      ];

      for (const tc of cases) {
        const res = generateCurvilinearHatch(tc.contour, tc.spine, {
          mode: tc.mode,
          pitchPx: 5.0,
          cordonnetWidth: 3.4,
        });
        expect(res.subPaths.length, `mode ${tc.mode} produces subPaths`).toBeGreaterThan(0);
        assertZeroNaNSubPaths(res.subPaths, `curvilinearHatch:${tc.mode}`);

        // Every clipped polyline endpoint must lie strictly inside the outer contour
        for (const poly of res.clippedPolylines) {
          expect(pointInPolygonStrict(poly[0], tc.contour)).toBe(true);
          expect(pointInPolygonStrict(poly[poly.length - 1], tc.contour)).toBe(true);
        }

        // Every rendered Bezier curve sample must stay inside the outer contour
        for (const sp of res.subPaths) {
          const first = sp.anchors[0].pos;
          const last = sp.anchors[sp.anchors.length - 1].pos;
          expect(pointInPolygonStrict(first, tc.contour)).toBe(true);
          expect(pointInPolygonStrict(last, tc.contour)).toBe(true);
          const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.8);
          for (const pt of pts) {
            expect(pointInPolygonStrict(pt, tc.contour)).toBe(true);
          }
        }
      }
    });

    it('is deterministic for identical inputs', () => {
      const { contour, spine } = makeTestPetalContour(20, 80, 90, 26);
      const a = generateCurvilinearHatch(contour, spine, { mode: 'fan-longitudinal', pitchPx: 4.5 });
      const b = generateCurvilinearHatch(contour, spine, { mode: 'fan-longitudinal', pitchPx: 4.5 });
      expect(a.subPaths).toEqual(b.subPaths);
    });
  });

  describe('calligraphicRibbon', () => {
    it('tapers end widths strictly narrower than center width and swells with curvature', () => {
      const spine: Vec2[] = [];
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        spine.push({
          x: 20 + u * 140,
          y: 100 + Math.sin(u * Math.PI * 1.4) * 38,
        });
      }

      const res = expandCalligraphicRibbon(spine, {
        maxWidth: 6.0,
        minWidthRatio: 0.25,
        curvatureSwell: 0.3,
        organicDrift: 0.06,
        seed: 2026,
      });

      expect(res.subPaths.length).toBe(1);
      expect(res.subPaths[0].closed).toBe(true);
      assertZeroNaNSubPaths(res.subPaths, 'calligraphicRibbon:open');

      const wStart = res.widths[0];
      const wEnd = res.widths[res.widths.length - 1];
      const wMid = res.widths[Math.floor(res.widths.length / 2)];
      expect(wStart).toBeLessThan(wMid);
      expect(wEnd).toBeLessThan(wMid);

      // Verify geometric distance between leftEdge and rightEdge mirrors tapering
      const geomStart = Math.hypot(
        res.leftEdge[0].x - res.rightEdge[0].x,
        res.leftEdge[0].y - res.rightEdge[0].y,
      );
      const midIdx = Math.floor(res.leftEdge.length / 2);
      const geomMid = Math.hypot(
        res.leftEdge[midIdx].x - res.rightEdge[midIdx].x,
        res.leftEdge[midIdx].y - res.rightEdge[midIdx].y,
      );
      expect(geomStart).toBeLessThan(geomMid);

      // Curvature swell check at identical u = 0.5
      const flatW = evaluateCalligraphicWidth(0.5, 0, { maxWidth: 6, minWidthRatio: 0.25, curvatureSwell: 0.3 });
      const curvedW = evaluateCalligraphicWidth(0.5, 0.08, { maxWidth: 6, minWidthRatio: 0.25, curvatureSwell: 0.3 });
      expect(curvedW).toBeGreaterThan(flatW);
    });

    it('emits opposite-winding outer/inner loops for closedLoop=true and handles degenerate spines', () => {
      const loop: Vec2[] = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        loop.push({ x: 100 + Math.cos(a) * 32, y: 100 + Math.sin(a) * 20 });
      }
      const res = expandCalligraphicRibbon(loop, {
        maxWidth: 4.0,
        minWidthRatio: 0.35,
        closedLoop: true,
        seed: 77,
      });
      expect(res.subPaths.length).toBe(2);
      assertZeroNaNSubPaths(res.subPaths, 'calligraphicRibbon:closed');

      const area0 = signedArea(flattenSubPathToPolyline(res.subPaths[0].anchors, true, 1.0));
      const area1 = signedArea(flattenSubPathToPolyline(res.subPaths[1].anchors, true, 1.0));
      expect(area0 * area1).toBeLessThan(0);

      // Degenerate inputs must never throw or yield NaN
      const deg = expandCalligraphicRibbon([{ x: 10, y: 10 }, { x: 10, y: 10 }], { maxWidth: 4 });
      expect(deg.subPaths).toEqual([]);
    });

    it('is deterministic per seed and varies subtly across different seeds', () => {
      const spine: Vec2[] = Array.from({ length: 16 }, (_, i) => ({
        x: i * 8,
        y: Math.sin(i * 0.4) * 20,
      }));
      const a = expandCalligraphicRibbon(spine, { maxWidth: 5, seed: 42 });
      const b = expandCalligraphicRibbon(spine, { maxWidth: 5, seed: 42 });
      const c = expandCalligraphicRibbon(spine, { maxWidth: 5, seed: 99 });
      expect(a.widths).toEqual(b.widths);
      expect(a.widths).not.toEqual(c.widths);
    });
  });

  describe('organicBridges', () => {
    it('connects tangentially at both ends, slims at the waist, and attaches teardrop picots', () => {
      const pA: Vec2 = { x: 20, y: 40 };
      const tanA: Vec2 = { x: 1, y: 0.5 };
      const pB: Vec2 = { x: 90, y: 65 };
      const tanB: Vec2 = { x: 0.8, y: -0.6 };

      const rngA = createPRNG(1234);
      const rngB = createPRNG(1234);
      const bride = generateOrganicBride(pA, tanA, pB, tanB, rngA, { width: 3.4, waistRatio: 0.72, picotCount: 2 });
      const brideRepeat = generateOrganicBride(pA, tanA, pB, tanB, rngB, { width: 3.4, waistRatio: 0.72, picotCount: 2 });

      assertZeroNaNSubPaths(bride.subPaths, 'organicBride');
      expect(bride.picots.length).toBe(2);
      expect(bride.subPaths.length).toBe(3);
      expect(bride.ribbon.anchors).toEqual(brideRepeat.ribbon.anchors);

      // Tangential alignment at t = 0 and t = 1
      const [c0, c1, c2, c3] = bride.cubic;
      const d0 = evalCubicDerivative(c0, c1, c2, c3, 0);
      const d1 = evalCubicDerivative(c0, c1, c2, c3, 1);
      const uD0 = { x: d0.x / Math.hypot(d0.x, d0.y), y: d0.y / Math.hypot(d0.x, d0.y) };
      const uD1 = { x: d1.x / Math.hypot(d1.x, d1.y), y: d1.y / Math.hypot(d1.x, d1.y) };
      const uTanA = { x: tanA.x / Math.hypot(tanA.x, tanA.y), y: tanA.y / Math.hypot(tanA.x, tanA.y) };
      const uTanB = { x: tanB.x / Math.hypot(tanB.x, tanB.y), y: tanB.y / Math.hypot(tanB.x, tanB.y) };
      expect(uD0.x * uTanA.x + uD0.y * uTanA.y).toBeGreaterThan(0.999);
      expect(uD1.x * uTanB.x + uD1.y * uTanB.y).toBeGreaterThan(0.999);

      // Waist thickness < end thickness (0.72x nominal)
      const ribAnchors = bride.ribbon.anchors;
      const half = Math.floor(ribAnchors.length / 2);
      const startSpan = Math.hypot(
        ribAnchors[0].pos.x - ribAnchors[ribAnchors.length - 1].pos.x,
        ribAnchors[0].pos.y - ribAnchors[ribAnchors.length - 1].pos.y,
      );
      const q = Math.floor(half / 2);
      const waistSpan = Math.hypot(
        ribAnchors[q].pos.x - ribAnchors[ribAnchors.length - 1 - q].pos.x,
        ribAnchors[q].pos.y - ribAnchors[ribAnchors.length - 1 - q].pos.y,
      );
      expect(waistSpan).toBeLessThan(startSpan * 0.85);
    });

    it('guarantees exact C1 position and slope continuity across x=0 <-> x=W', () => {
      const tileWidth = 400;
      const envY = Array.from({ length: 32 }, (_, i) => {
        const u = i / 32;
        return 180 + 36 * Math.sin(u * Math.PI * 2 * 3 + 0.4) + 14 * Math.cos(u * Math.PI * 2 * 5 - 0.7);
      });

      const scallop = buildPeriodicC1Scallop(envY, tileWidth, 2);
      assertZeroNaNSubPaths([scallop.subPath], 'periodicC1Scallop');

      const s0 = scallop.evaluateAtX(0);
      const sW = scallop.evaluateAtX(tileWidth);
      expect(Math.abs(s0.y - sW.y)).toBeLessThan(1e-5);
      expect(Math.abs(s0.slope - sW.slope)).toBeLessThan(1e-3);

      // Cross-check directly against first and last Cubic Bezier segments
      const anc = scallop.subPath.anchors;
      const firstSegEnd = { x: anc[1].pos.x + anc[1].handleIn.x, y: anc[1].pos.y + anc[1].handleIn.y };
      const firstSegStartCtrl = { x: anc[0].pos.x + anc[0].handleOut.x, y: anc[0].pos.y + anc[0].handleOut.y };
      const lastA = anc[anc.length - 2];
      const lastB = anc[anc.length - 1];
      const lastSegC1 = { x: lastA.pos.x + lastA.handleOut.x, y: lastA.pos.y + lastA.handleOut.y };
      const lastSegC2 = { x: lastB.pos.x + lastB.handleIn.x, y: lastB.pos.y + lastB.handleIn.y };

      const p0 = evalCubic(anc[0].pos, firstSegStartCtrl, firstSegEnd, anc[1].pos, 0);
      const pW = evalCubic(lastA.pos, lastSegC1, lastSegC2, lastB.pos, 1);
      const d0 = evalCubicDerivative(anc[0].pos, firstSegStartCtrl, firstSegEnd, anc[1].pos, 0);
      const dW = evalCubicDerivative(lastA.pos, lastSegC1, lastSegC2, lastB.pos, 1);

      expect(Math.abs(p0.y - pW.y)).toBeLessThan(1e-5);
      expect(Math.abs(d0.y / d0.x - dW.y / dW.x)).toBeLessThan(1e-3);
    });
  });

  describe('microAsymmetry', () => {
    it('returns exact identity at strength=0 and bounded deterministic perturbations otherwise', () => {
      const id = jitterPetalParams(0, 5, createPRNG(10), 0);
      expect(id).toEqual({
        lengthScale: 1,
        widthScale: 1,
        angleOffsetRad: 0,
        stemBend: 0,
        tipSkew: 0,
      });

      const rng1 = createPRNG(777);
      const rng2 = createPRNG(777);
      const maxAngle = (3.5 * Math.PI) / 180 + 1e-9;
      for (let i = 0; i < 8; i++) {
        const j1 = jitterPetalParams(i, 8, rng1, 1.0);
        const j2 = jitterPetalParams(i, 8, rng2, 1.0);
        expect(j1).toEqual(j2);
        expect(j1.lengthScale).toBeGreaterThanOrEqual(0.94 - 1e-9);
        expect(j1.lengthScale).toBeLessThanOrEqual(1.06 + 1e-9);
        expect(j1.widthScale).toBeGreaterThanOrEqual(0.95 - 1e-9);
        expect(j1.widthScale).toBeLessThanOrEqual(1.05 + 1e-9);
        expect(Math.abs(j1.angleOffsetRad)).toBeLessThanOrEqual(maxAngle);
      }
    });

    it('breaks mirror symmetry while keeping the root anchored', () => {
      const spine: Vec2[] = Array.from({ length: 10 }, (_, i) => ({
        x: 200 + i * 6,
        y: 100 - Math.sin((i / 9) * Math.PI) * 28,
      }));
      const exact = breakMirrorSymmetry(spine, 200, createPRNG(5), 0);
      expect(exact[0].x).toBeCloseTo(200, 6);
      expect(exact[exact.length - 1].x).toBeCloseTo(200 - 54, 6);

      const broken = breakMirrorSymmetry(spine, 200, createPRNG(5), 0.65);
      expect(broken[0].x).toBeCloseTo(exact[0].x, 6);
      expect(broken[0].y).toBeCloseTo(exact[0].y, 6);
      const tipShift = Math.hypot(
        broken[broken.length - 1].x - exact[exact.length - 1].x,
        broken[broken.length - 1].y - exact[exact.length - 1].y,
      );
      expect(tipShift).toBeGreaterThan(0.05);
      expect(tipShift).toBeLessThan(12);
    });
  });

  describe('botanicalMotifs', () => {
    it('builds all 5 semantic motif types with zero NaN, knockout roles, holes, and determinism', () => {
      const t0 = performance.now();
      const blossom = buildLayeredBlossom({ center: { x: 100, y: 100 }, radius: 46, seed: 101 });
      const lotus = buildLotusCluster({ center: { x: 220, y: 120 }, radius: 48, seed: 202 });
      const bellflower = buildBellflower({ center: { x: 340, y: 90 }, radius: 40, seed: 303 });
      const acanthus = buildAcanthusLeaf({ center: { x: 120, y: 260 }, radius: 42, seed: 404 });
      const sprig = buildClothoidSprig({ center: { x: 280, y: 260 }, radius: 44, seed: 505 });
      const elapsedMs = performance.now() - t0;

      // Generous ceiling to avoid flakes under 28-worker parallel CPU contention
      expect(elapsedMs).toBeLessThan(400);

      const all = [
        { name: 'blossom', res: blossom, expectHole: true },
        { name: 'lotus', res: lotus, expectHole: true },
        { name: 'bellflower', res: bellflower, expectHole: true },
        { name: 'acanthus', res: acanthus, expectHole: true },
        { name: 'sprig', res: sprig, expectHole: false },
      ];

      for (const item of all) {
        expect(item.res.layers.length, `${item.name} layers`).toBeGreaterThan(0);
        expect(Number.isFinite(item.res.bbox.minX)).toBe(true);
        expect(Number.isFinite(item.res.bbox.maxX)).toBe(true);
        expect(item.res.bbox.maxX).toBeGreaterThan(item.res.bbox.minX);

        let hasKnockoutBase = false;
        let hasHole = false;
        for (const layer of item.res.layers) {
          assertZeroNaNSubPaths(layer.subPaths, `${item.name}:${layer.name}`);
          if (layer.semanticRole === 'motif' && layer.knockoutBelow === true) {
            hasKnockoutBase = true;
          }
          if (layer.semanticRole === 'hole' && layer.booleanOp === 'subtract' && layer.punchThroughFond) {
            hasHole = true;
          }
        }
        expect(hasKnockoutBase, `${item.name} knockoutBelow base`).toBe(true);
        if (item.expectHole) {
          expect(hasHole, `${item.name} openwork hole`).toBe(true);
        }
      }

      // Determinism & seed variance check
      const blossomSame = buildLayeredBlossom({ center: { x: 100, y: 100 }, radius: 46, seed: 101 });
      const blossomDiff = buildLayeredBlossom({ center: { x: 100, y: 100 }, radius: 46, seed: 999 });
      expect(blossom.layers[0].subPaths[0].anchors).toEqual(blossomSame.layers[0].subPaths[0].anchors);
      expect(blossom.layers[0].subPaths[0].anchors).not.toEqual(blossomDiff.layers[0].subPaths[0].anchors);
    });
  });
});
