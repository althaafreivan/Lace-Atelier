import type { Vec2 } from '../../document/schema';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  buildPeriodicC1Scallop,
  generateOrganicBride,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams, SilhouetteFrame } from '../laceShui/grammarTypes';
import {
  generateGroundNet,
  type CanonicalGroundNetPattern,
} from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import { stampUniformPicotsAlongSubPath, makeAnchor, makeCircleSubPath, makeLineSubPath } from '../trim1d/types';
import {
  createGenePRNGs,
  getFreeformInternalFriezeSymmetry,
  type FreeformRecipe,
  type FriezeSymmetryMode,
} from './genome';
import {
  buildParametricFloral,
  buildParametricLeaf,
  buildParametricMedallion,
  buildParametricScroll,
  synthesizeMotifPalette,
} from './motifGenome';

export type Trim1DRhythmPattern = 'A-A' | 'A-B' | 'A-B-A-C' | 'crown-valley-bridge';
export type Trim1DRailOrnament = 'ladder-rungs' | 'zigzag-diamond' | 'picot-sawtooth' | 'braided-wave';
export type Trim1DEdgeProfile = 'scalloped' | 'pointed-ogive' | 'double-wave' | 'petal-hugging' | 'arch-and-tassel';
export type Trim1DPicotStyle = 'double-dot' | 'teardrop' | 'loop';

export interface PlacedMotifMeta {
  center: Vec2;
  radius: number;
  tier: 'primary' | 'secondary' | 'accent';
  connected: boolean;
}

