import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  expandCalligraphicRibbon,
  jitterScalar,
  type CurvilinearHatchMode,
} from '../artisan';
import type { GeneratedSubLayer } from '../laceShui/grammarTypes';
import { createDeterministicIdGen, createPRNG, type SeededPRNG } from '../shared/prng';

export type FloralCoreGrammar =
  | 'eyelet-hole'
  | 'stamen-halo'
  | 'spiral-rosette'
  | 'crosshatch-dome'
  | 'ring-and-dots';

export type LeafShapeKind =
  | 'ovate'
  | 'lanceolate'
  | 'acanthus-lobed'
  | 'fern-paired'
  | 'tear-drop';

export type ScrollShapeKind =
  | 'c-scroll'
  | 's-scroll'
  | 'spiral-hook'
  | 'double-lyre';

export type ScrollTerminalBud = 'dot' | 'leaf' | 'mini-rosette' | 'none';

export interface FloralSpecies {
  petalCount: number;
  baseWidth: number;
  midBulge: number;
  midPos: number;
  tipSharpness: number;
  tipNotchDepth: number;
  frillAmp: number;
  tierCount: 1 | 2 | 3;
  coreGrammar: FloralCoreGrammar;
  hatchStyle: CurvilinearHatchMode;
  petalAspect: number;
}

export interface LeafSpecies {
  shape: LeafShapeKind;
  lobeCount: number;
  axisCurvature: number;
  widthRatio: number;
  negativeVeinCutout: boolean;
  hatchStyle: CurvilinearHatchMode;
}

export interface MedallionSpecies {
  spokeCount: number;
  ringCount: 1 | 2 | 3;
  trellisEyeletCount: number;
  pearlDotCluster: boolean;
  centerKind: 'eyelet-hole' | 'rosette' | 'star-cutout';
}

export interface ScrollSpecies {
  scrollType: ScrollShapeKind;
  clothoidTension: number;
  ribbonWeight: number;
  terminalBud: ScrollTerminalBud;
}

export interface MotifSpeciesPalette {
  primaryKind: 'floral' | 'medallion';
  floral: FloralSpecies;
  secondaryFloral: FloralSpecies;
  leaf: LeafSpecies;
  medallion: MedallionSpecies;
  scroll: ScrollSpecies;
  speciesTag: string;
}

export interface ParametricBuildOptions {
  center: Vec2;
  radius: number;
  rotationRad?: number;
  seed: number;
  organicImperfection?: number;
  complexity?: number;
  openworkRatio?: number;
  threadWeight?: number;
  flowAlignedHatch?: boolean;
  openworkHoles?: boolean;
  knockoutGapPx?: number;
  idGen?: (prefix?: string) => string;
}

export interface MotifGeometryBuild {
  layers: GeneratedSubLayer[];
  silhouettePolys: Vec2[][];
}

const PETAL_COUNTS = [3, 4, 5, 6, 7, 8, 10, 12] as const;
const PETAL_WEIGHTS = [0.06, 0.11, 0.24, 0.2, 0.11, 0.15, 0.07, 0.06] as const;
const CORE_GRAMMARS: readonly FloralCoreGrammar[] = [
  'eyelet-hole',
  'stamen-halo',
  'spiral-rosette',
  'crosshatch-dome',
  'ring-and-dots',
];
const HATCH_STYLES: readonly CurvilinearHatchMode[] = [
  'fan-longitudinal',
  'chevron-vein',
  'contour-inset',
];
const LEAF_SHAPES: readonly LeafShapeKind[] = [
  'ovate',
  'lanceolate',
  'acanthus-lobed',
  'fern-paired',
  'tear-drop',
];
const MEDALLION_SPOKES = [4, 6, 8, 10, 12] as const;
const SCROLL_TYPES: readonly ScrollShapeKind[] = [
  'c-scroll',
  's-scroll',
  'spiral-hook',
  'double-lyre',
];
const TERMINAL_BUDS: readonly ScrollTerminalBud[] = ['dot', 'leaf', 'mini-rosette', 'none'];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function weightedPick<T>(rng: SeededPRNG, items: readonly T[], weights: readonly number[]): T {
  const r = rng.next();
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    acc += weights[i];
    if (r <= acc) return items[i];
  }
  return items[items.length - 1];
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
    id: idGen('mg'),
    pos: { x, y },
    handleIn: { x: hxIn, y: hyIn },
    handleOut: { x: hxOut, y: hyOut },
    mode,
  };
}

