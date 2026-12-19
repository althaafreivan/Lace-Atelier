import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import type { GeneratedSubLayer } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import { expandCalligraphicRibbon } from './calligraphicRibbon';
import { generateCurvilinearHatch } from './curvilinearHatch';
import {
  breakMirrorSymmetry,
  jitterPetalParams,
  type PetalJitterResult,
} from './microAsymmetry';

export interface BaseMotifOptions {
  center: Vec2;
  radius: number;
  rotationRad?: number;
  seed?: number;
  organicImperfection?: number;
  threadWeight?: number;
  hatchPitchPx?: number;
  enableHatch?: boolean;
  enableHoles?: boolean;
  knockoutGapPx?: number;
  threadColor?: string;
  idGen?: (prefix?: string) => string;
}

export interface MotifBuildResult {
  layers: GeneratedSubLayer[];
  silhouettePolys: Vec2[][];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface LayeredBlossomOptions extends BaseMotifOptions {
  petalCount?: number;
  centerStyle?: 'eyelet' | 'stamen';
}

export interface LotusClusterOptions extends BaseMotifOptions {
  /** Number of petals in the back/middle/front tiers (default 5) */
  backPetalCount?: number;
}

export interface BellflowerOptions extends BaseMotifOptions {
  /** Subtle droop curve length multiplier (default 0.9) */
  stemLengthRatio?: number;
}

export interface AcanthusLeafOptions extends BaseMotifOptions {
  /** Number of paired lateral lobes (default 3) */
  lobeCount?: number;
}

export interface ClothoidSprigOptions extends BaseMotifOptions {
  /** Curvature ramp controlling how tightly the spiral curls (default 1.0) */
  curlStrength?: number;
  /** Number of side leaves/buds spaced by golden ratio (default 6) */
  budCount?: number;
}

const PHI = 1.618033988749895;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeCircleSubPath(
  cx: number,
  cy: number,
  r: number,
  idGen: (prefix?: string) => string,
): SubPathData {
  const safeR = Math.max(0.4, r);
  const k = 0.5522847498 * safeR;
  return {
    closed: true,
    anchors: [
      {
        id: idGen('mc'),
        pos: { x: cx, y: cy - safeR },
        handleIn: { x: -k, y: 0 },
        handleOut: { x: k, y: 0 },
        mode: 'mirrored',
      },
      {
        id: idGen('mc'),
        pos: { x: cx + safeR, y: cy },
        handleIn: { x: 0, y: -k },
        handleOut: { x: 0, y: k },
        mode: 'mirrored',
      },
      {
        id: idGen('mc'),
        pos: { x: cx, y: cy + safeR },
        handleIn: { x: k, y: 0 },
        handleOut: { x: -k, y: 0 },
        mode: 'mirrored',
      },
      {
        id: idGen('mc'),
        pos: { x: cx - safeR, y: cy },
        handleIn: { x: 0, y: k },
        handleOut: { x: 0, y: -k },
        mode: 'mirrored',
      },
    ],
  };
}

function polyToSmoothClosedSubPath(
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
    const hIn = Math.min(dPrev * 0.3, vLen * 0.22);
    const hOut = Math.min(dNext * 0.3, vLen * 0.22);
    anchors.push({
      id: idGen('mp'),
      pos: { x: curr.x, y: curr.y },
      handleIn: { x: -ux * hIn, y: -uy * hIn },
      handleOut: { x: ux * hOut, y: uy * hOut },
      mode: 'asymmetric',
    });
  }
  return { closed: true, anchors };
}

/**
 * Generates an organic petal contour starting and ending at the petal base
 * so closed-loop calligraphic ribbons taper naturally into the base attachment.
 */
function buildPetalPolygonAndSpine(
  origin: Vec2,
  angleRad: number,
  length: number,
  halfWidth: number,
  profile: 'obovate' | 'pointed' | 'lotus',
  jitter: PetalJitterResult,
  samplesPerSide = 11,
): { poly: Vec2[]; spine: Vec2[] } {
  const effAngle = angleRad + jitter.angleOffsetRad;
  const effLen = Math.max(4, length * jitter.lengthScale);
  const effHalfW = Math.max(2, halfWidth * jitter.widthScale);
  const cos = Math.cos(effAngle);
  const sin = Math.sin(effAngle);
  const nx = -sin;
  const ny = cos;

  const toWorld = (along: number, across: number): Vec2 => ({
    x: origin.x + cos * along + nx * across,
    y: origin.y + sin * along + ny * across,
  });

  const widthAt = (t: number): number => {
    const u = clamp(t, 0, 1);
    if (profile === 'pointed') {
      return effHalfW * Math.sin(Math.PI * Math.pow(u, 0.85)) * (1 - 0.12 * u);
    }
    if (profile === 'lotus') {
      return effHalfW * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.82);
    }
    // obovate rounded floral petal
    return effHalfW * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.72);
  };

  const bendAt = (t: number): number => {
    return effLen * (jitter.stemBend * Math.sin(Math.PI * t) + jitter.tipSkew * t * t);
  };

  const leftSide: Vec2[] = [];
  const rightSide: Vec2[] = [];
  const spine: Vec2[] = [];

  for (let i = 0; i <= samplesPerSide; i++) {
    const t = i / samplesPerSide;
    const along = t * effLen;
    const bend = bendAt(t);
    const w = i === 0 ? effHalfW * 0.12 : i === samplesPerSide ? 0 : widthAt(t);
    spine.push(toWorld(along, bend));
    leftSide.push(toWorld(along, bend + w));
    if (i > 0 && i < samplesPerSide) {
      rightSide.push(toWorld(along, bend - w));
    } else if (i === 0) {
      rightSide.push(toWorld(along, bend - w));
    }
  }

  const poly: Vec2[] = [...leftSide, ...rightSide.reverse()];
  return { poly, spine };
}