export interface FreeformCandidate {
  layers: GeneratedSubLayer[];
  frame: SilhouetteFrame;
  symbolDefs?: Record<string, import('../../document/schema').SymbolDef>;
  placedMotifs: PlacedMotifMeta[];
  hasGroundNet: boolean;
  edgeSubPath?: SubPathData;
  speciesTag: string;
  structureKind: string;
  internalSymmetry: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildHeadingRails(
  railCount: number,
  ornament: Trim1DRailOrnament,
  tileWidth: number,
  yTop: number,
  yBot: number,
  tw: number,
  openworkHoles: boolean,
  idGen: (prefix?: string) => string,
): { motifPaths: SubPathData[]; holePaths: SubPathData[] } {
  const motifPaths: SubPathData[] = [];
  const holePaths: SubPathData[] = [];
  if (railCount <= 0) return { motifPaths, holePaths };

  const bandH = Math.max(14, yBot - yTop);
  for (let r = 0; r < railCount; r++) {
    const t = railCount === 1 ? 0.5 : r / (railCount - 1);
    const y = yTop + t * bandH;
    motifPaths.push(makeLineSubPath(idGen, { x: 0, y }, { x: tileWidth, y }));
  }

  const count = Math.max(10, Math.round(tileWidth / 28));
  const step = tileWidth / count;
  const midY = (yTop + yBot) * 0.5;

  if (ornament === 'ladder-rungs') {
    for (let i = 0; i < count; i++) {
      const x = i * step;
      motifPaths.push(makeLineSubPath(idGen, { x, y: yTop }, { x, y: yBot }));
      if (openworkHoles && i % 2 === 0 && bandH > 16) {
        holePaths.push(makeCircleSubPath(idGen, x + step * 0.5, midY, clamp(bandH * 0.16, 1.8, 3.8)));
      }
    }
  } else if (ornament === 'zigzag-diamond') {
    for (let i = 0; i < count; i++) {
      const x0 = i * step;
      const xMid = x0 + step * 0.5;
      const x1 = x0 + step;
      motifPaths.push(makeLineSubPath(idGen, { x: x0, y: yTop }, { x: xMid, y: yBot }));
      motifPaths.push(makeLineSubPath(idGen, { x: xMid, y: yBot }, { x: x1, y: yTop }));
    }
  } else if (ornament === 'picot-sawtooth') {
    for (let i = 0; i < count; i++) {
      const x0 = i * step;
      const xMid = x0 + step * 0.5;
      motifPaths.push(makeLineSubPath(idGen, { x: x0, y: yTop }, { x: xMid, y: yTop - 6.5 }));
      motifPaths.push(makeLineSubPath(idGen, { x: xMid, y: yTop - 6.5 }, { x: x0 + step, y: yTop }));
    }
  } else {
    // braided-wave
    const waveAnchors: Vec2[] = [];
    for (let i = 0; i <= count; i++) {
      const x = i * step;
      const y = midY + (i % 2 === 0 ? -bandH * 0.34 : bandH * 0.34);
      waveAnchors.push({ x, y });
    }
    motifPaths.push({
      closed: false,
      anchors: waveAnchors.map((p) => makeAnchor(idGen, p.x, p.y)),
    });
  }

  void tw;
  return { motifPaths, holePaths };
}

/**
 * Generates a freeform seed-driven 1D scalloped trim candidate with full
 * gene-stream isolation (locking motifSpecies and rolling edge leaves motifs identical!).
 */
export function buildFreeformTrim1DCandidate(
  recipe: FreeformRecipe,
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
  attemptOffset = 0,
): FreeformCandidate {
  const rngs = createGenePRNGs(recipe);
  const symMode: FriezeSymmetryMode = getFreeformInternalFriezeSymmetry(recipe);
  const palette = synthesizeMotifPalette(rngs.motifSpecies);

  // Rhythm gene
  const rhythmRng = attemptOffset > 0 && !recipe.lockedGenes.rhythm
    ? createPRNG(recipe.geneSeeds.rhythm + attemptOffset)
    : rngs.rhythm;
  const periodChoices = [2, 3, 4, 5, 6] as const;
  const k = rhythmRng.pick(periodChoices);
  const beatPattern: Trim1DRhythmPattern = rhythmRng.pick([
    'A-A',
    'A-B',
    'A-B-A-C',
    'crown-valley-bridge',
  ] as const);
  const period = tileWidth / k;

  // Structure gene (rails + zone budget)
  const structRng = attemptOffset > 0 && !recipe.lockedGenes.structure
    ? createPRNG(recipe.geneSeeds.structure + attemptOffset)
    : rngs.structure;
  const railCount = structRng.int(1, 3);
  const railOrnament: Trim1DRailOrnament = structRng.pick([
    'ladder-rungs',
    'zigzag-diamond',
    'picot-sawtooth',
    'braided-wave',
  ] as const);
  const headingPct = structRng.range(0.08, 0.16);
  const borderPct = structRng.range(0.16, 0.25);
  const yHeadingTop = 20;
  const yHeadingBot = yHeadingTop + Math.max(18, Math.round(tileHeight * headingPct));
  const fieldHeight = Math.max(140, tileHeight - yHeadingBot - Math.round(tileHeight * borderPct));
  const fieldMidY = yHeadingBot + fieldHeight * 0.54;

  // Artisan gene (3-tier hierarchy: cordonnet 1.0 : scroll 0.58 : fond 0.28)
  const tw = clamp(params.threadWeight ?? 1.0, 0.55, 1.8) * rngs.artisan.range(0.88, 1.14);
  const knockoutGapPx = clamp(params.knockoutGapPx ?? rngs.artisan.range(1.2, 2.2), 0.6, 4.0);
  const flowAlignedHatch = params.flowAlignedHatch ?? true;
  const openworkHoles = params.openworkHoles ?? recipe.openworkRatio > 0.12;
  const imp = clamp(recipe.organicImperfection, 0, 1);

  // Ground net gene
  const netChoice = rngs.groundNet.next();
  const netPattern: CanonicalGroundNetPattern | 'guipure-brides-only' =
    netChoice < 0.3
      ? 'hex-honeycomb'
      : netChoice < 0.56
        ? 'diamond-bobbinet'
        : netChoice < 0.74
          ? 'point-de-paris'
          : netChoice < 0.89
            ? 'spiderweb-guipure'
            : 'guipure-brides-only';
  const hasGroundNet = netPattern !== 'guipure-brides-only';
  const baseCellScale = clamp(
    params.fondMeshScale ?? (24 + (1 - recipe.density) * 16),
    20,
    46,
  );
  const cellScale =
    netPattern === 'point-de-paris' || netPattern === 'spiderweb-guipure'
      ? Math.max(30, baseCellScale * 1.35)
      : baseCellScale;

  // Isolated ID generators so rolling `edge` or `groundNet` never perturbs motif IDs
  const motifIdGen = createDeterministicIdGen(recipe.geneSeeds.motifSpecies, 'f1m');
  const structIdGen = createDeterministicIdGen(recipe.geneSeeds.structure, 'f1s');
  const edgeIdGen = createDeterministicIdGen(recipe.geneSeeds.edge, 'f1e');
  const netIdGen = createDeterministicIdGen(recipe.geneSeeds.groundNet, 'f1n');
  const bridgeIdGen = createDeterministicIdGen(recipe.geneSeeds.artisan, 'f1b');

  // Place motifs in fieldBand (independent of `edge` gene!)
  const motifLayers: GeneratedSubLayer[] = [];
  const placedMotifs: PlacedMotifMeta[] = [];
  const primaryCenters: Vec2[] = [];
  const densityScale = 0.72 + recipe.density * 0.42;

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * period;
    const isAlt = i % 2 === 1;
    const glideShift = symMode === 'frieze-p11g' && isAlt ? -14 : symMode === 'frieze-p11g' ? 14 : 0;
    const cy = fieldMidY + glideShift;
    const baseR = Math.min(period * 0.33, fieldHeight * 0.44) * densityScale;

    let slotType: 'primary' | 'secondary' | 'medallion' = 'primary';
    if (beatPattern === 'A-B' && isAlt) slotType = 'secondary';
    if (beatPattern === 'A-B-A-C' && i % 4 === 1) slotType = 'secondary';
    if (beatPattern === 'A-B-A-C' && i % 4 === 3) slotType = 'medallion';
    if (beatPattern === 'crown-valley-bridge' && isAlt) slotType = 'secondary';

    const rot =
      symMode === 'frieze-p1m1'
        ? 0
        : symMode === 'frieze-p11g'
          ? (isAlt ? 0.18 : -0.18)
          : 0.08 * Math.sin(i * 1.9);

    if (slotType === 'primary') {
      const built =
        palette.primaryKind === 'medallion'
          ? buildParametricMedallion(palette.medallion, {
              center: { x: cx, y: cy },
              radius: baseR,
              rotationRad: rot,
              seed: recipe.geneSeeds.motifSpecies + i * 37,
              organicImperfection: imp,
              complexity: recipe.complexity,
              openworkRatio: recipe.openworkRatio,
              threadWeight: tw,
              flowAlignedHatch,
              openworkHoles,
              knockoutGapPx,
              idGen: motifIdGen,
            })
          : buildParametricFloral(palette.floral, {
              center: { x: cx, y: cy },
              radius: baseR,
              rotationRad: rot,
              seed: recipe.geneSeeds.motifSpecies + i * 37,
              organicImperfection: imp,
              complexity: recipe.complexity,
              openworkRatio: recipe.openworkRatio,
              threadWeight: tw,
              flowAlignedHatch,
              openworkHoles,
              knockoutGapPx,
              idGen: motifIdGen,
            });
      motifLayers.push(...built.layers);
      placedMotifs.push({ center: { x: cx, y: cy }, radius: baseR, tier: 'primary', connected: true });
      primaryCenters.push({ x: cx, y: cy });
    } else if (slotType === 'medallion') {
      const mR = baseR * 0.72;
      const built = buildParametricMedallion(palette.medallion, {
        center: { x: cx, y: cy - 8 },
        radius: mR,
        rotationRad: rot + Math.PI / 8,
        seed: recipe.geneSeeds.motifSpecies + 300 + i * 41,
        organicImperfection: imp,
        complexity: recipe.complexity,
        openworkRatio: recipe.openworkRatio,
        threadWeight: tw * 0.9,
        flowAlignedHatch,
        openworkHoles,
        knockoutGapPx,
        idGen: motifIdGen,
      });
      motifLayers.push(...built.layers);
      placedMotifs.push({ center: { x: cx, y: cy - 8 }, radius: mR, tier: 'secondary', connected: true });
      primaryCenters.push({ x: cx, y: cy - 8 });
    } else {
      const sR = baseR * 0.62;
      const built = buildParametricFloral(palette.secondaryFloral, {
        center: { x: cx, y: cy + 8 },
        radius: sR,
        rotationRad: rot,
        seed: recipe.geneSeeds.motifSpecies + 150 + i * 29,
        organicImperfection: imp,
        complexity: recipe.complexity * 0.85,
        openworkRatio: recipe.openworkRatio,
        threadWeight: tw * 0.88,
        flowAlignedHatch,
        openworkHoles,
        knockoutGapPx,
        idGen: motifIdGen,
      });
      motifLayers.push(...built.layers);
      placedMotifs.push({ center: { x: cx, y: cy + 8 }, radius: sR, tier: 'secondary', connected: true });
      primaryCenters.push({ x: cx, y: cy + 8 });
    }

    // Flanking foliage leaves or ornamental scrolls based on complexity
    if (recipe.complexity > 0.25 && k <= 5) {
      const leafR = Math.max(20, baseR * 0.5);
      const leftX = cx - period * 0.32;
      const leafY = yHeadingBot + fieldHeight * 0.36;
      const leftLeaf = buildParametricLeaf(palette.leaf, {
        center: { x: leftX, y: leafY },
        radius: leafR,
        rotationRad: 0.72,
        seed: recipe.geneSeeds.motifSpecies + 600 + i * 19,
        organicImperfection: imp,
        complexity: recipe.complexity,
        openworkRatio: recipe.openworkRatio,
        threadWeight: tw * 0.82,
        flowAlignedHatch,
        openworkHoles,
        knockoutGapPx,
        idGen: motifIdGen,
      });
      motifLayers.push(...leftLeaf.layers);
      placedMotifs.push({ center: { x: leftX, y: leafY }, radius: leafR * 0.7, tier: 'accent', connected: true });

      if (symMode === 'frieze-p1m1' || recipe.complexity > 0.58) {
        const rightX = cx + period * 0.32;
        const rightScroll = buildParametricScroll(palette.scroll, {
          center: { x: rightX, y: leafY + 12 },
          radius: leafR * 0.78,
          rotationRad: -0.45,
          seed: recipe.geneSeeds.motifSpecies + 900 + i * 23,
          organicImperfection: imp,
          threadWeight: tw * 0.74,
          knockoutGapPx,
          idGen: motifIdGen,
        });
        motifLayers.push(...rightScroll.layers);
      }
    }
  }