function makeCircleSubPath(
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

function transformPt(pt: Vec2, center: Vec2, cos: number, sin: number): Vec2 {
  return {
    x: center.x + pt.x * cos - pt.y * sin,
    y: center.y + pt.x * sin + pt.y * cos,
  };
}

function fitClosedPolyCompact(poly: Vec2[], idGen: (prefix?: string) => string): SubPathData {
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
    anchors.push(
      makeAnchor(idGen, curr.x, curr.y, -ux * hIn, -uy * hIn, ux * hOut, uy * hOut, 'asymmetric'),
    );
  }
  return { closed: true, anchors };
}

function buildFastPetalHatch(
  origin: Vec2,
  angleRad: number,
  length: number,
  species: FloralSpecies,
  idGen: (prefix?: string) => string,
): SubPathData[] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const toWorld = (lx: number, ly: number): Vec2 => ({
    x: origin.x + lx * cos - ly * sin,
    y: origin.y + lx * sin + ly * cos,
  });
  const out: SubPathData[] = [];
  const halfW = length * species.midBulge * 0.36;
  const maxL = length * (1 - Math.max(0.08, species.tipNotchDepth * 0.85));

  if (species.hatchStyle === 'fan-longitudinal') {
    const rays = length > 55 ? 5 : 3;
    const half = (rays - 1) * 0.5;
    for (let i = 0; i < rays; i++) {
      const f = half > 0 ? (i - half) / half : 0; // -1..1
      const p0 = toWorld(length * 0.16, f * halfW * 0.18);
      const p1 = toWorld(length * species.midPos, f * halfW * 0.72);
      const p2 = toWorld(maxL * (0.86 - Math.abs(f) * 0.12), f * halfW * 0.42);
      out.push({
        closed: false,
        anchors: [makeAnchor(idGen, p0.x, p0.y), makeAnchor(idGen, p1.x, p1.y), makeAnchor(idGen, p2.x, p2.y)],
      });
    }
  } else if (species.hatchStyle === 'chevron-vein') {
    const pStart = toWorld(length * 0.16, 0);
    const pTip = toWorld(maxL * 0.84, 0);
    out.push(makeLineSubPath(idGen, pStart, pTip));
    const pairs = length > 55 ? 3 : 2;
    for (let i = 1; i <= pairs; i++) {
      const t = i / (pairs + 1);
      const bx = length * (0.18 + t * 0.54);
      const span = halfW * Math.sin(Math.PI * t) * 0.78;
      const tipX = Math.min(maxL * 0.86, bx + length * 0.13);
      out.push(makeLineSubPath(idGen, toWorld(bx, 0), toWorld(tipX, -span)));
      out.push(makeLineSubPath(idGen, toWorld(bx, 0), toWorld(tipX, span)));
    }
  } else {
    // contour-inset
    const insetScale = 0.62;
    const insetPts: Vec2[] = [
      toWorld(length * 0.22, 0),
      toWorld(length * species.midPos, -halfW * insetScale),
      toWorld(maxL * 0.78, 0),
      toWorld(length * species.midPos, halfW * insetScale),
    ];
    out.push(fitClosedPolyCompact(insetPts, idGen));
  }
  return out;
}

function buildPetalGeometry(
  origin: Vec2,
  angleRad: number,
  length: number,
  species: FloralSpecies,
  idGen: (prefix?: string) => string,
): { subPath: SubPathData; poly: Vec2[]; spine: Vec2[] } {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const toWorld = (localX: number, localY: number): Vec2 => ({
    x: origin.x + localX * cos - localY * sin,
    y: origin.y + localX * sin + localY * cos,
  });

  const baseHalfW = length * species.baseWidth * 0.5;
  const midHalfW = length * species.midBulge * 0.5;
  const midX = length * species.midPos;
  const tipX = length;
  const shoulderX = length * clamp(0.92 - species.tipSharpness * 0.16, 0.72, 0.94);
  const shoulderHalfW = midHalfW * clamp(0.76 - species.tipSharpness * 0.42, 0.2, 0.8);
  const frill = species.frillAmp * length;

  // Compact symmetric 5- or 6-anchor petal with optional tip notch
  const notch = species.tipNotchDepth > 0.03 ? length * species.tipNotchDepth : 0;
  const ctrlLocal: Vec2[] =
    notch > 0
      ? [
          { x: length * 0.08, y: 0 },
          { x: midX, y: -(midHalfW + frill) },
          { x: shoulderX, y: -shoulderHalfW },
          { x: tipX - notch, y: 0 },
          { x: shoulderX, y: shoulderHalfW },
          { x: midX, y: midHalfW + frill },
        ]
      : [
          { x: length * 0.08, y: 0 },
          { x: midX * 0.62, y: -Math.max(baseHalfW, midHalfW * 0.76) },
          { x: shoulderX, y: -(shoulderHalfW + frill * 0.6) },
          { x: tipX, y: 0 },
          { x: shoulderX, y: shoulderHalfW + frill * 0.6 },
          { x: midX * 0.62, y: Math.max(baseHalfW, midHalfW * 0.76) },
        ];

  const poly = ctrlLocal.map((p) => toWorld(p.x, p.y));
  const subPath = fitClosedPolyCompact(poly, idGen);

  const spine: Vec2[] = [
    toWorld(length * 0.1, 0),
    toWorld(length * 0.5, 0),
    toWorld(tipX - notch * 0.85, 0),
  ];

  // Expand dense polygon sample for hatch clipping
  const densePoly: Vec2[] = [];
  const sampleCount = 12;
  for (let i = 0; i < sampleCount; i++) {
    const a = (i / sampleCount) * Math.PI * 2;
    const t = 0.5 + 0.5 * Math.cos(a); // 0 base -> 1 tip
    const s = Math.sin(a);
    let halfW =
      baseHalfW * (1 - t) +
      midHalfW * Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.95 + 0.12 * (1 - species.tipSharpness));
    if (frill > 0 && t > 0.35 && t < 0.92) {
      halfW += Math.sin(t * 24) * frill * 0.35;
    }
    const rScale = t > 0.92 && notch > 0 ? 1 - species.tipNotchDepth * 0.7 : 1;
    densePoly.push(toWorld(length * (0.08 + 0.92 * t * rScale), s * halfW));
  }

  return { subPath, poly: densePoly, spine };
}

