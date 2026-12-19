import type { BezierAnchor } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import type { LaceShuiParams } from '../laceShui/grammarTypes';
import type { CanonicalV7Pattern2DId } from '../laceShui/presets';

export type Pattern2DPresetId = CanonicalV7Pattern2DId;

export function clamp2D(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function resolve2DArtisanOpts(params: LaceShuiParams) {
  return {
    repeat: Math.max(1, Math.min(4, Math.round(params.archCount || 2))),
    imperfection: clamp2D(params.organicImperfection ?? 0.45, 0, 1),
    fondMeshScale: clamp2D(params.fondMeshScale ?? 24, 14, 48),
    knockoutGapPx: clamp2D(params.knockoutGapPx ?? 1.5, 0, 6),
    flowAlignedHatch: params.flowAlignedHatch ?? true,
    openworkHoles: params.openworkHoles ?? true,
    threadWeight: clamp2D(params.threadWeight ?? 1.0, 0.55, 1.8),
    floralDensity: clamp2D(params.floralDensity ?? 0.8, 0.15, 1.0),
    vineComplexity: clamp2D(params.vineComplexity ?? 0.68, 0, 1),
    bridgeTulleMix: clamp2D(params.bridgeTulleMix ?? 0.72, 0, 1),
  };
}

export function make2DAnchor(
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
    id: idGen('p2'),
    pos: { x, y },
    handleIn: { x: hxIn, y: hyIn },
    handleOut: { x: hxOut, y: hyOut },
    mode,
  };
}

export function make2DCircleSubPath(
  idGen: (prefix?: string) => string,
  cx: number,
  cy: number,
  r: number,
): SubPathData {
  const safeR = Math.max(0.5, r);
  const k = 0.5522847498 * safeR;
  return {
    closed: true,
    anchors: [
      make2DAnchor(idGen, cx, cy - safeR, -k, 0, k, 0, 'mirrored'),
      make2DAnchor(idGen, cx + safeR, cy, 0, -k, 0, k, 'mirrored'),
      make2DAnchor(idGen, cx, cy + safeR, k, 0, -k, 0, 'mirrored'),
      make2DAnchor(idGen, cx - safeR, cy, 0, k, 0, -k, 'mirrored'),
    ],
  };
}
