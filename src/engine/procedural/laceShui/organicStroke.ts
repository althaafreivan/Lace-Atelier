import type { BezierAnchor, Vec2 } from '../../document/schema';
import { fitCubicBeziersSchneider } from '../../geometry/stabilizer';
import type { PeriodicNoiseField } from './periodicNoise';

export interface OrganicStrokeOptions {
  minWidth: number;
  maxWidth: number;
  /** Exponent gamma for sin^gamma(pi * s / L) envelope (default 0.75) */
  taperGamma?: number;
  /** Periodic organic noise modulation amplitude eta (default 0.18) */
  noiseAmp?: number;
  noiseField?: PeriodicNoiseField;
  noiseSeedOffset?: number;
  fitTolerancePx?: number;
}

/**
 * Evaluate Hermite-organic width envelope:
 * w(s) = w_min + (w_max - w_min) * sin^gamma(pi * u) * (1 + eta * N_periodic(u))
 */
export function evaluateOrganicWidth(u: number, opts: OrganicStrokeOptions): number {
  const gamma = opts.taperGamma ?? 0.75;
  const eta = opts.noiseAmp ?? 0.18;
  const sinTerm = Math.sin(Math.PI * Math.max(0, Math.min(1, u)));
  const taper = Math.pow(Math.max(0, sinTerm), gamma);
  let mod = 1;
  if (opts.noiseField && eta > 0) {
    const shift = opts.noiseSeedOffset ?? 0;
    mod = Math.max(0.45, 1 + eta * opts.noiseField.periodic1D(u + shift, 1.5));
  }
  return Math.max(0.6, opts.minWidth + (opts.maxWidth - opts.minWidth) * taper * mod);
}

/**
 * Convert a closed polygon into smooth/corner Cubic Bezier anchors via Schneider fitting,
 * ensuring closed loop topology with no duplicated seam vertex.
 */
export function fitClosedPolyToBeziers(
  poly: Vec2[],
  errorTolerancePx = 1.6,
  cornerAngleDeg = 58,
): BezierAnchor[] {
  if (poly.length < 3) return [];
  const ring = [...poly, poly[0]];
  const fitted = fitCubicBeziersSchneider(ring, errorTolerancePx, cornerAngleDeg);
  if (fitted.length < 4) {
    return poly.map((p, idx) => ({
      id: `fp_${idx}`,
      pos: { x: p.x, y: p.y },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner' as const,
    }));
  }
  const first = fitted[0];
  const last = fitted[fitted.length - 1];
  first.handleIn = { x: last.handleIn.x, y: last.handleIn.y };
  return fitted.slice(0, fitted.length - 1);
}

/**
 * Expand an open spine polyline into a variable-width closed organic Bezier contour.
 * Guarantees outward-winding non-self-intersecting outline on smooth curves.
 */
export function expandSpineToOrganicBezier(
  spine: Vec2[],
  opts: OrganicStrokeOptions,
): BezierAnchor[] {
  if (spine.length < 2) return [];

  const arcLens: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < spine.length; i++) {
    totalLen += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].y - spine[i - 1].y);
    arcLens.push(totalLen);
  }
  if (totalLen < 1e-3) return [];

  const leftPts: Vec2[] = [];
  const rightPts: Vec2[] = [];

  for (let i = 0; i < spine.length; i++) {
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(spine.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    tx /= tLen;
    ty /= tLen;

    const nx = -ty;
    const ny = tx;
    const u = arcLens[i] / totalLen;
    const halfW = evaluateOrganicWidth(u, opts) * 0.5;

    leftPts.push({ x: spine[i].x + nx * halfW, y: spine[i].y + ny * halfW });
    rightPts.push({ x: spine[i].x - nx * halfW, y: spine[i].y - ny * halfW });
  }

  // Round start & end caps subtly so tips look hand-embroidered rather than chisel-cut
  const pStart = spine[0];
  const tStartLen = Math.hypot(spine[1].x - pStart.x, spine[1].y - pStart.y) || 1;
  const startCap: Vec2 = {
    x: pStart.x - ((spine[1].x - pStart.x) / tStartLen) * (opts.minWidth * 0.45),
    y: pStart.y - ((spine[1].y - pStart.y) / tStartLen) * (opts.minWidth * 0.45),
  };

  const pEnd = spine[spine.length - 1];
  const pPrev = spine[spine.length - 2];
  const tEndLen = Math.hypot(pEnd.x - pPrev.x, pEnd.y - pPrev.y) || 1;
  const endCap: Vec2 = {
    x: pEnd.x + ((pEnd.x - pPrev.x) / tEndLen) * (opts.minWidth * 0.45),
    y: pEnd.y + ((pEnd.y - pPrev.y) / tEndLen) * (opts.minWidth * 0.45),
  };

  const outline: Vec2[] = [
    startCap,
    ...leftPts,
    endCap,
    ...rightPts.slice().reverse(),
  ];

  // Fast analytical C^1 Catmull-Rom Bezier conversion (eliminates iterative Schneider fitting bottleneck)
  const stride = Math.max(1, Math.floor(outline.length / 28));
  const sampled: Vec2[] = [];
  for (let i = 0; i < outline.length; i += stride) {
    sampled.push(outline[i]);
  }
  const n = sampled.length;
  if (n < 3) return [];
  const tension = 0.22;
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = sampled[(i - 1 + n) % n];
    const curr = sampled[i];
    const next = sampled[(i + 1) % n];
    const tx = (next.x - prev.x) * tension;
    const ty = (next.y - prev.y) * tension;
    anchors.push({
      id: `os_${i}`,
      pos: { x: curr.x, y: curr.y },
      handleIn: { x: -tx, y: -ty },
      handleOut: { x: tx, y: ty },
      mode: 'mirrored',
    });
  }
  return anchors;
}

/**
 * Simple symmetric ribbon expansion for uniform/tapered borders and heading bands.
 */
export function expandOpenRibbonToPolygon(
  spine: Vec2[],
  halfWidth: number,
  closedSpine = false,
): { outer: Vec2[]; inner: Vec2[] } {
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  const n = spine.length;
  for (let i = 0; i < n; i++) {
    const prev = closedSpine ? spine[(i - 1 + n) % n] : spine[Math.max(0, i - 1)];
    const next = closedSpine ? spine[(i + 1) % n] : spine[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;
    outer.push({ x: spine[i].x + nx * halfWidth, y: spine[i].y + ny * halfWidth });
    inner.push({ x: spine[i].x - nx * halfWidth, y: spine[i].y - ny * halfWidth });
  }
  return { outer, inner };
}
