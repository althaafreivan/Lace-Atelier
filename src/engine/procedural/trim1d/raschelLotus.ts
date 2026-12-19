import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildAcanthusLeaf,
  buildClothoidSprig,
  buildLotusCluster,
  buildPeriodicC1Scallop,
  generateOrganicBride,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import {
  clamp,
  makeDoubleRailHeader,
  resolveArtisanOpts,
  resolveExactPeriodCount,
  stampUniformPicotsAlongSubPath,
} from './types';

/**
 * 1D Preset 5: Artisan Raschel Lotus
 * Braided sawtooth selvedge + multi-tier lotus clusters (buildLotusCluster with
 * fan-longitudinal hatching & auto-knockout) + flanking veined acanthus leaves
 * + upper clothoid sprigs + contour-hugging periodic C1 scallop & honeycomb fond.
 */
export function generateRaschelLotusLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSubLayer[] {
  const art = resolveArtisanOpts(params);
  const k = resolveExactPeriodCount(params.archCount, 3);
  const period = tileWidth / k;
  const rng = createPRNG(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 't1rl');

  const yTop = 24;
  const yRailBot = 52;
  const header = makeDoubleRailHeader(idGen, tileWidth, yTop, yRailBot, 26, art.openworkHoles, 0);

  const motifLayers: GeneratedSubLayer[] = [];
  const bridgeSubPaths: SubPathData[] = [];
  const silhouettePolys: Vec2[][] = [];

  const lotusR = Math.min(period * 0.34, 108) * (0.85 + art.floralDensity * 0.18);

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * period;
    const lotusCenter: Vec2 = { x: cx, y: 298 };

    // Multi-tiered lotus hero motif
    const lotus = buildLotusCluster({
      center: lotusCenter,
      radius: lotusR,
      backPetalCount: 5,
      rotationRad: 0,
      seed: params.seed + i * 37,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight,
      hatchPitchPx: 5.5,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    motifLayers.push(...lotus.layers);
    silhouettePolys.push(...lotus.silhouettePolys);

    // Flanking acanthus leaf in the scallop valley (left side of arch)
    const leaf = buildAcanthusLeaf({
      center: { x: i * period + period * 0.12, y: 256 },
      radius: Math.min(period * 0.16, 48),
      lobeCount: 3,
      rotationRad: 0.72 + rng.signed() * 0.08 * art.imperfection,
      seed: params.seed + 200 + i * 29,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight * 0.9,
      hatchPitchPx: 5.8,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    motifLayers.push(...leaf.layers);
    silhouettePolys.push(...leaf.silhouettePolys);

    // Upper clothoid sprig bridging toward heading rail
    if (art.vineComplexity > 0.2) {
      const sprig = buildClothoidSprig({
        center: { x: cx - period * 0.28, y: 120 },
        radius: 28,
        rotationRad: 0.45,
        curlStrength: 1.08,
        budCount: 4,
        seed: params.seed + 400 + i * 19,
        organicImperfection: art.imperfection,
        threadWeight: art.threadWeight * 0.85,
        enableHatch: art.flowAlignedHatch,
        enableHoles: art.openworkHoles,
        knockoutGapPx: art.knockoutGapPx,
        idGen,
      });
      motifLayers.push(...sprig.layers);
      silhouettePolys.push(...sprig.silhouettePolys);
    }

    // Tangential organic bride anchoring lotus crown up toward heading band
    const bride = generateOrganicBride(
      { x: cx + lotusR * 0.28, y: lotusCenter.y - lotusR * 0.78 },
      { x: 0.5, y: -0.86 },
      { x: cx + period * 0.24, y: yRailBot },
      { x: 0.2, y: -0.98 },
      rng,
      { width: 3.0 * art.threadWeight, picotCount: 2, samples: 12, idGen },
    );
    bridgeSubPaths.push(...bride.subPaths);
  }

  // Contour-hugging periodic C1 lower scallop derived from actual silhouette polygons
  const envSamples = k * 24;
  const envRaw = new Array<number>(envSamples);
  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const phase = (x % period) / period;
    envRaw[i] = 285 + Math.sin(Math.PI * phase) * 110;
  }
  for (const poly of silhouettePolys) {
    for (const pt of poly) {
      const wx = ((pt.x % tileWidth) + tileWidth) % tileWidth;
      const idx = Math.floor((wx / tileWidth) * envSamples) % envSamples;
      const candidateY = clamp(pt.y + 34, 240, tileHeight - 40);
      if (candidateY > envRaw[idx]) envRaw[idx] = candidateY;
    }
  }
  const scallop = buildPeriodicC1Scallop(envRaw, tileWidth, 4, idGen);

  // Hex-honeycomb ground net clipped strictly inside [yRailBot, scallop(x) - 5]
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

  const picots = stampUniformPicotsAlongSubPath(
    scallop.subPath,
    22,
    2.3,
    4.2,
    false,
    idGen,
    tileWidth,
  );

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('rlFond'),
      name: 'Raschel Honeycomb Fond',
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

  if (bridgeSubPaths.length > 0) {
    layers.push({
      id: idGen('rlBrides'),
      name: 'Organic Tension Brides',
      role: 'bridges',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0.9,
      elevation: 0.52,
      threadRoundness: 0.82,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: bridgeSubPaths,
    });
  }

  layers.push(...motifLayers);

  layers.push(
    {
      id: idGen('rlHeader'),
      name: 'Sawtooth Selvedge Header',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.94,
      threadRoundness: 0.94,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 3.3 * art.threadWeight,
      opacity: 1,
      subPaths: header.railLines,
    },
    {
      id: idGen('rlScallop'),
      name: 'Contour-Hugging C1 Scallop',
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

  if (picots.length > 0) {
    layers.push({
      id: idGen('rlPicots'),
      name: 'Uniform Scallop Picots',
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
      subPaths: picots,
    });
  }

  if (header.holes.length > 0) {
    layers.push({
      id: idGen('rlHoles'),
      name: 'Selvedge Eyelets',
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
      subPaths: header.holes,
    });
  }

  return layers;
}