/**
 * Synthesizes a genuinely unique parametric botanical/ornamental species palette
 * strictly from the isolated `motifSpecies` gene PRNG.
 */
export function synthesizeMotifPalette(motifRng: SeededPRNG): MotifSpeciesPalette {
  const petalCount = weightedPick(motifRng, PETAL_COUNTS, PETAL_WEIGHTS);
  const tierRoll = motifRng.next();
  const tierCount: 1 | 2 | 3 = tierRoll < 0.25 ? 1 : tierRoll < 0.72 ? 2 : 3;
  const tipSharpness = motifRng.range(0.08, 0.85);
  const tipNotchDepth = tipSharpness < 0.5 && motifRng.chance(0.45) ? motifRng.range(0.06, 0.22) : 0;
  const frillAmp = motifRng.chance(0.32) ? motifRng.range(0.025, 0.075) : 0;
  const coreGrammar = motifRng.pick(CORE_GRAMMARS);
  const hatchStyle = motifRng.pick(HATCH_STYLES);

  const floral: FloralSpecies = {
    petalCount,
    baseWidth: motifRng.range(0.14, 0.34),
    midBulge: motifRng.range(0.38, 0.82),
    midPos: motifRng.range(0.42, 0.68),
    tipSharpness,
    tipNotchDepth,
    frillAmp,
    tierCount,
    coreGrammar,
    hatchStyle,
    petalAspect: motifRng.range(0.88, 1.15),
  };

  // Secondary accent blossom derives a distinct petal count and simpler tiering
  const secPetalCount =
    petalCount <= 5
      ? motifRng.pick([3, 4, 5, 6] as const)
      : motifRng.pick([4, 5, 6, 8] as const);
  const secondaryFloral: FloralSpecies = {
    petalCount: secPetalCount,
    baseWidth: motifRng.range(0.16, 0.32),
    midBulge: motifRng.range(0.4, 0.76),
    midPos: motifRng.range(0.45, 0.66),
    tipSharpness: motifRng.range(0.12, 0.78),
    tipNotchDepth: motifRng.chance(0.3) ? motifRng.range(0.05, 0.16) : 0,
    frillAmp: 0,
    tierCount: motifRng.chance(0.55) ? 2 : 1,
    coreGrammar: motifRng.pick(CORE_GRAMMARS),
    hatchStyle: motifRng.pick(HATCH_STYLES),
    petalAspect: 1,
  };

  const leafShape = motifRng.pick(LEAF_SHAPES);
  const leaf: LeafSpecies = {
    shape: leafShape,
    lobeCount: leafShape === 'acanthus-lobed' ? motifRng.int(3, 5) : leafShape === 'fern-paired' ? motifRng.int(3, 5) : motifRng.int(1, 3),
    axisCurvature: motifRng.range(-0.36, 0.36),
    widthRatio: leafShape === 'lanceolate' ? motifRng.range(0.22, 0.34) : motifRng.range(0.34, 0.56),
    negativeVeinCutout: motifRng.chance(0.62),
    hatchStyle: motifRng.pick(['chevron-vein', 'fan-longitudinal'] as const),
  };

  const medallion: MedallionSpecies = {
    spokeCount: motifRng.pick(MEDALLION_SPOKES),
    ringCount: motifRng.int(1, 3) as 1 | 2 | 3,
    trellisEyeletCount: motifRng.int(4, 10),
    pearlDotCluster: motifRng.chance(0.68),
    centerKind: motifRng.pick(['eyelet-hole', 'rosette', 'star-cutout'] as const),
  };

  const scrollType = motifRng.pick(SCROLL_TYPES);
  const scroll: ScrollSpecies = {
    scrollType,
    clothoidTension: motifRng.range(0.75, 1.48),
    ribbonWeight: motifRng.range(0.78, 1.2),
    terminalBud: motifRng.pick(TERMINAL_BUDS),
  };

  const primaryKind: 'floral' | 'medallion' = motifRng.chance(0.24) ? 'medallion' : 'floral';
  const tipLabel = tipNotchDepth > 0.03 ? 'notched' : tipSharpness > 0.55 ? 'lancet' : frillAmp > 0.02 ? 'frilled' : 'rounded';
  const speciesTag =
    primaryKind === 'medallion'
      ? `med-${medallion.spokeCount}s-r${medallion.ringCount}-${medallion.centerKind}|leaf-${leaf.shape}|${scroll.scrollType}`
      : `fl-${petalCount}p-${tipLabel}-t${tierCount}-${coreGrammar}|leaf-${leaf.shape}|${scroll.scrollType}`;

  return {
    primaryKind,
    floral,
    secondaryFloral,
    leaf,
    medallion,
    scroll,
    speciesTag,
  };
}

