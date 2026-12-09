import { createNodeId, type BezierAnchor, type Vec2 } from '../document/schema';
import {
  clamp,
  evalCubic,
  evalCubicDerivative,
  evalCubicSecondDerivative,
  vecAdd,
  vecDist,
  vecDot,
  vecLen,
  vecNormalize,
  vecScale,
  vecSub,
} from './bezierMath';

/**
 * Lazy Mouse Pulled-String Stabilizer (SPEC.md §3.5).
 */
export class PulledStringStabilizer {
  private lastPos: Vec2 | null = null;
  private radius: number;

  constructor(radius = 16) {
    this.radius = Math.max(0, radius);
  }

  public setRadius(radius: number): void {
    this.radius = Math.max(0, radius);
  }

  public getRadius(): number {
    return this.radius;
  }

  public getBrushPos(): Vec2 | null {
    return this.lastPos ? { ...this.lastPos } : null;
  }

  public reset(initialPos?: Vec2): Vec2 | null {
    this.lastPos = initialPos ? { ...initialPos } : null;
    return this.getBrushPos();
  }

  public step(cursorPos: Vec2): Vec2 {
    if (!this.lastPos || this.radius <= 0) {
      this.lastPos = { ...cursorPos };
      return { ...this.lastPos };
    }
    const diff = vecSub(cursorPos, this.lastPos);
    const dist = vecLen(diff);
    if (dist <= this.radius) {
      return { ...this.lastPos };
    }
    const unit = { x: diff.x / dist, y: diff.y / dist };
    this.lastPos = {
      x: cursorPos.x - this.radius * unit.x,
      y: cursorPos.y - this.radius * unit.y,
    };
    return { ...this.lastPos };
  }
}

function perpDistanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) {
    return vecDist(p, a);
  }
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return vecDist(p, proj);
}

/**
 * Ramer-Douglas-Peucker polyline simplification (default epsilon = 1.5 px).
 */
