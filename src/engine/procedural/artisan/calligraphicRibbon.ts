import { simplifyPolylineRDP } from '../../botanical/contourVectorizer';
import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import { createPeriodicNoise, type PeriodicNoiseField } from '../laceShui/periodicNoise';
import { createDeterministicIdGen } from '../shared/prng';

export interface CalligraphicRibbonOptions {
  /** Peak stroke width before curvature swell and organic drift */
  maxWidth: number;
  /** Minimum tip width ratio r_min in [0.22, 0.45] (default 0.28) */
  minWidthRatio?: number;
  /** Exponent gamma for sin^gamma(pi * u) taper (default 0.8) */
  taperGamma?: number;
  /** Curvature accent swell factor beta in [0.15, 0.35] (default 0.25) */
  curvatureSwell?: number;
  /** Reference curvature kappa_ref normalizing curvature swell (default 0.055) */
  curvatureRef?: number;
  /** Low-frequency organic drift amplitude eta in [0.04, 0.08] (default 0.06) */
  organicDrift?: number;
  /** Deterministic seed used when no noiseField is supplied (default 1337) */
  seed?: number;
  /** Optional shared periodic noise field */
  noiseField?: PeriodicNoiseField;
  /** Noise phase offset for varying parallel ribbons */
  noisePhase?: number;
  /** When true, treats the spine as a closed loop and emits [outerCCW, innerCW] */
  closedLoop?: boolean;
  /** Tolerance in px for curvature-adaptive polyline simplification (default 0.9) */
  fitTolerancePx?: number;
  /** Optional deterministic anchor ID generator */
  idGen?: (prefix?: string) => string;
}

export interface CalligraphicRibbonResult {
  subPaths: SubPathData[];
  widths: number[];
  curvatures: number[];
  leftEdge: Vec2[];
  rightEdge: Vec2[];
}

export interface SpineCurvatureData {
  arcLengths: number[];
  totalLength: number;
  curvatures: number[];
  signedCurvatures: number[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cleanSpinePoints(spine: Vec2[], closedLoop: boolean): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < spine.length; i++) {
    const p = spine[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (out.length === 0) {
      out.push({ x: p.x, y: p.y });
      continue;
    }
    const prev = out[out.length - 1];
    if (Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
      out.push({ x: p.x, y: p.y });
    }
  }
  if (closedLoop && out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-4) {
      out.pop();
    }
  }
  return out;
}

function signedPolygonArea(poly: Vec2[]): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/**
 * Compute arc lengths and lightly smoothed discrete curvature along an open or closed spine.
 */
export function computeSpineCurvature(
  spine: Vec2[],
  closedLoop = false,
): SpineCurvatureData {
  const pts = cleanSpinePoints(spine, closedLoop);
  const n = pts.length;
  if (n < 2) {
    return {
      arcLengths: n === 1 ? [0] : [],
      totalLength: 0,
      curvatures: n === 1 ? [0] : [],
      signedCurvatures: n === 1 ? [0] : [],
    };
  }

  const arcLengths: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < n; i++) {
    totalLength += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    arcLengths.push(totalLength);
  }
  if (closedLoop && n >= 3) {
    totalLength += Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y);
  }

  const rawSigned = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!closedLoop && (i === 0 || i === n - 1)) {
      rawSigned[i] = 0;
      continue;
    }
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const d1 = Math.hypot(v1x, v1y);
    const d2 = Math.hypot(v2x, v2y);
    const avgStep = 0.5 * (d1 + d2);
    if (d1 < 1e-5 || d2 < 1e-5 || avgStep < 1e-5) {
      rawSigned[i] = 0;
      continue;
    }
    const cross = v1x * v2y - v1y * v2x;
    const dot = v1x * v2x + v1y * v2y;
    const turnAngle = Math.atan2(cross, dot);
    rawSigned[i] = turnAngle / avgStep;
  }

  if (!closedLoop && n >= 3) {
    rawSigned[0] = rawSigned[1];
    rawSigned[n - 1] = rawSigned[n - 2];
  }

  // 1-pass 3-tap smoothing so curvature swell transitions feel calligraphic
  const signedCurvatures = new Array<number>(n).fill(0);
  const curvatures = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const iPrev = closedLoop ? (i - 1 + n) % n : Math.max(0, i - 1);
    const iNext = closedLoop ? (i + 1) % n : Math.min(n - 1, i + 1);
    const s = 0.25 * rawSigned[iPrev] + 0.5 * rawSigned[i] + 0.25 * rawSigned[iNext];
    signedCurvatures[i] = Number.isFinite(s) ? s : 0;
    curvatures[i] = Math.abs(signedCurvatures[i]);
  }

  return { arcLengths, totalLength, curvatures, signedCurvatures };
}

/**
 * Evaluate calligraphic width formula:
 * w(u) = w_max * (r_min + (1 - r_min) * sin^gamma(pi * u))
 *              * (1 + beta * clamp(kappa / kappa_ref, 0, 1))
 *              * (1 + eta * N_periodic(u))
 */
