import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildPeriodicC1Scallop,
  expandCalligraphicRibbon,
  generateCurvilinearHatch,
  jitterPetalParams,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import {
  clamp,
  makeCircleSubPath,
  makeDoubleRailHeader,
  polyToSmoothClosedSubPath,
  resolveArtisanOpts,
  resolveExactPeriodCount,
  stampUniformPicotsAlongSubPath,
} from './types';

/**
 * 1D Preset 2: Scalloped Shell & Fond
 * Picot top rail + wide deep C1 scallop filled with closed hex-honeycomb fond
 * + 7-lobed radiating shell fans with fan-longitudinal curvilinear hatch & calligraphic frames
 * + pearl clusters in every scallop valley.
 */
export function generateScallopedShellLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSubLayer[] {
  const art = resolveArtisanOpts(params);
  const k = resolveExactPeriodCount(params.archCount, 3);
  const period = tileWidth / k;
  const rng = createPRNG(params.seed);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 't1sh');

  const yTop = 28;
  const yRailBot = 50;
  const yShallow = 165;
  const yDeep = Math.min(tileHeight - 46, 428);

  // Smooth deep scallop envelope
  const envSamples = k * 24;
  const envY = new Array<number>(envSamples);
  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const phase = (x % period) / period; // 0..1
    const arch = Math.pow(Math.sin(Math.PI * phase), clamp(params.archPointiness * 0.85, 0.55, 1.35));
    const micro = 1 + art.imperfection * 0.025 * noise.periodic1D(x / tileWidth, 2.0);
    envY[i] = yShallow + (yDeep - yShallow) * arch * micro;
  }
  const scallop = buildPeriodicC1Scallop(envY, tileWidth, 3, idGen);

  const header = makeDoubleRailHeader(idGen, tileWidth, yTop, yRailBot, 28, false, 20);

  // Hex-honeycomb ground net clipped cleanly inside [yRailBot, scallop(x) - 5]
  const net = generateGroundNet({
    pattern: 'hex-honeycomb',
    tileWidth,
    tileHeight,
    cellScale: art.fondMeshScale,
    periodicY: false,
    yTopAt: () => yRailBot,
    yBotAt: (x) => scallop.evaluateAtX(x).y - 5,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // 7-lobed radiating scalloped shell fans per arch
  const lobeBaseSubPaths: SubPathData[] = [];
  const lobeHatchSubPaths: SubPathData[] = [];
  const lobeRimSubPaths: SubPathData[] = [];
  const pearlSubPaths: SubPathData[] = [];
  const holeSubPaths: SubPathData[] = [];

  const lobeCount = 7;
  const cordW = 2.6 * art.threadWeight;

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * period;
    const origin: Vec2 = { x: cx, y: 118 };
    const maxLen = Math.min(period * 0.44, yDeep - origin.y - 26) * (0.86 + art.floralDensity * 0.14);
    const totalSpread = Math.PI * 0.88;

    for (let l = 0; l < lobeCount; l++) {
      const u = (l / (lobeCount - 1)) * 2 - 1; // -1..1
      const baseAngle = Math.PI * 0.5 + u * totalSpread * 0.5;
      const jitter = jitterPetalParams(l + i * 7, lobeCount, rng, art.imperfection);
      const lenScale = 1 - 0.18 * u * u;
      const effLen = maxLen * lenScale * jitter.lengthScale;
      const effHalfW = Math.max(8, (period / lobeCount) * 0.42 * jitter.widthScale);
      const ang = baseAngle + jitter.angleOffsetRad;

      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const nx = -sin;
      const ny = cos;
      const toW = (along: number, across: number): Vec2 => ({
        x: origin.x + cos * along + nx * across,
        y: origin.y + sin * along + ny * across,
      });

      const left: Vec2[] = [];
      const right: Vec2[] = [];
      const spine: Vec2[] = [];
      const steps = 9;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const w = s === 0 ? effHalfW * 0.18 : s === steps ? 0 : effHalfW * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.76);
        const bend = effLen * jitter.stemBend * Math.sin(Math.PI * t);
        spine.push(toW(t * effLen, bend));
        left.push(toW(t * effLen, bend + w));
        right.push(toW(t * effLen, bend - w));
      }
      const poly: Vec2[] = [...left, ...right.slice(0, -1).reverse()];
      lobeBaseSubPaths.push(polyToSmoothClosedSubPath(poly, idGen));

      if (art.flowAlignedHatch) {
        const hatch = generateCurvilinearHatch(poly, spine, {
          mode: 'fan-longitudinal',
          pitchPx: 5.2,
          cordonnetWidth: cordW,
          idGen,
        });
        lobeHatchSubPaths.push(...hatch.subPaths);
      }

      const rim = expandCalligraphicRibbon(poly, {
        maxWidth: cordW,
        minWidthRatio: 0.32,
        curvatureSwell: 0.24,
        organicDrift: 0.05 * art.imperfection,
        closedLoop: true,
        seed: params.seed + i * 53 + l * 11,
        noiseField: noise,
        fitTolerancePx: 1.25,
        idGen,
      });
      lobeRimSubPaths.push(...rim.subPaths);

      if (art.openworkHoles && l % 2 === 1) {
        const holePos = toW(effLen * 0.62, 0);
        holeSubPaths.push(makeCircleSubPath(idGen, holePos.x, holePos.y, Math.max(2.6, effHalfW * 0.28)));
      }
    }

    // Shell hinge clasp pearl + flanking valley pearl triad
    pearlSubPaths.push(makeCircleSubPath(idGen, origin.x, origin.y, 7.5 * art.threadWeight));
    if (art.openworkHoles) {
      holeSubPaths.push(makeCircleSubPath(idGen, origin.x, origin.y, 3.2 * art.threadWeight));
    }

    const valleyX = i * period;
    const valleyY = scallop.evaluateAtX(valleyX).y;
    const triad = [
      { x: valleyX, y: valleyY - 14, r: 5.5 },
      { x: valleyX, y: valleyY - 28, r: 4.2 },
      { x: valleyX, y: valleyY - 40, r: 3.1 },
    ];
    for (const p of triad) {
      pearlSubPaths.push(makeCircleSubPath(idGen, p.x, p.y, p.r * art.threadWeight));
    }
  }

  const picots = stampUniformPicotsAlongSubPath(
    scallop.subPath,
    20,
    2.4,
    4.0,
    false,
    idGen,
    tileWidth,
  );

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('shFond'),
      name: 'Hex Honeycomb Fond',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: net.recommendedStyle.elevation,
      threadRoundness: net.recommendedStyle.threadRoundness,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: net.recommendedStyle.strokeWidth,
      opacity: net.recommendedStyle.strokeOpacity,
      subPaths: net.lines,
    });
  }

  layers.push({
    id: idGen('shBase'),
    name: 'Shell Fan Lobes',
    role: 'botanical',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: art.knockoutGapPx,
    elevation: 0.62,
    threadRoundness: 0.78,
    fillEnabled: true,
    fillColor: '#F5F0E6',
    fillOpacity: 0.24,
    strokeEnabled: false,
    strokeColor: '#F5F0E6',
    strokeWidth: 0,
    opacity: 1,
    subPaths: lobeBaseSubPaths,
  });

  if (lobeHatchSubPaths.length > 0) {
    layers.push({
      id: idGen('shHatch'),
      name: 'Shell Fan Curvilinear Hatch',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.56,
      threadRoundness: 0.72,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: Math.max(1.0, 1.35 * art.threadWeight),
      opacity: 0.92,
      subPaths: lobeHatchSubPaths,
    });
  }

  layers.push(
    {
      id: idGen('shRim'),
      name: 'Shell Fan Cordonnet',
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
      subPaths: lobeRimSubPaths,
    },
    {
      id: idGen('shPearls'),
      name: 'Valley Pearl Clusters',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx * 0.7,
      elevation: 1.0,
      threadRoundness: 0.98,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: pearlSubPaths,
    },
    {
      id: idGen('shHeader'),
      name: 'Picot Heading Rail',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.92,
      threadRoundness: 0.92,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 3.0 * art.threadWeight,
      opacity: 1,
      subPaths: header.railLines,
    },
    {
      id: idGen('shRimScallop'),
      name: 'Periodic C1 Shell Scallop',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.96,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 4.5 * art.threadWeight,
      opacity: 1,
      subPaths: [scallop.subPath],
    },
  );

  if (header.picots.length > 0 || picots.length > 0) {
    layers.push({
      id: idGen('shPicots'),
      name: 'Shell Edge Picots',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.95,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: [...header.picots, ...picots],
    });
  }

  if (holeSubPaths.length > 0) {
    layers.push({
      id: idGen('shHoles'),
      name: 'Shell Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      strokeEnabled: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  return layers;
}