export function simplifyRDP(points: Vec2[], epsilon = 1.5): Vec2[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));

  let maxDist = 0;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDistanceToSegment(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRDP(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyRDP(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [{ ...first }, { ...last }];
}

interface CubicFitSegment {
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
  isCornerStart: boolean;
}

function chordLengthParameterize(pts: Vec2[], first: number, last: number): number[] {
  const u: number[] = [0];
  for (let i = first + 1; i <= last; i++) {
    u.push(u[u.length - 1] + vecDist(pts[i], pts[i - 1]));
  }
  const total = u[u.length - 1];
  if (total > 1e-9) {
    for (let i = 1; i < u.length; i++) {
      u[i] /= total;
    }
  }
  return u;
}

function generateBezier(
  pts: Vec2[],
  first: number,
  last: number,
  uPrime: number[],
  tHat1: Vec2,
  tHat2: Vec2,
): [Vec2, Vec2, Vec2, Vec2] {
  const nPts = last - first + 1;
  const p0 = pts[first];
  const p3 = pts[last];

  const c = [
    [0, 0],
    [0, 0],
  ];
  const xVec = [0, 0];

  for (let i = 0; i < nPts; i++) {
    const t = uPrime[i];
    const u = 1 - t;
    const b0 = u * u * u;
    const b1 = 3 * u * u * t;
    const b2 = 3 * u * t * t;
    const b3 = t * t * t;

    const a1 = vecScale(tHat1, b1);
    const a2 = vecScale(tHat2, b2);

    c[0][0] += vecDot(a1, a1);
    c[0][1] += vecDot(a1, a2);
    c[1][0] = c[0][1];
    c[1][1] += vecDot(a2, a2);

    const tmp = vecSub(
      pts[first + i],
      vecAdd(vecScale(p0, b0 + b1), vecScale(p3, b2 + b3)),
    );
    xVec[0] += vecDot(a1, tmp);
    xVec[1] += vecDot(a2, tmp);
  }

  const detC0C1 = c[0][0] * c[1][1] - c[1][0] * c[0][1];
  const detC0X = c[0][0] * xVec[1] - c[1][0] * xVec[0];
  const detXC1 = xVec[0] * c[1][1] - xVec[1] * c[0][1];

  let alphaL = Math.abs(detC0C1) < 1e-9 ? 0 : detXC1 / detC0C1;
  let alphaR = Math.abs(detC0C1) < 1e-9 ? 0 : detC0X / detC0C1;

  const segLength = vecDist(p0, p3);
  const eps = 1e-6 * segLength;
  if (alphaL < eps || alphaR < eps) {
    const dist = segLength / 3;
    return [
      p0,
      vecAdd(p0, vecScale(tHat1, dist)),
      vecAdd(p3, vecScale(tHat2, dist)),
      p3,
    ];
  }

  return [
    p0,
    vecAdd(p0, vecScale(tHat1, alphaL)),
    vecAdd(p3, vecScale(tHat2, alphaR)),
    p3,
  ];
}

function newtonRaphsonRootFind(
  bez: [Vec2, Vec2, Vec2, Vec2],
  point: Vec2,
  u: number,
): number {
  const q = evalCubic(bez[0], bez[1], bez[2], bez[3], u);
  const q1 = evalCubicDerivative(bez[0], bez[1], bez[2], bez[3], u);
  const q2 = evalCubicSecondDerivative(bez[0], bez[1], bez[2], bez[3], u);
  const diff = vecSub(q, point);
  const numerator = vecDot(diff, q1);
  const denominator = vecDot(q1, q1) + vecDot(diff, q2);
  if (Math.abs(denominator) < 1e-9) return u;
  return clamp(u - numerator / denominator, 0, 1);
}

function reparameterize(
  pts: Vec2[],
  first: number,
  u: number[],
  bez: [Vec2, Vec2, Vec2, Vec2],
): number[] {
  return u.map((ui, idx) => newtonRaphsonRootFind(bez, pts[first + idx], ui));
}

function computeMaxError(
  pts: Vec2[],
  first: number,
  last: number,
  bez: [Vec2, Vec2, Vec2, Vec2],
  u: number[],
): { maxErrorSq: number; splitPoint: number } {
  let maxErrorSq = 0;
  let splitPoint = Math.floor((last + first) / 2);

  for (let i = first + 1; i < last; i++) {
    const p = evalCubic(bez[0], bez[1], bez[2], bez[3], u[i - first]);
    const diff = vecSub(p, pts[i]);
    const distSq = diff.x * diff.x + diff.y * diff.y;
    if (distSq >= maxErrorSq) {
      maxErrorSq = distSq;
      splitPoint = i;
    }
  }
  return { maxErrorSq, splitPoint };
}

function fitCubicRecursive(
  pts: Vec2[],
  first: number,
  last: number,
  tHat1: Vec2,
  tHat2: Vec2,
  errorSq: number,
  out: CubicFitSegment[],
  isCornerStart: boolean,
): void {
  const nPts = last - first + 1;
  if (nPts === 2) {
    const dist = vecDist(pts[first], pts[last]) / 3;
    out.push({
      p0: pts[first],
      p1: vecAdd(pts[first], vecScale(tHat1, dist)),
      p2: vecAdd(pts[last], vecScale(tHat2, dist)),
      p3: pts[last],
      isCornerStart,
    });
    return;
  }

  let u = chordLengthParameterize(pts, first, last);
  let bez = generateBezier(pts, first, last, u, tHat1, tHat2);
  let { maxErrorSq, splitPoint } = computeMaxError(pts, first, last, bez, u);

  if (maxErrorSq <= errorSq) {
    out.push({ p0: bez[0], p1: bez[1], p2: bez[2], p3: bez[3], isCornerStart });
    return;
  }

  if (maxErrorSq < errorSq * 4) {
    for (let iter = 0; iter < 4; iter++) {
      u = reparameterize(pts, first, u, bez);
      bez = generateBezier(pts, first, last, u, tHat1, tHat2);
      const next = computeMaxError(pts, first, last, bez, u);
      maxErrorSq = next.maxErrorSq;
      splitPoint = next.splitPoint;
      if (maxErrorSq <= errorSq) {
        out.push({ p0: bez[0], p1: bez[1], p2: bez[2], p3: bez[3], isCornerStart });
        return;
      }
    }
  }

  const safeSplit = Math.max(first + 1, Math.min(last - 1, splitPoint));
  const tHatCenter = vecNormalize(vecSub(pts[safeSplit - 1], pts[safeSplit + 1]));
  fitCubicRecursive(pts, first, safeSplit, tHat1, tHatCenter, errorSq, out, isCornerStart);
  fitCubicRecursive(
    pts,
    safeSplit,
    last,
    vecScale(tHatCenter, -1),
    tHat2,
    errorSq,
    out,
    false,
  );
}

/**
 * Philip Schneider's Curve Fitting Algorithm (SPEC.md §3.5):
 * 1) Split at sharp corners where dot < cos(cornerAngleDeg) (default 60 deg)
 * 2) Fit Cubic Beziers with Newton-Raphson reparameterization (tolerance <= 2.0 px)
 */
export function fitCubicBeziersSchneider(
  rawPoints: Vec2[],
  errorTolerancePx = 2.0,
  cornerAngleDeg = 60,
): BezierAnchor[] {
  // Deduplicate sequential coincident points
  const pts: Vec2[] = [];
  for (const p of rawPoints) {
    if (pts.length === 0 || vecDist(pts[pts.length - 1], p) > 0.25) {
      pts.push({ ...p });
    }
  }
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    return [
      {
        id: createNodeId('anc'),
        pos: pts[0],
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    ];
  }

  const cosThresh = Math.cos((cornerAngleDeg * Math.PI) / 180);
  const cornerIndices: number[] = [0];
  for (let i = 1; i < pts.length - 1; i++) {
    const vIn = vecNormalize(vecSub(pts[i], pts[i - 1]));
    const vOut = vecNormalize(vecSub(pts[i + 1], pts[i]));
    if (vecDot(vIn, vOut) < cosThresh) {
      cornerIndices.push(i);
    }
  }
  cornerIndices.push(pts.length - 1);

  const segments: CubicFitSegment[] = [];
  const errorSq = errorTolerancePx * errorTolerancePx;

  for (let c = 0; c < cornerIndices.length - 1; c++) {
    const first = cornerIndices[c];
    const last = cornerIndices[c + 1];
    if (last <= first) continue;
    const tHat1 = vecNormalize(vecSub(pts[first + 1], pts[first]));
    const tHat2 = vecNormalize(vecSub(pts[last - 1], pts[last]));
    fitCubicRecursive(pts, first, last, tHat1, tHat2, errorSq, segments, true);
  }

  if (segments.length === 0) return [];

  const anchors: BezierAnchor[] = [
    {
      id: createNodeId('anc'),
      pos: { ...segments[0].p0 },
      handleIn: { x: 0, y: 0 },
      handleOut: vecSub(segments[0].p1, segments[0].p0),
      mode: 'corner',
    },
  ];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const nextSeg = segments[i + 1];
    anchors.push({
      id: createNodeId('anc'),
      pos: { ...seg.p3 },
      handleIn: vecSub(seg.p2, seg.p3),
      handleOut: nextSeg ? vecSub(nextSeg.p1, seg.p3) : { x: 0, y: 0 },
      mode: nextSeg && !nextSeg.isCornerStart ? 'asymmetric' : 'corner',
    });
  }

  return anchors;
}
