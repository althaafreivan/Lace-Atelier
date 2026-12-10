import type { BezierAnchor, Vec2 } from '../../document/schema';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../../geometry/pathSampler';
import { clipSegmentExactToPolygon } from '../../geometry/procedural';
import { createDeterministicIdGen } from './prng';
import type {
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { fitClosedPolyToBeziers } from './organicStroke';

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
  const tipDist = size * 0.95;

  const baseL: Vec2 = { x: pos.x - tx * hw, y: pos.y - ty * hw };
  const baseR: Vec2 = { x: pos.x + tx * hw, y: pos.y + ty * hw };
  const tip: Vec2 = { x: pos.x + nx * tipDist, y: pos.y + ny * tipDist };

  return [
    {
      id: nextId('pc'),
      pos: baseL,
      handleIn: { x: 0, y: 0 },
      handleOut: { x: nx * (size * 0.72) - tx * (hw * 0.25), y: ny * (size * 0.72) - ty * (hw * 0.25) },
      mode: 'corner',
    },
    {
      id: nextId('pc'),
      pos: tip,
      handleIn: { x: -tx * (hw * 0.65), y: -ty * (hw * 0.65) },
      handleOut: { x: tx * (hw * 0.65), y: ty * (hw * 0.65) },
      mode: 'mirrored',
    },
    {
      id: nextId('pc'),
      pos: baseR,
      handleIn: { x: nx * (size * 0.72) + tx * (hw * 0.25), y: ny * (size * 0.72) + ty * (hw * 0.25) },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    },
  ];
}

function buildCircleBeziers(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  segments: number,
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const poly: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    poly.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return fitClosedPolyToBeziers(poly, 0.45, 75).map((pt) => ({ ...pt, id: nextId('ey') }));
}

/**
 * L5: Clipped Hexagonal Tulle (0.20), Edge Picots (0.75), & Broderie Eyelet Cutouts (subtract)
 */