  // Edge gene — strictly controls bottom envelope profile & picot trim!
  const edgeProfile: Trim1DEdgeProfile = rngs.edge.pick([
    'scalloped',
    'pointed-ogive',
    'double-wave',
    'petal-hugging',
    'arch-and-tassel',
  ] as const);
  const picotStyle: Trim1DPicotStyle = rngs.edge.pick(['double-dot', 'teardrop', 'loop'] as const);
  const scallopDepth = rngs.edge.range(64, 118);
  const baseEnvY = yHeadingBot + fieldHeight + 6;
  const envSamples = k * 18;
  const envRaw = new Array<number>(envSamples);

  for (let i = 0; i < envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    const phase = (x % period) / period;
    const wave = Math.sin(Math.PI * phase);
    let y = baseEnvY;
    if (edgeProfile === 'scalloped') {
      y = baseEnvY - 22 + wave * scallopDepth;
    } else if (edgeProfile === 'pointed-ogive') {
      y = baseEnvY - 28 + Math.pow(wave, 1.85) * (scallopDepth * 1.12);
    } else if (edgeProfile === 'double-wave') {
      y = baseEnvY - 14 + (0.65 * wave + 0.35 * Math.sin(Math.PI * 2 * phase) ** 2) * scallopDepth;
    } else if (edgeProfile === 'petal-hugging') {
      y = baseEnvY - 18 + Math.pow(wave, 0.72) * (scallopDepth * 0.94) + Math.sin(Math.PI * 3 * phase) * 10;
    } else {
      y = baseEnvY - 24 + wave * scallopDepth * 0.85;
    }
    envRaw[i] = clamp(y, yHeadingBot + 90, tileHeight - 30);
  }
  const scallop = buildPeriodicC1Scallop(envRaw, tileWidth, 4, edgeIdGen);

