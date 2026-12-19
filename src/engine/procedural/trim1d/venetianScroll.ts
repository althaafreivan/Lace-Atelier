import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  breakMirrorSymmetry,
  buildPeriodicC1Scallop,
  expandCalligraphicRibbon,
  generateOrganicBride,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import {
  clamp,
  makeCircleSubPath,
  makeDoubleRailHeader,
  resolveArtisanOpts,
  resolveExactPeriodCount,
  stampUniformPicotsAlongSubPath,
} from './types';

function sampleCScrollSpine(
  cx: number,
  cy: number,
  radius: number,
  startAng: number,
  sweepAng: number,
  steps = 20,
): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = startAng + t * sweepAng;
    const r = radius * (1 - 0.56 * Math.pow(t, 1.35));
    pts.push({
      x: cx + Math.cos(ang) * r,
      y: cy + Math.sin(ang) * r,
    });
  }
  return pts;
}

/**
 * 1D Preset 4: Venetian Scroll & Picot
 * Bold sculpted C-scrolls & S-scrolls with heavy tapered cordonnet (elevation 1.0,
 * knockoutBelow: true, knockoutGapPx >= 2.0) connected by tangential S-curve Venetian
 * brides (organicBridges) over dense hex-honeycomb fond + double-scallop picot border.
 */
