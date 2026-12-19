import {
  EndType,
  inflatePathsD,
  JoinType,
  simplifyPathsD,
  type PathD,
  type PathsD,
} from 'clipper2-ts';
import type {
  BezierAnchor,
  BooleanOp,
  FillPattern,
  NodeStyle,
  StrokeAlign,
} from '../document/schema';
import { flattenSubPathToPolyline, type SubPathData } from '../geometry/bezierMath';

export interface StyledDrawOptions {
  baseAlpha: number;
  booleanOp: BooleanOp;
  fillEnabled: boolean;
  fillColor: string;
  fillPattern: FillPattern;
  fillHatchSpacing: number;
  fillHatchAngleDeg: number;
  fillOpacity: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  strokeAlign: StrokeAlign;
  strokeCap: 'round' | 'butt' | 'square';
  strokeJoin: 'round' | 'miter' | 'bevel';
  doubleOutline: boolean;
  doubleOutlineGap: number;
  doubleOutlineWidth: number;
  isMask?: boolean;
  elevation?: number;
  threadRoundness?: number;
}

export function traceSubPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  anchors: BezierAnchor[],
  closed: boolean,
): void {
  if (anchors.length === 0) return;
  const first = anchors[0];
  ctx.moveTo(first.pos.x, first.pos.y);

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    ctx.bezierCurveTo(
      prev.pos.x + prev.handleOut.x,
      prev.pos.y + prev.handleOut.y,
      curr.pos.x + curr.handleIn.x,
      curr.pos.y + curr.handleIn.y,
      curr.pos.x,
      curr.pos.y,
    );
  }

  if (closed && anchors.length > 1) {
    const last = anchors[anchors.length - 1];
    ctx.bezierCurveTo(
      last.pos.x + last.handleOut.x,
      last.pos.y + last.handleOut.y,
      first.pos.x + first.handleIn.x,
      first.pos.y + first.handleIn.y,
      first.pos.x,
      first.pos.y,
    );
    ctx.closePath();
  }
}

export function computeStyleStrokePad(style: Partial<NodeStyle>, strokeWidth: number): number {
  if (!style.strokeEnabled || strokeWidth <= 0) return 0;
  const align = style.strokeAlign ?? 'center';
  let outer =
    align === 'outside' ? strokeWidth : align === 'inside' ? 0 : strokeWidth * 0.5;
  if (style.doubleOutline) {
    outer += Math.max(0, style.doubleOutlineGap ?? 6) + Math.max(0.5, style.doubleOutlineWidth ?? 2.5);
  }
  return outer;
}

const doubleOutlineCache = new WeakMap<SubPathData, Map<string, PathsD>>();

function getCachedDoubleOutlinePaths(
  subPaths: SubPathData[],
  offsetPx: number,
  join: 'round' | 'miter' | 'bevel',
): PathsD {
  const out: PathsD = [];
  if (subPaths.length === 0) return out;

  const key = `${offsetPx.toFixed(2)}|${join}`;
  const joinType = join === 'miter' ? JoinType.Miter : JoinType.Round;

  for (const sp of subPaths) {
    if (sp.anchors.length < 2) continue;
    let map = doubleOutlineCache.get(sp);
    if (!map) {
      map = new Map<string, PathsD>();
      doubleOutlineCache.set(sp, map);
    }
    const cached = map.get(key);
    if (cached) {
      out.push(...cached);
      continue;
    }

    const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.5);
    let computed: PathsD = [];
    if (sp.closed && pts.length >= 3) {
      const poly: PathD = pts.map((p) => ({ x: p.x, y: p.y }));
      computed = simplifyPathsD(
        inflatePathsD([poly], offsetPx, joinType, EndType.Polygon, 2.5, 3, 0.45),
        0.35,
        true,
      );
    } else if (!sp.closed && pts.length >= 2) {
      const line: PathD = pts.map((p) => ({ x: p.x, y: p.y }));
      computed = simplifyPathsD(
        inflatePathsD([line], offsetPx, joinType, EndType.Round, 2.5, 3, 0.45),
        0.35,
        true,
      );
    }
    if (map.size > 12) map.clear();
    map.set(key, computed);
    out.push(...computed);
  }
  return out;
}

