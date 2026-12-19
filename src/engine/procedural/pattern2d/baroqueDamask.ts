import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildAcanthusLeaf,
  buildLotusCluster,
  expandCalligraphicRibbon,
  generateOrganicBride,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import { resolve2DArtisanOpts } from './types';

/**
 * 2D Preset 3: Baroque Damask Brocade (default symmetry: wall-p2mm)
 * Symmetrical quadrant [0..512] x [0..512] mirrored across 4 quadrants via wall-p2mm.
 * Features double ornate ogee medallion frames, satin-relief acanthus foliage,
 * crown lotus, and symmetrical micro-scrolls optimized for Opaque Brocade & Sheer Lace.
 */
export function generateBaroqueDamaskLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
): GeneratedSubLayer[] {
  const art = resolve2DArtisanOpts(params);
  const rng = createPRNG(params.seed);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 'p2bd');
  const hw = tileWidth * 0.5;
  const hh = tileHeight * 0.5;

  // Fine point-de-paris / hex fond inside quadrant
  const net = generateGroundNet({
    pattern: art.bridgeTulleMix > 0.65 ? 'point-de-paris' : 'hex-honeycomb',
    tileWidth: hw,
    tileHeight: hh,
    cellScale: art.fondMeshScale * 1.1,
    periodicY: true,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // Double ornate calligraphic ogee frame curves
  const steps = 24;
  const outerFramePts: Vec2[] = [];
  const innerFramePts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const bulge = Math.sin(Math.PI * t) * 26;
    outerFramePts.push({ x: hw * s + bulge, y: hh * t });
    innerFramePts.push({ x: Math.max(0, hw * s - 16) + bulge * 0.72, y: hh * t });
  }

  const outerFrame = expandCalligraphicRibbon(outerFramePts, {
    maxWidth: 10.5 * art.threadWeight,
    minWidthRatio: 0.45,
    curvatureSwell: 0.3,
    organicDrift: 0.03 * art.imperfection,
    seed: params.seed + 13,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });
  const innerFrame = expandCalligraphicRibbon(innerFramePts, {
    maxWidth: 5.5 * art.threadWeight,
    minWidthRatio: 0.4,
    curvatureSwell: 0.25,
    organicDrift: 0.03 * art.imperfection,
    seed: params.seed + 27,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });

  // Corner volute C-scroll accent
  const volutePts: Vec2[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const ang = -Math.PI * 0.2 + t * Math.PI * 1.85;
    const r = 68 * (1 - 0.6 * t);
    volutePts.push({
      x: hw * 0.74 + Math.cos(ang) * r,
      y: hh * 0.28 + Math.sin(ang) * r,
    });
  }
  const voluteRib = expandCalligraphicRibbon(volutePts, {
    maxWidth: 7.5 * art.threadWeight,
    minWidthRatio: 0.26,
    curvatureSwell: 0.3,
    organicDrift: 0.04 * art.imperfection,
    seed: params.seed + 41,
    noiseField: noise,
    fitTolerancePx: 1.2,
    idGen,
  });

  // Satin-relief acanthus medallion foliage
  const mainAcanthus = buildAcanthusLeaf({
    center: { x: hw * 0.36, y: hh * 0.56 },
    radius: 74 * (0.86 + art.floralDensity * 0.16),
    lobeCount: 4,
    rotationRad: -0.78,
    seed: params.seed + 151,
    organicImperfection: art.imperfection * 0.6,
    threadWeight: art.threadWeight * 1.05,
    hatchPitchPx: 5.6,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  // Raise fillOpacity on acanthus base so Opaque Brocade satin contrast pops strongly
  const boostedAcanthusLayers = mainAcanthus.layers.map((l) =>
    l.name === 'Acanthus Leaf Base' ? { ...l, fillOpacity: 0.68, elevation: 0.66 } : l,
  );

  // Secondary lower crown lotus perched near quadrant corner
  const crownLotus = buildLotusCluster({
    center: { x: hw * 0.22, y: hh * 0.22 },
    radius: 62 * (0.86 + art.floralDensity * 0.16),
    backPetalCount: 5,
    rotationRad: -0.35,
    seed: params.seed + 263,
    organicImperfection: art.imperfection * 0.5,
    threadWeight: art.threadWeight,
    hatchPitchPx: 5.8,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  const bride = generateOrganicBride(
    { x: hw * 0.52, y: hh * 0.36 },
    { x: 0.8, y: -0.6 },
    volutePts[0],
    { x: 0.3, y: -0.95 },
    rng,
    { width: 3.4 * art.threadWeight, picotCount: 2, samples: 10, idGen },
  );

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('bdFond'),
      name: 'Damask Ground Net',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.2,
      threadRoundness: 0.65,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 1.5,
      opacity: 0.68,
      subPaths: net.lines,
    });
  }

  const framePaths: SubPathData[] = [...innerFrame.subPaths, ...outerFrame.subPaths];
  layers.push(
    {
      id: idGen('bdBride'),
      name: 'Symmetrical Damask Bride',
      role: 'bridges',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 1.0,
      elevation: 0.56,
      threadRoundness: 0.85,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: bride.subPaths,
    },
    {
      id: idGen('bdFrame'),
      name: 'Double Ornate Ogee Frame',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 0.96,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: framePaths,
    },
    {
      id: idGen('bdVolute'),
      name: 'Baroque Corner Volute',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 0.92,
      threadRoundness: 0.94,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: voluteRib.subPaths,
    },
  );

  layers.push(...boostedAcanthusLayers, ...crownLotus.layers);

  return layers;
}