export function generateVenetianScrollLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSubLayer[] {
  const art = resolveArtisanOpts(params);
  const k = resolveExactPeriodCount(params.archCount, 3);
  const period = tileWidth / k;
  const rng = createPRNG(params.seed);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 't1vs');

  const yTop = 28;
  const yRailBot = 52;
  const yShallow = 220;
  const yDeep = Math.min(tileHeight - 44, 434);
  const knockGap = Math.max(2.0, art.knockoutGapPx);

  // Double-scallop periodic C1 envelope
  const envSamples = k * 24;
  const envOuterY = new Array<number>(envSamples);
  const envInnerY = new Array<number>(envSamples);
  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const phase = (x % period) / period;
    const primary = Math.sin(Math.PI * phase);
    const subLobe = 0.08 * Math.abs(Math.sin(Math.PI * 2 * phase));
    const h = clamp(primary + subLobe, 0, 1);
    const yO = yShallow + (yDeep - yShallow) * h;
    envOuterY[i] = yO;
    envInnerY[i] = yO - 20;
  }
  const outerScallop = buildPeriodicC1Scallop(envOuterY, tileWidth, 2, idGen);
  const innerScallop = buildPeriodicC1Scallop(envInnerY, tileWidth, 2, idGen);

  const header = makeDoubleRailHeader(idGen, tileWidth, yTop, yRailBot, 26, art.openworkHoles, 0);

  // Dense hex-honeycomb fond
  const net = generateGroundNet({
    pattern: 'hex-honeycomb',
    tileWidth,
    tileHeight,
    cellScale: Math.max(16, art.fondMeshScale * 0.85),
    periodicY: false,
    yTopAt: () => yRailBot,
    yBotAt: (x) => innerScallop.evaluateAtX(x).y - 2,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  const scrollLeftSubPaths: SubPathData[] = [];
  const scrollRightSubPaths: SubPathData[] = [];
  const scrollCenterSubPaths: SubPathData[] = [];
  const bridgeSubPaths: SubPathData[] = [];
  const holeSubPaths: SubPathData[] = [];
  const scrollW = 9.0 * art.threadWeight;

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * period;
    const scrollR = Math.min(period * 0.25, 76) * (0.85 + art.floralDensity * 0.16);
    const cy = 225;

    // Left C-scroll
    const leftSpine = sampleCScrollSpine(cx - scrollR * 0.65, cy, scrollR, -Math.PI * 0.62, Math.PI * 1.95, 22);
    // Quasi-symmetrical right C-scroll using breakMirrorSymmetry
    const rightSpine = breakMirrorSymmetry(leftSpine, cx, rng, art.imperfection);

    for (const [idx, sp] of [leftSpine, rightSpine].entries()) {
      const rib = expandCalligraphicRibbon(sp, {
        maxWidth: scrollW,
        minWidthRatio: 0.28,
        taperGamma: 0.78,
        curvatureSwell: 0.32,
        organicDrift: 0.06 * art.imperfection,
        seed: params.seed + i * 43 + idx * 17,
        noiseField: noise,
        fitTolerancePx: 1.25,
        idGen,
      });
      if (idx === 0) scrollLeftSubPaths.push(...rib.subPaths);
      else scrollRightSubPaths.push(...rib.subPaths);

      if (art.openworkHoles) {
        const eye = sp[sp.length - 1];
        holeSubPaths.push(makeCircleSubPath(idGen, eye.x, eye.y, Math.max(2.6, scrollR * 0.09)));
      }
    }

    // Central upright S-scroll crest linking paired volutes
    const sSpine: Vec2[] = [];
    for (let s = 0; s <= 18; s++) {
      const t = s / 18;
      sSpine.push({
        x: cx + Math.sin(t * Math.PI * 2) * scrollR * 0.28,
        y: yRailBot + 24 + t * (yDeep - yRailBot - 110),
      });
    }
    const sRib = expandCalligraphicRibbon(sSpine, {
      maxWidth: scrollW * 0.78,
      minWidthRatio: 0.3,
      curvatureSwell: 0.28,
      organicDrift: 0.05 * art.imperfection,
      seed: params.seed + 300 + i * 19,
      noiseField: noise,
      fitTolerancePx: 1.2,
      idGen,
    });
    scrollCenterSubPaths.push(...sRib.subPaths);

    // Tangential S-curve Venetian brides connecting scrolls to rail & neighbors
    const railBridgeL = generateOrganicBride(
      leftSpine[0],
      { x: 0.4, y: -0.9 },
      { x: cx - scrollR * 0.9, y: yRailBot },
      { x: -0.15, y: -0.98 },
      rng,
      { width: 3.2 * art.threadWeight, picotCount: 2, samples: 12, idGen },
    );
    const railBridgeR = generateOrganicBride(
      rightSpine[0],
      { x: -0.4, y: -0.9 },
      { x: cx + scrollR * 0.9, y: yRailBot },
      { x: 0.15, y: -0.98 },
      rng,
      { width: 3.2 * art.threadWeight, picotCount: 2, samples: 12, idGen },
    );
    const crossBridge = generateOrganicBride(
      leftSpine[7],
      { x: 0.95, y: 0.25 },
      rightSpine[7],
      { x: 0.95, y: -0.25 },
      rng,
      { width: 3.0 * art.threadWeight, picotCount: 2, samples: 12, idGen },
    );
    const valleyBridge = generateOrganicBride(
      { x: i * period + period * 0.12, y: yShallow + 12 },
      { x: 0.85, y: 0.5 },
      { x: i * period + period * 0.28, y: cy + scrollR * 0.38 },
      { x: 0.8, y: 0.6 },
      rng,
      { width: 2.8 * art.threadWeight, picotCount: 1, samples: 10, idGen },
    );
    bridgeSubPaths.push(
      ...railBridgeL.subPaths,
      ...railBridgeR.subPaths,
      ...crossBridge.subPaths,
      ...valleyBridge.subPaths,
    );
  }

  const picots = stampUniformPicotsAlongSubPath(
    outerScallop.subPath,
    20,
    2.4,
    4.2,
    false,
    idGen,
    tileWidth,
  );

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('vsFond'),
      name: 'Dense Honeycomb Fond',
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
      id: idGen('vsBrides'),
      name: 'Venetian Picot Brides',
      role: 'bridges',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 1.0,
      elevation: 0.58,
      threadRoundness: 0.84,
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

  layers.push(
    {
      id: idGen('vsScrollL'),
      name: 'Sculpted Left C-Scrolls',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: knockGap,
      elevation: 0.94,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: scrollLeftSubPaths,
    },
    {
      id: idGen('vsScrollR'),
      name: 'Sculpted Right C-Scrolls',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: knockGap,
      elevation: 0.97,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: scrollRightSubPaths,
    },
    {
      id: idGen('vsScrollC'),
      name: 'Sculpted Center S-Scrolls',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: knockGap,
      elevation: 1.0,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: scrollCenterSubPaths,
    },
    {
      id: idGen('vsHeader'),
      name: 'Heading Rail',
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
      strokeWidth: 3.4 * art.threadWeight,
      opacity: 1,
      subPaths: header.railLines,
    },
    {
      id: idGen('vsDoubleScallop'),
      name: 'Double Scallop Rim',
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
      strokeWidth: 4.4 * art.threadWeight,
      opacity: 1,
      subPaths: [outerScallop.subPath, innerScallop.subPath],
    },
  );

  if (picots.length > 0) {
    layers.push({
      id: idGen('vsPicots'),
      name: 'Venetian Edge Picots',
      role: 'mesh-picots',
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
      subPaths: picots,
    });
  }

  const allHoles = [...header.holes, ...holeSubPaths];
  if (allHoles.length > 0) {
    layers.push({
      id: idGen('vsHoles'),
      name: 'Scroll Volute Eyelets',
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