/**
 * Builds a multi-tier parametric floral species with curvilinear hatching,
 * semantic auto-knockout between tiers, and a species-defined center grammar.
 */
export function buildParametricFloral(
  species: FloralSpecies,
  opts: ParametricBuildOptions,
): MotifGeometryBuild {
  const idGen = opts.idGen ?? createDeterministicIdGen(opts.seed, 'pf');
  const imp = clamp(opts.organicImperfection ?? 0.45, 0, 1);
  const complexity = clamp(opts.complexity ?? 0.6, 0, 1);
  const openwork = clamp(opts.openworkRatio ?? 0.5, 0, 1);
  const tw = clamp(opts.threadWeight ?? 1.0, 0.55, 1.8);
  const enableHatch = opts.flowAlignedHatch ?? true;
  const enableHoles = opts.openworkHoles ?? true;
  const gap = clamp(opts.knockoutGapPx ?? 1.5, 0, 6);
  const baseRot = opts.rotationRad ?? 0;

  const layers: GeneratedSubLayer[] = [];
  const silhouettePolys: Vec2[][] = [];

  const tierScales =
    species.tierCount === 3
      ? [1.0, 0.68, 0.42]
      : species.tierCount === 2
        ? [1.0, 0.66]
        : [1.0];

  const tierRotOffset = (Math.PI * 2) / species.petalCount * 0.5;

  for (let t = 0; t < tierScales.length; t++) {
    const scale = tierScales[t];
    const petalSp: SubPathData[] = [];
    const hatchSp: SubPathData[] = [];
    const tierElevation = 0.72 + t * 0.11;
    const isOuter = t === 0;
    const shouldHatch = enableHatch && isOuter;

    const floralRng = createPRNG(opts.seed + t * 97);
    for (let i = 0; i < species.petalCount; i++) {
      const angBase = baseRot + (i / species.petalCount) * Math.PI * 2 + t * tierRotOffset;
      const ang = angBase + floralRng.signed() * 0.055 * imp;
      const len = jitterScalar(opts.radius * scale, 0.06, floralRng, imp);
      const built = buildPetalGeometry(opts.center, ang, Math.max(8, len), species, idGen);
      petalSp.push(built.subPath);
      if (isOuter) silhouettePolys.push(built.poly);

      if (shouldHatch && len > 20) {
        hatchSp.push(...buildFastPetalHatch(opts.center, ang, len, species, idGen));
      }
    }

    layers.push({
      id: idGen(`pfT${t}`),
      name: `Floral Tier ${t + 1}`,
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: isOuter ? gap : Math.max(0.8, gap * 0.7),
      elevation: tierElevation,
      threadRoundness: 0.92,
      fillEnabled: true,
      fillColor: t === tierScales.length - 1 ? '#FFFFFF' : '#F6F2EA',
      fillOpacity: 0.94,
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: (isOuter ? 2.8 : 2.2) * tw,
      opacity: 1,
      subPaths: petalSp,
    });

    if (hatchSp.length > 0) {
      layers.push({
        id: idGen(`pfH${t}`),
        name: `Floral Hatch ${t + 1}`,
        role: 'botanical',
        booleanOp: 'add',
        semanticRole: 'motif',
        knockoutBelow: false,
        elevation: Math.min(1, tierElevation + 0.04),
        threadRoundness: 0.72,
        fillEnabled: false,
        fillColor: '#FFFFFF',
        fillOpacity: 0,
        strokeEnabled: true,
        strokeColor: '#EFE9DC',
        strokeWidth: 1.35 * tw,
        opacity: 0.8,
        subPaths: hatchSp,
      });
    }
  }

  // Core grammar
  const coreR = Math.max(5, opts.radius * (0.2 + complexity * 0.05));
  const holeSubPaths: SubPathData[] = [];
  const coreMotifPaths: SubPathData[] = [];

  if (species.coreGrammar === 'eyelet-hole' && enableHoles) {
    holeSubPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * (0.72 + openwork * 0.28)));
    coreMotifPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * (0.72 + openwork * 0.28)));
  } else if (species.coreGrammar === 'stamen-halo') {
    const count = Math.max(5, Math.min(10, Math.round(species.petalCount * 1.2)));
    for (let i = 0; i < count; i++) {
      const a = baseRot + (i / count) * Math.PI * 2;
      const sx = opts.center.x + Math.cos(a) * coreR * 0.95;
      const sy = opts.center.y + Math.sin(a) * coreR * 0.95;
      coreMotifPaths.push(makeLineSubPath(idGen, opts.center, { x: sx, y: sy }));
      coreMotifPaths.push(makeCircleSubPath(idGen, sx, sy, Math.max(1.8, opts.radius * 0.045)));
    }
    if (enableHoles && openwork > 0.35) {
      holeSubPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * 0.36));
    }
  } else if (species.coreGrammar === 'spiral-rosette') {
    const pts: Vec2[] = [];
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = baseRot + t * Math.PI * 3.4;
      const r = coreR * 0.95 * t;
      pts.push({ x: opts.center.x + Math.cos(a) * r, y: opts.center.y + Math.sin(a) * r });
    }
    const spAnchors = pts.map((p) => makeAnchor(idGen, p.x, p.y));
    coreMotifPaths.push({ closed: false, anchors: spAnchors });
  } else if (species.coreGrammar === 'crosshatch-dome') {
    coreMotifPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * 0.85));
    const lines = 3;
    for (let i = -lines + 1; i < lines; i++) {
      const off = (i / lines) * coreR * 0.72;
      const span = Math.sqrt(Math.max(0, coreR * coreR * 0.7 - off * off));
      coreMotifPaths.push(
        makeLineSubPath(
          idGen,
          { x: opts.center.x - span, y: opts.center.y + off },
          { x: opts.center.x + span, y: opts.center.y + off },
        ),
      );
    }
  } else {
    // ring-and-dots
    coreMotifPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * 0.78));
    const dotCount = 6;
    for (let i = 0; i < dotCount; i++) {
      const a = baseRot + (i / dotCount) * Math.PI * 2;
      coreMotifPaths.push(
        makeCircleSubPath(
          idGen,
          opts.center.x + Math.cos(a) * coreR * 1.15,
          opts.center.y + Math.sin(a) * coreR * 1.15,
          Math.max(1.6, coreR * 0.2),
        ),
      );
    }
    if (enableHoles && openwork > 0.25) {
      holeSubPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, coreR * 0.45));
    }
  }

  if (coreMotifPaths.length > 0) {
    layers.push({
      id: idGen('pfCore'),
      name: 'Floral Core',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.96,
      threadRoundness: 0.96,
      fillEnabled: species.coreGrammar !== 'eyelet-hole',
      fillColor: '#FFFFFF',
      fillOpacity: species.coreGrammar === 'crosshatch-dome' ? 0.55 : 0.95,
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 2.2 * tw,
      opacity: 1,
      subPaths: coreMotifPaths,
    });
  }

  if (holeSubPaths.length > 0) {
    layers.push({
      id: idGen('pfHole'),
      name: 'Floral Core Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      punchThroughFond: true,
      knockoutBelow: false,
      elevation: 0,
      threadRoundness: 0.9,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 1.9 * tw,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  return { layers, silhouettePolys };
}

/**
 * Builds a parametric foliage/leaf species with optional negative-space vein cutouts.
 */
export function buildParametricLeaf(
  species: LeafSpecies,
  opts: ParametricBuildOptions,
): MotifGeometryBuild {
  const idGen = opts.idGen ?? createDeterministicIdGen(opts.seed, 'pl');
  const tw = clamp(opts.threadWeight ?? 1.0, 0.55, 1.8);
  const enableHatch = opts.flowAlignedHatch ?? true;
  const enableHoles = opts.openworkHoles ?? true;
  const openwork = clamp(opts.openworkRatio ?? 0.5, 0, 1);
  const gap = clamp(opts.knockoutGapPx ?? 1.5, 0, 6);
  const rot = opts.rotationRad ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const len = Math.max(18, opts.radius * 1.45);
  const halfW = len * species.widthRatio * 0.55;

  const layers: GeneratedSubLayer[] = [];
  const silhouettePolys: Vec2[][] = [];
  const subPaths: SubPathData[] = [];
  const holePaths: SubPathData[] = [];
  const hatchPaths: SubPathData[] = [];

  if (species.shape === 'fern-paired') {
    const pairs = Math.max(2, Math.min(4, species.lobeCount));
    const spine: Vec2[] = [];
    for (let i = 0; i <= pairs; i++) {
      const t = i / pairs;
      const lx = (t - 0.35) * len;
      const ly = Math.sin(t * Math.PI) * len * species.axisCurvature * 0.32;
      spine.push(transformPt({ x: lx, y: ly }, opts.center, cos, sin));
    }
    subPaths.push({ closed: false, anchors: spine.map((p) => makeAnchor(idGen, p.x, p.y)) });

    for (let i = 0; i < pairs; i++) {
      const t = (i + 0.35) / pairs;
      const baseX = (t - 0.35) * len;
      const baseY = Math.sin(t * Math.PI) * len * species.axisCurvature * 0.32;
      const leafletLen = len * (0.34 - t * 0.14);
      for (const side of [-1, 1]) {
        const la = rot + side * 0.92;
        const lp0 = transformPt({ x: baseX, y: baseY }, opts.center, cos, sin);
        const lCos = Math.cos(la);
        const lSin = Math.sin(la);
        const localPoly: Vec2[] = [
          { x: 0, y: 0 },
          { x: leafletLen * 0.45, y: -leafletLen * 0.24 },
          { x: leafletLen, y: 0 },
          { x: leafletLen * 0.45, y: leafletLen * 0.24 },
        ];
        const worldPoly = localPoly.map((p) => ({
          x: lp0.x + p.x * lCos - p.y * lSin,
          y: lp0.y + p.x * lSin + p.y * lCos,
        }));
        subPaths.push(fitClosedPolyCompact(worldPoly, idGen));
        silhouettePolys.push(worldPoly);
      }
    }
  } else {
    const pts: Vec2[] = [];
    const segs = species.shape === 'acanthus-lobed' ? 10 : 6;
    const spine: Vec2[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const lx = (t - 0.35) * len;
      const ly = Math.sin(t * Math.PI) * len * species.axisCurvature * 0.35;
      spine.push(transformPt({ x: lx, y: ly }, opts.center, cos, sin));
    }

    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const t = 0.5 + 0.5 * Math.cos(a);
      const side = Math.sin(a) >= 0 ? 1 : -1;
      const env =
        species.shape === 'tear-drop'
          ? Math.sin(Math.PI * Math.pow(t, 1.35))
          : Math.sin(Math.PI * Math.pow(t, 0.72));
      const lobeMod =
        species.shape === 'acanthus-lobed'
          ? 0.74 + 0.28 * Math.abs(Math.sin(t * Math.PI * species.lobeCount))
          : 1;
      const curveY = Math.sin(t * Math.PI) * len * species.axisCurvature * 0.35;
      const lx = (t - 0.35) * len;
      const ly = curveY + side * Math.abs(Math.sin(a)) * halfW * env * lobeMod;
      pts.push(transformPt({ x: lx, y: ly }, opts.center, cos, sin));
    }

    subPaths.push(fitClosedPolyCompact(pts, idGen));
    silhouettePolys.push(pts);

    if (enableHatch) {
      hatchPaths.push({ closed: false, anchors: spine.map((p) => makeAnchor(idGen, p.x, p.y)) });
      const veinPairs = 3;
      for (let v = 1; v <= veinPairs; v++) {
        const t = v / (veinPairs + 1);
        const bx = (t - 0.35) * len;
        const by = Math.sin(t * Math.PI) * len * species.axisCurvature * 0.35;
        const span = halfW * Math.sin(Math.PI * t) * 0.68;
        hatchPaths.push(
          makeLineSubPath(
            idGen,
            transformPt({ x: bx, y: by }, opts.center, cos, sin),
            transformPt({ x: bx + len * 0.12, y: by - span }, opts.center, cos, sin),
          ),
        );
        hatchPaths.push(
          makeLineSubPath(
            idGen,
            transformPt({ x: bx, y: by }, opts.center, cos, sin),
            transformPt({ x: bx + len * 0.12, y: by + span }, opts.center, cos, sin),
          ),
        );
      }
    }

    if (enableHoles && species.negativeVeinCutout && openwork > 0.22) {
      const mid = transformPt({ x: len * 0.14, y: len * species.axisCurvature * 0.2 }, opts.center, cos, sin);
      holePaths.push(makeCircleSubPath(idGen, mid.x, mid.y, Math.max(2.2, halfW * 0.26 * (0.7 + openwork * 0.4))));
    }
  }

  layers.push({
    id: idGen('plBody'),
    name: `Leaf (${species.shape})`,
    role: 'botanical',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: Math.max(0.9, gap * 0.85),
    elevation: 0.76,
    threadRoundness: 0.88,
    fillEnabled: true,
    fillColor: '#F5F0E6',
    fillOpacity: 0.9,
    strokeEnabled: true,
    strokeColor: '#FFFFFF',
    strokeWidth: 2.2 * tw,
    opacity: 1,
    subPaths,
  });

  if (hatchPaths.length > 0) {
    layers.push({
      id: idGen('plHatch'),
      name: 'Leaf Veins',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.82,
      threadRoundness: 0.72,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 1.3 * tw,
      opacity: 0.78,
      subPaths: hatchPaths,
    });
  }

  if (holePaths.length > 0) {
    layers.push({
      id: idGen('plHole'),
      name: 'Leaf Vein Cutouts',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      punchThroughFond: true,
      knockoutBelow: false,
      elevation: 0,
      threadRoundness: 0.9,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 1.6 * tw,
      opacity: 1,
      subPaths: holePaths,
    });
  }

  return { layers, silhouettePolys };
}

/**
 * Builds a geometric/guipure medallion species with radial spokes, concentric rings,
 * trellis eyelets, and optional pearl dot clusters.
 */
export function buildParametricMedallion(
  species: MedallionSpecies,
  opts: ParametricBuildOptions,
): MotifGeometryBuild {
  const idGen = opts.idGen ?? createDeterministicIdGen(opts.seed, 'pm');
  const tw = clamp(opts.threadWeight ?? 1.0, 0.55, 1.8);
  const enableHoles = opts.openworkHoles ?? true;
  const gap = clamp(opts.knockoutGapPx ?? 1.5, 0, 6);
  const rot = opts.rotationRad ?? 0;

  const layers: GeneratedSubLayer[] = [];
  const outerCircle = makeCircleSubPath(idGen, opts.center.x, opts.center.y, opts.radius);
  const outerPoly: Vec2[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    outerPoly.push({
      x: opts.center.x + Math.cos(a) * opts.radius,
      y: opts.center.y + Math.sin(a) * opts.radius,
    });
  }

  const ringPaths: SubPathData[] = [outerCircle];
  const spokePaths: SubPathData[] = [];
  const holePaths: SubPathData[] = [];
  const pearlPaths: SubPathData[] = [];

  for (let rIdx = 1; rIdx <= species.ringCount; rIdx++) {
    const rr = opts.radius * (1 - rIdx * (0.58 / species.ringCount));
    if (rr > 5) ringPaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, rr));
  }

  for (let i = 0; i < species.spokeCount; i++) {
    const a = rot + (i / species.spokeCount) * Math.PI * 2;
    const pInner = {
      x: opts.center.x + Math.cos(a) * opts.radius * 0.22,
      y: opts.center.y + Math.sin(a) * opts.radius * 0.22,
    };
    const pOuter = {
      x: opts.center.x + Math.cos(a) * opts.radius * 0.98,
      y: opts.center.y + Math.sin(a) * opts.radius * 0.98,
    };
    spokePaths.push(makeLineSubPath(idGen, pInner, pOuter));
  }

  if (enableHoles) {
    const eyeR = Math.max(2.2, opts.radius * 0.11);
    const orbitR = opts.radius * 0.68;
    for (let i = 0; i < species.trellisEyeletCount; i++) {
      const a = rot + ((i + 0.5) / species.trellisEyeletCount) * Math.PI * 2;
      const ex = opts.center.x + Math.cos(a) * orbitR;
      const ey = opts.center.y + Math.sin(a) * orbitR;
      holePaths.push(makeCircleSubPath(idGen, ex, ey, eyeR));
    }
    if (species.centerKind === 'eyelet-hole' || species.centerKind === 'star-cutout') {
      holePaths.push(makeCircleSubPath(idGen, opts.center.x, opts.center.y, opts.radius * 0.2));
    }
  }

  if (species.pearlDotCluster) {
    const dotCount = Math.min(12, species.spokeCount);
    for (let i = 0; i < dotCount; i++) {
      const a = rot + (i / dotCount) * Math.PI * 2;
      pearlPaths.push(
        makeCircleSubPath(
          idGen,
          opts.center.x + Math.cos(a) * (opts.radius + 4.5),
          opts.center.y + Math.sin(a) * (opts.radius + 4.5),
          Math.max(1.8, opts.radius * 0.048),
        ),
      );
    }
  }

  layers.push({
    id: idGen('pmFrame'),
    name: 'Medallion Frame',
    role: 'botanical',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: gap,
    elevation: 0.88,
    threadRoundness: 0.94,
    fillEnabled: true,
    fillColor: '#F5F0E6',
    fillOpacity: 0.24,
    strokeEnabled: true,
    strokeColor: '#FFFFFF',
    strokeWidth: 3.1 * tw,
    opacity: 1,
    subPaths: [...ringPaths, ...spokePaths],
  });

  if (pearlPaths.length > 0) {
    layers.push({
      id: idGen('pmPearls'),
      name: 'Medallion Pearls',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.94,
      threadRoundness: 0.98,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: pearlPaths,
    });
  }

  if (holePaths.length > 0) {
    layers.push({
      id: idGen('pmHoles'),
      name: 'Medallion Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      punchThroughFond: true,
      knockoutBelow: false,
      elevation: 0,
      threadRoundness: 0.9,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 1.8 * tw,
      opacity: 1,
      subPaths: holePaths,
    });
  }

  return { layers, silhouettePolys: [outerPoly] };
}

