import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildLayeredBlossom,
  buildPeriodicC1Scallop,
  expandCalligraphicRibbon,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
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
 * 1D Preset 1: Spoked Wheel Medallion
 * Double heading rail + fine vertical ladder rungs + semi-circular spoked medallions
 * (12-16 tapering radial spokes, 2 concentric calligraphic arcs, central eyelet blossom)
 * + diamond-bobbinet fond + periodic C1 wheel rim + uniform Arc-Length double-dot picots.
 */
export function generateSpokedWheelLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSubLayer[] {
  const art = resolveArtisanOpts(params);
  const k = resolveExactPeriodCount(params.archCount, 4);
  const period = tileWidth / k;
  const rng = createPRNG(params.seed);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 't1sw');

  const yTop = 26;
  const yRailBot = 58;
  const radius = Math.min(period * 0.48, (tileHeight - yRailBot - 38) * 0.92);
  const centerY = yRailBot + 2;

  // Periodic C1 scallop envelope following each semi-circular wheel arch
  const envSamples = k * 24;
  const envY = new Array<number>(envSamples);
  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const localU = ((x % period) / period) * 2 - 1; // -1..1
    const archH = Math.sqrt(Math.max(0, 1 - localU * localU));
    envY[i] = centerY + Math.max(radius * 0.16, radius * archH);
  }
  const scallop = buildPeriodicC1Scallop(envY, tileWidth, 2, idGen);

  // Double heading rail with ladder rungs
  const header = makeDoubleRailHeader(
    idGen,
    tileWidth,
    yTop,
    yRailBot,
    24,
    art.openworkHoles,
    22,
  );

  // Diamond-bobbinet ground net clipped strictly inside [yRailBot, scallop(x) - 4]
  const net = generateGroundNet({
    pattern: 'diamond-bobbinet',
    tileWidth,
    tileHeight,
    cellScale: clamp(art.fondMeshScale * 1.15, 20, 48),
    periodicY: false,
    yTopAt: () => yRailBot,
    yBotAt: (x) => scallop.evaluateAtX(x).y - 4,
    bobbinetDots: false,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // Concentric calligraphic arcs & tapering radial spokes per wheel
  const arcSubPaths: SubPathData[] = [];
  const spokeSubPaths: SubPathData[] = [];
  const blossomLayers: GeneratedSubLayer[] = [];
  const spokeCount = Math.max(12, Math.min(16, Math.round(12 + art.floralDensity * 4)));

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * period;
    const arcRadii = [radius * 0.44, radius * 0.72];

    for (let rIdx = 0; rIdx < arcRadii.length; rIdx++) {
      const ar = arcRadii[rIdx];
      const pts: Vec2[] = [];
      const arcSteps = 18;
      for (let s = 0; s <= arcSteps; s++) {
        const theta = Math.PI * (s / arcSteps);
        const wobble = 1 + art.imperfection * 0.02 * noise.periodic1D((i + s / arcSteps) / k, 1.5);
        pts.push({
          x: cx + Math.cos(theta) * ar * wobble,
          y: centerY + Math.sin(theta) * ar * wobble,
        });
      }
      const ribbon = expandCalligraphicRibbon(pts, {
        maxWidth: (rIdx === 1 ? 5.2 : 4.2) * art.threadWeight,
        minWidthRatio: 0.42,
        curvatureSwell: 0.2,
        organicDrift: 0.04 * art.imperfection,
        seed: params.seed + i * 31 + rIdx * 7,
        noiseField: noise,
        fitTolerancePx: 1.25,
        idGen,
      });
      arcSubPaths.push(...ribbon.subPaths);
    }

    // Tapering radial spokes
    for (let sp = 1; sp <= spokeCount; sp++) {
      const frac = sp / (spokeCount + 1);
      const baseAngle = Math.PI * frac;
      const jitter = rng.signed() * 0.028 * art.imperfection;
      const ang = baseAngle + jitter;
      const rStart = radius * 0.16;
      const rEnd = radius * 0.96;
      const midR = (rStart + rEnd) * 0.5;
      const bend = rng.signed() * 3.5 * art.imperfection;
      const spine: Vec2[] = [
        { x: cx + Math.cos(ang) * rStart, y: centerY + Math.sin(ang) * rStart },
        {
          x: cx + Math.cos(ang) * midR - Math.sin(ang) * bend,
          y: centerY + Math.sin(ang) * midR + Math.cos(ang) * bend,
        },
        { x: cx + Math.cos(ang) * rEnd, y: centerY + Math.sin(ang) * rEnd },
      ];
      const spokeRibbon = expandCalligraphicRibbon(spine, {
        maxWidth: (sp % 2 === 0 ? 3.4 : 2.5) * art.threadWeight,
        minWidthRatio: 0.34,
        curvatureSwell: 0.18,
        organicDrift: 0.04 * art.imperfection,
        seed: params.seed + 200 + i * 37 + sp,
        noiseField: noise,
        fitTolerancePx: 1.2,
        idGen,
      });
      spokeSubPaths.push(...spokeRibbon.subPaths);
    }

    // Compact central layered blossom
    const hub = buildLayeredBlossom({
      center: { x: cx, y: centerY + radius * 0.2 },
      radius: Math.max(18, radius * 0.24),
      petalCount: 5,
      centerStyle: 'eyelet',
      rotationRad: -Math.PI * 0.5,
      seed: params.seed + 500 + i * 19,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight * 0.88,
      hatchPitchPx: 5.5,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    blossomLayers.push(...hub.layers);
  }

  // Outer scalloped cordonnet rim + uniform double-dot picots
  const rimPicots = stampUniformPicotsAlongSubPath(
    scallop.subPath,
    24,
    2.2,
    4.5,
    true,
    idGen,
    tileWidth,
  );

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('swFond'),
      name: 'Diamond Bobbinet Fond',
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
  if (net.dots.length > 0) {
    layers.push({
      id: idGen('swDots'),
      name: 'Bobbinet Knots',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.28,
      threadRoundness: 0.8,
      fillEnabled: true,
      fillColor: '#EFE9DC',
      strokeEnabled: false,
      strokeColor: '#EFE9DC',
      strokeWidth: 0,
      opacity: 0.8,
      subPaths: net.dots,
    });
  }

  if (spokeSubPaths.length > 0) {
    layers.push({
      id: idGen('swSpokes'),
      name: 'Radial Tapered Spokes',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx * 0.7,
      elevation: 0.72,
      threadRoundness: 0.88,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: spokeSubPaths,
    });
  }

  if (arcSubPaths.length > 0) {
    layers.push({
      id: idGen('swArcs'),
      name: 'Concentric Wheel Arcs',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 0.9,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: arcSubPaths,
    });
  }

  layers.push(...blossomLayers);

  layers.push({
    id: idGen('swHeader'),
    name: 'Double Heading Rail & Ladder',
    role: 'skeleton',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: false,
    elevation: 0.92,
    threadRoundness: 0.92,
    fillEnabled: false,
    fillColor: '#F5F0E6',
    strokeEnabled: true,
    strokeColor: '#FFFFFF',
    strokeWidth: 3.4 * art.threadWeight,
    opacity: 1,
    subPaths: header.railLines,
  });

  if (header.picots.length > 0 || rimPicots.length > 0) {
    layers.push({
      id: idGen('swPicots'),
      name: 'Double-Dot Arc-Length Picots',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.96,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: [...header.picots, ...rimPicots],
    });
  }

  layers.push({
    id: idGen('swRim'),
    name: 'Periodic C1 Wheel Rim',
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
    strokeWidth: 4.8 * art.threadWeight,
    opacity: 1,
    subPaths: [scallop.subPath],
  });

  if (header.holes.length > 0) {
    layers.push({
      id: idGen('swHoles'),
      name: 'Heading Ladder Eyelets',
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
