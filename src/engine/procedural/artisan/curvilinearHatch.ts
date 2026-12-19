import { EndType, inflatePathsD, JoinType, type PathD } from 'clipper2-ts';
import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import { clipSegmentExactToPolygon } from '../../geometry/procedural';
import { createDeterministicIdGen } from '../shared/prng';

export type CurvilinearHatchMode = 'fan-longitudinal' | 'chevron-vein' | 'contour-inset';

export interface CurvilinearHatchOptions {
  mode: CurvilinearHatchMode;
  /** Spacing between adjacent hatch curves in px (default 5.0, clamped 2.0..14.0) */
  pitchPx?: number;
  /** Border cordonnet stroke width used to compute default inset (default 3.2) */
  cordonnetWidth?: number;
  /** Explicit inward clip margin; defaults to max(0.6, cordonnetWidth * 0.45) */
  insetPx?: number;
  /** Discard clipped fragments shorter than this length in px (default 1.6) */
  minSegmentLengthPx?: number;
  /** Curve resampling density along the spine (default 18) */
  stepsPerCurve?: number;
  /** Base vein angle in degrees for 'chevron-vein' mode (default 24) */
  chevronBaseAngleDeg?: number;
  /** Forward bend toward leaf tip for 'chevron-vein' mode (default 0.18) */
  chevronCurveBend?: number;
  /** Optional deterministic anchor ID generator */
  idGen?: (prefix?: string) => string;
}

export interface CurvilinearHatchResult {
  subPaths: SubPathData[];
  insetPolygons: Vec2[][];
  clippedPolylines: Vec2[][];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function polygonAbsArea(poly: Vec2[]): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function cleanPolygon(poly: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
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
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-4) {
      out.pop();
    }
  }
  return out;
}

/**
 * Standard ray-casting point-in-polygon test.
 */
export function pointInPolygonStrict(pt: Vec2, poly: Vec2[]): boolean {
  if (poly.length < 3 || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Deflates a closed contour inward via Clipper2 so hatch endpoints stay cleanly inside
 * the cordonnet border without ever bleeding outside the petal silhouette.
 */
export function insetContourPolygon(contour: Vec2[], insetPx: number): Vec2[][] {
  const clean = cleanPolygon(contour);
  if (clean.length < 3 || polygonAbsArea(clean) < 1.0) return [];
  if (insetPx <= 0) return [clean];

  const runDeflate = (delta: number): Vec2[][] => {
    const res = inflatePathsD(
      [clean as PathD],
      -delta,
      JoinType.Round,
      EndType.Polygon,
      2.5,
      3,
      0.35,
    );
    const out: Vec2[][] = [];
    for (const p of res) {
      const cleaned = cleanPolygon(p);
      if (cleaned.length >= 3 && polygonAbsArea(cleaned) > 1.0) {
        out.push(cleaned);
      }
    }
    return out;
  };

  const primary = runDeflate(insetPx);
  if (primary.length > 0) return primary;

  // Retry once with a gentler inset for very narrow petals/leaves
  const fallbackDelta = Math.min(insetPx * 0.45, 0.8);
  if (fallbackDelta > 0.15) {
    return runDeflate(fallbackDelta);
  }
  return [];
}

function polylineLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

function chainSegments(segments: Array<[Vec2, Vec2]>, joinTol = 0.15): Vec2[][] {
  const chains: Vec2[][] = [];
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i];
    let attached = false;
    for (let c = chains.length - 1; c >= 0; c--) {
      const chain = chains[c];
      const tail = chain[chain.length - 1];
      if (Math.hypot(a.x - tail.x, a.y - tail.y) <= joinTol) {
        chain.push(b);
        attached = true;
        break;
      }
    }
    if (!attached) {
      chains.push([a, b]);
    }
  }
  return chains;
}

function nudgeEndpointInside(pt: Vec2, nextPt: Vec2, poly: Vec2[]): Vec2 {
  const dx = nextPt.x - pt.x;
  const dy = nextPt.y - pt.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return pt;
  const step = Math.min(0.2, len * 0.15);
  const candidate = {
    x: pt.x + (dx / len) * step,
    y: pt.y + (dy / len) * step,
  };
  if (pointInPolygonStrict(candidate, poly)) return candidate;
  return pointInPolygonStrict(pt, poly) ? pt : candidate;
}

/**
 * Clips a polyline against one or more closed polygons, chains contiguous pieces,
 * discards fragments shorter than `minLengthPx`, and nudges boundary endpoints
 * strictly inward so zero hatch tips ever sit outside the contour.
 */