function computeBBoxFromLayers(
  layers: GeneratedSubLayer[],
  fallbackCenter: Vec2,
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const layer of layers) {
    for (const sp of layer.subPaths) {
      for (const a of sp.anchors) {
        if (a.pos.x < minX) minX = a.pos.x;
        if (a.pos.y < minY) minY = a.pos.y;
        if (a.pos.x > maxX) maxX = a.pos.x;
        if (a.pos.y > maxY) maxY = a.pos.y;
      }
    }
  }
  if (!Number.isFinite(minX)) {
    return {
      minX: fallbackCenter.x,
      minY: fallbackCenter.y,
      maxX: fallbackCenter.x,
      maxY: fallbackCenter.y,
    };
  }
  return { minX, minY, maxX, maxY };
}

function resolveBase(opts: BaseMotifOptions, scope: string) {
  const seed = opts.seed ?? 1337;
  const rng = createPRNG(seed);
  const noise = createPeriodicNoise(seed);
  const idGen = opts.idGen ?? createDeterministicIdGen(seed, scope);
  const imperfection = clamp(opts.organicImperfection ?? 0.45, 0, 1);
  const wScale = clamp(opts.threadWeight ?? 1.0, 0.5, 2.0);
  const hatchPitchPx = clamp(opts.hatchPitchPx ?? 4.6, 2.5, 10.0);
  const enableHatch = opts.enableHatch ?? true;
  const enableHoles = opts.enableHoles ?? true;
  const knockoutGapPx = clamp(opts.knockoutGapPx ?? 1.4, 0, 6);
  const threadColor = opts.threadColor ?? '#F5F0E6';
  const radius = Math.max(10, Number.isFinite(opts.radius) ? opts.radius : 42);
  const rotationRad = Number.isFinite(opts.rotationRad ?? 0) ? (opts.rotationRad ?? 0) : 0;

  return {
    seed,
    rng,
    noise,
    idGen,
    imperfection,
    wScale,
    hatchPitchPx,
    enableHatch,
    enableHoles,
    knockoutGapPx,
    threadColor,
    radius,
    rotationRad,
  };
}

/**
 * 1. Layered 5/6/7-petal blossom with outer + inner knocked-out petal rings,
 * flow-aligned curvilinear hatching, tapered calligraphic cordonnet rims,
 * and an eyelet cutout or radial stamen cluster at the center.
 */
