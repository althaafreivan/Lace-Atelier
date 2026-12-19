import type { SymbolDef } from '../../document/schema';
import { evalCubic, evalCubicDerivative } from '../../geometry/bezierMath';
import type { GeneratedLayerSet, GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { buildFreeformPattern2DCandidate } from './freeformPattern2d';
import {
  buildFreeformTrim1DCandidate,
  type FreeformCandidate,
} from './freeformTrim1d';
import {
  GENE_KEYS,
  type FreeformDomain,
  type FreeformRecipe,
} from './genome';

export interface TasteReport {
  totalScore: number;
  coverage: number;
  coverageScore: number;
  hierarchyScore: number;
  seamOk: boolean;
  connectivityScore: number;
  anchorCount: number;
  accepted: boolean;
  attemptCount: number;
}

export function countUniqueFreeformAnchors(
  layers: GeneratedSubLayer[],
  symbolDefs?: Record<string, SymbolDef>,
): number {
  let total = 0;
  for (const l of layers) {
    for (const sp of l.subPaths) {
      total += sp.anchors.length;
    }
  }
  if (symbolDefs) {
    for (const sym of Object.values(symbolDefs)) {
      for (const sp of sym.subPaths) {
        total += sp.anchors.length;
      }
    }
  }
  return total;
}

function checkAllAnchorsFinite(
  layers: GeneratedSubLayer[],
  symbolDefs?: Record<string, SymbolDef>,
): boolean {
  const checkSp = (sp: { anchors: Array<{ pos: { x: number; y: number }; handleIn: { x: number; y: number }; handleOut: { x: number; y: number } }> }) => {
    for (const a of sp.anchors) {
      if (
        !Number.isFinite(a.pos.x) ||
        !Number.isFinite(a.pos.y) ||
        !Number.isFinite(a.handleIn.x) ||
        !Number.isFinite(a.handleIn.y) ||
        !Number.isFinite(a.handleOut.x) ||
        !Number.isFinite(a.handleOut.y)
      ) {
        return false;
      }
    }
    return true;
  };
  for (const l of layers) {
    for (const sp of l.subPaths) {
      if (!checkSp(sp)) return false;
    }
  }
  if (symbolDefs) {
    for (const sym of Object.values(symbolDefs)) {
      for (const sp of sym.subPaths) {
        if (!checkSp(sp)) return false;
      }
    }
  }
  return true;
}

function checkScallopC1Seam(edgeSubPath: FreeformCandidate['edgeSubPath']): boolean {
  if (!edgeSubPath || edgeSubPath.closed || edgeSubPath.anchors.length < 4) return true;
  const anc = edgeSubPath.anchors;
  const a0 = anc[0];
  const a1 = anc[1];
  const aPrev = anc[anc.length - 2];
  const aN = anc[anc.length - 1];
  if (Math.abs(a0.pos.y - aN.pos.y) >= 1e-4) return false;

  const pStart = evalCubic(
    a0.pos,
    { x: a0.pos.x + a0.handleOut.x, y: a0.pos.y + a0.handleOut.y },
    { x: a1.pos.x + a1.handleIn.x, y: a1.pos.y + a1.handleIn.y },
    a1.pos,
    0,
  );
  const pEnd = evalCubic(
    aPrev.pos,
    { x: aPrev.pos.x + aPrev.handleOut.x, y: aPrev.pos.y + aPrev.handleOut.y },
    { x: aN.pos.x + aN.handleIn.x, y: aN.pos.y + aN.handleIn.y },
    aN.pos,
    1,
  );
  if (Math.abs(pStart.y - pEnd.y) >= 1e-4) return false;

  const dStart = evalCubicDerivative(
    a0.pos,
    { x: a0.pos.x + a0.handleOut.x, y: a0.pos.y + a0.handleOut.y },
    { x: a1.pos.x + a1.handleIn.x, y: a1.pos.y + a1.handleIn.y },
    a1.pos,
    0,
  );
  const dEnd = evalCubicDerivative(
    aPrev.pos,
    { x: aPrev.pos.x + aPrev.handleOut.x, y: aPrev.pos.y + aPrev.handleOut.y },
    { x: aN.pos.x + aN.handleIn.x, y: aN.pos.y + aN.handleIn.y },
    aN.pos,
    1,
  );
  if (Math.abs(dStart.x) < 1e-6 || Math.abs(dEnd.x) < 1e-6) return false;
  return Math.abs(dStart.y / dStart.x - dEnd.y / dEnd.x) < 1e-3;
}

/**
 * Deterministic lightweight quality-gate evaluator (< 1.5 ms per candidate).
 * Scores coverage, primary/secondary hierarchy contrast, C1 seam integrity,
 * connectivity, and anchor budget.
 */
export function evaluateFreeformTaste(
  candidate: FreeformCandidate,
  tileWidth: number,
  tileHeight: number,
  domain: FreeformDomain,
  attemptCount = 1,
): TasteReport {
  const finiteOk = checkAllAnchorsFinite(candidate.layers, candidate.symbolDefs);
  const seamC1Ok = domain === 'trim-1d' ? checkScallopC1Seam(candidate.edgeSubPath) : true;
  const seamOk = finiteOk && seamC1Ok;

  const anchorCount = countUniqueFreeformAnchors(candidate.layers, candidate.symbolDefs);

  // Estimate motif coverage relative to fundamental domain area
  const isSymReduced =
    domain === 'pattern-2d' &&
    (candidate.internalSymmetry === 'wall-p2mm' || candidate.internalSymmetry === 'wall-p4m');
  const effectiveArea = isSymReduced
    ? tileWidth * tileHeight * (candidate.internalSymmetry === 'wall-p4m' ? 0.125 : 0.25)
    : tileWidth * tileHeight;
  let motifAreaSum = 0;
  let primaryMaxR = 0;
  let secondaryMinR = Infinity;
  let disconnectedCount = 0;

  for (const m of candidate.placedMotifs) {
    motifAreaSum += Math.PI * m.radius * m.radius * 0.72;
    if (m.tier === 'primary' && m.radius > primaryMaxR) primaryMaxR = m.radius;
    if (m.tier !== 'primary' && m.radius < secondaryMinR) secondaryMinR = m.radius;
    if (!candidate.hasGroundNet && !m.connected) disconnectedCount++;
  }
  const hasTrellis = candidate.layers.some((l) => l.role === 'scrolls' && l.subPaths.length > 0);
  const coverage = Math.min(1, motifAreaSum / Math.max(1, effectiveArea) + (hasTrellis ? 0.08 : 0));

  const lo = domain === 'trim-1d' ? 0.30 : 0.28;
  const hi = domain === 'trim-1d' ? 0.66 : 0.64;
  let coverageScore = 1;
  if (coverage < lo) {
    coverageScore = Math.max(0, 1 - (lo - coverage) / lo);
  } else if (coverage > hi) {
    coverageScore = Math.max(0, 1 - (coverage - hi) / (1 - hi));
  }

  let hierarchyScore = 0.85;
  if (primaryMaxR > 0 && Number.isFinite(secondaryMinR) && secondaryMinR > 0) {
    const ratio = primaryMaxR / secondaryMinR;
    hierarchyScore = ratio >= 1.35 ? 1 : Math.max(0.2, (ratio - 0.9) / 0.45);
  }

  const connectivityScore = candidate.hasGroundNet || disconnectedCount === 0 ? 1 : 0.35;
  const budgetOk = anchorCount > 0 && anchorCount < 7500;

  const totalScore = Math.max(
    0,
    Math.min(
      1,
      coverageScore * 0.45 +
        hierarchyScore * 0.25 +
        connectivityScore * 0.2 +
        (seamOk ? 0.1 : 0),
    ),
  );

  const accepted =
    seamOk &&
    budgetOk &&
    coverage >= lo &&
    coverage <= hi &&
    connectivityScore >= 0.99 &&
    totalScore >= 0.78;

  return {
    totalScore,
    coverage,
    coverageScore,
    hierarchyScore,
    seamOk,
    connectivityScore,
    anchorCount,
    accepted,
    attemptCount,
  };
}

const MAX_REJECTION_ATTEMPTS = 6;

/**
 * Generates a freeform seed-driven lace layer set with deterministic
 * rejection sampling (up to 6 attempts) preserving locked genes at all times.
 */
export function generateFreeformLace(
  recipe: FreeformRecipe,
  params: LaceShuiParams,
  tileWidth = recipe.domain === 'pattern-2d' ? 1024 : 1024,
  tileHeight = recipe.domain === 'pattern-2d' ? 1024 : 512,
): GeneratedLayerSet {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const allLocked = GENE_KEYS.every((k) => Boolean(recipe.lockedGenes[k]));
  const maxAttempts = allLocked ? 1 : MAX_REJECTION_ATTEMPTS;

  let bestCandidate: FreeformCandidate | null = null;
  let bestReport: TasteReport | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const attemptOffset = attempt * 997;
    const candidate =
      recipe.domain === 'pattern-2d'
        ? buildFreeformPattern2DCandidate(recipe, params, tileWidth, tileHeight, attemptOffset)
        : buildFreeformTrim1DCandidate(recipe, params, tileWidth, tileHeight, attemptOffset);
    const report = evaluateFreeformTaste(candidate, tileWidth, tileHeight, recipe.domain, attempt + 1);

    if (!bestReport || report.totalScore > bestReport.totalScore) {
      bestCandidate = candidate;
      bestReport = report;
    }
    if (report.accepted) {
      break;
    }
  }

  const chosen = bestCandidate!;
  const chosenReport = bestReport!;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const scrollCount = chosen.layers
    .filter((l) => l.role === 'scrolls')
    .reduce((acc, l) => acc + l.subPaths.length + (l.symbolInstances?.length ?? 0), 0);
  const botanicalCount = chosen.layers
    .filter((l) => l.role === 'botanical')
    .reduce((acc, l) => acc + l.subPaths.length + (l.symbolInstances?.length ?? 0), 0);
  const bridgeCount = chosen.layers
    .filter((l) => l.role === 'bridges')
    .reduce((acc, l) => acc + l.subPaths.length, 0);
  const eyeletCount = chosen.layers
    .filter((l) => l.semanticRole === 'hole' || l.booleanOp === 'subtract')
    .reduce((acc, l) => acc + l.subPaths.length + (l.symbolInstances?.length ?? 0), 0);

  return {
    params: { ...params, freeformRecipe: recipe },
    tileWidth,
    tileHeight,
    frame: chosen.frame,
    layers: chosen.layers,
    symbolDefs: chosen.symbolDefs,
    freeformMeta: {
      speciesTag: chosen.speciesTag,
      structureKind: chosen.structureKind,
      symmetryMode: chosen.internalSymmetry,
      tasteScore: chosenReport.totalScore,
      coverage: chosenReport.coverage,
      anchorCount: chosenReport.anchorCount,
      attemptCount: chosenReport.attemptCount,
    },
    stats: {
      generationMs: Math.max(0, t1 - t0),
      bridgeCount,
      scrollCount,
      botanicalCount,
      eyeletCount,
    },
  };
}