export function clipPolylineToPolygons(
  polyline: Vec2[],
  polygons: Vec2[][],
  minLengthPx = 1.6,
): Vec2[][] {
  if (polyline.length < 2 || polygons.length === 0) return [];
  const results: Vec2[][] = [];

  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    const poly = polygons[pIdx];
    if (poly.length < 3) continue;

    const segs: Array<[Vec2, Vec2]> = [];
    for (let i = 0; i < polyline.length - 1; i++) {
      const a = polyline[i];
      const b = polyline[i + 1];
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
        continue;
      }
      const pieces = clipSegmentExactToPolygon(a, b, poly);
      for (let k = 0; k < pieces.length; k++) {
        segs.push(pieces[k]);
      }
    }

    if (segs.length === 0) continue;
    const chains = chainSegments(segs, 0.15);
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      if (ch.length < 2 || polylineLength(ch) < minLengthPx) continue;

      const last = ch.length - 1;
      ch[0] = nudgeEndpointInside(ch[0], ch[1], poly);
      ch[last] = nudgeEndpointInside(ch[last], ch[last - 1], poly);

      if (
        pointInPolygonStrict(ch[0], poly) &&
        pointInPolygonStrict(ch[last], poly) &&
        polylineLength(ch) >= minLengthPx
      ) {
        results.push(ch);
      }
    }
  }
  return results;
}

function measureRayDistance(origin: Vec2, dir: Vec2, polygons: Vec2[][]): number {
  let minT = Infinity;
  const dx = dir.x;
  const dy = dir.y;
  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    const poly = polygons[pIdx];
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const p1 = poly[j];
      const p2 = poly[i];
      const ex = p2.x - p1.x;
      const ey = p2.y - p1.y;
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-9) continue;
      const qpx = p1.x - origin.x;
      const qpy = p1.y - origin.y;
      const t = (qpx * ey - qpy * ex) / denom;
      const u = (qpx * dy - qpy * dx) / denom;
      if (t > 1e-3 && t < minT && u >= -1e-6 && u <= 1 + 1e-6) {
        minT = t;
      }
    }
  }
  return Number.isFinite(minT) ? minT : 0;
}

function derivePrincipalSpine(contour: Vec2[]): Vec2[] {
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < contour.length; i++) {
    cx += contour[i].x;
    cy += contour[i].y;
  }
  cx /= contour.length;
  cy /= contour.length;

  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (let i = 0; i < contour.length; i++) {
    const dx = contour[i].x - cx;
    const dy = contour[i].y - cy;
    cxx += dx * dx;
    cyy += dy * dy;
    cxy += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);

  let minProj = Infinity;
  let maxProj = -Infinity;
  for (let i = 0; i < contour.length; i++) {
    const proj = (contour[i].x - cx) * ux + (contour[i].y - cy) * uy;
    if (proj < minProj) minProj = proj;
    if (proj > maxProj) maxProj = proj;
  }

  return [
    { x: cx + ux * minProj, y: cy + uy * minProj },
    { x: cx + ux * maxProj, y: cy + uy * maxProj },
  ];
}