export function evaluateCalligraphicWidth(
  u: number,
  curvature: number,
  opts: CalligraphicRibbonOptions,
  noise?: PeriodicNoiseField,
): number {
  const maxWidth = Math.max(0.4, Number.isFinite(opts.maxWidth) ? opts.maxWidth : 3.2);
  const rMin = clamp(opts.minWidthRatio ?? 0.28, 0.08, 1.0);
  const gamma = Math.max(0.1, Number.isFinite(opts.taperGamma ?? 0.8) ? (opts.taperGamma ?? 0.8) : 0.8);
  const beta = clamp(opts.curvatureSwell ?? 0.25, 0, 0.8);
  const kappaRef = Math.max(1e-4, opts.curvatureRef ?? 0.055);
  const eta = clamp(opts.organicDrift ?? 0.06, 0, 0.25);
  const phase = opts.noisePhase ?? 0;

  const uClamped = clamp(Number.isFinite(u) ? u : 0, 0, 1);
  const sinTerm = Math.sin(Math.PI * uClamped);
  const taper = rMin + (1 - rMin) * Math.pow(Math.max(0, sinTerm), gamma);
  const swell = 1 + beta * clamp(Math.abs(curvature) / kappaRef, 0, 1);

  let drift = 1;
  if (noise && eta > 0) {
    drift = Math.max(0.5, 1 + eta * noise.periodic1D(uClamped + phase, 1.2));
  }

  const width = maxWidth * taper * swell * drift;
  return Number.isFinite(width) ? Math.max(0.4, width) : Math.max(0.4, maxWidth * rMin);
}

/**
 * Simplify a polyline using RDP with tighter tolerance across high-curvature regions
 * so bends stay silky smooth while straight/gentle stretches stay compact.
 */
function simplifyCurvatureAdaptive(
  pts: Vec2[],
  curvatures: number[],
  tolerancePx: number,
): Vec2[] {
  if (pts.length <= 4) return pts;
  const tol = Math.max(0.15, tolerancePx);

  // Split points into high-curvature runs and gentle runs
  let maxK = 0;
  for (let i = 0; i < curvatures.length; i++) {
    if (curvatures[i] > maxK) maxK = curvatures[i];
  }
  const threshold = Math.max(0.04, maxK * 0.55);

  const reduced: Vec2[] = [pts[0]];
  let runStart = 0;
  let inHigh = (curvatures[0] ?? 0) >= threshold;

  const flushRun = (start: number, end: number, high: boolean) => {
    if (end <= start) return;
    const slice = pts.slice(start, end + 1);
    const effTol = high ? Math.max(0.12, tol * 0.38) : tol;
    const simp = simplifyPolylineRDP(slice, effTol);
    for (let j = 1; j < simp.length; j++) {
      reduced.push(simp[j]);
    }
  };

  for (let i = 1; i < pts.length; i++) {
    const kHigh = (curvatures[i] ?? 0) >= threshold;
    if (kHigh !== inHigh) {
      flushRun(runStart, i, inHigh);
      runStart = i;
      inHigh = kHigh;
    }
  }
  flushRun(runStart, pts.length - 1, inHigh);
  return reduced.length >= 3 ? reduced : simplifyPolylineRDP(pts, tol);
}

function fitClosedOutlineToBeziers(
  outline: Vec2[],
  idGen: (prefix?: string) => string,
): BezierAnchor[] {
  const n = outline.length;
  if (n < 3) return [];

  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = outline[(i - 1 + n) % n];
    const curr = outline[i];
    const next = outline[(i + 1) % n];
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
    const isCorner = d1x * d2x + d1y * d2y < 0.35;

    if (isCorner) {
      anchors.push({
        id: idGen('cr'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      });
    } else {
      const hIn = Math.min(dPrev * 0.32, vLen * 0.22);
      const hOut = Math.min(dNext * 0.32, vLen * 0.22);
      anchors.push({
        id: idGen('cr'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: -ux * hIn, y: -uy * hIn },
        handleOut: { x: ux * hOut, y: uy * hOut },
        mode: 'asymmetric',
      });
    }
  }
  return anchors;
}

/**
 * Expand an open or closed spine curve into a variable-width calligraphic ribbon.
 * Features tapered needle ends, subtle curvature swell, low-frequency organic drift,
 * concave-side curvature clamping, and curvature-adaptive Cubic Bezier fitting.
 */