export function buildLayeredBlossom(opts: LayeredBlossomOptions): MotifBuildResult {
  const ctx = resolveBase(opts, 'blsm');
  const petalCount = Math.max(5, Math.min(7, Math.round(opts.petalCount ?? 5)));
  const centerStyle = opts.centerStyle ?? 'eyelet';
  const cordW = Math.max(1.8, 3.0 * ctx.wScale);

  const outerBaseSubPaths: SubPathData[] = [];
  const outerHatchSubPaths: SubPathData[] = [];
  const outerRimSubPaths: SubPathData[] = [];
  const innerBaseSubPaths: SubPathData[] = [];
  const innerHatchSubPaths: SubPathData[] = [];
  const innerRimSubPaths: SubPathData[] = [];
  const centerMotifSubPaths: SubPathData[] = [];
  const holeSubPaths: SubPathData[] = [];
  const silhouettePolys: Vec2[][] = [];

  // Outer petal ring
  for (let i = 0; i < petalCount; i++) {
    const baseAngle = ctx.rotationRad + (i / petalCount) * Math.PI * 2;
    const jitter = jitterPetalParams(i, petalCount, ctx.rng, ctx.imperfection);
    const baseOffset = ctx.radius * 0.14;
    const origin: Vec2 = {
      x: opts.center.x + Math.cos(baseAngle) * baseOffset,
      y: opts.center.y + Math.sin(baseAngle) * baseOffset,
    };
    const { poly, spine } = buildPetalPolygonAndSpine(
      origin,
      baseAngle,
      ctx.radius * 0.86,
      ctx.radius * (Math.PI / petalCount) * 0.72,
      'obovate',
      jitter,
      10,
    );
    silhouettePolys.push(poly);
    outerBaseSubPaths.push(polyToSmoothClosedSubPath(poly, ctx.idGen));

    if (ctx.enableHatch) {
      const hatch = generateCurvilinearHatch(poly, spine, {
        mode: 'fan-longitudinal',
        pitchPx: ctx.hatchPitchPx,
        cordonnetWidth: cordW,
        idGen: ctx.idGen,
      });
      outerHatchSubPaths.push(...hatch.subPaths);
    }

    const rim = expandCalligraphicRibbon(poly, {
      maxWidth: cordW,
      minWidthRatio: 0.34,
      curvatureSwell: 0.24,
      organicDrift: 0.05,
      closedLoop: true,
      seed: ctx.seed + i * 17,
      noiseField: ctx.noise,
      noisePhase: i * 0.17,
      fitTolerancePx: 0.85,
      idGen: ctx.idGen,
    });
    outerRimSubPaths.push(...rim.subPaths);
  }

  // Inner rotated petal ring (knocks out outer ring underneath)
  const innerCount = petalCount;
  const innerRot = ctx.rotationRad + Math.PI / innerCount;
  for (let i = 0; i < innerCount; i++) {
    const baseAngle = innerRot + (i / innerCount) * Math.PI * 2;
    const jitter = jitterPetalParams(i + petalCount, innerCount * 2, ctx.rng, ctx.imperfection);
    const baseOffset = ctx.radius * 0.12;
    const origin: Vec2 = {
      x: opts.center.x + Math.cos(baseAngle) * baseOffset,
      y: opts.center.y + Math.sin(baseAngle) * baseOffset,
    };
    const { poly, spine } = buildPetalPolygonAndSpine(
      origin,
      baseAngle,
      ctx.radius * 0.54,
      ctx.radius * (Math.PI / innerCount) * 0.56,
      'obovate',
      jitter,
      9,
    );
    innerBaseSubPaths.push(polyToSmoothClosedSubPath(poly, ctx.idGen));

    if (ctx.enableHatch) {
      const hatch = generateCurvilinearHatch(poly, spine, {
        mode: 'fan-longitudinal',
        pitchPx: Math.max(3.0, ctx.hatchPitchPx * 0.85),
        cordonnetWidth: cordW * 0.85,
        idGen: ctx.idGen,
      });
      innerHatchSubPaths.push(...hatch.subPaths);
    }

    const rim = expandCalligraphicRibbon(poly, {
      maxWidth: cordW * 0.9,
      minWidthRatio: 0.34,
      curvatureSwell: 0.22,
      organicDrift: 0.05,
      closedLoop: true,
      seed: ctx.seed + 100 + i * 19,
      noiseField: ctx.noise,
      noisePhase: i * 0.21 + 0.3,
      fitTolerancePx: 0.85,
      idGen: ctx.idGen,
    });
    innerRimSubPaths.push(...rim.subPaths);
  }

  // Center detail: eyelet cutout or radial stamens
  const centerR = ctx.radius * 0.17;
  if (centerStyle === 'eyelet' && ctx.enableHoles) {
    centerMotifSubPaths.push(makeCircleSubPath(opts.center.x, opts.center.y, centerR * 1.25, ctx.idGen));
    holeSubPaths.push(makeCircleSubPath(opts.center.x, opts.center.y, centerR * 0.72, ctx.idGen));
  } else {
    const stamenCount = petalCount + 2;
    for (let s = 0; s < stamenCount; s++) {
      const ang = ctx.rotationRad + (s / stamenCount) * Math.PI * 2 + ctx.rng.signed() * 0.08 * ctx.imperfection;
      const len = centerR * (1.2 + ctx.rng.range(-0.15, 0.25) * ctx.imperfection);
      const midAngle = ang + ctx.rng.signed() * 0.14 * ctx.imperfection;
      const filament: Vec2[] = [
        { x: opts.center.x, y: opts.center.y },
        {
          x: opts.center.x + Math.cos(midAngle) * len * 0.55,
          y: opts.center.y + Math.sin(midAngle) * len * 0.55,
        },
        {
          x: opts.center.x + Math.cos(ang) * len,
          y: opts.center.y + Math.sin(ang) * len,
        },
      ];
      const filRibbon = expandCalligraphicRibbon(filament, {
        maxWidth: Math.max(1.2, 1.8 * ctx.wScale),
        minWidthRatio: 0.35,
        curvatureSwell: 0.15,
        seed: ctx.seed + 300 + s,
        noiseField: ctx.noise,
        idGen: ctx.idGen,
      });
      centerMotifSubPaths.push(...filRibbon.subPaths);
      centerMotifSubPaths.push(
        makeCircleSubPath(
          opts.center.x + Math.cos(ang) * len,
          opts.center.y + Math.sin(ang) * len,
          Math.max(1.6, 2.2 * ctx.wScale),
          ctx.idGen,
        ),
      );
    }
  }

  const layers: GeneratedSubLayer[] = [
    {
      id: ctx.idGen('blOutBase'),
      name: 'Blossom Outer Petals',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx,
      elevation: 0.62,
      threadRoundness: 0.78,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.22,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: outerBaseSubPaths,
    },
  ];

  if (outerHatchSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('blOutHatch'),
      name: 'Blossom Outer Hatch',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.54,
      threadRoundness: 0.72,
      fillEnabled: false,
      fillColor: ctx.threadColor,
      strokeEnabled: true,
      strokeColor: ctx.threadColor,
      strokeWidth: Math.max(1.0, 1.45 * ctx.wScale),
      opacity: 0.92,
      subPaths: outerHatchSubPaths,
    });
  }

  layers.push(
    {
      id: ctx.idGen('blOutRim'),
      name: 'Blossom Outer Cordonnet',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.96,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: outerRimSubPaths,
    },
    {
      id: ctx.idGen('blInBase'),
      name: 'Blossom Inner Petals',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx * 0.85,
      elevation: 0.72,
      threadRoundness: 0.82,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.26,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: innerBaseSubPaths,
    },
  );

  if (innerHatchSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('blInHatch'),
      name: 'Blossom Inner Hatch',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.68,
      threadRoundness: 0.75,
      fillEnabled: false,
      fillColor: ctx.threadColor,
      strokeEnabled: true,
      strokeColor: ctx.threadColor,
      strokeWidth: Math.max(0.95, 1.3 * ctx.wScale),
      opacity: 0.92,
      subPaths: innerHatchSubPaths,
    });
  }

  layers.push(
    {
      id: ctx.idGen('blInRim'),
      name: 'Blossom Inner Cordonnet',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: innerRimSubPaths,
    },
    {
      id: ctx.idGen('blCenter'),
      name: 'Blossom Center',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: centerMotifSubPaths,
    },
  );

  if (holeSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('blHole'),
      name: 'Blossom Center Eyelet',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  return {
    layers,
    silhouettePolys,
    bbox: computeBBoxFromLayers(layers, opts.center),
  };
}