function computeLocalBounds(subPaths: SubPathData[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  valid: boolean;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let valid = false;
  for (const sp of subPaths) {
    for (const a of sp.anchors) {
      valid = true;
      if (a.pos.x < minX) minX = a.pos.x;
      if (a.pos.y < minY) minY = a.pos.y;
      if (a.pos.x > maxX) maxX = a.pos.x;
      if (a.pos.y > maxY) maxY = a.pos.y;
      const hiX = a.pos.x + a.handleIn.x;
      const hiY = a.pos.y + a.handleIn.y;
      if (hiX < minX) minX = hiX;
      if (hiY < minY) minY = hiY;
      if (hiX > maxX) maxX = hiX;
      if (hiY > maxY) maxY = hiY;
      const hoX = a.pos.x + a.handleOut.x;
      const hoY = a.pos.y + a.handleOut.y;
      if (hoX < minX) minX = hoX;
      if (hoY < minY) minY = hoY;
      if (hoX > maxX) maxX = hoX;
      if (hoY > maxY) maxY = hoY;
    }
  }
  return { minX, minY, maxX, maxY, valid };
}

function drawHatchLines(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacing: number,
  angleDeg: number,
  strokeStyle: string,
  lineWidth: number,
): void {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const w = Math.max(4, bounds.maxX - bounds.minX);
  const h = Math.max(4, bounds.maxY - bounds.minY);
  const halfDiag = Math.hypot(w, h) * 0.5 + spacing * 2;
  const rad = (angleDeg * Math.PI) / 180;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rad);
  ctx.beginPath();
  for (let y = -halfDiag; y <= halfDiag; y += spacing) {
    ctx.moveTo(-halfDiag, y);
    ctx.lineTo(halfDiag, y);
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'butt';
  ctx.stroke();
  ctx.restore();
}

export function drawStyledSubPaths(
  ctx: CanvasRenderingContext2D,
  subPaths: SubPathData[],
  opts: StyledDrawOptions,
): void {
  if (subPaths.length === 0) return;

  const isSubtract = opts.booleanOp === 'subtract';
  const fillColor = isSubtract ? '#000000' : opts.fillColor;
  const strokeColor = isSubtract ? '#000000' : opts.strokeColor;
  const bounds = computeLocalBounds(subPaths);
  if (!bounds.valid) return;

  // 1. Fill Pass (supports Solid, Directional Gauze Hatch, Fine Mesh)
  if (opts.fillEnabled) {
    const fOpacity = Math.max(0, Math.min(1, opts.fillOpacity ?? 1));
    if (fOpacity > 0.005) {
      const pattern = isSubtract ? 'solid' : opts.fillPattern;
      if (pattern === 'solid') {
        ctx.save();
        ctx.globalAlpha = opts.baseAlpha * fOpacity;
        ctx.beginPath();
        for (const sp of subPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fillStyle = fillColor;
        ctx.fill('evenodd');
        ctx.restore();
      } else {
        const closedPaths = subPaths.filter((sp) => sp.closed);
        if (closedPaths.length > 0) {
          const step = Math.max(2.2, opts.fillHatchSpacing || 5);
          const threadW = Math.max(1.15, Math.min(2.6, step * 0.34));
          let hatchColor = fillColor;
          if (opts.isMask) {
            const gauzeElev = Math.max(0.18, (opts.elevation ?? 0.7) * 0.45);
            const elevByte = Math.round(Math.max(0, Math.min(1, gauzeElev)) * 255);
            const roundByte = Math.round(Math.max(0, Math.min(1, opts.threadRoundness ?? 0.85)) * 255);
            hatchColor = `rgb(255, ${elevByte}, ${roundByte})`;
          }

          ctx.save();
          ctx.globalAlpha = opts.baseAlpha * fOpacity;
          ctx.beginPath();
          for (const sp of closedPaths) {
            traceSubPath(ctx, sp.anchors, true);
          }
          ctx.clip('evenodd');
          drawHatchLines(ctx, bounds, step, opts.fillHatchAngleDeg, hatchColor, threadW);
          if (pattern === 'fine-mesh') {
            drawHatchLines(ctx, bounds, step, opts.fillHatchAngleDeg + 60, hatchColor, threadW * 0.9);
          }
          ctx.restore();
        }
      }
    }
  }

  // 2. Primary Stroke Pass (supports Inside / Center / Outside alignment)
  if (opts.strokeEnabled && opts.strokeWidth > 0) {
    const sw = opts.strokeWidth;
    const closedPaths = subPaths.filter((sp) => sp.closed);
    const openPaths = subPaths.filter((sp) => !sp.closed);

    if (closedPaths.length > 0) {
      ctx.save();
      ctx.globalAlpha = opts.baseAlpha;
      ctx.strokeStyle = strokeColor;
      ctx.lineCap = opts.strokeCap;
      ctx.lineJoin = opts.strokeJoin;

      if (opts.strokeAlign === 'inside') {
        ctx.beginPath();
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.clip('evenodd');
        ctx.beginPath();
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.lineWidth = sw * 2;
        ctx.stroke();
      } else if (opts.strokeAlign === 'outside') {
        const pad = sw * 2 + 12;
        ctx.beginPath();
        ctx.rect(
          bounds.minX - pad,
          bounds.minY - pad,
          bounds.maxX - bounds.minX + pad * 2,
          bounds.maxY - bounds.minY + pad * 2,
        );
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.clip('evenodd');
        ctx.beginPath();
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.lineWidth = sw * 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.lineWidth = sw;
        ctx.stroke();
      }
      ctx.restore();
    }

    if (openPaths.length > 0) {
      ctx.save();
      ctx.globalAlpha = opts.baseAlpha;
      ctx.beginPath();
      for (const sp of openPaths) {
        traceSubPath(ctx, sp.anchors, false);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = sw;
      ctx.lineCap = opts.strokeCap;
      ctx.lineJoin = opts.strokeJoin;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Double Outline (parallel cordonnet echo offset outward)
    if (opts.doubleOutline && opts.doubleOutlineWidth > 0 && !isSubtract) {
      const gap = Math.max(0.5, opts.doubleOutlineGap || 6);
      const w2 = Math.max(0.5, opts.doubleOutlineWidth || 2.5);
      const primaryOuterExtent =
        opts.strokeAlign === 'outside'
          ? sw
          : opts.strokeAlign === 'inside'
            ? 0
            : sw * 0.5;
      const offsetPx = primaryOuterExtent + gap + w2 * 0.5;
      const doubleContours = getCachedDoubleOutlinePaths(subPaths, offsetPx, opts.strokeJoin);
      if (doubleContours.length > 0) {
        ctx.save();
        ctx.globalAlpha = opts.baseAlpha;
        ctx.beginPath();
        for (const poly of doubleContours) {
          if (poly.length < 3) continue;
          ctx.moveTo(poly[0].x, poly[0].y);
          for (let i = 1; i < poly.length; i++) {
            ctx.lineTo(poly[i].x, poly[i].y);
          }
          ctx.closePath();
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = w2;
        ctx.lineCap = opts.strokeCap;
        ctx.lineJoin = opts.strokeJoin;
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}
