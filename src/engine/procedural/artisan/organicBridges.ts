import type { BezierAnchor, Vec2 } from '../../document/schema';
import { evalCubic, evalCubicDerivative, type SubPathData } from '../../geometry/bezierMath';
import { createDeterministicIdGen, type SeededPRNG } from '../shared/prng';

export interface OrganicBrideOptions {
  /** Base ribbon thickness at motif attachment ends (default 3.0) */
  width?: number;
  /** Waist width multiplier at u = 0.5 (default 0.72) */
  waistRatio?: number;
  /** Number of teardrop picots (0..3; default auto-selected from bridge length) */
  picotCount?: number;
  /** Teardrop picot length in px (default width * 1.15) */
  picotSize?: number;
  /** Control-handle length ratio relative to chord distance (default 0.36) */
  tangentScale?: number;
  /** Spine sample count for ribbon construction (default 18) */
  samples?: number;
  /** Optional deterministic anchor ID generator */
  idGen?: (prefix?: string) => string;
}

export interface OrganicBrideResult {
  spine: Vec2[];
  cubic: [Vec2, Vec2, Vec2, Vec2];
  ribbon: SubPathData;
  picots: SubPathData[];
  subPaths: SubPathData[];
}

export interface PeriodicScallopResult {
  smoothedY: number[];
  polyline: Vec2[];
  subPath: SubPathData;
  evaluateAtX: (x: number) => { y: number; slope: number };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeOrFallback(v: Vec2, fallback: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (Number.isFinite(len) && len > 1e-6) {
    return { x: v.x / len, y: v.y / len };
  }
  const fLen = Math.hypot(fallback.x, fallback.y);
  if (Number.isFinite(fLen) && fLen > 1e-6) {
    return { x: fallback.x / fLen, y: fallback.y / fLen };
  }
  return { x: 1, y: 0 };
}

function fitClosedRibbonAnchors(pts: Vec2[], idGen: (prefix?: string) => string): BezierAnchor[] {
  const n = pts.length;
  if (n < 3) return [];
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const dNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const vLen = Math.hypot(vx, vy) || 1;
    const ux = vx / vLen;
    const uy = vy / vLen;

    const d1x = dPrev > 1e-6 ? (curr.x - prev.x) / dPrev : ux;
    const d1y = dPrev > 1e-6 ? (curr.y - prev.y) / dPrev : uy;
    const d2x = dNext > 1e-6 ? (next.x - curr.x) / dNext : ux;
    const d2y = dNext > 1e-6 ? (next.y - curr.y) / dNext : uy;
    const isCorner = d1x * d2x + d1y * d2y < 0.3;

    if (isCorner) {
      anchors.push({
        id: idGen('ob'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      });
    } else {
      const hIn = Math.min(dPrev * 0.28, vLen * 0.2);
      const hOut = Math.min(dNext * 0.28, vLen * 0.2);
      anchors.push({
        id: idGen('ob'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: -ux * hIn, y: -uy * hIn },
        handleOut: { x: ux * hOut, y: uy * hOut },
        mode: 'asymmetric',
      });
    }
  }
  return anchors;
}

function buildTeardropPicot(
  base: Vec2,
  dir: Vec2,
  length: number,
  halfWidth: number,
  idGen: (prefix?: string) => string,
): SubPathData {
  const tx = -dir.y;
  const ty = dir.x;

  const p0: Vec2 = { x: base.x, y: base.y };
  const pLeft: Vec2 = {
    x: base.x + dir.x * (length * 0.56) + tx * halfWidth,
    y: base.y + dir.y * (length * 0.56) + ty * halfWidth,
  };
  const pTip: Vec2 = {
    x: base.x + dir.x * length,
    y: base.y + dir.y * length,
  };
  const pRight: Vec2 = {
    x: base.x + dir.x * (length * 0.56) - tx * halfWidth,
    y: base.y + dir.y * (length * 0.56) - ty * halfWidth,
  };

  return {
    closed: true,
    anchors: [
      {
        id: idGen('pc'),
        pos: p0,
        handleIn: {
          x: dir.x * (length * 0.2) - tx * (halfWidth * 0.65),
          y: dir.y * (length * 0.2) - ty * (halfWidth * 0.65),
        },
        handleOut: {
          x: dir.x * (length * 0.2) + tx * (halfWidth * 0.65),
          y: dir.y * (length * 0.2) + ty * (halfWidth * 0.65),
        },
        mode: 'asymmetric',
      },
      {
        id: idGen('pc'),
        pos: pLeft,
        handleIn: { x: -dir.x * (length * 0.26), y: -dir.y * (length * 0.26) },
        handleOut: {
          x: dir.x * (length * 0.28) - tx * (halfWidth * 0.12),
          y: dir.y * (length * 0.28) - ty * (halfWidth * 0.12),
        },
        mode: 'asymmetric',
      },
      {
        id: idGen('pc'),
        pos: pTip,
        handleIn: {
          x: -dir.x * (length * 0.12) + tx * (halfWidth * 0.42),
          y: -dir.y * (length * 0.12) + ty * (halfWidth * 0.42),
        },
        handleOut: {
          x: -dir.x * (length * 0.12) - tx * (halfWidth * 0.42),
          y: -dir.y * (length * 0.12) - ty * (halfWidth * 0.42),
        },
        mode: 'mirrored',
      },
      {
        id: idGen('pc'),
        pos: pRight,
        handleIn: {
          x: dir.x * (length * 0.28) + tx * (halfWidth * 0.12),
          y: dir.y * (length * 0.28) + ty * (halfWidth * 0.12),
        },
        handleOut: { x: -dir.x * (length * 0.26), y: -dir.y * (length * 0.26) },
        mode: 'asymmetric',
      },
    ],
  };
}

/**
 * Generates a tangential S-curve Venetian bride connecting motif point A to B
 * with waist slimming (0.72x default) and 1-3 perpendicular teardrop picots.
 */
export function generateOrganicBride(
  pA: Vec2,
  tanA: Vec2,
  pB: Vec2,
  tanB: Vec2,
  rng: SeededPRNG,
  options?: OrganicBrideOptions,
): OrganicBrideResult {
  const idGen = options?.idGen ?? createDeterministicIdGen(rng.seed, 'ob');
  const chord: Vec2 = { x: pB.x - pA.x, y: pB.y - pA.y };
  const dist = Math.hypot(chord.x, chord.y);
  const tA = normalizeOrFallback(tanA, chord);
  const tB = normalizeOrFallback(tanB, chord);

  if (!Number.isFinite(dist) || dist < 1e-4) {
    const fallbackPt: Vec2 = {
      x: Number.isFinite(pA.x) ? pA.x : 0,
      y: Number.isFinite(pA.y) ? pA.y : 0,
    };
    const emptyRibbon: SubPathData = { closed: true, anchors: [] };
    return {
      spine: [fallbackPt],
      cubic: [fallbackPt, fallbackPt, fallbackPt, fallbackPt],
      ribbon: emptyRibbon,
      picots: [],
      subPaths: [],
    };
  }

  const baseW = Math.max(0.8, options?.width ?? 3.0);
  const waistRatio = clamp(options?.waistRatio ?? 0.72, 0.35, 1.0);
  const tangentScale = clamp(options?.tangentScale ?? 0.36, 0.18, 0.58);
  const samples = Math.max(10, options?.samples ?? 18);

  const l1 = dist * tangentScale * (1 + rng.signed() * 0.08);
  const l2 = dist * tangentScale * (1 + rng.signed() * 0.08);

  const p0: Vec2 = { x: pA.x, y: pA.y };
  const p1: Vec2 = { x: pA.x + tA.x * l1, y: pA.y + tA.y * l1 };
  const p2: Vec2 = { x: pB.x - tB.x * l2, y: pB.y - tB.y * l2 };
  const p3: Vec2 = { x: pB.x, y: pB.y };
  const cubic: [Vec2, Vec2, Vec2, Vec2] = [p0, p1, p2, p3];

  const spine: Vec2[] = [];
  const leftEdge: Vec2[] = [];
  const rightEdge: Vec2[] = [];

  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    const pos = evalCubic(p0, p1, p2, p3, u);
    const d1 = evalCubicDerivative(p0, p1, p2, p3, u);
    const unitT = normalizeOrFallback(d1, chord);
    const nx = -unitT.y;
    const ny = unitT.x;

    const sinU = Math.sin(Math.PI * u);
    const w = baseW * (1 - (1 - waistRatio) * sinU * sinU);
    const halfW = w * 0.5;

    spine.push(pos);
    leftEdge.push({ x: pos.x + nx * halfW, y: pos.y + ny * halfW });
    rightEdge.push({ x: pos.x - nx * halfW, y: pos.y - ny * halfW });
  }

