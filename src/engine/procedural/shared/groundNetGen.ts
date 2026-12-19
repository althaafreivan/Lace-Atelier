import { createNodeId, type BezierAnchor, type Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import { clipSegmentExactToPolygon } from '../../geometry/procedural';
import { mulberry32 } from './prng';

export type CanonicalGroundNetPattern =
  | 'hex-honeycomb'
  | 'diamond-bobbinet'
  | 'point-de-paris'
  | 'spiderweb-guipure';

export interface GroundNetExclusionPoly {
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  poly: Vec2[];
}

export interface GroundNetOptions {
  pattern: CanonicalGroundNetPattern;
  tileWidth: number;
  tileHeight: number;
  cellScale: number;
  periodicY?: boolean;
  /** When true, snaps hex column count to a multiple of 4 so half-drop +0.5W X shifts remain seamless. */
  halfDropPeriodic?: boolean;
  yTopAt?: (x: number) => number;
  yBotAt?: (x: number) => number;
  clipPolygons?: Vec2[][];
  excludePolygons?: GroundNetExclusionPoly[];
  bobbinetDots?: boolean;
  seed?: number;
  minSegmentLengthPx?: number;
  idGen?: (prefix?: string) => string;
}

export interface GroundNetRecommendedStyle {
  strokeWidth: number;
  elevation: number;
  threadRoundness: number;
  fillOpacity: number;
  strokeOpacity: number;
}

export interface GroundNetResult {
  lines: SubPathData[];
  dots: SubPathData[];
  recommendedStyle: GroundNetRecommendedStyle;
}

export function mapLegacyGroundNetPattern(pattern: string): CanonicalGroundNetPattern {
  switch (pattern) {
    case 'diamond-bobbinet':
      return 'diamond-bobbinet';
    case 'point-de-paris':
      return 'point-de-paris';
    case 'spiderweb':
    case 'spiderweb-guipure':
      return 'spiderweb-guipure';
    case 'hex-tulle':
    case 'hex-honeycomb':
    default:
      return 'hex-honeycomb';
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeAnchor(
  idGen: (prefix?: string) => string,
  x: number,
  y: number,
  hxIn = 0,
  hyIn = 0,
  hxOut = 0,
  hyOut = 0,
  mode: BezierAnchor['mode'] = 'corner',
): BezierAnchor {
  return {
    id: idGen('gn'),
    pos: { x, y },
    handleIn: { x: hxIn, y: hyIn },
    handleOut: { x: hxOut, y: hyOut },
    mode,
  };
}

function makeLineSubPath(
  idGen: (prefix?: string) => string,
  a: Vec2,
  b: Vec2,
): SubPathData {
  return {
    closed: false,
    anchors: [makeAnchor(idGen, a.x, a.y), makeAnchor(idGen, b.x, b.y)],
  };
}

function makeCircleSubPath(
  idGen: (prefix?: string) => string,
  cx: number,
  cy: number,
  r: number,
): SubPathData {
  const k = 0.5522847498 * r;
  return {
    closed: true,
    anchors: [
      makeAnchor(idGen, cx, cy - r, -k, 0, k, 0, 'mirrored'),
      makeAnchor(idGen, cx + r, cy, 0, -k, 0, k, 'mirrored'),
      makeAnchor(idGen, cx, cy + r, k, 0, -k, 0, 'mirrored'),
      makeAnchor(idGen, cx - r, cy, 0, k, 0, -k, 'mirrored'),
    ],
  };
}

function quantCoord(v: number, step = 0.05): number {
  return Math.round(v / step);
}

function makeUndirectedEdgeKey(a: Vec2, b: Vec2, step = 0.05): string {
  const ax = quantCoord(a.x, step);
  const ay = quantCoord(a.y, step);
  const bx = quantCoord(b.x, step);
  const by = quantCoord(b.y, step);
  if (ax < bx || (ax === bx && ay <= by)) {
    return `${ax},${ay}|${bx},${by}`;
  }
  return `${bx},${by}|${ax},${ay}`;
}

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const hit =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/** Exact Liang-Barsky clip to axis-aligned rectangle [0, W] x [0, H]. */
function clipSegmentToRect(
  a: Vec2,
  b: Vec2,
  maxX: number,
  maxY: number,
): [Vec2, Vec2] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    !clip(-dx, a.x) ||
    !clip(dx, maxX - a.x) ||
    !clip(-dy, a.y) ||
    !clip(dy, maxY - a.y)
  ) {
    return null;
  }
  if (t1 <= t0) return null;
  return [
    { x: a.x + dx * t0, y: a.y + dy * t0 },
    { x: a.x + dx * t1, y: a.y + dy * t1 },
  ];
}

/** Clips segment to yTopAt(x) <= y <= yBotAt(x) using fast-path + bisection. */
function clipSegmentToEnvelope(
  a: Vec2,
  b: Vec2,
  yTopAt?: (x: number) => number,
  yBotAt?: (x: number) => number,
): Array<[Vec2, Vec2]> {
  if (!yTopAt && !yBotAt) return [[a, b]];

  const inside = (x: number, y: number): boolean => {
    if (yTopAt && y < yTopAt(x)) return false;
    if (yBotAt && y > yBotAt(x)) return false;
    return true;
  };

  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;
  const aIn = inside(a.x, a.y);
  const bIn = inside(b.x, b.y);
  const mIn = inside(mx, my);

  if (aIn && bIn && mIn) return [[a, b]];
  if (!aIn && !bIn && !mIn) {
    // Check two extra probes in case envelope dips in/out briefly
    if (!inside(a.x * 0.75 + b.x * 0.25, a.y * 0.75 + b.y * 0.25) &&
        !inside(a.x * 0.25 + b.x * 0.75, a.y * 0.25 + b.y * 0.75)) {
      return [];
    }
  }

  const samples = 8;
  const out: Array<[Vec2, Vec2]> = [];
  const bisect = (tIn: number, tOut: number): number => {
    let lo = tIn;
    let hi = tOut;
    for (let k = 0; k < 8; k++) {
      const mid = (lo + hi) * 0.5;
      const x = a.x + (b.x - a.x) * mid;
      const y = a.y + (b.y - a.y) * mid;
      if (inside(x, y)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return lo;
  };

  let prevT = 0;
  let prevIn = aIn;
  let segStartT: number | null = aIn ? 0 : null;

  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const curIn = inside(x, y);

    if (!prevIn && curIn) {
      segStartT = bisect(t, prevT);
    } else if (prevIn && !curIn && segStartT !== null) {
      const endT = bisect(prevT, t);
      out.push([
        { x: a.x + (b.x - a.x) * segStartT, y: a.y + (b.y - a.y) * segStartT },
        { x: a.x + (b.x - a.x) * endT, y: a.y + (b.y - a.y) * endT },
      ]);
      segStartT = null;
    }

    prevT = t;
    prevIn = curIn;
  }

  if (segStartT !== null) {
    out.push([
      { x: a.x + (b.x - a.x) * segStartT, y: a.y + (b.y - a.y) * segStartT },
      b,
    ]);
  }
  return out;
}

/** Exact segment-minus-polygon subtraction (removes parts inside exclusion poly). */
function subtractSegmentByPolygon(
  a: Vec2,
  b: Vec2,
  poly: Vec2[],
): Array<[Vec2, Vec2]> {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ts: number[] = [0, 1];

  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p1 = poly[j];
    const p2 = poly[i];
    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;

    const qpx = p1.x - a.x;
    const qpy = p1.y - a.y;
    const t = (qpx * ey - qpy * ex) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t > 1e-5 && t < 1 - 1e-5 && u >= -1e-5 && u <= 1 + 1e-5) {
      ts.push(t);
    }
  }

  ts.sort((x, y) => x - y);
  const out: Array<[Vec2, Vec2]> = [];
  for (let k = 0; k < ts.length - 1; k++) {
    const t0 = ts[k];
    const t1 = ts[k + 1];
    if (t1 - t0 < 1e-4) continue;
    const tMid = (t0 + t1) * 0.5;
    const mid = { x: a.x + dx * tMid, y: a.y + dy * tMid };
    if (!pointInPolygon(mid, poly)) {
      out.push([
        { x: a.x + dx * t0, y: a.y + dy * t0 },
        { x: a.x + dx * t1, y: a.y + dy * t1 },
      ]);
    }
  }
  return out;
}

