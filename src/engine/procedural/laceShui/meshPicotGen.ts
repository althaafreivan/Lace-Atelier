import type { BezierAnchor, Vec2 } from '../../document/schema';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../../geometry/pathSampler';
import type {
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { createDeterministicIdGen } from './prng';
import { normalizeArchetypeId } from './presets';
import { pointInPolygon } from './skeletonGen';

export interface MeshPicotOutput {
  tulleLayer: GeneratedSubLayer | null;
  picotLayer: GeneratedSubLayer;
  eyeletCutLayer: GeneratedSubLayer | null;
  eyeletRingLayer: GeneratedSubLayer | null;
  eyeletCount: number;
}

function buildPicotLoopAnchors(
  pos: Vec2,
  outwardNormal: Vec2,
  size: number,
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const nx = outwardNormal.x;
  const ny = outwardNormal.y;
  const tx = -ny;
  const ty = nx;
  const hw = size * 0.42;
  const tipDist = size * 0.88;

  const baseL: Vec2 = { x: pos.x - tx * hw, y: pos.y - ty * hw };
  const baseR: Vec2 = { x: pos.x + tx * hw, y: pos.y + ty * hw };
  const tip: Vec2 = { x: pos.x + nx * tipDist, y: pos.y + ny * tipDist };

  return [
    {
      id: nextId('pc'),
      pos: baseL,
      handleIn: { x: 0, y: 0 },
      handleOut: {
        x: nx * (size * 0.68) - tx * (hw * 0.25),
        y: ny * (size * 0.68) - ty * (hw * 0.25),
      },
      mode: 'corner',
    },
    {
      id: nextId('pc'),
      pos: tip,
      handleIn: { x: -tx * (hw * 0.62), y: -ty * (hw * 0.62) },
      handleOut: { x: tx * (hw * 0.62), y: ty * (hw * 0.62) },
      mode: 'mirrored',
    },
    {
      id: nextId('pc'),
      pos: baseR,
      handleIn: {
        x: nx * (size * 0.68) + tx * (hw * 0.25),
        y: ny * (size * 0.68) + ty * (hw * 0.25),
      },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    },
  ];
}

function buildAnalyticalEllipseAnchors(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number,
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const k = 0.5522847498;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const map = (lx: number, ly: number): Vec2 => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  });
  const mapV = (lx: number, ly: number): Vec2 => ({
    x: lx * cos - ly * sin,
    y: lx * sin + ly * cos,
  });

  return [
    {
      id: nextId('ey'),
      pos: map(0, -ry),
      handleIn: mapV(-rx * k, 0),
      handleOut: mapV(rx * k, 0),
      mode: 'mirrored',
    },
    {
      id: nextId('ey'),
      pos: map(rx, 0),
      handleIn: mapV(0, -ry * k),
      handleOut: mapV(0, ry * k),
      mode: 'mirrored',
    },
    {
      id: nextId('ey'),
      pos: map(0, ry),
      handleIn: mapV(rx * k, 0),
      handleOut: mapV(-rx * k, 0),
      mode: 'mirrored',
    },
    {
      id: nextId('ey'),
      pos: map(-rx, 0),
      handleIn: mapV(0, ry * k),
      handleOut: mapV(0, -ry * k),
      mode: 'mirrored',
    },
  ];
}

function sampleEnvelopeY(frame: SilhouetteFrame, x: number, tileWidth: number): number {
  const tbl = frame.edgeYTable;
  if (!tbl || tbl.length < 2) {
    return frame.yBaseline + frame.archDepth * 0.6;
  }
  const n = tbl.length - 1;
  const wrappedX = ((x % tileWidth) + tileWidth) % tileWidth;
  const f = (wrappedX / tileWidth) * n;
  const i0 = Math.min(n - 1, Math.max(0, Math.floor(f)));
  const frac = f - i0;
  return tbl[i0] * (1 - frac) + tbl[i0 + 1] * frac;
}

/**
 * Clips a segment [a, b] vertically into [yTop, yBottom(x)] using O(1) sampled envelope
 * instead of testing every segment against hundreds of polygon edges.
 */