  const outline: Vec2[] = [...leftEdge, ...rightEdge.reverse()];
  const ribbon: SubPathData = {
    closed: true,
    anchors: fitClosedRibbonAnchors(outline, idGen),
  };

  const defaultPicots = dist < 24 ? 1 : dist < 48 ? 2 : 3;
  const picotCount = Math.max(0, Math.min(3, Math.round(options?.picotCount ?? defaultPicots)));
  const picotLen = Math.max(1.2, options?.picotSize ?? baseW * 1.15);
  const picotHalfW = picotLen * 0.42;
  const startSide = rng.chance(0.5) ? 1 : -1;

  const stations =
    picotCount === 1
      ? [0.5]
      : picotCount === 2
        ? [0.35, 0.65]
        : picotCount === 3
          ? [0.26, 0.5, 0.74]
          : [];

  const picots: SubPathData[] = [];
  for (let k = 0; k < stations.length; k++) {
    const u = stations[k];
    const pos = evalCubic(p0, p1, p2, p3, u);
    const d1 = evalCubicDerivative(p0, p1, p2, p3, u);
    const unitT = normalizeOrFallback(d1, chord);
    const side = (k % 2 === 0 ? 1 : -1) * startSide;
    const dir: Vec2 = { x: -unitT.y * side, y: unitT.x * side };
    const sinU = Math.sin(Math.PI * u);
    const halfW = baseW * (1 - (1 - waistRatio) * sinU * sinU) * 0.42;
    const base: Vec2 = { x: pos.x + dir.x * halfW, y: pos.y + dir.y * halfW };
    picots.push(buildTeardropPicot(base, dir, picotLen, picotHalfW, idGen));
  }

