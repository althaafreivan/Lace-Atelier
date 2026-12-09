import type { BezierAnchor, Vec2 } from '../document/schema';
import {
  clamp,
  evalCubic,
  evalCubicDerivative,
  getSegmentControlPoints,
  getSegmentCount,
  vecDist,
  vecNormalize,
} from './bezierMath';

export interface ArcLengthEntry {
  segmentIndex: number;
  t: number;
  arcLength: number;
}

export interface ArcLengthLUT {
  anchors: BezierAnchor[];
  closed: boolean;
  totalLength: number;
  entries: ArcLengthEntry[];
}

export interface PathSample {
  pos: Vec2;
  tangent: Vec2;
  normal: Vec2;
  t: number;
  segmentIndex: number;
  arcLength: number;
}

/**
 * Builds cumulative Arc-Length Lookup Table (32 steps per cubic segment) per SPEC.md §3.6.
 */
export function buildArcLengthLUT(
  anchors: BezierAnchor[],
  closed: boolean,
  stepsPerSegment = 32,
): ArcLengthLUT {
  const segCount = getSegmentCount(anchors.length, closed);
  if (segCount === 0) {
    return { anchors, closed, totalLength: 0, entries: [] };
  }

  const entries: ArcLengthEntry[] = [{ segmentIndex: 0, t: 0, arcLength: 0 }];
  let cumulative = 0;

  for (let s = 0; s < segCount; s++) {
    const [p0, p1, p2, p3] = getSegmentControlPoints(anchors, s, closed);
    let prevPt = p0;
    for (let step = 1; step <= stepsPerSegment; step++) {
      const t = step / stepsPerSegment;
      const pt = evalCubic(p0, p1, p2, p3, t);
      cumulative += vecDist(prevPt, pt);
      entries.push({
        segmentIndex: s,
        t,
        arcLength: cumulative,
      });
      prevPt = pt;
    }
  }

  return {
    anchors,
    closed,
    totalLength: cumulative,
    entries,
  };
}

/**
 * Samples position, unit tangent T(t), and unit normal N(t) = (-Ty, Tx) at arc-length s
 * via binary search + linear interpolation on the LUT (SPEC.md §3.6).
 */
export function sampleAtArcLength(lut: ArcLengthLUT, s: number): PathSample | null {
  const { entries, totalLength, anchors, closed } = lut;
  if (entries.length === 0) return null;

  const target = clamp(s, 0, totalLength);
  let lo = 0;
  let hi = entries.length - 1;

  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].arcLength <= target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const e0 = entries[lo];
  const e1 = entries[hi];
  let segIndex = e0.segmentIndex;
  let t = e0.t;

  if (e1.arcLength > e0.arcLength) {
    const alpha = (target - e0.arcLength) / (e1.arcLength - e0.arcLength);
    if (e0.segmentIndex === e1.segmentIndex) {
      segIndex = e0.segmentIndex;
      t = e0.t + (e1.t - e0.t) * alpha;
    } else {
      // Transition across segment boundary (e0 is t=1 of prev seg, e1 is t>0 of next seg)
      segIndex = e1.segmentIndex;
      t = e1.t * alpha;
    }
  }

  const [p0, p1, p2, p3] = getSegmentControlPoints(anchors, segIndex, closed);
  const pos = evalCubic(p0, p1, p2, p3, t);
  let deriv = evalCubicDerivative(p0, p1, p2, p3, t);
  if (Math.hypot(deriv.x, deriv.y) < 1e-6) {
    // Fallback secant if derivative vanishes at endpoint cusp
    const eps = 1e-3;
    const pa = evalCubic(p0, p1, p2, p3, clamp(t - eps, 0, 1));
    const pb = evalCubic(p0, p1, p2, p3, clamp(t + eps, 0, 1));
    deriv = { x: pb.x - pa.x, y: pb.y - pa.y };
  }
  const tangent = vecNormalize(deriv);
  const normal: Vec2 = { x: -tangent.y, y: tangent.x };

  return {
    pos,
    tangent,
    normal,
    t,
    segmentIndex: segIndex,
    arcLength: target,
  };
}

export function sampleUniformBySpacing(
  lut: ArcLengthLUT,
  spacing: number,
  includeEndIfOpen = true,
): PathSample[] {
  if (lut.totalLength <= 1e-6 || spacing <= 1e-6) return [];

  const samples: PathSample[] = [];
  if (lut.closed) {
    const count = Math.max(1, Math.round(lut.totalLength / spacing));
    const step = lut.totalLength / count;
    for (let i = 0; i < count; i++) {
      const sample = sampleAtArcLength(lut, i * step);
      if (sample) samples.push(sample);
    }
    return samples;
  }

  const count = Math.floor(lut.totalLength / spacing);
  for (let i = 0; i <= count; i++) {
    const dist = i * spacing;
    if (!includeEndIfOpen && i === count && Math.abs(dist - lut.totalLength) < 1e-3) continue;
    const sample = sampleAtArcLength(lut, dist);
    if (sample) samples.push(sample);
  }
  return samples;
}
