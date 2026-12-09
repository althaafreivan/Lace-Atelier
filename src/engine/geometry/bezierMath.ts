import { createNodeId, type BezierAnchor, type HandleMode, type Vec2 } from '../document/schema';

export interface CubicSplit {
  left: [Vec2, Vec2, Vec2, Vec2];
  right: [Vec2, Vec2, Vec2, Vec2];
}

export interface NearestCubicResult {
  t: number;
  point: Vec2;
  distSq: number;
}

export interface SubPathData {
  closed: boolean;
  anchors: BezierAnchor[];
}

export function vecSub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function vecAdd(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function vecScale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

export function vecLenSq(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

export function vecLen(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function vecDist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function vecNormalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

export function vecDot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function lerpVec(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function evalCubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

export function evalCubicDerivative(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const c0 = 3 * u * u;
  const c1 = 6 * u * t;
  const c2 = 3 * t * t;
  return {
    x: c0 * (p1.x - p0.x) + c1 * (p2.x - p1.x) + c2 * (p3.x - p2.x),
    y: c0 * (p1.y - p0.y) + c1 * (p2.y - p1.y) + c2 * (p3.y - p2.y),
  };
}

export function evalCubicSecondDerivative(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
): Vec2 {
  const u = 1 - t;
  return {
    x: 6 * u * (p2.x - 2 * p1.x + p0.x) + 6 * t * (p3.x - 2 * p2.x + p1.x),
    y: 6 * u * (p2.y - 2 * p1.y + p0.y) + 6 * t * (p3.y - 2 * p2.y + p1.y),
  };
}

/** De Casteljau subdivision at parameter t in [0, 1]. */
export function splitCubicAt(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
): CubicSplit {
  const q0 = lerpVec(p0, p1, t);
  const q1 = lerpVec(p1, p2, t);
  const q2 = lerpVec(p2, p3, t);
  const r0 = lerpVec(q0, q1, t);
  const r1 = lerpVec(q1, q2, t);
  const s = lerpVec(r0, r1, t);
  return {
    left: [p0, q0, r0, s],
    right: [s, r1, q2, p3],
  };
}

export function nearestPointOnCubic(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  query: Vec2,
  coarseSteps = 24,
): NearestCubicResult {
  let bestT = 0;
  let bestPt = p0;
  let bestDistSq = Infinity;

  for (let i = 0; i <= coarseSteps; i++) {
    const t = i / coarseSteps;
    const pt = evalCubic(p0, p1, p2, p3, t);
    const dSq = vecLenSq(vecSub(pt, query));
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = t;
      bestPt = pt;
    }
  }

  // Refine with 5 damped Newton-Raphson iterations minimizing ||B(t) - Q||^2
  let t = bestT;
  for (let iter = 0; iter < 5; iter++) {
    const pt = evalCubic(p0, p1, p2, p3, t);
    const diff = vecSub(pt, query);
    const d1 = evalCubicDerivative(p0, p1, p2, p3, t);
    const d2 = evalCubicSecondDerivative(p0, p1, p2, p3, t);
    const num = vecDot(diff, d1);
    const den = vecDot(d1, d1) + vecDot(diff, d2);
    if (Math.abs(den) < 1e-9) break;
    const nextT = clamp(t - num / den, 0, 1);
    const nextPt = evalCubic(p0, p1, p2, p3, nextT);
    const nextDistSq = vecLenSq(vecSub(nextPt, query));
    if (nextDistSq <= bestDistSq) {
      bestDistSq = nextDistSq;
      bestT = nextT;
      bestPt = nextPt;
      t = nextT;
    } else {
      break;
    }
  }

  return { t: bestT, point: bestPt, distSq: bestDistSq };
}

/**
 * Exact minimum-norm control point update for Direct Segment Dragging (SPEC.md §3.3).
 * Guarantees B_new(t*) = B_orig(t*) + delta with t* clamped to [0.1, 0.9].
 */
export function directSegmentDrag(
  p1Orig: Vec2,
  p2Orig: Vec2,
  tStar: number,
  delta: Vec2,
): { p1New: Vec2; p2New: Vec2 } {
  const t = clamp(tStar, 0.1, 0.9);
  const u = 1 - t;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const denom = b1 * b1 + b2 * b2;
  const s1 = b1 / denom;
  const s2 = b2 / denom;
  return {
    p1New: { x: p1Orig.x + s1 * delta.x, y: p1Orig.y + s1 * delta.y },
    p2New: { x: p2Orig.x + s2 * delta.x, y: p2Orig.y + s2 * delta.y },
  };
}

/**
 * Converts a sequence of points to smooth Cubic Bezier anchors via Centripetal
 * Catmull-Rom (alpha = 0.5) per SPEC.md §3.4.
 */
export function computeCatmullRomAnchors(
  points: Vec2[],
  closed: boolean,
  existingIds?: string[],
): BezierAnchor[] {
  const n = points.length;
  if (n === 0) return [];
  if (n === 1) {
    return [
      {
        id: existingIds?.[0] ?? createNodeId('anc'),
        pos: { ...points[0] },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'auto-smooth',
      },
    ];
  }

  const anchors: BezierAnchor[] = points.map((p, idx) => ({
    id: existingIds?.[idx] ?? createNodeId('anc'),
    pos: { ...p },
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'auto-smooth' as HandleMode,
  }));

  const segCount = closed ? n : n - 1;
  const getPt = (idx: number): Vec2 => {
    if (closed) {
      return points[((idx % n) + n) % n];
    }
    if (idx < 0) {
      return { x: 2 * points[0].x - points[1].x, y: 2 * points[0].y - points[1].y };
    }
    if (idx >= n) {
      return {
        x: 2 * points[n - 1].x - points[n - 2].x,
        y: 2 * points[n - 1].y - points[n - 2].y,
      };
    }
    return points[idx];
  };

  for (let i = 0; i < segCount; i++) {
    const pPrev = getPt(i - 1);
    const pi = getPt(i);
    const pNext = getPt(i + 1);
    const pNext2 = getPt(i + 2);

    const d1 = Math.pow(Math.hypot(pi.x - pPrev.x, pi.y - pPrev.y), 0.5);
    const d2 = Math.pow(Math.hypot(pNext.x - pi.x, pNext.y - pi.y), 0.5);
    const d3 = Math.pow(Math.hypot(pNext2.x - pNext.x, pNext2.y - pNext.y), 0.5);

    const nextIdx = (i + 1) % n;

    if (d1 > 1e-4 && d2 > 1e-4) {
      const d1Sq = d1 * d1;
      const d2Sq = d2 * d2;
      const denom1 = 3 * d1 * (d1 + d2);
      const wCenter1 = 2 * d1Sq + 3 * d1 * d2 + d2Sq;
      const c1: Vec2 = {
        x: (d1Sq * pNext.x - d2Sq * pPrev.x + wCenter1 * pi.x) / denom1,
        y: (d1Sq * pNext.y - d2Sq * pPrev.y + wCenter1 * pi.y) / denom1,
      };
      anchors[i].handleOut = vecSub(c1, pi);
    } else {
      anchors[i].handleOut = vecScale(vecSub(pNext, pi), 1 / 3);
    }

    if (d2 > 1e-4 && d3 > 1e-4) {
      const d2Sq = d2 * d2;
      const d3Sq = d3 * d3;
      const denom2 = 3 * d3 * (d3 + d2);
      const wCenter2 = 2 * d3Sq + 3 * d3 * d2 + d2Sq;
      const c2: Vec2 = {
        x: (d3Sq * pi.x - d2Sq * pNext2.x + wCenter2 * pNext.x) / denom2,
        y: (d3Sq * pi.y - d2Sq * pNext2.y + wCenter2 * pNext.y) / denom2,
      };
      anchors[nextIdx].handleIn = vecSub(c2, pNext);
    } else {
      anchors[nextIdx].handleIn = vecScale(vecSub(pi, pNext), 1 / 3);
    }
  }

  if (!closed) {
    anchors[0].handleIn = { x: 0, y: 0 };
    anchors[n - 1].handleOut = { x: 0, y: 0 };
  }

  return anchors;
}

export function getSegmentCount(anchorCount: number, closed: boolean): number {
  if (anchorCount < 2) return 0;
  return closed ? anchorCount : anchorCount - 1;
}

export function getSegmentControlPoints(
  anchors: BezierAnchor[],
  segmentIndex: number,
  closed: boolean,
): [Vec2, Vec2, Vec2, Vec2] {
  const a0 = anchors[segmentIndex];
  const a1 = anchors[(segmentIndex + 1) % anchors.length];
  if (closed && segmentIndex === anchors.length - 1) {
    return [
      a0.pos,
      vecAdd(a0.pos, a0.handleOut),
      vecAdd(a1.pos, a1.handleIn),
      a1.pos,
    ];
  }
  return [
    a0.pos,
    vecAdd(a0.pos, a0.handleOut),
    vecAdd(a1.pos, a1.handleIn),
    a1.pos,
  ];
}

export function adaptiveFlattenCubic(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  tolerance = 0.35,
): Vec2[] {
  const out: Vec2[] = [p0];
  const tolSq = tolerance * tolerance;

  function recurse(a: Vec2, b: Vec2, c: Vec2, d: Vec2, depth: number): void {
    const dx = d.x - a.x;
    const dy = d.y - a.y;
    const lenSq = dx * dx + dy * dy;

    let d1Sq: number;
    let d2Sq: number;
    if (lenSq < 1e-8) {
      d1Sq = vecLenSq(vecSub(b, a));
      d2Sq = vecLenSq(vecSub(c, a));
    } else {
      const cross1 = (b.x - a.x) * dy - (b.y - a.y) * dx;
      const cross2 = (c.x - a.x) * dy - (c.y - a.y) * dx;
      d1Sq = (cross1 * cross1) / lenSq;
      d2Sq = (cross2 * cross2) / lenSq;
    }

    if (depth >= 10 || (d1Sq <= tolSq && d2Sq <= tolSq)) {
      out.push(d);
      return;
    }

    const { left, right } = splitCubicAt(a, b, c, d, 0.5);
    recurse(left[0], left[1], left[2], left[3], depth + 1);
    recurse(right[0], right[1], right[2], right[3], depth + 1);
  }

  recurse(p0, p1, p2, p3, 0);
  return out;
}

export function flattenSubPathToPolyline(
  anchors: BezierAnchor[],
  closed: boolean,
  tolerance = 0.35,
): Vec2[] {
  const segCount = getSegmentCount(anchors.length, closed);
  if (segCount === 0) {
    return anchors.length === 1 ? [{ ...anchors[0].pos }] : [];
  }
  const poly: Vec2[] = [{ ...anchors[0].pos }];
  for (let i = 0; i < segCount; i++) {
    const [p0, p1, p2, p3] = getSegmentControlPoints(anchors, i, closed);
    const pts = adaptiveFlattenCubic(p0, p1, p2, p3, tolerance);
    for (let k = 1; k < pts.length; k++) {
      poly.push(pts[k]);
    }
  }
  return poly;
}

export function applyAnchorHandleMode(
  anchor: BezierAnchor,
  movedSide: 'in' | 'out',
): BezierAnchor {
  const next: BezierAnchor = {
    ...anchor,
    pos: { ...anchor.pos },
    handleIn: { ...anchor.handleIn },
    handleOut: { ...anchor.handleOut },
  };
  if (next.mode === 'corner') {
    return next;
  }

  const source = movedSide === 'in' ? next.handleIn : next.handleOut;
  const target = movedSide === 'in' ? next.handleOut : next.handleIn;

  if (next.mode === 'mirrored') {
    const opp = { x: -source.x, y: -source.y };
    if (movedSide === 'in') next.handleOut = opp;
    else next.handleIn = opp;
    return next;
  }

  // asymmetric or auto-smooth: align angle opposite while preserving target length
  const srcLen = vecLen(source);
  const tgtLen = vecLen(target);
  if (srcLen > 1e-6 && tgtLen > 1e-6) {
    const dir = vecScale(source, -tgtLen / srcLen);
    if (movedSide === 'in') next.handleOut = dir;
    else next.handleIn = dir;
  }
  return next;
}

/**
 * Inserts a new anchor at tStar on segmentIndex using De Casteljau subdivision
 * so the curve geometry does not change at all.
 */
export function insertAnchorOnSubPath(
  anchors: BezierAnchor[],
  closed: boolean,
  segmentIndex: number,
  tStar: number,
): { anchors: BezierAnchor[]; insertedId: string } {
  const segCount = getSegmentCount(anchors.length, closed);
  if (segmentIndex < 0 || segmentIndex >= segCount) {
    return { anchors, insertedId: '' };
  }

  const next = anchors.map((a) => ({
    ...a,
    pos: { ...a.pos },
    handleIn: { ...a.handleIn },
    handleOut: { ...a.handleOut },
  }));

  const i0 = segmentIndex;
  const i1 = (segmentIndex + 1) % next.length;
  const a0 = next[i0];
  const a1 = next[i1];

  const t = clamp(tStar, 0.001, 0.999);
  const { left, right } = splitCubicAt(
    a0.pos,
    vecAdd(a0.pos, a0.handleOut),
    vecAdd(a1.pos, a1.handleIn),
    a1.pos,
    t,
  );

  a0.handleOut = vecSub(left[1], a0.pos);
  a1.handleIn = vecSub(right[2], a1.pos);
  if (a0.mode === 'mirrored') a0.mode = 'asymmetric';
  if (a1.mode === 'mirrored') a1.mode = 'asymmetric';

  const inserted: BezierAnchor = {
    id: createNodeId('anc'),
    pos: left[3],
    handleIn: vecSub(left[2], left[3]),
    handleOut: vecSub(right[1], left[3]),
    mode: 'asymmetric',
  };

  next.splice(i0 + 1, 0, inserted);
  return { anchors: next, insertedId: inserted.id };
}

/**
 * Curve-preserving anchor deletion ("heal") per Milestone 2 specification.
 * Scales adjacent neighbor handles proportionally to approximate the merged span.
 */
export function healDeletedAnchor(
  anchors: BezierAnchor[],
  closed: boolean,
  removeIndex: number,
): BezierAnchor[] {
  if (removeIndex < 0 || removeIndex >= anchors.length) return anchors;
  if (anchors.length <= (closed ? 3 : 2)) {
    return anchors.filter((_, idx) => idx !== removeIndex);
  }

  const next = anchors.map((a) => ({
    ...a,
    pos: { ...a.pos },
    handleIn: { ...a.handleIn },
    handleOut: { ...a.handleOut },
  }));

  const n = next.length;
  const isEndpoint = !closed && (removeIndex === 0 || removeIndex === n - 1);
  if (isEndpoint) {
    next.splice(removeIndex, 1);
    if (next.length > 0) {
      next[0].handleIn = { x: 0, y: 0 };
      next[next.length - 1].handleOut = { x: 0, y: 0 };
    }
    return next;
  }

  const prevIdx = (removeIndex - 1 + n) % n;
  const nextIdx = (removeIndex + 1) % n;
  const removed = next[removeIndex];
  const prev = next[prevIdx];
  const after = next[nextIdx];

  const dLeft = vecDist(prev.pos, removed.pos);
  const dRight = vecDist(removed.pos, after.pos);
  const dTotal = Math.max(1e-4, dLeft + dRight);
  const ratioL = dLeft / dTotal;
  const ratioR = dRight / dTotal;

  // Approximate cubic curve through removed point by scaling outgoing/incoming handles
  if (ratioL > 1e-4 && ratioR > 1e-4) {
    const scaleOut = Math.min(3.5, 1 / Math.max(0.25, ratioL));
    const scaleIn = Math.min(3.5, 1 / Math.max(0.25, ratioR));
    prev.handleOut = vecScale(prev.handleOut, scaleOut);
    after.handleIn = vecScale(after.handleIn, scaleIn);
    if (prev.mode === 'mirrored') prev.mode = 'asymmetric';
    if (after.mode === 'mirrored') after.mode = 'asymmetric';
  }

  next.splice(removeIndex, 1);
  return next;
}
