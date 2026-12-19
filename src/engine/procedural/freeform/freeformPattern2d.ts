import type { SymbolDef, Vec2 } from '../../document/schema';
import { sampleToroidalPoissonDisk } from '../../botanical/torusPoisson';
import type { SubPathData } from '../../geometry/bezierMath';
import {
  expandCalligraphicRibbon,
  generateOrganicBride,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import {
  generateGroundNet,
  type CanonicalGroundNetPattern,
} from '../shared/groundNetGen';
import { createDeterministicIdGen, createPRNG } from '../shared/prng';
import { make2DCircleSubPath } from '../pattern2d/types';
import type { FreeformCandidate, PlacedMotifMeta } from './freeformTrim1d';
import {
  createGenePRNGs,
  getFreeformWallpaperSymmetry,
  type FreeformRecipe,
} from './genome';
import {
  buildParametricFloral,
  buildParametricLeaf,
  buildParametricMedallion,
  buildParametricScroll,
  synthesizeMotifPalette,
  type MotifGeometryBuild,
} from './motifGenome';

export type Pattern2DStructureKind =
  | 'ogee-trellis'
  | 'diamond-lattice'
  | 'medallion-drop'
  | 'organic-poisson-garden'
  | 'scrolling-vine-allover';

interface InstanceTransform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Registers every sub-layer of a canonical origin-centered MotifGeometryBuild
 * into `symbolDefs` and emits instanced `GeneratedSubLayer`s (keeping unique
 * anchor counts dramatically under 7,500).
 */
function registerInstancedMotif(
  prefix: string,
  build: MotifGeometryBuild,
  instances: InstanceTransform[],
  symbolDefs: Record<string, SymbolDef>,
  outLayers: GeneratedSubLayer[],
  radius: number,
  idGen: (p?: string) => string,
): void {
  if (instances.length === 0) return;
  build.layers.forEach((layer, idx) => {
    if (layer.subPaths.length === 0) return;
    const symId = `${prefix}_${idx}`;
    symbolDefs[symId] = {
      id: symId,
      width: radius * 2,
      height: radius * 2,
      subPaths: layer.subPaths,
      silhouette: idx === 0 && build.silhouettePolys.length > 0 ? build.silhouettePolys : undefined,
    };
    outLayers.push({
      ...layer,
      id: idGen(prefix),
      subPaths: [],
      sourceSymbolId: symId,
      symbolInstances: instances,
    });
  });
}

/**
 * Generates a freeform seed-driven 2D all-over seamless pattern candidate
 * with `symbolDefs` instancing, Auto-Knockout (`Fond -> Motif -> Hole`),
 * and 5 macro composition grammars.
 */
export function buildFreeformPattern2DCandidate(
  recipe: FreeformRecipe,
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
  attemptOffset = 0,
): FreeformCandidate {
  const rngs = createGenePRNGs(recipe);
  const symMode = getFreeformWallpaperSymmetry(recipe);
  const palette = synthesizeMotifPalette(rngs.motifSpecies);

  const structureKind: Pattern2DStructureKind = rngs.structure.pick([
    'ogee-trellis',
    'diamond-lattice',
    'medallion-drop',
    'organic-poisson-garden',
    'scrolling-vine-allover',
  ] as const);

  // Artisan gene (3-tier hierarchy: cordonnet 1.0 : scroll/vine 0.58 : fond 0.28)
  const tw = clamp(params.threadWeight ?? 1.0, 0.55, 1.8) * rngs.artisan.range(0.88, 1.14);
  const knockoutGapPx = clamp(params.knockoutGapPx ?? rngs.artisan.range(1.2, 2.2), 0.6, 4.0);
  const flowAlignedHatch = params.flowAlignedHatch ?? true;
  const openworkHoles = params.openworkHoles ?? recipe.openworkRatio > 0.12;
  const imp = clamp(recipe.organicImperfection, 0, 1);

  const netChoice = rngs.groundNet.next();
  const netPattern: CanonicalGroundNetPattern | 'guipure-brides-only' =
    netChoice < 0.30
      ? 'diamond-bobbinet'
      : netChoice < 0.56
        ? 'hex-honeycomb'
        : netChoice < 0.74
          ? 'point-de-paris'
          : netChoice < 0.90
            ? 'spiderweb-guipure'
            : 'guipure-brides-only';
  const hasGroundNet = netPattern !== 'guipure-brides-only';

  const idGen = createDeterministicIdGen(recipe.geneSeeds.structure, 'f2s');
  const netIdGen = createDeterministicIdGen(recipe.geneSeeds.groundNet, 'f2n');
  const motifIdGen = createDeterministicIdGen(recipe.geneSeeds.motifSpecies, 'f2m');
  const edgeIdGen = createDeterministicIdGen(recipe.geneSeeds.edge, 'f2e');
  const noise = createPeriodicNoise(recipe.seed);

  // Fundamental domain dimensions match SemanticCompositor symmetry transforms
  const domainW = symMode === 'wall-p2mm' || symMode === 'wall-p4m' ? tileWidth * 0.5 : tileWidth;
  const domainH = symMode === 'wall-p2mm' || symMode === 'wall-p4m' ? tileHeight * 0.5 : tileHeight;
  const isP4M = symMode === 'wall-p4m';

  const isFullTile = symMode === 'wall-p1' || symMode === 'wall-halfdrop';
  const baseCellScale = clamp(
    params.fondMeshScale ?? (isFullTile ? 36 : 24) + (1 - recipe.density) * 14,
    isFullTile ? 34 : 22,
    56,
  );
  const cellScale =
    netPattern === 'point-de-paris' || netPattern === 'spiderweb-guipure'
      ? Math.max(isFullTile ? 46 : 32, baseCellScale * 1.3)
      : baseCellScale;

  const layers: GeneratedSubLayer[] = [];
  const symbolDefs: Record<string, SymbolDef> = {};
  const placedMotifs: PlacedMotifMeta[] = [];

  // Layer 1: Ground Net Fond
  if (hasGroundNet) {
    const net = generateGroundNet({
      pattern: netPattern,
      tileWidth: domainW,
      tileHeight: domainH,
      cellScale,
      periodicY: true,
      halfDropPeriodic: symMode === 'wall-halfdrop',
      clipPolygons: isP4M
        ? [[{ x: 0, y: 0 }, { x: domainW, y: 0 }, { x: domainW, y: domainH }]]
        : undefined,
      bobbinetDots: netPattern === 'diamond-bobbinet' && recipe.complexity > 0.65,
      seed: recipe.geneSeeds.groundNet,
      minSegmentLengthPx: 1.5,
      idGen: netIdGen,
    });
    if (net.lines.length > 0) {
      layers.push({
        id: netIdGen('f2Fond'),
        name: `Fond (${netPattern})`,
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

  // Synthesize canonical origin-centered species once -> instanced via symbolDefs!
  const attemptIdx = Math.max(0, Math.round(attemptOffset / 997)) % 6;
  const attemptMult =
    attemptOffset === 0 || recipe.lockedGenes.rhythm
      ? 1
      : [1, 1.12, 0.9, 1.2, 0.84, 1.06][attemptIdx];
  const densityScale = (0.8 + recipe.density * 0.4) * attemptMult;
  const primaryR = (isP4M ? 78 : symMode === 'wall-p2mm' ? 104 : 136) * densityScale;
  const secondaryR = primaryR * 0.58;
  const leafR = primaryR * 0.5;

  const primaryBuild =
    palette.primaryKind === 'medallion'
      ? buildParametricMedallion(palette.medallion, {
          center: { x: 0, y: 0 },
          radius: primaryR,
          rotationRad: 0,
          seed: recipe.geneSeeds.motifSpecies,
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
          center: { x: 0, y: 0 },
          radius: primaryR,
          rotationRad: 0,
          seed: recipe.geneSeeds.motifSpecies,
          organicImperfection: imp,
          complexity: recipe.complexity,
          openworkRatio: recipe.openworkRatio,
          threadWeight: tw,
          flowAlignedHatch,
          openworkHoles,
          knockoutGapPx,
          idGen: motifIdGen,
        });

  const secondaryBuild = buildParametricFloral(palette.secondaryFloral, {
    center: { x: 0, y: 0 },
    radius: secondaryR,
    rotationRad: 0,
    seed: recipe.geneSeeds.motifSpecies + 211,
    organicImperfection: imp,
    complexity: recipe.complexity * 0.85,
    openworkRatio: recipe.openworkRatio,
    threadWeight: tw * 0.88,
    flowAlignedHatch,
    openworkHoles,
    knockoutGapPx,
    idGen: motifIdGen,
  });

  const leafBuild = buildParametricLeaf(palette.leaf, {
    center: { x: 0, y: 0 },
    radius: leafR,
    rotationRad: 0,
    seed: recipe.geneSeeds.motifSpecies + 419,
    organicImperfection: imp,
    complexity: recipe.complexity,
    openworkRatio: recipe.openworkRatio,
    threadWeight: tw * 0.84,
    flowAlignedHatch,
    openworkHoles,
    knockoutGapPx,
    idGen: motifIdGen,
  });

  const scrollBuild = buildParametricScroll(palette.scroll, {
    center: { x: 0, y: 0 },
    radius: secondaryR * 0.9,
    rotationRad: 0,
    seed: recipe.geneSeeds.motifSpecies + 613,
    organicImperfection: imp,
    threadWeight: tw * 0.78,
    knockoutGapPx,
    idGen: motifIdGen,
  });

  const trellisPaths: SubPathData[] = [];
  const pearlPaths: SubPathData[] = [];
  const primaryInst: InstanceTransform[] = [];
  const secondaryInst: InstanceTransform[] = [];
  const leafInst: InstanceTransform[] = [];
  const scrollInst: InstanceTransform[] = [];

  const placeRng = createPRNG(recipe.geneSeeds.rhythm + attemptOffset);
  const pearlStyle = rngs.edge.pick(['beaded', 'sparse', 'none'] as const);

  const pushInst = (
    arr: InstanceTransform[],
    tier: PlacedMotifMeta['tier'],
    x: number,
    y: number,
    r: number,
    rotation: number,
    scale = 1,
  ) => {
    arr.push({ x, y, rotation, scaleX: scale, scaleY: scale });
    placedMotifs.push({ center: { x, y }, radius: r * scale, tier, connected: true });
  };

  // 5 Macro Structural Grammars
  if (structureKind === 'ogee-trellis') {
    const steps = 16;
    const pts: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const x = isP4M
        ? domainW * (0.28 + 0.72 * smooth)
        : domainW * smooth;
      const y = domainH * t;
      pts.push({ x, y });
    }
    const rib = expandCalligraphicRibbon(pts, {
      maxWidth: 7.4 * tw,
      minWidthRatio: 0.42,
      curvatureSwell: 0.25,
      organicDrift: 0.04 * imp,
      seed: recipe.geneSeeds.structure,
      noiseField: noise,
      fitTolerancePx: 1.5,
      idGen,
    });
    trellisPaths.push(...rib.subPaths);
    if (pearlStyle === 'beaded') {
      for (let i = 2; i < pts.length; i += 3) {
        pearlPaths.push(make2DCircleSubPath(edgeIdGen, pts[i].x, pts[i].y, 2.8 * tw));
      }
    }

    if (isP4M) {
      pushInst(primaryInst, 'primary', domainW * 0.72, domainH * 0.3, primaryR, 0.2);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.14, leafR, 0.8);
    } else if (symMode === 'wall-p2mm') {
      pushInst(primaryInst, 'primary', domainW * 0.34, domainH * 0.52, primaryR, -0.22);
      pushInst(secondaryInst, 'secondary', domainW * 0.74, domainH * 0.24, secondaryR, 0.35);
      pushInst(leafInst, 'accent', domainW * 0.66, domainH * 0.76, leafR, -0.58);
      pushInst(scrollInst, 'accent', domainW * 0.2, domainH * 0.18, secondaryR * 0.9, 0.45);
    } else {
      pushInst(primaryInst, 'primary', domainW * 0.26, domainH * 0.26, primaryR, -0.2);
      pushInst(primaryInst, 'primary', domainW * 0.74, domainH * 0.74, primaryR, 0.25, 0.94);
      pushInst(secondaryInst, 'secondary', domainW * 0.74, domainH * 0.24, secondaryR, 0.15);
      pushInst(secondaryInst, 'secondary', domainW * 0.24, domainH * 0.74, secondaryR, -0.2);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.48, leafR, 0.75);
      pushInst(leafInst, 'accent', domainW * 0.12, domainH * 0.5, leafR * 0.92, -0.55);
      pushInst(scrollInst, 'accent', domainW * 0.5, domainH * 0.14, secondaryR * 0.9, 0.3);
      pushInst(scrollInst, 'accent', domainW * 0.86, domainH * 0.48, secondaryR * 0.9, -0.4);
    }
  } else if (structureKind === 'diamond-lattice') {
    const diagA: Vec2[] = [
      { x: 0, y: 0 },
      { x: domainW, y: domainH },
    ];
    const diagB: Vec2[] = [
      { x: domainW, y: 0 },
      { x: 0, y: domainH },
    ];
    for (const d of [diagA, diagB]) {
      const rib = expandCalligraphicRibbon(d, {
        maxWidth: 6.8 * tw,
        minWidthRatio: 0.45,
        curvatureSwell: 0.18,
        organicDrift: 0.03 * imp,
        seed: recipe.geneSeeds.structure + 17,
        fitTolerancePx: 1.8,
        idGen,
      });
      trellisPaths.push(...rib.subPaths);
    }

    if (isP4M) {
      pushInst(primaryInst, 'primary', domainW * 0.75, domainH * 0.28, primaryR, 0.35);
      pushInst(secondaryInst, 'secondary', domainW * 0.42, domainH * 0.12, secondaryR, 0.1);
    } else if (symMode === 'wall-p2mm') {
      pushInst(primaryInst, 'primary', domainW * 0.5, domainH * 0.5, primaryR, 0);
      pushInst(secondaryInst, 'secondary', domainW * 0.18, domainH * 0.2, secondaryR, 0.4);
      pushInst(leafInst, 'accent', domainW * 0.82, domainH * 0.22, leafR, -0.7);
      pushInst(scrollInst, 'accent', domainW * 0.2, domainH * 0.8, secondaryR * 0.9, 0.9);
    } else {
      pushInst(primaryInst, 'primary', domainW * 0.5, domainH * 0.5, primaryR, 0.12);
      pushInst(primaryInst, 'primary', domainW * 0.08, domainH * 0.08, primaryR, 0.4, 0.88);
      pushInst(primaryInst, 'primary', domainW * 0.92, domainH * 0.08, primaryR, -0.3, 0.88);
      pushInst(secondaryInst, 'secondary', domainW * 0.5, domainH * 0.16, secondaryR, -0.2);
      pushInst(secondaryInst, 'secondary', domainW * 0.16, domainH * 0.52, secondaryR, 0.2);
      pushInst(secondaryInst, 'secondary', domainW * 0.84, domainH * 0.5, secondaryR, -0.15);
      pushInst(leafInst, 'accent', domainW * 0.26, domainH * 0.28, leafR, 0.65);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.84, leafR, -0.8);
    }
  } else if (structureKind === 'medallion-drop') {
    if (isP4M) {
      pushInst(primaryInst, 'primary', domainW * 0.72, domainH * 0.32, primaryR * 1.05, 0);
      pushInst(scrollInst, 'accent', domainW * 0.4, domainH * 0.14, secondaryR * 0.9, 0.5);
    } else if (symMode === 'wall-p2mm') {
      pushInst(primaryInst, 'primary', domainW * 0.5, domainH * 0.5, primaryR * 1.08, 0.1);
      pushInst(leafInst, 'accent', domainW * 0.22, domainH * 0.24, leafR, 0.65);
      pushInst(scrollInst, 'accent', domainW * 0.78, domainH * 0.78, secondaryR * 0.9, -0.6);
      pushInst(secondaryInst, 'secondary', domainW * 0.78, domainH * 0.22, secondaryR, 0.25);
    } else {
      pushInst(primaryInst, 'primary', domainW * 0.26, domainH * 0.26, primaryR * 1.02, 0.1);
      pushInst(primaryInst, 'primary', domainW * 0.76, domainH * 0.74, primaryR * 1.02, -0.15);
      pushInst(primaryInst, 'primary', domainW * 0.26, domainH * 0.76, primaryR * 0.86, 0.35);
      pushInst(secondaryInst, 'secondary', domainW * 0.74, domainH * 0.24, secondaryR, 0.2);
      pushInst(secondaryInst, 'secondary', domainW * 0.52, domainH * 0.5, secondaryR, -0.1);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.16, leafR, 0.7);
      pushInst(leafInst, 'accent', domainW * 0.88, domainH * 0.5, leafR, -0.65);
      pushInst(scrollInst, 'accent', domainW * 0.12, domainH * 0.5, secondaryR * 0.9, 0.15);
    }
  } else if (structureKind === 'organic-poisson-garden') {
    const wave1 = sampleToroidalPoissonDisk(domainW, domainH, isP4M ? 220 : symMode === 'wall-p2mm' ? 240 : 300, recipe.geneSeeds.rhythm + 101 + attemptOffset);
    const wave2 = sampleToroidalPoissonDisk(domainW, domainH, isP4M ? 240 : symMode === 'wall-p2mm' ? 260 : 320, recipe.geneSeeds.rhythm + 202 + attemptOffset);
    const maxP = isP4M ? 1 : symMode === 'wall-p2mm' ? 2 : 5;
    const maxS = isP4M ? 1 : symMode === 'wall-p2mm' ? 2 : 5;

    wave1.slice(0, maxP).forEach((pt, idx) => {
      const x = isP4M ? clamp(pt.x, domainW * 0.5, domainW - 36) : pt.x;
      const y = isP4M ? clamp(pt.y, 36, domainH * 0.42) : pt.y;
      pushInst(primaryInst, 'primary', x, y, primaryR, placeRng.range(0, Math.PI * 2), 0.9 + (idx % 2) * 0.12);
    });
    wave2.slice(0, maxS).forEach((pt) => {
      const x = isP4M ? clamp(pt.x, domainW * 0.35, domainW - 24) : pt.x;
      const y = isP4M ? clamp(pt.y, 24, domainH * 0.35) : pt.y;
      pushInst(secondaryInst, 'secondary', x, y, secondaryR, placeRng.range(0, Math.PI * 2));
    });
    wave2.slice(maxS, maxS + (isP4M ? 1 : 4)).forEach((pt) => {
      const x = isP4M ? clamp(pt.x, domainW * 0.42, domainW - 24) : pt.x;
      const y = isP4M ? clamp(pt.y, 24, domainH * 0.36) : pt.y;
      pushInst(leafInst, 'accent', x, y, leafR, placeRng.range(0, Math.PI * 2));
    });
  } else {
    // scrolling-vine-allover
    const vinePts: Vec2[] = [];
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = domainW * t;
      const y =
        domainH * 0.5 +
        Math.sin(t * Math.PI * 2) * domainH * 0.24 +
        noise.periodic2D(t, 0.3, 1.5, 1.5) * 32 * imp;
      vinePts.push({ x, y: isP4M ? Math.min(y, x * 0.48) : y });
    }
    const vRib = expandCalligraphicRibbon(vinePts, {
      maxWidth: 6.8 * tw,
      minWidthRatio: 0.34,
      curvatureSwell: 0.28,
      organicDrift: 0.05 * imp,
      seed: recipe.geneSeeds.structure + 55,
      noiseField: noise,
      fitTolerancePx: 1.5,
      idGen,
    });
    trellisPaths.push(...vRib.subPaths);

    if (isP4M) {
      pushInst(primaryInst, 'primary', domainW * 0.76, domainH * 0.26, primaryR, 0.3);
      pushInst(leafInst, 'accent', domainW * 0.48, domainH * 0.14, leafR, 0.6);
    } else if (symMode === 'wall-p2mm') {
      pushInst(primaryInst, 'primary', domainW * 0.32, domainH * 0.44, primaryR, -0.2);
      pushInst(secondaryInst, 'secondary', domainW * 0.76, domainH * 0.68, secondaryR, 0.3);
      pushInst(leafInst, 'accent', domainW * 0.68, domainH * 0.22, leafR, -0.5);
    } else {
      pushInst(primaryInst, 'primary', domainW * 0.26, domainH * 0.3, primaryR, -0.2);
      pushInst(primaryInst, 'primary', domainW * 0.74, domainH * 0.68, primaryR, 0.25);
      pushInst(primaryInst, 'primary', domainW * 0.22, domainH * 0.74, primaryR * 0.86, 0.15);
      pushInst(secondaryInst, 'secondary', domainW * 0.76, domainH * 0.26, secondaryR, 0.15);
      pushInst(secondaryInst, 'secondary', domainW * 0.5, domainH * 0.5, secondaryR, -0.25);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.16, leafR, 0.65);
      pushInst(leafInst, 'accent', domainW * 0.5, domainH * 0.84, leafR, -0.7);
    }
  }

  // Optional guipure brides connecting motifs when no ground net
  const bridgePaths: SubPathData[] = [];
  if (!hasGroundNet && placedMotifs.length > 1) {
    const bRng = createPRNG(recipe.geneSeeds.artisan + 199);
    for (let i = 0; i < placedMotifs.length; i++) {
      const a = placedMotifs[i].center;
      const b = placedMotifs[(i + 1) % placedMotifs.length].center;
      if (Math.hypot(b.x - a.x, b.y - a.y) < domainW * 0.75) {
        const br = generateOrganicBride(
          a,
          { x: 0.7, y: 0.7 },
          b,
          { x: 0.7, y: -0.7 },
          bRng,
          { width: 2.8 * tw, picotCount: 2, samples: 10, idGen },
        );
        bridgePaths.push(...br.subPaths);
      }
    }
  }

  if (bridgePaths.length > 0) {
    layers.push({
      id: idGen('f2Brides'),
      name: 'Guipure Brides',
      role: 'bridges',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0.8,
      elevation: 0.52,
      threadRoundness: 0.84,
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

  if (trellisPaths.length > 0) {
    layers.push({
      id: idGen('f2Trellis'),
      name: `Structure (${structureKind})`,
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx,
      elevation: 0.86,
      threadRoundness: 0.92,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 0.96,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: [...trellisPaths, ...pearlPaths],
    });
  }

  // Instanced semantic motifs (back -> front with Auto-Knockout)
  const instPrefix = `ff2_${recipe.geneSeeds.motifSpecies.toString(36)}`;
  registerInstancedMotif(`${instPrefix}_sc`, scrollBuild, scrollInst, symbolDefs, layers, secondaryR, motifIdGen);
  registerInstancedMotif(`${instPrefix}_lf`, leafBuild, leafInst, symbolDefs, layers, leafR, motifIdGen);
  registerInstancedMotif(`${instPrefix}_s2`, secondaryBuild, secondaryInst, symbolDefs, layers, secondaryR, motifIdGen);
  registerInstancedMotif(`${instPrefix}_p1`, primaryBuild, primaryInst, symbolDefs, layers, primaryR, motifIdGen);

  return {
    layers,
    symbolDefs,
    placedMotifs,
    hasGroundNet,
    speciesTag: palette.speciesTag,
    structureKind,
    internalSymmetry: symMode,
    frame: {
      silhouettePoly: [
        { x: 0, y: 0 },
        { x: tileWidth, y: 0 },
        { x: tileWidth, y: tileHeight },
        { x: 0, y: tileHeight },
      ],
      edgePolyline: [
        { x: 0, y: tileHeight },
        { x: tileWidth, y: tileHeight },
      ],
      yHeadingTop: 0,
      yHeadingBottom: 0,
      yBaseline: tileHeight,
      archDepth: 0,
      archWidth: tileWidth,
      medallionCenters: placedMotifs.filter((m) => m.tier === 'primary').map((m) => m.center),
    },
  };
}
