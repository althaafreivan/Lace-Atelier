import type { BezierAnchor, Vec2 } from '../../document/schema';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../../geometry/pathSampler';
import type {
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { createDeterministicIdGen } from './prng';
import { normalizeArchetypeId } from './presets';
import { generateGroundNet } from '../shared/groundNetGen';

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
  const meshMix = Math.max(0.25, params.bridgeTulleMix);
  const hexRadius =
    archetype === 'chantilly-sheer-blossom'
      ? Math.max(15, 19 - (meshMix - 0.5) * 4)
      : archetype === 'venise-guipure-relief'
        ? 23
        : Math.max(17, Math.min(22, 22 - meshMix * 4));
  const minY = frame.yHeadingBottom;
  const petalEnvelopes = (frame.fanPetalPolys ?? []).filter(
    (env) => env.bbox.maxX >= 0 && env.bbox.minX <= tileWidth,
  );

  const net = generateGroundNet({
    pattern: 'hex-honeycomb',
    tileWidth,
    tileHeight,
    cellScale: hexRadius / 0.9,
    periodicY: false,
    yTopAt: () => minY,
    yBotAt: (x) => Math.min(tileHeight - 18, sampleEnvelopeY(frame, x, tileWidth) - 2),
    excludePolygons: petalEnvelopes,
    minSegmentLengthPx: 4.5,
    idGen: nextId,
  });

  let tulleLayer: GeneratedSubLayer | null = null;
  if (net.lines.length > 0) {
    tulleLayer = {
      id: nextId('layerTulle'),
      name: 'L5a: Honeycomb Ground Net',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      punchThroughFond: false,
      elevation: 0.25,
      threadRoundness: 0.80,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFEAE0',
      strokeWidth: Math.max(1.6, (archetype === 'chantilly-sheer-blossom' ? 1.8 : 2.3) * wScale),
      opacity: archetype === 'venise-guipure-relief' ? 0.84 : 0.94,
      subPaths: net.lines,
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
    semanticRole: 'motif',
    knockoutBelow: false,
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
          semanticRole: 'motif',
          knockoutBelow: false,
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
          semanticRole: 'hole',
          knockoutBelow: false,
          punchThroughFond: true,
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