  return {
    spine,
    cubic,
    ribbon,
    picots,
    subPaths: ribbon.anchors.length >= 3 ? [ribbon, ...picots] : picots,
  };
}

/**
 * Circularly smooths a periodic scallop envelope Y table modulo N and constructs
 * an open Cubic Bezier with wrapped Catmull-Rom tangents guaranteeing exact C^1
 * position and slope continuity across x = 0 <-> x = tileWidth.
 */
export function buildPeriodicC1Scallop(
  envY: number[],
  tileWidth: number,
  smoothPasses = 2,
  idGen?: (prefix?: string) => string,
): PeriodicScallopResult {
  const safeW = Number.isFinite(tileWidth) && tileWidth > 0 ? tileWidth : 400;
  const makeId = idGen ?? createDeterministicIdGen(1337, 'sc');

  let cur: number[];
  if (envY.length === 0) {
    cur = [0, 0, 0];
  } else {
    cur = envY.map((v) => (Number.isFinite(v) ? v : 0));
    while (cur.length < 3) {
      cur.push(cur[cur.length - 1]);
    }
  }

  const n = cur.length;
  const passes = Math.max(0, Math.floor(smoothPasses));
  for (let p = 0; p < passes; p++) {
    const next = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const prev = cur[(i - 1 + n) % n];
      const curr = cur[i];
      const nxt = cur[(i + 1) % n];
      next[i] = 0.25 * prev + 0.5 * curr + 0.25 * nxt;
    }
    cur = next;
  }

  const dx = safeW / n;
  const thirdDx = dx / 3;
  const polyline: Vec2[] = [];
  const anchors: BezierAnchor[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const x = i === n ? safeW : i * dx;
    const y = cur[idx];
    const slope = (cur[(idx + 1) % n] - cur[(idx - 1 + n) % n]) / (2 * dx);
    const dyHandle = slope * thirdDx;

    polyline.push({ x, y });
    anchors.push({
      id: makeId('sc'),
      pos: { x, y },
      handleIn: { x: -thirdDx, y: -dyHandle },
      handleOut: { x: thirdDx, y: dyHandle },
      mode: 'mirrored',
    });
  }

  const subPath: SubPathData = { closed: false, anchors };

  const evaluateAtX = (x: number): { y: number; slope: number } => {
    if (!Number.isFinite(x)) {
      return { y: cur[0], slope: 0 };
    }
    let idx: number;
    let t: number;
    if (Math.abs(x - safeW) <= 1e-12) {
      idx = n - 1;
      t = 1;
    } else {
      const wx = ((x % safeW) + safeW) % safeW;
      const f = wx / dx;
      idx = Math.min(n - 1, Math.max(0, Math.floor(f)));
      t = clamp(f - idx, 0, 1);
    }

    const a0 = anchors[idx];
    const a1 = anchors[idx + 1];
    const p0 = a0.pos;
    const p1 = { x: a0.pos.x + a0.handleOut.x, y: a0.pos.y + a0.handleOut.y };
    const p2 = { x: a1.pos.x + a1.handleIn.x, y: a1.pos.y + a1.handleIn.y };
    const p3 = a1.pos;

    const pt = evalCubic(p0, p1, p2, p3, t);
    const d1 = evalCubicDerivative(p0, p1, p2, p3, t);
    const slope = Math.abs(d1.x) > 1e-9 ? d1.y / d1.x : 0;
    return { y: pt.y, slope };
  };

  return {
    smoothedY: cur,
    polyline,
    subPath,
    evaluateAtX,
  };
}
