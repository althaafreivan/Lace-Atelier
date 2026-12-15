import { encode as encodePng } from 'fast-png';
import { createNodeId, type BezierAnchor, type Vec2 } from '../document/schema';
import type { SubPathData } from '../geometry/bezierMath';
import type { RawRgbaImage } from './botanicalTypes';

// ============================================================================
// Marching Squares Sub-Pixel Closed Iso-Contour Tracer
// ============================================================================

interface Segment2D {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

function interpEdge(
  x0: number,
  y0: number,
  v0: number,
  x1: number,
  y1: number,
  v1: number,
  threshold: number,
): [number, number] {
  const denom = v1 - v0;
  if (Math.abs(denom) < 1e-6) {
    return [(x0 + x1) * 0.5, (y0 + y1) * 0.5];
  }
  const t = Math.max(0, Math.min(1, (threshold - v0) / denom));
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
}

function quantKey(x: number, y: number): string {
  return `${Math.round(x * 100)}:${Math.round(y * 100)}`;
}

export function computePolygonSignedArea(pts: Vec2[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Traces closed sub-pixel iso-contours using Marching Squares on a 1px zero-padded field.
 */
export function traceIsoContours(
  field: Float32Array | Uint8Array,
  width: number,
  height: number,
  threshold: number,
): Vec2[][] {
  const pw = width + 2;
  const ph = height + 2;
  const padded = new Float32Array(pw * ph);

  for (let y = 0; y < height; y++) {
    const srcOff = y * width;
    const dstOff = (y + 1) * pw + 1;
    for (let x = 0; x < width; x++) {
      padded[dstOff + x] = field[srcOff + x];
    }
  }

  const segments: Segment2D[] = [];

  for (let py = 0; py < ph - 1; py++) {
    const row0 = py * pw;
    const row1 = (py + 1) * pw;
    for (let px = 0; px < pw - 1; px++) {
      const v0 = padded[row0 + px]; // top-left
      const v1 = padded[row0 + px + 1]; // top-right
      const v2 = padded[row1 + px + 1]; // bottom-right
      const v3 = padded[row1 + px]; // bottom-left

      let mask = 0;
      if (v0 >= threshold) mask |= 8;
      if (v1 >= threshold) mask |= 4;
      if (v2 >= threshold) mask |= 2;
      if (v3 >= threshold) mask |= 1;

      if (mask === 0 || mask === 15) continue;

      // Coordinates in original image space (offset by -1 due to 1px padding)
      const x = px - 1;
      const y = py - 1;

      // Edges: 0 = top, 1 = right, 2 = bottom, 3 = left
      const edgePt = (edge: number): [number, number] => {
        switch (edge) {
          case 0:
            return interpEdge(x, y, v0, x + 1, y, v1, threshold);
          case 1:
            return interpEdge(x + 1, y, v1, x + 1, y + 1, v2, threshold);
          case 2:
            return interpEdge(x + 1, y + 1, v2, x, y + 1, v3, threshold);
          default:
            return interpEdge(x, y + 1, v3, x, y, v0, threshold);
        }
      };

      const addPair = (eA: number, eB: number) => {
        const [ax, ay] = edgePt(eA);
        const [bx, by] = edgePt(eB);
        if (Math.hypot(bx - ax, by - ay) > 1e-4) {
          segments.push({ ax, ay, bx, by });
        }
      };

      switch (mask) {
        case 1:
          addPair(3, 2);
          break;
        case 2:
          addPair(2, 1);
          break;
        case 3:
          addPair(3, 1);
          break;
        case 4:
          addPair(1, 0);
          break;
        case 5: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) {
            addPair(3, 0);
            addPair(1, 2);
          } else {
            addPair(3, 2);
            addPair(1, 0);
          }
          break;
        }
        case 6:
          addPair(2, 0);
          break;
        case 7:
          addPair(3, 0);
          break;
        case 8:
          addPair(0, 3);
          break;
        case 9:
          addPair(0, 2);
          break;
        case 10: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) {
            addPair(0, 1);
            addPair(2, 3);
          } else {
            addPair(0, 3);
            addPair(2, 1);
          }
          break;
        }
        case 11:
          addPair(0, 1);
          break;
        case 12:
          addPair(1, 3);
          break;
        case 13:
          addPair(1, 2);
          break;
        case 14:
          addPair(2, 3);
          break;
      }
    }
  }

  if (segments.length === 0) return [];

  // Chain segments into closed loops
  const startMap = new Map<string, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const k = quantKey(segments[i].ax, segments[i].ay);
    let list = startMap.get(k);
    if (!list) {
      list = [];
      startMap.set(k, list);
    }
    list.push(i);
  }

  const used = new Uint8Array(segments.length);
  const loops: Vec2[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts: Vec2[] = [
      {
        x: Math.max(0, Math.min(width, segments[i].ax)),
        y: Math.max(0, Math.min(height, segments[i].ay)),
      },
    ];
    let curX = segments[i].bx;
    let curY = segments[i].by;
    const startK = quantKey(segments[i].ax, segments[i].ay);

    let guard = 0;
    while (guard++ < segments.length) {
      const k = quantKey(curX, curY);
      if (k === startK && pts.length >= 3) {
        break;
      }
      pts.push({
        x: Math.max(0, Math.min(width, curX)),
        y: Math.max(0, Math.min(height, curY)),
      });
      const candidates = startMap.get(k);
      let nextIdx = -1;
      if (candidates) {
        for (const c of candidates) {
          if (!used[c]) {
            nextIdx = c;
            break;
          }
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      curX = segments[nextIdx].bx;
      curY = segments[nextIdx].by;
    }

    if (pts.length >= 3 && Math.abs(computePolygonSignedArea(pts)) >= 4) {
      loops.push(pts);
    }
  }

  return loops;
}

// ============================================================================
// Ramer-Douglas-Peucker Simplification & Smooth Cubic Bezier Fitting
// ============================================================================

function perpDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function simplifyPolylineRDP(points: Vec2[], epsilon: number): Vec2[] {
  if (points.length <= 2) return points;
  let maxD = -1;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], first, last);
    if (d > maxD) {
      maxD = d;
      splitIdx = i;
    }
  }

  if (maxD > epsilon) {
    const left = simplifyPolylineRDP(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyPolylineRDP(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function simplifyClosedPolygonRDP(points: Vec2[], epsilon: number): Vec2[] {
  if (points.length <= 4) return points;
  // Find furthest vertex from vertex 0 to split closed loop cleanly
  let oppIdx = Math.floor(points.length / 2);
  let maxD = -1;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if (d > maxD) {
      maxD = d;
      oppIdx = i;
    }
  }
  const half1 = simplifyPolylineRDP(points.slice(0, oppIdx + 1), epsilon);
  const half2 = simplifyPolylineRDP([...points.slice(oppIdx), points[0]], epsilon);
  const combined = [...half1.slice(0, -1), ...half2.slice(0, -1)];
  return combined.length >= 3 ? combined : points.slice(0, 3);
}

export function fitClosedPolygonToBezierSubPath(
  points: Vec2[],
  smoothTension = 0.22,
): SubPathData {
  const n = points.length;
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;

    const dPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const dNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    const hInLen = dPrev * smoothTension;
    const hOutLen = dNext * smoothTension;

    anchors.push({
      id: createNodeId('anc'),
      pos: { x: curr.x, y: curr.y },
      handleIn: { x: -ux * hInLen, y: -uy * hInLen },
      handleOut: { x: ux * hOutLen, y: uy * hOutLen },
      mode: 'asymmetric',
    });
  }
  return { closed: true, anchors };
}

export function polylineToBezierSubPath(
  points: Vec2[],
  closed = false,
  smoothTension = 0.24,
): SubPathData {
  if (closed) {
    return fitClosedPolygonToBezierSubPath(points, smoothTension);
  }
  const n = points.length;
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? points[i - 1] : points[0];
    const curr = points[i];
    const next = i < n - 1 ? points[i + 1] : points[n - 1];

    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;

    const dPrev = i > 0 ? Math.hypot(curr.x - prev.x, curr.y - prev.y) : 0;
    const dNext = i < n - 1 ? Math.hypot(next.x - curr.x, next.y - curr.y) : 0;

    anchors.push({
      id: createNodeId('anc'),
      pos: { x: curr.x, y: curr.y },
      handleIn: i > 0 ? { x: -ux * dPrev * smoothTension, y: -uy * dPrev * smoothTension } : { x: 0, y: 0 },
      handleOut: i < n - 1 ? { x: ux * dNext * smoothTension, y: uy * dNext * smoothTension } : { x: 0, y: 0 },
      mode: i === 0 || i === n - 1 ? 'corner' : 'asymmetric',
    });
  }
  return { closed: false, anchors };
}

