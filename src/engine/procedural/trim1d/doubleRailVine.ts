import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildClothoidSprig,
  buildLayeredBlossom,
  buildPeriodicC1Scallop,
  expandCalligraphicRibbon,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen } from '../shared/prng';
import {
  makeDoubleRailHeader,
  resolveArtisanOpts,
  resolveExactPeriodCount,
  stampUniformPicotsAlongSubPath,
} from './types';

/**
 * 1D Preset 3: Double-Rail Floral Vine
 * Parallel top & bottom eyelet rails + intertwined double periodic sinusoidal vines
 * (upper vine knocks out lower vine cleanly at crossings) + 5-petal layered blossoms
 * + flanking clothoid sprigs + delicate lower scalloped fringe.
 */
export function generateDoubleRailVineLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSubLayer[] {
  const art = resolveArtisanOpts(params);
  const k = resolveExactPeriodCount(params.archCount, 4);
  const period = tileWidth / k;
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 't1dv');

  const yTopOuter = 42;
  const yTopInner = 72;
  const yBotInner = 374;
  const yBotOuter = 404;
  const midY = (yTopInner + yBotInner) * 0.5;
  const waveAmp = (yBotInner - yTopInner) * 0.34;

  const topRail = makeDoubleRailHeader(idGen, tileWidth, yTopOuter, yTopInner, 28, art.openworkHoles, 0);
  const botRail = makeDoubleRailHeader(idGen, tileWidth, yBotInner, yBotOuter, 28, art.openworkHoles, 0);

  // Delicate lower scalloped fringe attached to bottom rail
  const envSamples = k * 18;
  const envY = new Array<number>(envSamples);
  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const phase = (x % (period * 0.5)) / (period * 0.5);
    envY[i] = yBotOuter + 44 * Math.sin(Math.PI * phase);
  }
  const fringeScallop = buildPeriodicC1Scallop(envY, tileWidth, 2, idGen);
  const fringePicots = stampUniformPicotsAlongSubPath(
    fringeScallop.subPath,
    22,
    2.2,
    4.0,
    false,
    idGen,
    tileWidth,
  );

  // Point-de-Paris or hex-honeycomb fond strictly between [yTopInner, yBotInner]
  const net = generateGroundNet({
    pattern: art.bridgeTulleMix > 0.65 ? 'point-de-paris' : 'hex-honeycomb',
    tileWidth,
    tileHeight,
    cellScale: art.fondMeshScale,
    periodicY: false,
    yTopAt: () => yTopInner,
    yBotAt: () => yBotInner,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // Two intertwined sinusoidal vines spanning exact integer k waves across [0, W]
  const vineSteps = k * 16;
  const vineAPts: Vec2[] = [];
  const vineBPts: Vec2[] = [];
  for (let i = 0; i <= vineSteps; i++) {
    const u = i / vineSteps;
    const x = u * tileWidth;
    const w = 2 * Math.PI * k * u;
    const jitterA = art.imperfection * 6 * noise.periodic1D(u, 2.2);
    const jitterB = art.imperfection * 6 * noise.periodic1D(u + 0.37, 2.2);
    vineAPts.push({ x, y: midY + Math.sin(w) * waveAmp + jitterA });
    vineBPts.push({ x, y: midY - Math.sin(w) * waveAmp + jitterB });
  }

  const vineARibbon = expandCalligraphicRibbon(vineAPts, {
    maxWidth: 6.2 * art.threadWeight,
    minWidthRatio: 0.68,
    curvatureSwell: 0.25,
    organicDrift: 0.05 * art.imperfection,
    seed: params.seed + 13,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });
  const vineBRibbon = expandCalligraphicRibbon(vineBPts, {
    maxWidth: 5.4 * art.threadWeight,
    minWidthRatio: 0.68,
    curvatureSwell: 0.25,
    organicDrift: 0.05 * art.imperfection,
    seed: params.seed + 29,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });

  // 5-petal layered blossoms nestled in alternating vine bellies + flanking clothoid sprigs
  const motifLayers: GeneratedSubLayer[] = [];
  const blossomR = Math.min(period * 0.26, 46) * (0.85 + art.floralDensity * 0.18);

  for (let i = 0; i < k; i++) {
    const bx = (i + 0.25) * period;
    const by = i % 2 === 0 ? midY + waveAmp * 0.18 : midY - waveAmp * 0.18;
    const blossom = buildLayeredBlossom({
      center: { x: bx, y: by },
      radius: blossomR,
      petalCount: 5,
      centerStyle: 'eyelet',
      rotationRad: i * 0.45,
      seed: params.seed + 100 + i * 23,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight * 0.9,
      hatchPitchPx: 5.6,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    motifLayers.push(...blossom.layers);

    if (art.vineComplexity > 0.2) {
      const sprig = buildClothoidSprig({
        center: { x: (i + 0.72) * period, y: i % 2 === 0 ? midY - waveAmp * 0.42 : midY + waveAmp * 0.42 },
        radius: 26,
        rotationRad: i % 2 === 0 ? 0.35 : -0.35,
        curlStrength: 1.15,
        budCount: 4,
        seed: params.seed + 300 + i * 17,
        organicImperfection: art.imperfection,
        threadWeight: art.threadWeight * 0.85,
        enableHatch: art.flowAlignedHatch,
        enableHoles: art.openworkHoles,
        knockoutGapPx: art.knockoutGapPx,
        idGen,
      });
      motifLayers.push(...sprig.layers);
    }
  }

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('dvFond'),
      name: 'Point de Paris Fond',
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

  layers.push(
    {
      id: idGen('dvVineB'),
      name: 'Lower Sine Vine',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 0.72,
      threadRoundness: 0.9,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: vineBRibbon.subPaths,
    },
    {
      id: idGen('dvVineA'),
      name: 'Upper Sine Vine',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 0.88,
      threadRoundness: 0.94,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: vineARibbon.subPaths,
    },
  );

  layers.push(...motifLayers);

  layers.push(
    {
      id: idGen('dvRails'),
      name: 'Parallel Structural Borders',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx * 0.5,
      elevation: 0.95,
      threadRoundness: 0.94,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 3.4 * art.threadWeight,
      opacity: 1,
      subPaths: [...topRail.railLines, ...botRail.railLines],
    },
    {
      id: idGen('dvFringe'),
      name: 'Lower Scallop Fringe',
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
      strokeWidth: 3.6 * art.threadWeight,
      opacity: 1,
      subPaths: [fringeScallop.subPath],
    },
  );

  if (fringePicots.length > 0) {
    layers.push({
      id: idGen('dvPicots'),
      name: 'Fringe Picots',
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
      subPaths: fringePicots,
    });
  }

  const allHoles: SubPathData[] = [...topRail.holes, ...botRail.holes];
  if (allHoles.length > 0) {
    layers.push({
      id: idGen('dvHoles'),
      name: 'Border Rail Eyelets',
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
      subPaths: allHoles,
    });
  }

  return layers;
}