/**
 * 2. Three-tier stacked lotus cluster (back -> middle -> front) with auto-knockout
 * between tiers, curved parallel hatching, tapered cordonnet frames, and calyx holes.
 */
export function buildLotusCluster(opts: LotusClusterOptions): MotifBuildResult {
  const ctx = resolveBase(opts, 'lts');
  const cordW = Math.max(1.9, 3.1 * ctx.wScale);
  const upAngle = ctx.rotationRad - Math.PI * 0.5;
  const backCount = Math.max(3, Math.min(7, Math.round(opts.backPetalCount ?? 5)));

  const tiers: Array<{
    name: string;
    angles: number[];
    lengthScale: number;
    widthScale: number;
    elevation: number;
    rimWidth: number;
    offsetY: number;
  }> = [
    {
      name: 'Back',
      angles: Array.from({ length: backCount }, (_, i) => {
        const span = 1.62;
        const frac = backCount === 1 ? 0 : (i / (backCount - 1)) * 2 - 1;
        return upAngle + frac * span * 0.5;
      }),
      lengthScale: 0.96,
      widthScale: 0.44,
      elevation: 0.58,
      rimWidth: cordW * 0.88,
      offsetY: 0,
    },
    {
      name: 'Middle',
      angles: [upAngle - 0.52, upAngle + 0.52],
      lengthScale: 0.88,
      widthScale: 0.42,
      elevation: 0.72,
      rimWidth: cordW * 0.95,
      offsetY: ctx.radius * 0.04,
    },
    {
      name: 'Front',
      angles: [upAngle],
      lengthScale: 0.94,
      widthScale: 0.48,
      elevation: 0.84,
      rimWidth: cordW,
      offsetY: ctx.radius * 0.06,
    },
  ];

  const layers: GeneratedSubLayer[] = [];
  const silhouettePolys: Vec2[][] = [];
  const holeSubPaths: SubPathData[] = [];

  for (let tIdx = 0; tIdx < tiers.length; tIdx++) {
    const tier = tiers[tIdx];
    const baseSubPaths: SubPathData[] = [];
    const hatchSubPaths: SubPathData[] = [];
    const rimSubPaths: SubPathData[] = [];

    for (let pIdx = 0; pIdx < tier.angles.length; pIdx++) {
      const angle = tier.angles[pIdx];
      const jitter = jitterPetalParams(tIdx * 7 + pIdx, 12, ctx.rng, ctx.imperfection);
      const origin: Vec2 = {
        x: opts.center.x - Math.cos(upAngle) * tier.offsetY,
        y: opts.center.y - Math.sin(upAngle) * tier.offsetY,
      };
      const { poly, spine } = buildPetalPolygonAndSpine(
        origin,
        angle,
        ctx.radius * tier.lengthScale,
        ctx.radius * tier.widthScale,
        'lotus',
        jitter,
        11,
      );
      if (tIdx === 0) silhouettePolys.push(poly);
      baseSubPaths.push(polyToSmoothClosedSubPath(poly, ctx.idGen));

      if (ctx.enableHatch) {
        const hatch = generateCurvilinearHatch(poly, spine, {
          mode: 'fan-longitudinal',
          pitchPx: ctx.hatchPitchPx,
          cordonnetWidth: tier.rimWidth,
          idGen: ctx.idGen,
        });
        hatchSubPaths.push(...hatch.subPaths);
      }

      const rim = expandCalligraphicRibbon(poly, {
        maxWidth: tier.rimWidth,
        minWidthRatio: 0.3,
        curvatureSwell: 0.25,
        organicDrift: 0.055,
        closedLoop: true,
        seed: ctx.seed + tIdx * 41 + pIdx * 13,
        noiseField: ctx.noise,
        noisePhase: tIdx * 0.23 + pIdx * 0.11,
        fitTolerancePx: 0.85,
        idGen: ctx.idGen,
      });
      rimSubPaths.push(...rim.subPaths);
    }

    layers.push({
      id: ctx.idGen(`ltBase${tIdx}`),
      name: `Lotus ${tier.name} Petals`,
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx,
      elevation: tier.elevation,
      threadRoundness: 0.8,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.24,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: baseSubPaths,
    });

    if (hatchSubPaths.length > 0) {
      layers.push({
        id: ctx.idGen(`ltHatch${tIdx}`),
        name: `Lotus ${tier.name} Hatch`,
        role: 'botanical',
        booleanOp: 'add',
        semanticRole: 'motif',
        knockoutBelow: false,
        elevation: tier.elevation - 0.05,
        threadRoundness: 0.72,
        fillEnabled: false,
        fillColor: ctx.threadColor,
        strokeEnabled: true,
        strokeColor: ctx.threadColor,
        strokeWidth: Math.max(1.0, 1.4 * ctx.wScale),
        opacity: 0.94,
        subPaths: hatchSubPaths,
      });
    }

    layers.push({
      id: ctx.idGen(`ltRim${tIdx}`),
      name: `Lotus ${tier.name} Cordonnet`,
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: Math.min(1.0, tier.elevation + 0.18),
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: rimSubPaths,
    });
  }

  // Subtle calyx openwork eyelets near the lotus base
  if (ctx.enableHoles) {
    const holeDist = ctx.radius * 0.22;
    for (const side of [-1, 1] as const) {
      const ha = upAngle + side * 0.55;
      holeSubPaths.push(
        makeCircleSubPath(
          opts.center.x + Math.cos(ha) * holeDist,
          opts.center.y + Math.sin(ha) * holeDist,
          Math.max(1.8, ctx.radius * 0.07),
          ctx.idGen,
        ),
      );
    }
    layers.push({
      id: ctx.idGen('ltHole'),
      name: 'Lotus Calyx Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  return {
    layers,
    silhouettePolys,
    bbox: computeBBoxFromLayers(layers, opts.center),
  };
}

/**
 * 3. Hanging bellflower with curved stem, 3-lobed flared corolla, curvilinear hatch,
 * scalloped calligraphic rim, hanging stamens, and openwork eyelet cutouts.
 */
export function buildBellflower(opts: BellflowerOptions): MotifBuildResult {
  const ctx = resolveBase(opts, 'blf');
  const dirAngle = ctx.rotationRad + Math.PI * 0.5;
  const cos = Math.cos(dirAngle);
  const sin = Math.sin(dirAngle);
  const nx = -sin;
  const ny = cos;
  const cordW = Math.max(1.8, 2.9 * ctx.wScale);

  const toWorld = (along: number, across: number): Vec2 => ({
    x: opts.center.x + cos * along + nx * across,
    y: opts.center.y + sin * along + ny * across,
  });

  // Curved calyx stem entering from top
  const stemLen = ctx.radius * clamp(opts.stemLengthRatio ?? 0.9, 0.4, 1.5);
  const stemCurve: Vec2[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const along = -stemLen * (1 - u);
    const across = Math.sin(Math.PI * u) * ctx.radius * (0.24 + ctx.rng.signed() * 0.04 * ctx.imperfection);
    stemCurve.push(toWorld(along, across));
  }
  const stemRibbon = expandCalligraphicRibbon(stemCurve, {
    maxWidth: cordW * 0.82,
    minWidthRatio: 0.35,
    curvatureSwell: 0.2,
    seed: ctx.seed + 5,
    noiseField: ctx.noise,
    idGen: ctx.idGen,
  });

  // Flared 3-lobed bell contour starting/ending at neck base
  const bellLen = ctx.radius * 0.95;
  const bellHalfW = ctx.radius * 0.58;
  const leftSide: Vec2[] = [];
  const rightSide: Vec2[] = [];
  const spine: Vec2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = t * bellLen;
    const flare = Math.pow(t, 0.68) * (1 + 0.16 * Math.pow(t, 3));
    const hw = Math.max(bellHalfW * 0.14, bellHalfW * flare);
    const skew = ctx.radius * 0.04 * ctx.imperfection * Math.sin(Math.PI * t);
    spine.push(toWorld(along, skew));
    leftSide.push(toWorld(along, skew + hw));
    rightSide.push(toWorld(along, skew - hw));
  }

  // Scalloped 3-lobe mouth closing from right tip back to left tip
  const mouthPts: Vec2[] = [];
  const mouthSteps = 15;
  for (let i = 1; i < mouthSteps; i++) {
    const u = i / mouthSteps; // 0 = leftSide tip, 1 = rightSide tip
    const across = bellHalfW * 1.16 * (1 - 2 * u);
    const lobeWave = Math.sin(Math.PI * 3 * u);
    const along = bellLen + ctx.radius * (0.14 * Math.abs(lobeWave) - 0.04);
    mouthPts.push(toWorld(along, across));
  }

  const bellPoly: Vec2[] = [...leftSide, ...mouthPts, ...rightSide.reverse()];
  const bellBase = polyToSmoothClosedSubPath(bellPoly, ctx.idGen);

  const hatchSubPaths: SubPathData[] = [];
  if (ctx.enableHatch) {
    const hatch = generateCurvilinearHatch(bellPoly, spine, {
      mode: 'fan-longitudinal',
      pitchPx: ctx.hatchPitchPx,
      cordonnetWidth: cordW,
      idGen: ctx.idGen,
    });
    hatchSubPaths.push(...hatch.subPaths);
  }

  const bellRim = expandCalligraphicRibbon(bellPoly, {
    maxWidth: cordW,
    minWidthRatio: 0.32,
    curvatureSwell: 0.25,
    organicDrift: 0.055,
    closedLoop: true,
    seed: ctx.seed + 19,
    noiseField: ctx.noise,
    fitTolerancePx: 0.85,
    idGen: ctx.idGen,
  });

  // Hanging stamen filaments emerging from bell mouth
  const stamenSubPaths: SubPathData[] = [...stemRibbon.subPaths];
  for (let s = -1; s <= 1; s++) {
    const len = ctx.radius * (0.38 + (s === 0 ? 0.14 : 0));
    const fil: Vec2[] = [
      toWorld(bellLen * 0.9, s * bellHalfW * 0.12),
      toWorld(bellLen + len * 0.55, s * bellHalfW * 0.28),
      toWorld(bellLen + len, s * bellHalfW * 0.4),
    ];
    const filR = expandCalligraphicRibbon(fil, {
      maxWidth: Math.max(1.2, 1.8 * ctx.wScale),
      minWidthRatio: 0.35,
      seed: ctx.seed + 55 + s,
      noiseField: ctx.noise,
      idGen: ctx.idGen,
    });
    stamenSubPaths.push(...filR.subPaths);
    stamenSubPaths.push(
      makeCircleSubPath(fil[2].x, fil[2].y, Math.max(1.6, 2.3 * ctx.wScale), ctx.idGen),
    );
  }

  const layers: GeneratedSubLayer[] = [
    {
      id: ctx.idGen('bfBase'),
      name: 'Bellflower Corolla',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx,
      elevation: 0.66,
      threadRoundness: 0.8,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.24,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: [bellBase],
    },
  ];

  if (hatchSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('bfHatch'),
      name: 'Bellflower Hatch',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.6,
      threadRoundness: 0.72,
      fillEnabled: false,
      fillColor: ctx.threadColor,
      strokeEnabled: true,
      strokeColor: ctx.threadColor,
      strokeWidth: Math.max(1.0, 1.4 * ctx.wScale),
      opacity: 0.94,
      subPaths: hatchSubPaths,
    });
  }

  layers.push(
    {
      id: ctx.idGen('bfRim'),
      name: 'Bellflower Cordonnet',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.98,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: bellRim.subPaths,
    },
    {
      id: ctx.idGen('bfStem'),
      name: 'Bellflower Stem & Stamens',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.92,
      threadRoundness: 0.92,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: stamenSubPaths,
    },
  );

  if (ctx.enableHoles) {
    const holeR = Math.max(1.8, ctx.radius * 0.08);
    const holes: SubPathData[] = [
      makeCircleSubPath(toWorld(bellLen * 0.42, 0).x, toWorld(bellLen * 0.42, 0).y, holeR, ctx.idGen),
      makeCircleSubPath(
        toWorld(bellLen * 0.68, -bellHalfW * 0.34).x,
        toWorld(bellLen * 0.68, -bellHalfW * 0.34).y,
        holeR * 0.85,
        ctx.idGen,
      ),
      makeCircleSubPath(
        toWorld(bellLen * 0.68, bellHalfW * 0.34).x,
        toWorld(bellLen * 0.68, bellHalfW * 0.34).y,
        holeR * 0.85,
        ctx.idGen,
      ),
    ];
    layers.push({
      id: ctx.idGen('bfHole'),
      name: 'Bellflower Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holes,
    });
  }

  return {
    layers,
    silhouettePolys: [bellPoly],
    bbox: computeBBoxFromLayers(layers, opts.center),
  };
}

