import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildAcanthusLeaf,
  buildBellflower,
  buildClothoidSprig,
  buildLayeredBlossom,
  expandCalligraphicRibbon,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen } from '../shared/prng';
import { resolve2DArtisanOpts } from './types';

/**
 * 2D Preset 1: Chantilly Ogee Botanical (default symmetry: wall-p2mm)
 * Generates the fundamental quadrant [0..W/2] x [0..H/2] which mirrors seamlessly
 * across all 4 quadrants via wall-p2mm (4x fewer anchors, exact seam symmetry).
 */
export function generateChantillyOgeeLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
): GeneratedSubLayer[] {
  const art = resolve2DArtisanOpts(params);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 'p2co');
  const hw = tileWidth * 0.5;
  const hh = tileHeight * 0.5;

  // Periodic diamond-bobbinet ground net inside the quadrant
  const net = generateGroundNet({
    pattern: 'diamond-bobbinet',
    tileWidth: hw,
    tileHeight: hh,
    cellScale: art.fondMeshScale * 1.2,
    periodicY: true,
    bobbinetDots: false,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // Periodic S-curve ogee trellis from (0, 0) -> (hw, hh) with vertical endpoint tangents
  const ogeeSteps = 22;
  const ogeePts: Vec2[] = [];
  for (let i = 0; i <= ogeeSteps; i++) {
    const t = i / ogeeSteps;
    const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const x = hw * smooth + art.imperfection * 8 * noise.periodic2D(t, 0.25, 1.4, 1.4) * Math.sin(Math.PI * t);
    const y = hh * t;
    ogeePts.push({ x, y });
  }
  const ogeeRibbon = expandCalligraphicRibbon(ogeePts, {
    maxWidth: 8.2 * art.threadWeight,
    minWidthRatio: 0.42,
    curvatureSwell: 0.28,
    organicDrift: 0.05 * art.imperfection,
    seed: params.seed + 11,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });

  // Subtle companion inner ogee vine
  const vinePts: Vec2[] = ogeePts.map((p, idx) => {
    const t = idx / ogeeSteps;
    return {
      x: p.x + Math.sin(Math.PI * 2 * t) * 18,
      y: p.y,
    };
  });
  const vineRibbon = expandCalligraphicRibbon(vinePts, {
    maxWidth: 3.6 * art.threadWeight,
    minWidthRatio: 0.35,
    curvatureSwell: 0.2,
    organicDrift: 0.04 * art.imperfection,
    seed: params.seed + 29,
    noiseField: noise,
    fitTolerancePx: 1.25,
    idGen,
  });

  // 3-scale botanical hierarchy placed strictly inside quadrant bays
  const primaryBlossom = buildLayeredBlossom({
    center: { x: hw * 0.36, y: hh * 0.48 },
    radius: 68 * (0.85 + art.floralDensity * 0.16),
    petalCount: 5,
    centerStyle: 'eyelet',
    rotationRad: -0.25,
    seed: params.seed + 101,
    organicImperfection: art.imperfection,
    threadWeight: art.threadWeight * 0.92,
    hatchPitchPx: 5.8,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  const bellflower = buildBellflower({
    center: { x: hw * 0.72, y: hh * 0.26 },
    radius: 42 * (0.88 + art.floralDensity * 0.14),
    rotationRad: 0.28,
    seed: params.seed + 203,
    organicImperfection: art.imperfection,
    threadWeight: art.threadWeight * 0.88,
    hatchPitchPx: 5.8,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  const acanthus = buildAcanthusLeaf({
    center: { x: hw * 0.64, y: hh * 0.74 },
    radius: 46,
    lobeCount: 3,
    rotationRad: -0.58,
    seed: params.seed + 307,
    organicImperfection: art.imperfection,
    threadWeight: art.threadWeight * 0.88,
    hatchPitchPx: 6.0,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  const sprig = buildClothoidSprig({
    center: { x: hw * 0.22, y: hh * 0.2 },
    radius: 30,
    rotationRad: 0.65,
    curlStrength: 1.15,
    budCount: 4,
    seed: params.seed + 409,
    organicImperfection: art.imperfection,
    threadWeight: art.threadWeight * 0.84,
    enableHatch: art.flowAlignedHatch,
    enableHoles: art.openworkHoles,
    knockoutGapPx: art.knockoutGapPx,
    idGen,
  });

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('coFond'),
      name: 'Bobbinet Tulle Fond',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.22,
      threadRoundness: 0.65,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 1.5,
      opacity: 0.72,
      subPaths: net.lines,
    });
  }
  if (net.dots.length > 0) {
    layers.push({
      id: idGen('coDots'),
      name: 'Bobbinet Knots',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.27,
      threadRoundness: 0.8,
      fillEnabled: true,
      fillColor: '#EFE9DC',
      strokeEnabled: false,
      strokeColor: '#EFE9DC',
      strokeWidth: 0,
      opacity: 0.76,
      subPaths: net.dots,
    });
  }

  const trellisPaths: SubPathData[] = [...vineRibbon.subPaths, ...ogeeRibbon.subPaths];
  layers.push({
    id: idGen('coOgee'),
    name: 'Ogee S-Curve Trellis',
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
    subPaths: trellisPaths,
  });

  layers.push(...sprig.layers, ...acanthus.layers, ...bellflower.layers, ...primaryBlossom.layers);

  return layers;
}
