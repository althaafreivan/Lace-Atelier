import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../../geometry/pathSampler';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import type { CanonicalV7Trim1DId } from '../laceShui/presets';

export type Trim1DPresetId = CanonicalV7Trim1DId;

const VALID_PERIODS = [2, 3, 4, 5, 6, 8] as const;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function resolveExactPeriodCount(archCount: number, fallback = 3): number {
  const target = Number.isFinite(archCount) ? archCount : fallback;
  let best: number = VALID_PERIODS[0];
  let bestDist = Infinity;
  for (const p of VALID_PERIODS) {
    const d = Math.abs(p - target);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

export function resolveArtisanOpts(params: LaceShuiParams) {
  return {
    imperfection: clamp(params.organicImperfection ?? 0.45, 0, 1),
    fondMeshScale: clamp(params.fondMeshScale ?? 24, 14, 48),
    knockoutGapPx: clamp(params.knockoutGapPx ?? 1.5, 0, 6),
    flowAlignedHatch: params.flowAlignedHatch ?? true,
    openworkHoles: params.openworkHoles ?? true,
    threadWeight: clamp(params.threadWeight ?? 1.0, 0.55, 1.8),
    floralDensity: clamp(params.floralDensity ?? 0.8, 0.15, 1.0),
    vineComplexity: clamp(params.vineComplexity ?? 0.68, 0, 1),
    bridgeTulleMix: clamp(params.bridgeTulleMix ?? 0.72, 0, 1),
  };
}

export function makeAnchor(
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
    id: idGen('t1'),
    pos: { x, y },
    handleIn: { x: hxIn, y: hyIn },
    handleOut: { x: hxOut, y: hyOut },
    mode,
  };
}

export function makeLineSubPath(
  idGen: (prefix?: string) => string,
  a: Vec2,
  b: Vec2,
): SubPathData {
  return {
    closed: false,
    anchors: [makeAnchor(idGen, a.x, a.y), makeAnchor(idGen, b.x, b.y)],
  };
}

export function makeCircleSubPath(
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
      makeAnchor(idGen, cx, cy - safeR, -k, 0, k, 0, 'mirrored'),
      makeAnchor(idGen, cx + safeR, cy, 0, -k, 0, k, 'mirrored'),
      makeAnchor(idGen, cx, cy + safeR, k, 0, -k, 0, 'mirrored'),
      makeAnchor(idGen, cx - safeR, cy, 0, k, 0, -k, 'mirrored'),
    ],
  };
}

export function polyToSmoothClosedSubPath(
  poly: Vec2[],
  idGen: (prefix?: string) => string,
): SubPathData {
  const n = poly.length;
  if (n < 3) return { closed: true, anchors: [] };
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const dPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const dNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const vLen = Math.hypot(vx, vy) || 1;
    const ux = vx / vLen;
    const uy = vy / vLen;
    const hIn = Math.min(dPrev * 0.28, vLen * 0.2);
    const hOut = Math.min(dNext * 0.28, vLen * 0.2);
    anchors.push(makeAnchor(idGen, curr.x, curr.y, -ux * hIn, -uy * hIn, ux * hOut, uy * hOut, 'asymmetric'));
  }
  return { closed: true, anchors };
}

export function makeDoubleRailHeader(
  idGen: (prefix?: string) => string,
  tileWidth: number,
  yTop: number,
  yBot: number,
  rungSpacing: number,
  includeEyelets: boolean,
  picotSpacing = 0,
): { railLines: SubPathData[]; holes: SubPathData[]; picots: SubPathData[] } {
  const railLines: SubPathData[] = [
    makeLineSubPath(idGen, { x: 0, y: yTop }, { x: tileWidth, y: yTop }),
    makeLineSubPath(idGen, { x: 0, y: yBot }, { x: tileWidth, y: yBot }),
  ];
  const holes: SubPathData[] = [];
  const picots: SubPathData[] = [];

  const count = Math.max(8, Math.round(tileWidth / Math.max(12, rungSpacing)));
  const step = tileWidth / count;
  const midY = (yTop + yBot) * 0.5;
  const holeR = Math.max(1.8, Math.min(4.2, (yBot - yTop) * 0.22));

  for (let i = 0; i < count; i++) {
    const x = i * step;
    railLines.push(makeLineSubPath(idGen, { x, y: yTop }, { x, y: yBot }));
    if (includeEyelets && i % 2 === 0) {
      holes.push(makeCircleSubPath(idGen, x + step * 0.5, midY, holeR));
    }
  }

  if (picotSpacing > 0) {
    const pCount = Math.max(8, Math.round(tileWidth / picotSpacing));
    const pStep = tileWidth / pCount;
    for (let i = 0; i < pCount; i++) {
      const px = (i + 0.5) * pStep;
      picots.push(makeCircleSubPath(idGen, px, yTop - 4.2, 2.2));
    }
  }

  return { railLines, holes, picots };
}

/**
 * Stamps uniform arc-length single or double-dot picots along a scallop SubPath.
 */
export function stampUniformPicotsAlongSubPath(
  sp: SubPathData,
  spacingPx: number,
  dotRadius: number,
  normalOffset: number,
  doubleDot: boolean,
  idGen: (prefix?: string) => string,
  tileWidth?: number,
): SubPathData[] {
  const lut = buildArcLengthLUT(sp.anchors, sp.closed, 24);
  const samples = sampleUniformBySpacing(lut, Math.max(10, spacingPx), false);
  const out: SubPathData[] = [];
  for (const s of samples) {
    // Keep picots away from raw edge seam duplicate if tileWidth given
    if (tileWidth && (s.pos.x < 3 || s.pos.x > tileWidth - 3)) continue;
    const ny = s.normal.y < 0 ? -s.normal.y : s.normal.y;
    const nx = s.normal.y < 0 ? -s.normal.x : s.normal.x;
    const cx = s.pos.x + nx * normalOffset;
    const cy = s.pos.y + ny * normalOffset;
    out.push(makeCircleSubPath(idGen, cx, cy, dotRadius));
    if (doubleDot) {
      out.push(
        makeCircleSubPath(
          idGen,
          cx + nx * (dotRadius * 2.1),
          cy + ny * (dotRadius * 2.1),
          dotRadius * 0.78,
        ),
      );
    }
  }
  return out;
}

export function mergeLayerMeta(
  layers: GeneratedSubLayer[],
  fallbackColor = '#F5F0E6',
): GeneratedSubLayer[] {
  return layers.map((l) => ({
    ...l,
    fillColor: l.fillColor || fallbackColor,
    strokeColor: l.strokeColor || fallbackColor,
  }));
}