function clipSegmentToLaceFieldFast(
  a: Vec2,
  b: Vec2,
  yTop: number,
  frame: SilhouetteFrame,
  tileWidth: number,
): [Vec2, Vec2] | null {
  let p0 = a;
  let p1 = b;

  // Clip horizontally inside [0, tileWidth] so no dangling hex struts protrude past tile edges
  if (p0.x < 0 && p1.x < 0) return null;
  if (p0.x < 0) {
    const t = (0 - p0.x) / (p1.x - p0.x || 1e-9);
    p0 = { x: 0, y: p0.y + (p1.y - p0.y) * t };
  } else if (p1.x < 0) {
    const t = (0 - p0.x) / (p1.x - p0.x || 1e-9);
    p1 = { x: 0, y: p0.y + (p1.y - p0.y) * t };
  }
  if (p0.x > tileWidth && p1.x > tileWidth) return null;
  if (p0.x > tileWidth) {
    const t = (tileWidth - p0.x) / (p1.x - p0.x || 1e-9);
    p0 = { x: tileWidth, y: p0.y + (p1.y - p0.y) * t };
  } else if (p1.x > tileWidth) {
    const t = (tileWidth - p0.x) / (p1.x - p0.x || 1e-9);
    p1 = { x: tileWidth, y: p0.y + (p1.y - p0.y) * t };
  }

  // Clip against horizontal top selvedge line y = yTop
  if (p0.y < yTop && p1.y < yTop) return null;
  if (p0.y < yTop) {
    const t = (yTop - p0.y) / (p1.y - p0.y || 1e-9);
    p0 = { x: p0.x + (p1.x - p0.x) * t, y: yTop };
  } else if (p1.y < yTop) {
    const t = (yTop - p0.y) / (p1.y - p0.y || 1e-9);
    p1 = { x: p0.x + (p1.x - p0.x) * t, y: yTop };
  }

  const env0 = sampleEnvelopeY(frame, p0.x, tileWidth) - 2;
  const env1 = sampleEnvelopeY(frame, p1.x, tileWidth) - 2;

  if (p0.y <= env0 && p1.y <= env1) {
    return [p0, p1];
  }
  if (p0.y > env0 && p1.y > env1) {
    return null;
  }

  // Binary search intersection parameter against monotonic bottom envelope along short segment
  let lo = 0;
  let hi = 1;
  const p0Inside = p0.y <= env0;
  for (let iter = 0; iter < 6; iter++) {
    const mid = (lo + hi) * 0.5;
    const mx = p0.x + (p1.x - p0.x) * mid;
    const my = p0.y + (p1.y - p0.y) * mid;
    const menv = sampleEnvelopeY(frame, mx, tileWidth) - 2;
    if ((my <= menv) === p0Inside) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const tCut = (lo + hi) * 0.5;
  const cutPt = { x: p0.x + (p1.x - p0.x) * tCut, y: p0.y + (p1.y - p0.y) * tCut };
  return p0Inside ? [p0, cutPt] : [cutPt, p1];
}

/**
 * Keeps only exterior pieces of segment [a, b] that lie strictly OUTSIDE closed polygon `poly`.
 */
function subtractSegmentByPolygon(a: Vec2, b: Vec2, poly: Vec2[]): Array<[Vec2, Vec2]> {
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

/**
 * L5: Continuous Tier-3 Clipped Honeycomb Bobbinet Ground Net (elevation: 0.25),
 *     Crisp Scallop Lip Picots (0.85), & Broderie Openwork Eyelet Cutouts + Satin Binding Rings.
 */
export function generateMeshPicotLayers(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  tileWidth: number,
  tileHeight: number,
): MeshPicotOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l5');
  const archetype = normalizeArchetypeId(params.archetype);
  const wScale = params.threadWeight;

  // Law 1 & Law 3: Continuous Honeycomb Ground Net filling ALL space between Top Selvedge and Bottom Scallop
  let tulleLayer: GeneratedSubLayer | null = null;
  const meshMix = Math.max(0.25, params.bridgeTulleMix);
  const tulleSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];

  const hexRadius =
    archetype === 'chantilly-sheer-blossom'
      ? Math.max(15, 19 - (meshMix - 0.5) * 4)
      : archetype === 'venise-guipure-relief'
        ? 23
        : Math.max(17, Math.min(22, 22 - meshMix * 4));
  const dxCol = hexRadius * 1.5;
  const dyRow = hexRadius * Math.sqrt(3);

  const minY = frame.yHeadingBottom;
  const maxY = Math.min(tileHeight, tileHeight - 18);
  const cols = Math.ceil(tileWidth / dxCol) + 1;
  const rows = Math.ceil((maxY - minY) / dyRow) + 1;
  const petalEnvelopes = (frame.fanPetalPolys ?? []).filter(
    (env) => env.bbox.maxX >= 0 && env.bbox.minX <= tileWidth,
  );

  const pushClippedMeshSegment = (
    a: Vec2,
    b: Vec2,
    rowEnvelopes: typeof petalEnvelopes,
  ) => {
    const fieldSeg = clipSegmentToLaceFieldFast(a, b, minY, frame, tileWidth);
    if (!fieldSeg) return;
    let remaining: Array<[Vec2, Vec2]> = [fieldSeg];

    // Exclude dense gauze petal interiors cleanly using row-filtered BBox pre-filtering
    if (rowEnvelopes.length > 0) {
      for (let p = 0; p < rowEnvelopes.length; p++) {
        const env = rowEnvelopes[p];
        const nextRem: Array<[Vec2, Vec2]> = [];
        for (let rIdx = 0; rIdx < remaining.length; rIdx++) {
          const [sA, sB] = remaining[rIdx];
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
      if (dx * dx + dy * dy < 20.25) continue;
      tulleSubPaths.push({
        closed: false,
        anchors: [
          { id: nextId('tl'), pos: p0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
          { id: nextId('tl'), pos: p1, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        ],
      });
    }
  };

  for (let r = 0; r <= rows; r++) {
    const rowYMin = minY + r * dyRow - dyRow * 0.6;
    const rowYMax = minY + r * dyRow + dyRow * 1.1;
    if (rowYMin > maxY) continue;
    const rowEnvelopes = petalEnvelopes.filter(
      (env) => env.bbox.maxY >= rowYMin && env.bbox.minY <= rowYMax,
    );
    for (let c = -1; c <= cols; c++) {
      const cx = c * dxCol;
      const yOffset = (c & 1) !== 0 ? dyRow * 0.5 : 0;
      const cy = minY + r * dyRow + yOffset;
      if (cy - dyRow * 0.5 > maxY) continue;
      const v0 = { x: cx - hexRadius * 0.5, y: cy - dyRow * 0.5 };
      const v1 = { x: cx + hexRadius * 0.5, y: cy - dyRow * 0.5 };
      const v2 = { x: cx + hexRadius, y: cy };
      const v3 = { x: cx + hexRadius * 0.5, y: cy + dyRow * 0.5 };
      pushClippedMeshSegment(v0, v1, rowEnvelopes);
      pushClippedMeshSegment(v1, v2, rowEnvelopes);
      pushClippedMeshSegment(v2, v3, rowEnvelopes);
    }
  }

  if (tulleSubPaths.length > 0) {
    tulleLayer = {
      id: nextId('layerTulle'),
      name: 'L5a: Honeycomb Ground Net',
      role: 'mesh-picots',
      booleanOp: 'add',
      elevation: 0.25,
      threadRoundness: 0.80,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#EFEAE0',
      strokeWidth: Math.max(1.6, (archetype === 'chantilly-sheer-blossom' ? 1.8 : 2.3) * wScale),
      opacity: archetype === 'venise-guipure-relief' ? 0.84 : 0.94,
      subPaths: tulleSubPaths,
    };
  }

  // 5b. Crisp Corded Edge Picots along the Contour-Driven Multi-Lobed Scallop Lip
  const edgeAnchors: BezierAnchor[] = frame.edgePolyline.map((p) => ({
    id: nextId('ep'),
    pos: p,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner',
  }));
  const lut = buildArcLengthLUT(edgeAnchors, false, 1);
  const picotSpacing = archetype === 'chantilly-sheer-blossom' ? 18 : 22;
  const samples = sampleUniformBySpacing(lut, picotSpacing, false);
  const picotSize = (archetype === 'venise-guipure-relief' ? 11 : 9.5) * (0.78 + wScale * 0.22);

  const picotSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  for (const s of samples) {
    if (s.arcLength > lut.totalLength - picotSpacing * 0.45) continue;
    const outNormal = { x: -s.tangent.y, y: s.tangent.x };
    const origin = {
      x: s.pos.x + outNormal.x * (2.5 * wScale),
      y: s.pos.y + outNormal.y * (2.5 * wScale),
    };
    picotSubPaths.push({
      closed: false,
      anchors: buildPicotLoopAnchors(origin, outNormal, picotSize, nextId),
    });
  }

  const picotLayer: GeneratedSubLayer = {
    id: nextId('layerPicots'),
    name: 'L5b: Multi-Lobed Edge Picots',
    role: 'mesh-picots',
    booleanOp: 'add',
    elevation: 0.85,
    threadRoundness: 0.92,
    fillEnabled: false,
    fillColor: '#F5F0E6',
    strokeEnabled: true,
    strokeColor: '#F5F0E6',
    strokeWidth: Math.max(1.8, 2.4 * wScale),
    opacity: 1,
    subPaths: picotSubPaths,
  };

  // 5c. Openwork Broderie Eyelets (`subtract`) inside Secondary Leaves + Calyx Centers + Satin Binding Rings
  const eyeletCutPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const eyeletRingPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const ringStrokeW = Math.max(2.6, 3.3 * wScale);

  // Openwork leaf/petal eyelets from fan groups
  const fanGroups = frame.fanGroups ?? [];
  for (const group of fanGroups) {
    if (group.kind === 'secondary-valley' || archetype === 'broderie-anglaise-eyelet') {
      for (const petal of group.petals) {
        if (!petal.hasEyelet && group.kind !== 'secondary-valley') continue;
        const cos = Math.cos(petal.angleRad);
        const sin = Math.sin(petal.angleRad);
        const cx = petal.origin.x + cos * (petal.length * 0.56);
        const cy = petal.origin.y + sin * (petal.length * 0.56);
        const rx = Math.max(4.5, petal.length * 0.16);
        const ry = Math.max(3.5, petal.width * 0.22);

        eyeletCutPaths.push({
          closed: true,
          anchors: buildAnalyticalEllipseAnchors(cx, cy, rx, ry, petal.angleRad, nextId),
        });
        eyeletRingPaths.push({
          closed: true,
          anchors: buildAnalyticalEllipseAnchors(
            cx,
            cy,
            rx + ringStrokeW * 0.35,
            ry + ringStrokeW * 0.35,
            petal.angleRad,
            nextId,
          ),
        });
      }
    }

    if (group.kind === 'primary-lotus') {
      // Calyx jewel eyelet at fan heart
      const cr = archetype === 'broderie-anglaise-eyelet' ? 11 : 7.5;
      eyeletCutPaths.push({
        closed: true,
        anchors: buildAnalyticalEllipseAnchors(group.center.x, group.center.y + 4, cr, cr, 0, nextId),
      });
      eyeletRingPaths.push({
        closed: true,
        anchors: buildAnalyticalEllipseAnchors(
          group.center.x,
          group.center.y + 4,
          cr + ringStrokeW * 0.45,
          cr + ringStrokeW * 0.45,
          0,
          nextId,
        ),
      });
    }
  }

  // Upper rosette center eyelets
  for (const mc of frame.medallionCenters) {
    const r = archetype === 'broderie-anglaise-eyelet' ? 10 : 6.5;
    eyeletCutPaths.push({
      closed: true,
      anchors: buildAnalyticalEllipseAnchors(mc.x, mc.y, r, r, 0, nextId),
    });
    eyeletRingPaths.push({
      closed: true,
      anchors: buildAnalyticalEllipseAnchors(
        mc.x,
        mc.y,
        r + ringStrokeW * 0.45,
        r + ringStrokeW * 0.45,
        0,
        nextId,
      ),
    });
  }

  const eyeletRingLayer: GeneratedSubLayer | null =
    eyeletRingPaths.length > 0
      ? {
          id: nextId('layerEyeRings'),
          name: 'L5c: Eyelet Satin Binding Rings',
          role: 'mesh-picots',
          booleanOp: 'add',
          elevation: 0.96,
          threadRoundness: 0.95,
          fillEnabled: false,
          fillColor: '#F5F0E6',
          strokeEnabled: true,
          strokeColor: '#FFFFFF',
          strokeWidth: ringStrokeW,
          opacity: 1,
          subPaths: eyeletRingPaths,
        }
      : null;

  const eyeletCutLayer: GeneratedSubLayer | null =
    eyeletCutPaths.length > 0
      ? {
          id: nextId('layerEyelets'),
          name: 'L5d: Openwork Broderie Eyelets',
          role: 'mesh-picots',
          booleanOp: 'subtract',
          elevation: 0.0,
          threadRoundness: 0.8,
          fillEnabled: true,
          fillColor: '#000000',
          strokeEnabled: false,
          strokeColor: '#000000',
          strokeWidth: 0,
          opacity: 1,
          subPaths: eyeletCutPaths,
        }
      : null;

  return {
    tulleLayer,
    picotLayer,
    eyeletCutLayer,
    eyeletRingLayer,
    eyeletCount: eyeletCutPaths.length,
  };
}