// ============================================================================
// Standalone Clean SVG & 8-bit/16-bit PNG Serializers
// ============================================================================

function subPathToSvgD(sp: SubPathData): string {
  const { anchors, closed } = sp;
  if (anchors.length === 0) return '';
  const fmt = (n: number) => Number(n.toFixed(2));
  const parts: string[] = [`M ${fmt(anchors[0].pos.x)} ${fmt(anchors[0].pos.y)}`];
  const count = closed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < count; i++) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];
    const c1x = a.pos.x + a.handleOut.x;
    const c1y = a.pos.y + a.handleOut.y;
    const c2x = b.pos.x + b.handleIn.x;
    const c2y = b.pos.y + b.handleIn.y;
    parts.push(
      `C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(b.pos.x)} ${fmt(b.pos.y)}`,
    );
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

export function serializeEngraveSvg(
  width: number,
  height: number,
  subPaths: SubPathData[],
  transparentBg: boolean,
  inkColor = '#141414',
): string {
  const pathDs = subPaths.map(subPathToSvgD).filter((d) => d.length > 0);
  const bgRect = transparentBg
    ? ''
    : `  <rect width="${width}" height="${height}" fill="#FFFFFF"/>\n`;
  const compoundD = pathDs.join(' ');
  const pathEl = compoundD
    ? `  <path d="${compoundD}" fill="${inkColor}" fill-rule="evenodd" stroke="none"/>\n`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${bgRect}${pathEl}</svg>`;
}

export function encodeEngravePng(
  image: RawRgbaImage,
  bitDepth: 8 | 16 = 8,
): Uint8Array {
  if (bitDepth === 8) {
    return encodePng({
      width: image.width,
      height: image.height,
      data: image.data,
      depth: 8,
      channels: 4,
    });
  }
  const len = image.data.length;
  const data16 = new Uint16Array(len);
  for (let i = 0; i < len; i++) {
    // Scale 0..255 -> 0..65535 accurately
    data16[i] = image.data[i] * 257;
  }
  return encodePng({
    width: image.width,
    height: image.height,
    data: data16,
    depth: 16,
    channels: 4,
  });
}