function resamplePolylineUniform(pts: Vec2[], count: number): {
  points: Vec2[];
  tangents: Vec2[];
  normals: Vec2[];
  totalLength: number;
} {
  const clean: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (!Number.isFinite(pts[i].x) || !Number.isFinite(pts[i].y)) continue;
    if (clean.length === 0 || Math.hypot(pts[i].x - clean[clean.length - 1].x, pts[i].y - clean[clean.length - 1].y) > 1e-4) {
      clean.push({ x: pts[i].x, y: pts[i].y });
    }
  }
  if (clean.length < 2) {
    return { points: [], tangents: [], normals: [], totalLength: 0 };
  }

  const arc: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < clean.length; i++) {
    totalLength += Math.hypot(clean[i].x - clean[i - 1].x, clean[i].y - clean[i - 1].y);
    arc.push(totalLength);
  }
  if (totalLength < 1e-4) {
    return { points: [], tangents: [], normals: [], totalLength: 0 };
  }

  const points: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / (count - 1)) * totalLength;
    while (seg < clean.length - 2 && arc[seg + 1] < target) seg++;
    const span = arc[seg + 1] - arc[seg];
    const t = span > 1e-6 ? clamp((target - arc[seg]) / span, 0, 1) : 0;
    points.push({
      x: clean[seg].x + (clean[seg + 1].x - clean[seg].x) * t,
      y: clean[seg].y + (clean[seg + 1].y - clean[seg].y) * t,
    });
  }

  const tangents: Vec2[] = [];
  const normals: Vec2[] = [];
  for (let k = 0; k < count; k++) {
    const prev = points[Math.max(0, k - 1)];
    const next = points[Math.min(count - 1, k + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    tangents.push({ x: tx, y: ty });
    normals.push({ x: -ty, y: tx });
  }

  return { points, tangents, normals, totalLength };
}

function polylineToSmoothSubPath(
  pts: Vec2[],
  closed: boolean,
  idGen: (prefix?: string) => string,
): SubPathData {
  const n = pts.length;
  const anchors: BezierAnchor[] = [];
  const tension = 0.15;

  for (let i = 0; i < n; i++) {
    const prev = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const curr = pts[i];
    const next = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    const dPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const dNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const vLen = Math.hypot(vx, vy) || 1;
    const ux = vx / vLen;
    const uy = vy / vLen;

    const isOpenEnd = !closed && (i === 0 || i === n - 1);
    if (isOpenEnd) {
      anchors.push({
        id: idGen('ch'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      });
    } else {
      const hIn = Math.min(dPrev * 0.25, vLen * tension);
      const hOut = Math.min(dNext * 0.25, vLen * tension);
      anchors.push({
        id: idGen('ch'),
        pos: { x: curr.x, y: curr.y },
        handleIn: { x: -ux * hIn, y: -uy * hIn },
        handleOut: { x: ux * hOut, y: uy * hOut },
        mode: 'asymmetric',
      });
    }
  }

  return { closed, anchors };
}

/**
 * Generates flow-aligned embroidery hatching strictly clipped inside an inset contour.
 * Supports:
 * - `fan-longitudinal`: curved longitudinal stitches fanning between left contour, spine, and right contour.
 * - `chevron-vein`: paired curving botanical veins branching from the midrib.
 * - `contour-inset`: concentric inset rings echoing the outer petal silhouette.
 */
export function generateCurvilinearHatch(
  contour: Vec2[],
  spine: Vec2[],
  options: CurvilinearHatchOptions,
): CurvilinearHatchResult {
  const cleanContour = cleanPolygon(contour);
  if (cleanContour.length < 3) {
    return { subPaths: [], insetPolygons: [], clippedPolylines: [] };
  }

  const pitchPx = clamp(options.pitchPx ?? 5.0, 2.0, 14.0);
  const cordonnetWidth = Math.max(0, options.cordonnetWidth ?? 3.2);
  const insetPx =
    typeof options.insetPx === 'number' && Number.isFinite(options.insetPx)
      ? Math.max(0.25, options.insetPx)
      : Math.max(0.6, cordonnetWidth * 0.45);
  const minSegLen = Math.max(0.5, options.minSegmentLengthPx ?? 1.6);
  const idGen = options.idGen ?? createDeterministicIdGen(1337, 'ch');

  const insetPolygons = insetContourPolygon(cleanContour, insetPx);
  if (insetPolygons.length === 0) {
    return { subPaths: [], insetPolygons: [], clippedPolylines: [] };
  }

  const subPaths: SubPathData[] = [];
  const clippedPolylines: Vec2[][] = [];

  if (options.mode === 'contour-inset') {
    for (let ring = 0; ring < 24; ring++) {
      const rings = insetContourPolygon(cleanContour, insetPx + ring * pitchPx);
      if (rings.length === 0) break;
      let anyLarge = false;
      for (let r = 0; r < rings.length; r++) {
        const poly = rings[r];
        if (polygonAbsArea(poly) < pitchPx * pitchPx * 0.4) continue;
        anyLarge = true;
        clippedPolylines.push(poly);
        subPaths.push(polylineToSmoothSubPath(poly, true, idGen));
      }
      if (!anyLarge) break;
    }
    return { subPaths, insetPolygons, clippedPolylines };
  }

  const rawSpine = spine.length >= 2 ? spine : derivePrincipalSpine(cleanContour);
  const steps = Math.max(10, options.stepsPerCurve ?? 18);
  const { points, tangents, normals, totalLength } = resamplePolylineUniform(rawSpine, steps);
  if (points.length < 2 || totalLength < 1e-4) {
    return { subPaths: [], insetPolygons, clippedPolylines: [] };
  }

  // Measure left/right distance from each spine station to the inset contour boundary
  const dLeft = new Array<number>(steps).fill(0);
  const dRight = new Array<number>(steps).fill(0);
  for (let i = 0; i < steps; i++) {
    const p = points[i];
    const nrm = normals[i];
    dLeft[i] = measureRayDistance(p, nrm, insetPolygons);
    dRight[i] = measureRayDistance(p, { x: -nrm.x, y: -nrm.y }, insetPolygons);
  }

  // Lightly smooth widths while keeping endpoints tight
  for (let i = 1; i < steps - 1; i++) {
    dLeft[i] = 0.25 * dLeft[i - 1] + 0.5 * dLeft[i] + 0.25 * dLeft[i + 1];
    dRight[i] = 0.25 * dRight[i - 1] + 0.5 * dRight[i] + 0.25 * dRight[i + 1];
  }

  let maxHalf = 0;
  for (let i = 0; i < steps; i++) {
    if (dLeft[i] > maxHalf) maxHalf = dLeft[i];
    if (dRight[i] > maxHalf) maxHalf = dRight[i];
  }
  maxHalf = Math.max(1, maxHalf);

  const emitClipped = (candidate: Vec2[]) => {
    const pieces = clipPolylineToPolygons(candidate, insetPolygons, minSegLen);
    for (let p = 0; p < pieces.length; p++) {
      clippedPolylines.push(pieces[p]);
      subPaths.push(polylineToSmoothSubPath(pieces[p], false, idGen));
    }
  };

  if (options.mode === 'fan-longitudinal') {
    const halfStrands = Math.max(1, Math.round(maxHalf / pitchPx));
    for (let k = -halfStrands; k <= halfStrands; k++) {
      const v = k / (halfStrands + 0.55);
      const tStart = 0.04 + 0.05 * Math.abs(v);
      const tEnd = 0.96 - 0.04 * Math.abs(v);
      const curve: Vec2[] = [];
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        if (t < tStart || t > tEnd) continue;
        const offset = v >= 0 ? v * dLeft[i] : v * dRight[i];
        curve.push({
          x: points[i].x + normals[i].x * offset,
          y: points[i].y + normals[i].y * offset,
        });
      }
      if (curve.length >= 2) {
        emitClipped(curve);
      }
    }
    return { subPaths, insetPolygons, clippedPolylines };
  }

  // 'chevron-vein': central midrib + paired curving lateral veins radiating toward tip
  emitClipped(points);

  const baseAngleDeg = options.chevronBaseAngleDeg ?? 24;
  const bend = options.chevronCurveBend ?? 0.18;
  const spacing = Math.max(pitchPx * 1.15, 3.0);
  const veinCount = Math.max(2, Math.floor((totalLength * 0.84) / spacing));

  for (let vIdx = 0; vIdx < veinCount; vIdx++) {
    const t = veinCount === 1 ? 0.5 : 0.08 + (vIdx / (veinCount - 1)) * 0.84;
    const fIdx = t * (steps - 1);
    const i0 = Math.min(steps - 2, Math.floor(fIdx));
    const frac = fIdx - i0;

    const origin: Vec2 = {
      x: points[i0].x + (points[i0 + 1].x - points[i0].x) * frac,
      y: points[i0].y + (points[i0 + 1].y - points[i0].y) * frac,
    };
    let tx = tangents[i0].x + (tangents[i0 + 1].x - tangents[i0].x) * frac;
    let ty = tangents[i0].y + (tangents[i0 + 1].y - tangents[i0].y) * frac;
    const tLen = Math.hypot(tx, ty) || 1;
    tx /= tLen;
    ty /= tLen;
    const nx = -ty;
    const ny = tx;

    const theta = ((baseAngleDeg + 14 * (1 - t)) * Math.PI) / 180;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    for (const side of [-1, 1] as const) {
      const span = (side > 0 ? dLeft[i0] : dRight[i0]) * 1.3;
      const reach = Math.max(span, maxHalf * 0.9);
      const dx = cosT * tx + sinT * side * nx;
      const dy = cosT * ty + sinT * side * ny;
      const veinPts: Vec2[] = [];
      const veinSteps = 8;
      for (let s = 0; s < veinSteps; s++) {
        const u = s / (veinSteps - 1);
        const dist = 0.4 + u * reach;
        const forwardBend = bend * reach * u * u;
        veinPts.push({
          x: origin.x + dx * dist + tx * forwardBend,
          y: origin.y + dy * dist + ty * forwardBend,
        });
      }
      emitClipped(veinPts);
    }
  }

  return { subPaths, insetPolygons, clippedPolylines };
}