export function expandCalligraphicRibbon(
  spine: Vec2[],
  opts: CalligraphicRibbonOptions,
): CalligraphicRibbonResult {
  const closedLoop = Boolean(opts.closedLoop);
  const pts = cleanSpinePoints(spine, closedLoop);
  const n = pts.length;
  if (n < 2 || (closedLoop && n < 3)) {
    return { subPaths: [], widths: [], curvatures: [], leftEdge: [], rightEdge: [] };
  }

  const { arcLengths, totalLength, curvatures, signedCurvatures } = computeSpineCurvature(
    pts,
    closedLoop,
  );
  if (totalLength < 1e-4) {
    return { subPaths: [], widths: [], curvatures: [], leftEdge: [], rightEdge: [] };
  }

  const seed = opts.seed ?? 1337;
  const noise = opts.noiseField ?? createPeriodicNoise(seed);
  const idGen = opts.idGen ?? createDeterministicIdGen(seed, 'cr');
  const fitTol = Math.max(0.15, opts.fitTolerancePx ?? 0.9);

  const widths: number[] = new Array<number>(n);
  const leftEdge: Vec2[] = new Array<Vec2>(n);
  const rightEdge: Vec2[] = new Array<Vec2>(n);

  for (let i = 0; i < n; i++) {
    const prev = closedLoop ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const next = closedLoop ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    tx /= tLen;
    ty /= tLen;

    const nx = -ty;
    const ny = tx;

    const u = arcLengths[i] / totalLength;
    const w = evaluateCalligraphicWidth(u, curvatures[i], opts, noise);
    widths[i] = w;

    const halfW = w * 0.5;
    const sk = signedCurvatures[i];
    const absK = Math.abs(sk);
    const maxConcave = absK > 1e-5 ? 0.82 / absK : halfW;

    // Positive signed curvature bends toward +N (leftEdge is concave); negative bends toward -N (rightEdge is concave)
    const leftHW = sk > 0 ? Math.min(halfW, maxConcave) : halfW;
    const rightHW = sk < 0 ? Math.min(halfW, maxConcave) : halfW;

    leftEdge[i] = { x: pts[i].x + nx * leftHW, y: pts[i].y + ny * leftHW };
    rightEdge[i] = { x: pts[i].x - nx * rightHW, y: pts[i].y - ny * rightHW };
  }

  if (closedLoop) {
    const areaL = signedPolygonArea(leftEdge);
    const areaR = signedPolygonArea(rightEdge);
    const outerRaw = Math.abs(areaL) >= Math.abs(areaR) ? leftEdge.slice() : rightEdge.slice();
    const innerRaw = Math.abs(areaL) >= Math.abs(areaR) ? rightEdge.slice() : leftEdge.slice();

    // Enforce opposite windings: outer CCW (+area), inner CW (-area)
    if (signedPolygonArea(outerRaw) < 0) outerRaw.reverse();
    if (signedPolygonArea(innerRaw) > 0) innerRaw.reverse();

    const outerClosed = [...outerRaw, outerRaw[0]];
    const innerClosed = [...innerRaw, innerRaw[0]];
    const kClosed = [...curvatures, curvatures[0]];

    const simpOuter = simplifyCurvatureAdaptive(outerClosed, kClosed, fitTol).slice(0, -1);
    const simpInner = simplifyCurvatureAdaptive(innerClosed, kClosed, fitTol).slice(0, -1);

    const subPaths: SubPathData[] = [];
    if (simpOuter.length >= 3) {
      subPaths.push({ closed: true, anchors: fitClosedOutlineToBeziers(simpOuter, idGen) });
    }
    if (simpInner.length >= 3) {
      subPaths.push({ closed: true, anchors: fitClosedOutlineToBeziers(simpInner, idGen) });
    }
    return { subPaths, widths, curvatures, leftEdge, rightEdge };
  }

  // Open spine: rounded needle-tapered caps at start and end
  const startTanLen = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
  const startCapLen = widths[0] * 0.5 * 0.55;
  const startCap: Vec2 = {
    x: pts[0].x - ((pts[1].x - pts[0].x) / startTanLen) * startCapLen,
    y: pts[0].y - ((pts[1].y - pts[0].y) / startTanLen) * startCapLen,
  };

  const endTanLen = Math.hypot(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y) || 1;
  const endCapLen = widths[n - 1] * 0.5 * 0.55;
  const endCap: Vec2 = {
    x: pts[n - 1].x + ((pts[n - 1].x - pts[n - 2].x) / endTanLen) * endCapLen,
    y: pts[n - 1].y + ((pts[n - 1].y - pts[n - 2].y) / endTanLen) * endCapLen,
  };

  const leftHalf: Vec2[] = [startCap, ...leftEdge, endCap];
  const rightHalf: Vec2[] = [endCap, ...rightEdge.slice().reverse(), startCap];
  const leftCurv: number[] = [0, ...curvatures, 0];
  const rightCurv: number[] = [0, ...curvatures.slice().reverse(), 0];

  const simpLeft = simplifyCurvatureAdaptive(leftHalf, leftCurv, fitTol);
  const simpRight = simplifyCurvatureAdaptive(rightHalf, rightCurv, fitTol);

  let outline: Vec2[] = [...simpLeft.slice(0, -1), ...simpRight.slice(0, -1)];
  if (outline.length < 6) {
    const raw = [startCap, ...leftEdge, endCap, ...rightEdge.slice().reverse()];
    const stride = Math.max(1, Math.floor(raw.length / 8));
    outline = [];
    for (let i = 0; i < raw.length; i += stride) {
      outline.push(raw[i]);
    }
  }

  const anchors = fitClosedOutlineToBeziers(outline, idGen);
  return {
    subPaths: anchors.length >= 3 ? [{ closed: true, anchors }] : [],
    widths,
    curvatures,
    leftEdge,
    rightEdge,
  };
}