  // Inner cordonnet parallel edge curve
  const innerEnv = scallop.smoothedY.map((y) => Math.max(yHeadingBot + 60, y - 10));
  const innerScallop = buildPeriodicC1Scallop(innerEnv, tileWidth, 2, edgeIdGen);

  const picotPaths = stampUniformPicotsAlongSubPath(
    scallop.subPath,
    picotStyle === 'loop' ? 24 : 22,
    picotStyle === 'teardrop' ? 2.8 : 2.2,
    picotStyle === 'loop' ? 5.2 : 4.2,
    picotStyle === 'double-dot',
    edgeIdGen,
    tileWidth,
  );

  // Organic bridges connecting primary motifs to rail, bottom scallop, and neighbors
  const bridgePaths: SubPathData[] = [];
  const bridgeRng = createPRNG(recipe.geneSeeds.artisan + 77);
  for (let i = 0; i < primaryCenters.length; i++) {
    const p = primaryCenters[i];
    const bTop = generateOrganicBride(
      { x: p.x, y: Math.max(yHeadingBot + 10, p.y - 54) },
      { x: 0.18, y: -0.98 },
      { x: p.x + 12, y: yHeadingBot },
      { x: -0.1, y: -0.99 },
      bridgeRng,
      { width: 2.6 * tw, picotCount: hasGroundNet ? 1 : 2, samples: 10, idGen: bridgeIdGen },
    );
    bridgePaths.push(...bTop.subPaths);

    if (!hasGroundNet && primaryCenters.length > 1) {
      const q = primaryCenters[(i + 1) % primaryCenters.length];
      if (q.x > p.x) {
        const bSide = generateOrganicBride(
          { x: p.x + 36, y: p.y },
          { x: 0.96, y: 0.25 },
          { x: q.x - 36, y: q.y },
          { x: 0.96, y: -0.25 },
          bridgeRng,
          { width: 2.9 * tw, picotCount: 2, samples: 10, idGen: bridgeIdGen },
        );
        bridgePaths.push(...bSide.subPaths);
      }
    }
  }