/**
 * 4. Lobed acanthus leaf with curved spine, controlled mirror asymmetry,
 * chevron-vein curvilinear hatching, calligraphic midrib/margin, and negative vein holes.
 */
export function buildAcanthusLeaf(opts: AcanthusLeafOptions): MotifBuildResult {
  const ctx = resolveBase(opts, 'acn');
  const lobeCount = Math.max(2, Math.min(5, Math.round(opts.lobeCount ?? 3)));
  const leafLen = ctx.radius * 1.65;
  const maxHalfW = ctx.radius * 0.56;
  const cordW = Math.max(1.8, 2.9 * ctx.wScale);

  const cos = Math.cos(ctx.rotationRad);
  const sin = Math.sin(ctx.rotationRad);
  const nx = -sin;
  const ny = cos;

  const toWorld = (along: number, across: number): Vec2 => ({
    x: opts.center.x + cos * along + nx * across,
    y: opts.center.y + sin * along + ny * across,
  });

  // Curved spine along leaf axis with gentle S-bend
  const steps = 20;
  const spine: Vec2[] = [];
  const leftSideLocal: Vec2[] = [];
  const lobeHoleCandidates: Vec2[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = (t - 0.15) * leafLen;
    const bend = leafLen * 0.08 * Math.sin(Math.PI * t) * (1 + ctx.rng.signed() * 0.12 * ctx.imperfection);
    spine.push(toWorld(along, bend));

    const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.78)), 0.78);
    const lobeMod = 1 + 0.34 * Math.pow(Math.abs(Math.sin(Math.PI * lobeCount * t)), 0.85);
    const hw = i === 0 ? maxHalfW * 0.12 : i === steps ? 0 : maxHalfW * env * lobeMod;
    leftSideLocal.push({ x: along, y: bend + hw });
  }

  // Quasi-asymmetric right edge via breakMirrorSymmetry in local leaf coordinates
  const rightMirroredLocal = breakMirrorSymmetry(leftSideLocal, 0, ctx.rng, ctx.imperfection, {
    spiralTensionJitter: 0.04,
    budAngleJitterDeg: 2.8,
    lateralDriftRatio: 0.03,
  });
  // Swap mirrored coordinates back cleanly across leaf midrib (local y axis)
  const rightSide: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = (t - 0.15) * leafLen;
    const bend = leafLen * 0.08 * Math.sin(Math.PI * t);
    const wLeft = Math.abs(leftSideLocal[i].y - bend);
    const driftRatio =
      i < rightMirroredLocal.length
        ? clamp((Math.abs(rightMirroredLocal[i].x) - Math.abs(along)) / Math.max(1, leafLen), -0.08, 0.08)
        : 0;
    const wRight = i === 0 ? maxHalfW * 0.12 : i === steps ? 0 : wLeft * (1 + driftRatio * 1.5);
    rightSide.push(toWorld(along, bend - wRight));

    // Place negative vein holes safely inside the middle of each wide lobe pair
    if (ctx.enableHoles && t > 0.24 && t < 0.76 && i % Math.max(3, Math.floor(steps / lobeCount)) === 0) {
      lobeHoleCandidates.push(toWorld(along, bend + wLeft * 0.44));
      lobeHoleCandidates.push(toWorld(along, bend - wRight * 0.44));
    }
  }

  const leftSide = leftSideLocal.map((p) => toWorld(p.x, p.y));
  const leafPoly: Vec2[] = [...leftSide, ...rightSide.slice(0, -1).reverse()];
  const leafBase = polyToSmoothClosedSubPath(leafPoly, ctx.idGen);

  const hatchSubPaths: SubPathData[] = [];
  if (ctx.enableHatch) {
    const hatch = generateCurvilinearHatch(leafPoly, spine, {
      mode: 'chevron-vein',
      pitchPx: ctx.hatchPitchPx,
      cordonnetWidth: cordW,
      chevronBaseAngleDeg: 24,
      chevronCurveBend: 0.2,
      idGen: ctx.idGen,
    });
    hatchSubPaths.push(...hatch.subPaths);
  }

  const marginRibbon = expandCalligraphicRibbon(leafPoly, {
    maxWidth: cordW,
    minWidthRatio: 0.3,
    curvatureSwell: 0.26,
    organicDrift: 0.06,
    closedLoop: true,
    seed: ctx.seed + 31,
    noiseField: ctx.noise,
    fitTolerancePx: 0.9,
    idGen: ctx.idGen,
  });

  const midribRibbon = expandCalligraphicRibbon(spine, {
    maxWidth: cordW * 0.9,
    minWidthRatio: 0.24,
    curvatureSwell: 0.18,
    organicDrift: 0.04,
    seed: ctx.seed + 43,
    noiseField: ctx.noise,
    idGen: ctx.idGen,
  });

  const layers: GeneratedSubLayer[] = [
    {
      id: ctx.idGen('acBase'),
      name: 'Acanthus Leaf Base',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx,
      elevation: 0.56,
      threadRoundness: 0.76,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.24,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: [leafBase],
    },
  ];

  if (hatchSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('acHatch'),
      name: 'Acanthus Chevron Veins',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.52,
      threadRoundness: 0.72,
      fillEnabled: false,
      fillColor: ctx.threadColor,
      strokeEnabled: true,
      strokeColor: ctx.threadColor,
      strokeWidth: Math.max(1.0, 1.35 * ctx.wScale),
      opacity: 0.94,
      subPaths: hatchSubPaths,
    });
  }

  layers.push({
    id: ctx.idGen('acRim'),
    name: 'Acanthus Margin & Midrib',
    role: 'botanical',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: false,
    elevation: 0.98,
    threadRoundness: 0.95,
    fillEnabled: true,
    fillColor: '#FFFFFF',
    fillOpacity: 1,
    strokeEnabled: false,
    strokeColor: '#FFFFFF',
    strokeWidth: 0,
    opacity: 1,
    subPaths: [...marginRibbon.subPaths, ...midribRibbon.subPaths],
  });

  if (ctx.enableHoles && lobeHoleCandidates.length > 0) {
    const holeR = Math.max(1.6, ctx.radius * 0.068);
    const holeSubPaths = lobeHoleCandidates.map((p) => makeCircleSubPath(p.x, p.y, holeR, ctx.idGen));
    layers.push({
      id: ctx.idGen('acHole'),
      name: 'Acanthus Vein Cutouts',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  return {
    layers,
    silhouettePolys: [leafPoly],
    bbox: computeBBoxFromLayers(layers, opts.center),
  };
}

/**
 * 5. Tapering Euler clothoid sprig with small leaves and buds placed at
 * golden-ratio intervals to fill negative spaces organically.
 */
export function buildClothoidSprig(opts: ClothoidSprigOptions): MotifBuildResult {
  const ctx = resolveBase(opts, 'spr');
  const curlStrength = clamp(opts.curlStrength ?? 1.0, 0.3, 2.2);
  const budCount = Math.max(3, Math.min(10, Math.round(opts.budCount ?? 6)));
  const stemW = Math.max(1.5, 2.6 * ctx.wScale);

  const steps = 32;
  const totalLen = ctx.radius * 2.1;
  const ds = totalLen / (steps - 1);
  const k0 = 0.008 * curlStrength;
  const k1 = (0.042 * curlStrength) / Math.max(1, totalLen);

  // Midpoint/RK2 integration of Euler clothoid tangent angle theta(s)
  const spine: Vec2[] = [];
  let x = opts.center.x;
  let y = opts.center.y;
  for (let i = 0; i < steps; i++) {
    spine.push({ x, y });
    const s = i * ds;
    const sMid = s + ds * 0.5;
    const thetaMid = ctx.rotationRad + k0 * sMid + 0.5 * k1 * sMid * sMid;
    x += Math.cos(thetaMid) * ds;
    y += Math.sin(thetaMid) * ds;
  }

  const stemRibbon = expandCalligraphicRibbon(spine, {
    maxWidth: stemW,
    minWidthRatio: 0.24,
    taperGamma: 0.72,
    curvatureSwell: 0.22,
    organicDrift: 0.055,
    seed: ctx.seed + 7,
    noiseField: ctx.noise,
    fitTolerancePx: 0.85,
    idGen: ctx.idGen,
  });

  const leafBaseSubPaths: SubPathData[] = [];
  const leafRimSubPaths: SubPathData[] = [];
  const budSubPaths: SubPathData[] = [];
  const silhouettePolys: Vec2[][] = [];

  for (let b = 0; b < budCount; b++) {
    // Golden-ratio spacing in [0.16, 0.92] along the clothoid arc
    const phiFrac = ((b * PHI) % 1);
    const u = 0.16 + ((b / Math.max(1, budCount - 1)) * 0.7 + phiFrac * 0.08);
    const uClamped = clamp(u, 0.14, 0.92);
    const fIdx = uClamped * (steps - 1);
    const i0 = Math.min(steps - 2, Math.floor(fIdx));
    const frac = fIdx - i0;

    const anchor: Vec2 = {
      x: spine[i0].x + (spine[i0 + 1].x - spine[i0].x) * frac,
      y: spine[i0].y + (spine[i0 + 1].y - spine[i0].y) * frac,
    };
    const tx = spine[i0 + 1].x - spine[i0].x;
    const ty = spine[i0 + 1].y - spine[i0].y;
    const baseAngle = Math.atan2(ty, tx);
    const side = b % 2 === 0 ? 1 : -1;
    const sizeDecay = 1 - uClamped * 0.36;

    if (b % 3 === 2) {
      // Round pearl bud perched slightly off the sprig
      const budAng = baseAngle + side * (0.65 + ctx.rng.signed() * 0.12 * ctx.imperfection);
      const budDist = ctx.radius * 0.18 * sizeDecay;
      const tip: Vec2 = {
        x: anchor.x + Math.cos(budAng) * budDist,
        y: anchor.y + Math.sin(budAng) * budDist,
      };
      const budStem = expandCalligraphicRibbon([anchor, tip], {
        maxWidth: stemW * 0.55,
        minWidthRatio: 0.4,
        seed: ctx.seed + 150 + b,
        noiseField: ctx.noise,
        idGen: ctx.idGen,
      });
      budSubPaths.push(...budStem.subPaths);
      budSubPaths.push(
        makeCircleSubPath(tip.x, tip.y, Math.max(1.8, ctx.radius * 0.085 * sizeDecay), ctx.idGen),
      );
    } else {
      // Small tapered leaf
      const leafAng = baseAngle + side * 0.72;
      const jitter = jitterPetalParams(b, budCount, ctx.rng, ctx.imperfection);
      const { poly } = buildPetalPolygonAndSpine(
        anchor,
        leafAng,
        ctx.radius * 0.36 * sizeDecay,
        ctx.radius * 0.12 * sizeDecay,
        'pointed',
        jitter,
        7,
      );
      silhouettePolys.push(poly);
      leafBaseSubPaths.push(polyToSmoothClosedSubPath(poly, ctx.idGen));
      const rim = expandCalligraphicRibbon(poly, {
        maxWidth: Math.max(1.2, stemW * 0.62),
        minWidthRatio: 0.3,
        curvatureSwell: 0.18,
        closedLoop: true,
        seed: ctx.seed + 220 + b,
        noiseField: ctx.noise,
        fitTolerancePx: 0.75,
        idGen: ctx.idGen,
      });
      leafRimSubPaths.push(...rim.subPaths);
    }
  }

  const layers: GeneratedSubLayer[] = [
    {
      id: ctx.idGen('spStem'),
      name: 'Clothoid Sprig Stem',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx * 0.8,
      elevation: 0.92,
      threadRoundness: 0.92,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: stemRibbon.subPaths,
    },
  ];

  if (leafBaseSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('spLeafBase'),
      name: 'Clothoid Sprig Leaves',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: ctx.knockoutGapPx * 0.65,
      elevation: 0.6,
      threadRoundness: 0.75,
      fillEnabled: true,
      fillColor: ctx.threadColor,
      fillOpacity: 0.3,
      strokeEnabled: false,
      strokeColor: ctx.threadColor,
      strokeWidth: 0,
      opacity: 1,
      subPaths: leafBaseSubPaths,
    });
  }

  if (leafRimSubPaths.length > 0 || budSubPaths.length > 0) {
    layers.push({
      id: ctx.idGen('spDetail'),
      name: 'Clothoid Sprig Rims & Buds',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.96,
      threadRoundness: 0.94,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: [...leafRimSubPaths, ...budSubPaths],
    });
  }

  return {
    layers,
    silhouettePolys,
    bbox: computeBBoxFromLayers(layers, opts.center),
  };
}