/** Sutherland-Hodgman half-plane clip for Voronoi cell construction. */
function clipPolygonHalfPlane(
  poly: Vec2[],
  mx: number,
  my: number,
  nx: number,
  ny: number,
): Vec2[] {
  const n = poly.length;
  if (n === 0) return [];
  const out: Vec2[] = [];

  const dot = (p: Vec2) => (p.x - mx) * nx + (p.y - my) * ny;

  for (let i = 0; i < n; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const dc = dot(curr);
    const dn = dot(next);
    const cIn = dc >= -1e-9;
    const nIn = dn >= -1e-9;

    if (cIn) out.push(curr);
    if (cIn !== nIn) {
      const denom = dc - dn;
      if (Math.abs(denom) > 1e-12) {
        const t = dc / denom;
        out.push({
          x: curr.x + (next.x - curr.x) * t,
          y: curr.y + (next.y - curr.y) * t,
        });
      }
    }
  }
  return out;
}

/**
 * Canonical closed-topology ground net generator shared by LaceShui, Botanical Image-to-Lace,
 * and V7 trim1d/pattern2d engines. Guarantees interior vertex degree >= 2 and exact periodicity.
 */
export function generateGroundNet(opts: GroundNetOptions): GroundNetResult {
  const {
    pattern,
    tileWidth,
    tileHeight,
    periodicY = false,
    halfDropPeriodic = false,
    yTopAt,
    yBotAt,
    clipPolygons,
    excludePolygons,
    bobbinetDots = false,
    seed = 1894,
    minSegmentLengthPx = 1.5,
  } = opts;
  const idGen = opts.idGen ?? ((p = 'gn') => createNodeId(p));
  const minLenSq = minSegmentLengthPx * minSegmentLengthPx;
  const s = clamp(opts.cellScale, 12, 64);

  const rawEdges: Array<[Vec2, Vec2]> = [];
  const rawDots: Vec2[] = [];
  const seenEdges = new Set<string>();

  const pushRawEdge = (a: Vec2, b: Vec2) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx * dx + dy * dy < 0.01) return;
    const key = makeUndirectedEdgeKey(a, b, 0.05);
    if (seenEdges.has(key)) return;
    seenEdges.add(key);
    rawEdges.push([a, b]);
  };

  if (pattern === 'diamond-bobbinet') {
    const cols = Math.max(6, Math.round(tileWidth / s));
    const dx = tileWidth / cols;
    const dyTarget = dx * 0.85;
    const rows = periodicY
      ? Math.max(6, Math.round(tileHeight / dyTarget))
      : Math.ceil(tileHeight / dyTarget) + 1;
    const dy = periodicY ? tileHeight / rows : dyTarget;

    for (let r = 0; r < rows; r++) {
      const y0 = r * dy;
      const y1 = (r + 1) * dy;
      const ym = (y0 + y1) * 0.5;
      for (let c = 0; c < cols; c++) {
        const x0 = c * dx;
        const x1 = (c + 1) * dx;
        const xm = x0 + dx * 0.5;
        pushRawEdge({ x: xm, y: y0 }, { x: x1, y: ym });
        pushRawEdge({ x: x1, y: ym }, { x: xm, y: y1 });
        pushRawEdge({ x: xm, y: y1 }, { x: x0, y: ym });
        pushRawEdge({ x: x0, y: ym }, { x: xm, y: y0 });
        if (bobbinetDots) {
          rawDots.push({ x: xm, y: y0 });
          rawDots.push({ x: x0, y: ym });
        }
      }
    }
  } else if (pattern === 'spiderweb-guipure') {
    const rng = mulberry32(seed);
    const cols = Math.max(6, Math.round(tileWidth / (s * 1.25)));
    const rows = Math.max(4, Math.round(tileHeight / (s * 1.25)));
    const cellW = tileWidth / cols;
    const cellH = tileHeight / rows;

    const sites: Vec2[][] = [];
    for (let r = 0; r < rows; r++) {
      const rowSites: Vec2[] = [];
      for (let c = 0; c < cols; c++) {
        rowSites.push({
          x: (c + 0.5 + (rng() - 0.5) * 0.58) * cellW,
          y: (r + 0.5 + (rng() - 0.5) * 0.58) * cellH,
        });
      }
      sites.push(rowSites);
    }

    const halfBox = Math.max(cellW, cellH) * 1.65;
    const voronoiEdges: Array<[Vec2, Vec2]> = [];
    const seenVoronoi = new Set<string>();

    for (let r = -1; r <= rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const sr = ((r % rows) + rows) % rows;
        const sc = ((c % cols) + cols) % cols;
        const wrapX = Math.floor(c / cols) * tileWidth;
        const wrapY = Math.floor(r / rows) * tileHeight;
        const S: Vec2 = {
          x: sites[sr][sc].x + wrapX,
          y: sites[sr][sc].y + wrapY,
        };

        let cell: Vec2[] = [
          { x: S.x - halfBox, y: S.y - halfBox },
          { x: S.x + halfBox, y: S.y - halfBox },
          { x: S.x + halfBox, y: S.y + halfBox },
          { x: S.x - halfBox, y: S.y + halfBox },
        ];

        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nrRaw = r + dr;
            const ncRaw = c + dc;
            const nr = ((nrRaw % rows) + rows) % rows;
            const nc = ((ncRaw % cols) + cols) % cols;
            const nWrapX = Math.floor(ncRaw / cols) * tileWidth;
            const nWrapY = Math.floor(nrRaw / rows) * tileHeight;
            const N: Vec2 = {
              x: sites[nr][nc].x + nWrapX,
              y: sites[nr][nc].y + nWrapY,
            };
            const mx = (S.x + N.x) * 0.5;
            const my = (S.y + N.y) * 0.5;
            const nx = S.x - N.x;
            const ny = S.y - N.y;
            cell = clipPolygonHalfPlane(cell, mx, my, nx, ny);
            if (cell.length < 3) break;
          }
          if (cell.length < 3) break;
        }

        if (cell.length < 3) continue;
        // Quantize to 0.02 px so adjacent Voronoi cells share identical vertex keys
        const qCell = cell.map((p) => ({
          x: Math.round(p.x * 50) / 50,
          y: Math.round(p.y * 50) / 50,
        }));
        for (let i = 0; i < qCell.length; i++) {
          const a = qCell[i];
          const b = qCell[(i + 1) % qCell.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 0.02) continue;
          const k = makeUndirectedEdgeKey(a, b, 0.02);
          if (seenVoronoi.has(k)) continue;
          seenVoronoi.add(k);
          voronoiEdges.push([a, b]);
        }
        if (bobbinetDots) {
          rawDots.push(S);
        }
      }
    }

    // Short-edge contraction via Union-Find so no Voronoi edge is shorter than contractThreshold
    const contractLen = Math.max(2.0, minSegmentLengthPx * 1.25);
    const vKeyToId = new Map<string, number>();
    const vCoords: Vec2[] = [];
    const getVid = (p: Vec2): number => {
      const k = `${quantCoord(p.x, 0.02)},${quantCoord(p.y, 0.02)}`;
      const existing = vKeyToId.get(k);
      if (existing !== undefined) return existing;
      const id = vCoords.length;
      vKeyToId.set(k, id);
      vCoords.push(p);
      return id;
    };
    const edgeIds: Array<[number, number]> = voronoiEdges.map(([a, b]) => [getVid(a), getVid(b)]);
    const parent = Array.from({ length: vCoords.length }, (_, i) => i);
    const find = (x: number): number => {
      let cur = x;
      while (parent[cur] !== cur) {
        parent[cur] = parent[parent[cur]];
        cur = parent[cur];
      }
      return cur;
    };
    for (const [ua, ub] of edgeIds) {
      const pa = vCoords[ua];
      const pb = vCoords[ub];
      if (Math.hypot(pb.x - pa.x, pb.y - pa.y) < contractLen) {
        const ra = find(ua);
        const rb = find(ub);
        if (ra !== rb) parent[rb] = ra;
      }
    }
    const sumX = new Float64Array(vCoords.length);
    const sumY = new Float64Array(vCoords.length);
    const cnt = new Int32Array(vCoords.length);
    for (let i = 0; i < vCoords.length; i++) {
      const r = find(i);
      sumX[r] += vCoords[i].x;
      sumY[r] += vCoords[i].y;
      cnt[r] += 1;
    }
    const repPos: Vec2[] = vCoords.map((_, i) => {
      const r = find(i);
      return { x: sumX[r] / cnt[r], y: sumY[r] / cnt[r] };
    });
    for (const [ua, ub] of edgeIds) {
      const ra = find(ua);
      const rb = find(ub);
      if (ra === rb) continue;
      pushRawEdge(repPos[ra], repPos[rb]);
    }
  } else {
    // 'hex-honeycomb' and 'point-de-paris': exact column-offset flat-top hex lattice
    // Choose EVEN cols so column parity matches seamlessly across x = 0 <-> x = tileWidth.
    // When halfDropPeriodic is true, snap cols to a multiple of 4 so +0.5*W shifts preserve parity.
    const targetDx = s * 1.35;
    const cols = halfDropPeriodic
      ? 4 * Math.max(2, Math.round(tileWidth / (4 * targetDx)))
      : 2 * Math.max(4, Math.round(tileWidth / (2 * targetDx)));
    const dxCol = tileWidth / cols;
    const hexRadius = dxCol / 1.5;
    const dyRowTarget = hexRadius * Math.sqrt(3);
    const rows = periodicY
      ? (pattern === 'point-de-paris'
          ? 2 * Math.max(2, Math.round(tileHeight / (2 * dyRowTarget)))
          : Math.max(4, Math.round(tileHeight / dyRowTarget)))
      : Math.ceil(tileHeight / dyRowTarget) + 1;
    const dyRow = periodicY ? tileHeight / rows : dyRowTarget;

    for (let r = -1; r <= rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const cx = c * dxCol;
        const yOffset = (c & 1) !== 0 ? dyRow * 0.5 : 0;
        const cy = r * dyRow + yOffset;

        const v0: Vec2 = { x: cx - hexRadius * 0.5, y: cy - dyRow * 0.5 };
        const v1: Vec2 = { x: cx + hexRadius * 0.5, y: cy - dyRow * 0.5 };
        const v2: Vec2 = { x: cx + hexRadius, y: cy };
        const v3: Vec2 = { x: cx + hexRadius * 0.5, y: cy + dyRow * 0.5 };

        pushRawEdge(v0, v1);
        pushRawEdge(v1, v2);
        pushRawEdge(v2, v3);

        if (pattern === 'point-de-paris' && ((c + r) & 1) === 0) {
          const v4: Vec2 = { x: cx - hexRadius * 0.5, y: cy + dyRow * 0.5 };
          const v5: Vec2 = { x: cx - hexRadius, y: cy };
          const center: Vec2 = { x: cx, y: cy };
          pushRawEdge(center, v0);
          pushRawEdge(center, v1);
          pushRawEdge(center, v2);
          pushRawEdge(center, v3);
          pushRawEdge(center, v4);
          pushRawEdge(center, v5);
        }

        if (bobbinetDots) {
          rawDots.push(v2);
        }
      }
    }
  }

  // Filter & clip segments cleanly
  const clippedSegments: Array<[Vec2, Vec2]> = [];
  const hasClipPolys = Boolean(clipPolygons && clipPolygons.length > 0);
  const hasExcludes = Boolean(excludePolygons && excludePolygons.length > 0);

  for (const [rawA, rawB] of rawEdges) {
    const rectClipped = clipSegmentToRect(rawA, rawB, tileWidth, tileHeight);
    if (!rectClipped) continue;

    let remaining = clipSegmentToEnvelope(rectClipped[0], rectClipped[1], yTopAt, yBotAt);
    if (remaining.length === 0) continue;

    if (hasClipPolys && clipPolygons) {
      const nextRem: Array<[Vec2, Vec2]> = [];
      for (const [sA, sB] of remaining) {
        for (const poly of clipPolygons) {
          if (poly.length < 3) continue;
          nextRem.push(...clipSegmentExactToPolygon(sA, sB, poly));
        }
      }
      remaining = nextRem;
      if (remaining.length === 0) continue;
    }

    if (hasExcludes && excludePolygons) {
      for (let p = 0; p < excludePolygons.length; p++) {
        const env = excludePolygons[p];
        const nextRem: Array<[Vec2, Vec2]> = [];
        for (let i = 0; i < remaining.length; i++) {
          const [sA, sB] = remaining[i];
          const sMinX = sA.x < sB.x ? sA.x : sB.x;
          const sMaxX = sA.x > sB.x ? sA.x : sB.x;
          if (sMaxX < env.bbox.minX || sMinX > env.bbox.maxX) {
            nextRem.push([sA, sB]);
            continue;
          }
          const sMinY = sA.y < sB.y ? sA.y : sB.y;
          const sMaxY = sA.y > sB.y ? sA.y : sB.y;
          if (sMaxY < env.bbox.minY || sMinY > env.bbox.maxY) {
            nextRem.push([sA, sB]);
          } else {
            nextRem.push(...subtractSegmentByPolygon(sA, sB, env.poly));
          }
        }
        remaining = nextRem;
        if (remaining.length === 0) break;
      }
    }

    for (const [p0, p1] of remaining) {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      if (dx * dx + dy * dy < minLenSq) continue;
      clippedSegments.push([p0, p1]);
    }
  }

  // Chain connected segments sharing a quantized endpoint into open polylines to reduce anchor count
  const adj = new Map<string, number[]>();
  const vKey = (p: Vec2) => `${quantCoord(p.x, 0.05)},${quantCoord(p.y, 0.05)}`;
  const addAdj = (k: string, idx: number) => {
    let list = adj.get(k);
    if (!list) {
      list = [];
      adj.set(k, list);
    }
    list.push(idx);
  };
  for (let i = 0; i < clippedSegments.length; i++) {
    addAdj(vKey(clippedSegments[i][0]), i);
    addAdj(vKey(clippedSegments[i][1]), i);
  }
  const used = new Uint8Array(clippedSegments.length);
  const lines: SubPathData[] = [];

  for (let i = 0; i < clippedSegments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts: Vec2[] = [clippedSegments[i][0], clippedSegments[i][1]];

    const extend = (forward: boolean) => {
      let growing = true;
      while (growing) {
        growing = false;
        const tip = forward ? pts[pts.length - 1] : pts[0];
        const tk = vKey(tip);
        const list = adj.get(tk);
        if (!list) break;
        for (const eIdx of list) {
          if (used[eIdx]) continue;
          used[eIdx] = 1;
          const [ea, eb] = clippedSegments[eIdx];
          const nextPt = vKey(ea) === tk ? eb : ea;
          if (forward) {
            pts.push(nextPt);
          } else {
            pts.unshift(nextPt);
          }
          growing = true;
          break;
        }
      }
    };

    extend(true);
    extend(false);

    if (pts.length === 2) {
      lines.push(makeLineSubPath(idGen, pts[0], pts[1]));
    } else {
      lines.push({
        closed: false,
        anchors: pts.map((p) => makeAnchor(idGen, p.x, p.y)),
      });
    }
  }

  // Filter & deduplicate bobbinet dots
  const dots: SubPathData[] = [];
  if (bobbinetDots && rawDots.length > 0) {
    const seenDots = new Set<string>();
    const dotRadius = pattern === 'diamond-bobbinet' ? 1.2 : 1.15;
    for (const pt of rawDots) {
      if (pt.x < -0.5 || pt.x > tileWidth + 0.5 || pt.y < -0.5 || pt.y > tileHeight + 0.5) continue;
      if (yTopAt && pt.y < yTopAt(pt.x) + 1.5) continue;
      if (yBotAt && pt.y > yBotAt(pt.x) - 1.5) continue;
      const dKey = `${quantCoord(pt.x, 0.2)},${quantCoord(pt.y, 0.2)}`;
      if (seenDots.has(dKey)) continue;
      seenDots.add(dKey);
      if (hasClipPolys && clipPolygons && !clipPolygons.some((poly) => poly.length >= 3 && pointInPolygon(pt, poly))) {
        continue;
      }
      if (
        hasExcludes &&
        excludePolygons &&
        excludePolygons.some(
          (env) =>
            pt.x >= env.bbox.minX &&
            pt.x <= env.bbox.maxX &&
            pt.y >= env.bbox.minY &&
            pt.y <= env.bbox.maxY &&
            pointInPolygon(pt, env.poly),
        )
      ) {
        continue;
      }
      dots.push(makeCircleSubPath(idGen, pt.x, pt.y, dotRadius));
    }
  }

  return {
    lines,
    dots,
    recommendedStyle: {
      strokeWidth: pattern === 'spiderweb-guipure' ? 1.5 : 1.7,
      elevation: 0.22,
      threadRoundness: 0.65,
      fillOpacity: 0,
      strokeOpacity: 0.72,
    },
  };
}