  // Heading rails
  const rails = buildHeadingRails(
    railCount,
    railOrnament,
    tileWidth,
    yHeadingTop,
    yHeadingBot,
    tw,
    openworkHoles,
    structIdGen,
  );

  const layers: GeneratedSubLayer[] = [];

  // Layer 1: Fond ground net (3-tier weight ~ 0.28)
  if (hasGroundNet) {
    const net = generateGroundNet({
      pattern: netPattern,
      tileWidth,
      tileHeight,
      cellScale,
      periodicY: false,
      yTopAt: () => yHeadingBot,
      yBotAt: (x) => scallop.evaluateAtX(x).y - 4,
      bobbinetDots: netPattern === 'diamond-bobbinet' && recipe.complexity > 0.65,
      seed: recipe.geneSeeds.groundNet,
      minSegmentLengthPx: 1.5,
      idGen: netIdGen,
    });
    if (net.lines.length > 0) {
      layers.push({
        id: netIdGen('ffFond'),
        name: `Freeform Fond (${netPattern})`,
        role: 'mesh-picots',
        booleanOp: 'add',
        semanticRole: 'fond',
        knockoutBelow: false,
        elevation: 0.24,
        threadRoundness: 0.65,
        fillEnabled: false,
        fillColor: '#F5F0E6',
        fillOpacity: 0,
        strokeEnabled: true,
        strokeColor: '#EFE9DC',
        strokeWidth: 1.35 * tw,
        opacity: 0.72,
        subPaths: net.lines,
      });
    }
  }