export function generateMeshPicotLayers(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  tileWidth: number,
  tileHeight: number,
): MeshPicotOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l5');
  const wScale = params.threadWeight;

  // 5a. Hexagonal Bobbinet Tulle clipped cleanly inside P_silhouette
  let tulleLayer: GeneratedSubLayer | null = null;
  if (params.bridgeTulleMix > 0.08) {
    const tulleSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
    const hexRadius = Math.max(11, Math.min(20, 18 - params.bridgeTulleMix * 5));
    const dxCol = hexRadius * 1.5;
    const dyRow = hexRadius * Math.sqrt(3);

    const minY = Math.max(frame.yHeadingBottom - 2, 0);
    const maxY = Math.min(tileHeight, frame.yBaseline + frame.archDepth * 1.45);
    const cols = Math.ceil(tileWidth / dxCol) + 2;
    const rows = Math.ceil((maxY - minY) / dyRow) + 2;

    const pushClipped = (a: Vec2, b: Vec2) => {
      const clipped = clipSegmentExactToPolygon(a, b, frame.silhouettePoly);
      for (const [p0, p1] of clipped) {
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1.2) continue;
        tulleSubPaths.push({
          closed: false,
          anchors: [
            { id: nextId('tl'), pos: p0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
            { id: nextId('tl'), pos: p1, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
          ],
        });
      }
    };

    for (let c = -1; c <= cols; c++) {
      const cxBase = c * dxCol;
      const yOffset = (c & 1) !== 0 ? dyRow * 0.5 : 0;
      for (let r = -1; r <= rows; r++) {
        const cx = cxBase;
        const cy = minY + r * dyRow + yOffset;
        const v0 = { x: cx - hexRadius * 0.5, y: cy - dyRow * 0.5 };
        const v1 = { x: cx + hexRadius * 0.5, y: cy - dyRow * 0.5 };
        const v2 = { x: cx + hexRadius, y: cy };
        const v3 = { x: cx + hexRadius * 0.5, y: cy + dyRow * 0.5 };
        pushClipped(v0, v1);
        pushClipped(v1, v2);
        pushClipped(v2, v3);
      }
    }

    if (tulleSubPaths.length > 0) {
      tulleLayer = {
        id: nextId('layerTulle'),
        name: 'L5a: Clipped Hex Tulle',
        role: 'mesh-picots',
        booleanOp: 'add',
        elevation: 0.20,
        threadRoundness: 0.80,
        fillEnabled: false,
        fillColor: '#F5F0E6',
        strokeEnabled: true,
        strokeColor: '#F5F0E6',
        strokeWidth: Math.max(1.4, 1.9 * wScale),
        opacity: 0.92,
        subPaths: tulleSubPaths,
      };
    }
  }

  // 5b. Edge Picots along outermost scallop boundary via Arc-Length LUT
  const edgeAnchors: BezierAnchor[] = frame.edgePolyline.map((p) => ({
    id: nextId('ep'),
    pos: p,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner',
  }));
  const lut = buildArcLengthLUT(edgeAnchors, false, 6);
  const picotSpacing = params.archetype === 'venise-guipure' ? 20 : 24;
  const samples = sampleUniformBySpacing(lut, picotSpacing, false);
  const picotSize = (params.archetype === 'venise-guipure' ? 12.5 : 10.5) * (0.75 + wScale * 0.25);

  const picotSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  for (const s of samples) {
    // Avoid overlapping start & end point across seam boundary
    if (s.arcLength > lut.totalLength - picotSpacing * 0.45) continue;
    // Outward downward normal along left-to-right edge
    const outNormal = { x: -s.tangent.y, y: s.tangent.x };
    const origin = {
      x: s.pos.x + outNormal.x * (3.5 * wScale),
      y: s.pos.y + outNormal.y * (3.5 * wScale),
    };
    picotSubPaths.push({
      closed: true,
      anchors: buildPicotLoopAnchors(origin, outNormal, picotSize, nextId),
    });
  }

  const picotLayer: GeneratedSubLayer = {
    id: nextId('layerPicots'),
    name: 'L5b: Edge Picots',
    role: 'mesh-picots',
    booleanOp: 'add',
    elevation: 0.75,
    threadRoundness: 0.92,
    fillEnabled: true,
    fillColor: '#F5F0E6',
    strokeEnabled: false,
    strokeColor: '#FFFFFF',
    strokeWidth: 0,
    opacity: 1,
    subPaths: picotSubPaths,
  };

  // 5c. Broderie Eyelet Cutouts (booleanOp: 'subtract') + Embroidered Binding Rings ('add')
  const eyeletCutPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const eyeletRingPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];

  const k = frame.medallionCenters.length;
  const headingMidY = (frame.yHeadingTop + frame.yHeadingBottom) * 0.5;
  const headingEyeletR = Math.max(2.6, (frame.yHeadingBottom - frame.yHeadingTop) * 0.24);
  const ringThickness = Math.max(2.0, 2.6 * wScale);

  // Heading band evenly spaced micro-eyelets (periodic across 0..W)
  const headingHoleCount = params.archetype === 'delicate-eyelet' ? k * 4 : k * 2;
  if (params.archetype !== 'baroque-rinceaux') {
    for (let i = 0; i < headingHoleCount; i++) {
      const ex = ((i + 0.5) / headingHoleCount) * tileWidth;
      eyeletCutPaths.push({
        closed: true,
        anchors: buildCircleBeziers(ex, headingMidY, headingEyeletR, headingEyeletR, 14, nextId),
      });
      eyeletRingPaths.push({
        closed: true,
        anchors: buildCircleBeziers(
          ex,
          headingMidY,
          headingEyeletR + ringThickness,
          headingEyeletR + ringThickness,
          16,
          nextId,
        ),
      });
    }
  }

  // Medallion & Broderie center eyelets
  if (
    params.archetype === 'delicate-eyelet' ||
    params.archetype === 'gothic-cathedral' ||
    params.archetype === 'victorian-floral'
  ) {
    const centerR =
      params.archetype === 'delicate-eyelet'
        ? Math.min(18, frame.archWidth * 0.09)
        : Math.min(9.5, frame.archWidth * 0.045);

    for (const mc of frame.medallionCenters) {
      eyeletCutPaths.push({
        closed: true,
        anchors: buildCircleBeziers(mc.x, mc.y, centerR, centerR, 16, nextId),
      });
      eyeletRingPaths.push({
        closed: true,
        anchors: buildCircleBeziers(
          mc.x,
          mc.y,
          centerR + ringThickness * 1.15,
          centerR + ringThickness * 1.15,
          18,
          nextId,
        ),
      });

      // Delicate Broderie satellite teardrop eyelets flanking the main medallion
      if (params.archetype === 'delicate-eyelet') {
        const satDist = Math.min(frame.archWidth * 0.22, 46);
        const satR = centerR * 0.56;
        for (const sign of [-1, 1]) {
          const sx = mc.x + sign * satDist;
          const sy = mc.y - 6;
          eyeletCutPaths.push({
            closed: true,
            anchors: buildCircleBeziers(sx, sy, satR * 0.82, satR * 1.18, 14, nextId),
          });
          eyeletRingPaths.push({
            closed: true,
            anchors: buildCircleBeziers(
              sx,
              sy,
              satR * 0.82 + ringThickness,
              satR * 1.18 + ringThickness,
              16,
              nextId,
            ),
          });
        }
      }
    }
  }

  const eyeletRingLayer: GeneratedSubLayer | null =
    eyeletRingPaths.length > 0
      ? {
          id: nextId('layerEyeRings'),
          name: 'L5c: Eyelet Satin Rings',
          role: 'mesh-picots',
          booleanOp: 'add',
          elevation: 0.86,
          threadRoundness: 0.95,
          fillEnabled: true,
          fillColor: '#F5F0E6',
          strokeEnabled: false,
          strokeColor: '#FFFFFF',
          strokeWidth: 0,
          opacity: 1,
          subPaths: eyeletRingPaths,
        }
      : null;

  const eyeletCutLayer: GeneratedSubLayer | null =
    eyeletCutPaths.length > 0
      ? {
          id: nextId('layerEyelets'),
          name: 'L5d: Broderie Eyelet Cutouts',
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