/**
 * Builds an ornamental calligraphic scroll (C, S, spiral-hook, or double-lyre)
 * using Euler-like tension curves expanded via calligraphicRibbon.
 */
export function buildParametricScroll(
  species: ScrollSpecies,
  opts: ParametricBuildOptions,
): MotifGeometryBuild {
  const idGen = opts.idGen ?? createDeterministicIdGen(opts.seed, 'ps');
  const tw = clamp(opts.threadWeight ?? 1.0, 0.55, 1.8) * species.ribbonWeight;
  const gap = clamp(opts.knockoutGapPx ?? 1.5, 0, 6);
  const rot = opts.rotationRad ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const r = Math.max(14, opts.radius);
  const tension = species.clothoidTension;

  const makeSpine = (sign: number): Vec2[] => {
    const pts: Vec2[] = [];
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let lx = 0;
      let ly = 0;
      if (species.scrollType === 'c-scroll' || species.scrollType === 'double-lyre') {
        const ang = (t - 0.5) * Math.PI * 1.45 * tension;
        const rad = r * (0.95 - 0.35 * Math.abs(t - 0.5) * 2);
        lx = Math.sin(ang) * rad * sign;
        ly = -Math.cos(ang) * rad * 0.72;
      } else if (species.scrollType === 's-scroll') {
        lx = (t - 0.5) * r * 1.9;
        ly = Math.sin((t - 0.5) * Math.PI * 2) * r * 0.42 * tension * sign;
      } else {
        const ang = t * Math.PI * 2.15 * tension;
        const rad = r * (0.95 - t * 0.72);
        lx = Math.cos(ang) * rad * sign;
        ly = Math.sin(ang) * rad * 0.85;
      }
      pts.push(transformPt({ x: lx, y: ly }, opts.center, cos, sin));
    }
    return pts;
  };

  const ribbons: SubPathData[] = [];
  const buds: SubPathData[] = [];

  const spines = species.scrollType === 'double-lyre' ? [makeSpine(1), makeSpine(-1)] : [makeSpine(1)];
  for (const sp of spines) {
    const rib = expandCalligraphicRibbon(sp, {
      maxWidth: 4.4 * tw,
      minWidthRatio: 0.32,
      curvatureSwell: 0.25,
      organicDrift: 0.04 * (opts.organicImperfection ?? 0.45),
      seed: opts.seed,
      fitTolerancePx: 1.4,
      idGen,
    });
    ribbons.push(...rib.subPaths);
    const tip = sp[sp.length - 1];
    if (species.terminalBud === 'dot') {
      buds.push(makeCircleSubPath(idGen, tip.x, tip.y, Math.max(2.1, r * 0.075)));
    } else if (species.terminalBud === 'mini-rosette') {
      buds.push(makeCircleSubPath(idGen, tip.x, tip.y, Math.max(2.6, r * 0.095)));
    } else if (species.terminalBud === 'leaf') {
      buds.push(
        fitClosedPolyCompact(
          [
            tip,
            { x: tip.x + 5, y: tip.y - 3 },
            { x: tip.x + 11, y: tip.y },
            { x: tip.x + 5, y: tip.y + 3 },
          ],
          idGen,
        ),
      );
    }
  }

  const layers: GeneratedSubLayer[] = [
    {
      id: idGen('psRib'),
      name: `Scroll (${species.scrollType})`,
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: Math.max(0.8, gap * 0.72),
      elevation: 0.68,
      threadRoundness: 0.88,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: [...ribbons, ...buds],
    },
  ];

  return { layers, silhouettePolys: [] };
}