  // Layer 2: Organic brides
  if (bridgePaths.length > 0) {
    layers.push({
      id: bridgeIdGen('ffBrides'),
      name: 'Organic Brides',
      role: 'bridges',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0.8,
      elevation: 0.56,
      threadRoundness: 0.82,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: bridgePaths,
    });
  }

  // Layer 3: Synthesized motifs (botanical, medallion, foliage, scrolls)
  layers.push(...motifLayers);

  // Layer 4: Heading rails
  if (rails.motifPaths.length > 0) {
    layers.push({
      id: structIdGen('ffRail'),
      name: `Heading Rail (${railOrnament})`,
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0.8,
      elevation: 0.86,
      threadRoundness: 0.9,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 2.8 * tw,
      opacity: 1,
      subPaths: rails.motifPaths,
    });
  }
  if (rails.holePaths.length > 0) {
    layers.push({
      id: structIdGen('ffRailHole'),
      name: 'Heading Eyelets',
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
      subPaths: rails.holePaths,
    });
  }

  // Layer 5: Periodic C1 Scallop edge + inner cordonnet + picots
  layers.push({
    id: edgeIdGen('ffScallop'),
    name: `Scallop Edge (${edgeProfile})`,
    role: 'skeleton',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0.9,
    elevation: 0.94,
    threadRoundness: 0.95,
    fillEnabled: false,
    fillColor: '#FFFFFF',
    fillOpacity: 0,
    strokeEnabled: true,
    strokeColor: '#FFFFFF',
    strokeWidth: 4.4 * tw,
    opacity: 1,
    subPaths: [scallop.subPath],
  });

  layers.push({
    id: edgeIdGen('ffEdgeInner'),
    name: 'Scallop Inner Cordonnet',
    role: 'skeleton',
    booleanOp: 'add',
    semanticRole: 'motif',
    knockoutBelow: false,
    elevation: 0.88,
    threadRoundness: 0.9,
    fillEnabled: false,
    fillColor: '#FFFFFF',
    fillOpacity: 0,
    strokeEnabled: true,
    strokeColor: '#F5F0E6',
    strokeWidth: 2.1 * tw,
    opacity: 0.94,
    subPaths: [innerScallop.subPath],
  });

  if (picotPaths.length > 0) {
    layers.push({
      id: edgeIdGen('ffPicots'),
      name: `Edge Picots (${picotStyle})`,
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.9,
      threadRoundness: 0.95,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: picotPaths,
    });
  }

  return {
    layers,
    edgeSubPath: scallop.subPath,
    placedMotifs,
    hasGroundNet,
    speciesTag: palette.speciesTag,
    structureKind: `${beatPattern}|${railOrnament}|${edgeProfile}`,
    internalSymmetry: symMode,
    frame: {
      silhouettePoly: [
        { x: 0, y: yHeadingTop },
        { x: tileWidth, y: yHeadingTop },
        { x: tileWidth, y: tileHeight },
        { x: 0, y: tileHeight },
      ],
      edgePolyline: scallop.polyline,
      yHeadingTop,
      yHeadingBottom: yHeadingBot,
      yBaseline: baseEnvY,
      archDepth: scallopDepth,
      archWidth: period,
      medallionCenters: primaryCenters,
    },
  };
}
