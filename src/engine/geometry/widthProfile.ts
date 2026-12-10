import {
  createNodeId,
  type TaperPresetId,
  type Vec2,
  type WidthProfilePoint,
} from '../document/schema';
import { clamp, type SubPathData } from './bezierMath';
import { buildArcLengthLUT, sampleAtArcLength } from './pathSampler';
import { fitCubicBeziersSchneider } from './stabilizer';

/**
 * Generates preset variable-width profiles parameterized over arc length t in [0, 1].
 */
export function getPresetWidthProfile(
  preset: TaperPresetId,
  baseWidth: number,
): WidthProfilePoint[] {
  const w = Math.max(1, baseWidth);
  switch (preset) {
    case 'uniform':
      return [
        { t: 0, width: w },
        { t: 1, width: w },
      ];
    case 'leaf':
      return [
        { t: 0, width: Math.max(0.6, w * 0.12) },
        { t: 0.25, width: w * 0.95 },
        { t: 0.5, width: w * 1.45 },
        { t: 0.75, width: w * 0.95 },
        { t: 1, width: Math.max(0.6, w * 0.12) },
      ];
    case 'teardrop':
      return [
        { t: 0, width: Math.max(0.6, w * 0.12) },
        { t: 0.5, width: w * 0.85 },
        { t: 0.85, width: w * 1.5 },
        { t: 1, width: w * 1.2 },
      ];
    case 'ribbon':
      return [
        { t: 0, width: w * 1.3 },
        { t: 0.35, width: w * 0.65 },
        { t: 0.65, width: w * 0.65 },
        { t: 1, width: w * 1.3 },
      ];
    case 'custom':
      return [
        { t: 0, width: w },
        { t: 0.5, width: w },
        { t: 1, width: w },
      ];
  }
}

/**
 * Evaluates variable stroke width at normalized arc length t in [0, 1] using
 * sorted profile stops + smoothstep cubic Hermite interpolation.
 */
export function evaluateWidthAtT(
  profile: WidthProfilePoint[],
  t: number,
  fallbackWidth: number,
): number {
  if (profile.length === 0) return Math.max(0.5, fallbackWidth);
  if (profile.length === 1) return Math.max(0.5, profile[0].width);

  const sorted = [...profile].sort((a, b) => a.t - b.t);
  const tc = clamp(t, 0, 1);

  if (tc <= sorted[0].t) return Math.max(0.5, sorted[0].width);
  if (tc >= sorted[sorted.length - 1].t) {
    return Math.max(0.5, sorted[sorted.length - 1].width);
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (tc >= a.t && tc <= b.t) {
      const span = Math.max(1e-6, b.t - a.t);
      const u = clamp((tc - a.t) / span, 0, 1);
      const smooth = u * u * (3 - 2 * u);
      return Math.max(0.5, a.width + (b.width - a.width) * smooth);
    }
  }
  return Math.max(0.5, fallbackWidth);
}

/**
 * Inserts or updates a width stop on a normalized profile (merging within eps = 0.03).
 */
export function upsertWidthProfilePoint(
  profile: WidthProfilePoint[],
  t: number,
  width: number,
  eps = 0.03,
): WidthProfilePoint[] {
  const tc = clamp(t, 0, 1);
  const nextWidth = Math.max(0.5, width);
  const filtered = profile.filter((p) => Math.abs(p.t - tc) > eps);
  filtered.push({ t: tc, width: nextWidth });
  filtered.sort((a, b) => a.t - b.t);
  return filtered;
}

/**
 * Expands a Bezier SubPath spine into a closed outline SubPathData whose width varies
 * smoothly along arc-length according to `profile`, ready for 2D/WebGL2/SVG output.
 */
export function expandVariableWidthSubPath(
  sp: SubPathData,
  profile: WidthProfilePoint[],
  baseWidth: number,
): SubPathData | null {
  if (sp.anchors.length < 2) return null;
  const lut = buildArcLengthLUT(sp.anchors, sp.closed, 32);
  if (lut.totalLength < 1e-3) return null;

  const sampleCount = Math.max(20, Math.min(120, Math.ceil(lut.totalLength / 6)));
  const leftPts: Vec2[] = [];
  const rightPts: Vec2[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const tNorm = i / sampleCount;
    const dist = tNorm * lut.totalLength;
    const s = sampleAtArcLength(lut, dist);
    if (!s) continue;
    const halfW = evaluateWidthAtT(profile, tNorm, baseWidth) * 0.5;
    leftPts.push({
      x: s.pos.x + s.normal.x * halfW,
      y: s.pos.y + s.normal.y * halfW,
    });
    rightPts.push({
      x: s.pos.x - s.normal.x * halfW,
      y: s.pos.y - s.normal.y * halfW,
    });
  }

  const endSample = sampleAtArcLength(lut, lut.totalLength);
  const startSample = sampleAtArcLength(lut, 0);
  const endHalfW = evaluateWidthAtT(profile, 1, baseWidth) * 0.5;
  const startHalfW = evaluateWidthAtT(profile, 0, baseWidth) * 0.5;

  const ringPts: Vec2[] = [...leftPts];
  if (endSample && endHalfW > 0.75) {
    ringPts.push({
      x: endSample.pos.x + endSample.tangent.x * endHalfW * 0.65,
      y: endSample.pos.y + endSample.tangent.y * endHalfW * 0.65,
    });
  }
  for (let i = rightPts.length - 1; i >= 0; i--) {
    ringPts.push(rightPts[i]);
  }
  if (startSample && startHalfW > 0.75) {
    ringPts.push({
      x: startSample.pos.x - startSample.tangent.x * startHalfW * 0.65,
      y: startSample.pos.y - startSample.tangent.y * startHalfW * 0.65,
    });
  }

  const fitted = fitCubicBeziersSchneider(ringPts, 1.4, 55);
  if (fitted.length < 3) {
    return {
      closed: true,
      anchors: ringPts.map((p) => ({
        id: createNodeId('anc'),
        pos: p,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      })),
    };
  }

  // Ensure closed stitch between last anchor and first
  return { closed: true, anchors: fitted };
}
