import type { SymmetryMode } from '../../document/schema';
import {
  createPRNG,
  nextDeterministicSeed,
  normalizeSeed,
  type SeededPRNG,
} from '../shared/prng';

export const GENE_KEYS = [
  'symmetry',
  'structure',
  'motifSpecies',
  'rhythm',
  'groundNet',
  'edge',
  'artisan',
] as const;

export type GeneKey = (typeof GENE_KEYS)[number];
export type FreeformDomain = 'trim-1d' | 'pattern-2d';
export type FriezeSymmetryMode = 'frieze-p1' | 'frieze-p1m1' | 'frieze-p11g';
export type WallpaperSymmetryMode = 'wall-p1' | 'wall-p2mm' | 'wall-p4m' | 'wall-halfdrop';

export interface FreeformRecipe {
  seed: number;
  domain: FreeformDomain;
  lockedGenes: Partial<Record<GeneKey, boolean>>;
  geneSeeds: Record<GeneKey, number>;
  /** Macro density control 0..1 (default 0.55) */
  density: number;
  /** Organic hand-made imperfection 0..1 (default 0.45) */
  organicImperfection: number;
  /** Motif / scroll / rail complexity 0..1 (default 0.60) */
  complexity: number;
  /** Openwork cutout / eyelet / airy ratio 0..1 (default 0.50) */
  openworkRatio: number;
}

export const DEFAULT_FREEFORM_MACROS = {
  density: 0.55,
  organicImperfection: 0.45,
  complexity: 0.6,
  openworkRatio: 0.5,
} as const;

function clamp01(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, v));
}

export function deriveGeneSeeds(masterSeed: number): Record<GeneKey, number> {
  const root = createPRNG(normalizeSeed(masterSeed));
  return {
    symmetry: root.fork('gene:symmetry').seed,
    structure: root.fork('gene:structure').seed,
    motifSpecies: root.fork('gene:motifSpecies').seed,
    rhythm: root.fork('gene:rhythm').seed,
    groundNet: root.fork('gene:groundNet').seed,
    edge: root.fork('gene:edge').seed,
    artisan: root.fork('gene:artisan').seed,
  };
}

export function createGenePRNGs(recipe: FreeformRecipe): Record<GeneKey, SeededPRNG> {
  return {
    symmetry: createPRNG(recipe.geneSeeds.symmetry),
    structure: createPRNG(recipe.geneSeeds.structure),
    motifSpecies: createPRNG(recipe.geneSeeds.motifSpecies),
    rhythm: createPRNG(recipe.geneSeeds.rhythm),
    groundNet: createPRNG(recipe.geneSeeds.groundNet),
    edge: createPRNG(recipe.geneSeeds.edge),
    artisan: createPRNG(recipe.geneSeeds.artisan),
  };
}

export function createFreeformRecipe(
  seed: number,
  domain: FreeformDomain = 'trim-1d',
  overrides?: Partial<Omit<FreeformRecipe, 'seed' | 'domain'>>,
): FreeformRecipe {
  const norm = normalizeSeed(seed);
  const derived = deriveGeneSeeds(norm);
  const geneSeeds: Record<GeneKey, number> = { ...derived };
  if (overrides?.geneSeeds) {
    for (const k of GENE_KEYS) {
      const candidate = overrides.geneSeeds[k];
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        geneSeeds[k] = normalizeSeed(candidate);
      }
    }
  }
  const lockedGenes: Partial<Record<GeneKey, boolean>> = {};
  if (overrides?.lockedGenes) {
    for (const k of GENE_KEYS) {
      if (overrides.lockedGenes[k] === true) {
        lockedGenes[k] = true;
      }
    }
  }
  return {
    seed: norm,
    domain,
    lockedGenes,
    geneSeeds,
    density: clamp01(overrides?.density, DEFAULT_FREEFORM_MACROS.density),
    organicImperfection: clamp01(
      overrides?.organicImperfection,
      DEFAULT_FREEFORM_MACROS.organicImperfection,
    ),
    complexity: clamp01(overrides?.complexity, DEFAULT_FREEFORM_MACROS.complexity),
    openworkRatio: clamp01(overrides?.openworkRatio, DEFAULT_FREEFORM_MACROS.openworkRatio),
  };
}

export function sanitizeFreeformRecipe(raw: unknown): FreeformRecipe | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const domain: FreeformDomain = obj.domain === 'pattern-2d' ? 'pattern-2d' : 'trim-1d';
  const seed = typeof obj.seed === 'number' && Number.isFinite(obj.seed) ? obj.seed : 4208;
  const rawLocks =
    typeof obj.lockedGenes === 'object' && obj.lockedGenes !== null
      ? (obj.lockedGenes as Partial<Record<GeneKey, boolean>>)
      : undefined;
  const rawGeneSeeds =
    typeof obj.geneSeeds === 'object' && obj.geneSeeds !== null
      ? (obj.geneSeeds as Record<GeneKey, number>)
      : undefined;
  return createFreeformRecipe(seed, domain, {
    lockedGenes: rawLocks,
    geneSeeds: rawGeneSeeds,
    density: obj.density as number | undefined,
    organicImperfection: obj.organicImperfection as number | undefined,
    complexity: obj.complexity as number | undefined,
    openworkRatio: obj.openworkRatio as number | undefined,
  });
}

export function toggleGeneLock(recipe: FreeformRecipe, gene: GeneKey): FreeformRecipe {
  const nextLocks: Partial<Record<GeneKey, boolean>> = { ...recipe.lockedGenes };
  if (nextLocks[gene]) {
    delete nextLocks[gene];
  } else {
    nextLocks[gene] = true;
  }
  return {
    ...recipe,
    lockedGenes: nextLocks,
  };
}

export function rollSingleGene(recipe: FreeformRecipe, gene: GeneKey): FreeformRecipe {
  const nextGeneSeeds: Record<GeneKey, number> = {
    ...recipe.geneSeeds,
    [gene]: nextDeterministicSeed(recipe.geneSeeds[gene]),
  };
  return {
    ...recipe,
    geneSeeds: nextGeneSeeds,
  };
}

export function rollUnlockedGenes(recipe: FreeformRecipe): FreeformRecipe {
  const nextSeed = nextDeterministicSeed(recipe.seed);
  const derived = deriveGeneSeeds(nextSeed);
  const nextGeneSeeds: Record<GeneKey, number> = { ...recipe.geneSeeds };
  for (const k of GENE_KEYS) {
    if (!recipe.lockedGenes[k]) {
      nextGeneSeeds[k] = derived[k];
    }
  }
  return {
    ...recipe,
    seed: nextSeed,
    geneSeeds: nextGeneSeeds,
  };
}

export function setMasterSeedPreservingLocks(
  recipe: FreeformRecipe,
  newSeed: number,
): FreeformRecipe {
  const norm = normalizeSeed(newSeed);
  const derived = deriveGeneSeeds(norm);
  const nextGeneSeeds: Record<GeneKey, number> = { ...recipe.geneSeeds };
  for (const k of GENE_KEYS) {
    if (!recipe.lockedGenes[k]) {
      nextGeneSeeds[k] = derived[k];
    }
  }
  return {
    ...recipe,
    seed: norm,
    geneSeeds: nextGeneSeeds,
  };
}

/**
 * Resolves the internal 1D frieze symmetry grammar used by freeformTrim1d.ts.
 * Kept separate from document tiling symmetry so top heading rail and bottom
 * scalloped edge never flip upside-down in SemanticCompositor.
 */
export function getFreeformInternalFriezeSymmetry(recipe: FreeformRecipe): FriezeSymmetryMode {
  const rng = createPRNG(recipe.geneSeeds.symmetry);
  const r = rng.next();
  if (r < 0.42) return 'frieze-p1m1';
  if (r < 0.78) return 'frieze-p11g';
  return 'frieze-p1';
}

export function getFreeformWallpaperSymmetry(recipe: FreeformRecipe): WallpaperSymmetryMode {
  const rng = createPRNG(recipe.geneSeeds.symmetry);
  const r = rng.next();
  if (r < 0.30) return 'wall-p2mm';
  if (r < 0.56) return 'wall-halfdrop';
  if (r < 0.80) return 'wall-p1';
  return 'wall-p4m';
}

/**
 * Resolves the document-level tiling SymmetryMode for a FreeformRecipe.
 */
export function getFreeformSymmetryMode(recipe: FreeformRecipe): SymmetryMode {
  if (recipe.domain === 'trim-1d') {
    return 'frieze-p1';
  }
  return getFreeformWallpaperSymmetry(recipe);
}

function encodePctBase36(v: number): string {
  const q = Math.round(clamp01(v, 0.5) * 100);
  return q.toString(36).toUpperCase().padStart(2, '0');
}

function decodePctBase36(s: string): number | null {
  if (s.length !== 2) return null;
  const n = parseInt(s, 36);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n / 100;
}

/**
 * Lossless Shareable Seed DNA Code encoder:
 * `LACE1D-<seed36>-<g0.g1.g2.g3.g4.g5.g6>-<m4>-<lockHex>`
 */
export function encodeFreeformDNA(recipe: FreeformRecipe): string {
  const prefix = recipe.domain === 'pattern-2d' ? 'LACE2D' : 'LACE1D';
  const seed36 = normalizeSeed(recipe.seed).toString(36).toUpperCase();
  const genes = GENE_KEYS.map((k) => normalizeSeed(recipe.geneSeeds[k]).toString(36).toUpperCase()).join('.');
  const macros =
    encodePctBase36(recipe.density) +
    encodePctBase36(recipe.organicImperfection) +
    encodePctBase36(recipe.complexity) +
    encodePctBase36(recipe.openworkRatio);
  let lockMask = 0;
  GENE_KEYS.forEach((k, idx) => {
    if (recipe.lockedGenes[k]) lockMask |= 1 << idx;
  });
  const lockHex = lockMask.toString(16).toUpperCase().padStart(2, '0');
  return `${prefix}-${seed36}-${genes}-${macros}-${lockHex}`;
}

/**
 * Decodes full DNA code (`LACE1D-...`/`LACE2D-...`), short seed code (`LACE1D-4208`),
 * or JSON FreeformRecipe. Returns null cleanly for invalid inputs.
 */
export function decodeFreeformDNA(raw: string): FreeformRecipe | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Allow JSON recipe payload
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return sanitizeFreeformRecipe(parsed) ?? null;
    } catch {
      return null;
    }
  }

  const upper = trimmed.toUpperCase();
  const parts = upper.split('-');
  if (parts.length < 2) return null;

  const prefix = parts[0];
  if (prefix !== 'LACE1D' && prefix !== 'LACE2D') return null;
  const domain: FreeformDomain = prefix === 'LACE2D' ? 'pattern-2d' : 'trim-1d';

  // Short code: LACE1D-4208 or LACE2D-9812
  if (parts.length === 2) {
    const seedVal = parseInt(parts[1], 10);
    if (Number.isFinite(seedVal) && seedVal > 0 && /^\d+$/.test(parts[1])) {
      return createFreeformRecipe(seedVal, domain);
    }
    const seedB36 = parseInt(parts[1], 36);
    if (Number.isFinite(seedB36) && seedB36 > 0 && /^[0-9A-Z]+$/.test(parts[1])) {
      return createFreeformRecipe(seedB36, domain);
    }
    return null;
  }

  // Full lossless code: PREFIX-seed36-g0.g1.g2.g3.g4.g5.g6-m4-lockHex
  if (parts.length !== 5) return null;
  const seed = parseInt(parts[1], 36);
  if (!Number.isFinite(seed) || seed <= 0 || !/^[0-9A-Z]+$/.test(parts[1])) return null;

  const geneParts = parts[2].split('.');
  if (geneParts.length !== GENE_KEYS.length) return null;
  const geneSeeds = deriveGeneSeeds(seed);
  for (let i = 0; i < GENE_KEYS.length; i++) {
    const gStr = geneParts[i];
    if (!/^[0-9A-Z]+$/.test(gStr)) return null;
    const gVal = parseInt(gStr, 36);
    if (!Number.isFinite(gVal) || gVal <= 0) return null;
    geneSeeds[GENE_KEYS[i]] = normalizeSeed(gVal);
  }

  const macroStr = parts[3];
  if (macroStr.length !== 8) return null;
  const density = decodePctBase36(macroStr.slice(0, 2));
  const organicImperfection = decodePctBase36(macroStr.slice(2, 4));
  const complexity = decodePctBase36(macroStr.slice(4, 6));
  const openworkRatio = decodePctBase36(macroStr.slice(6, 8));
  if (
    density === null ||
    organicImperfection === null ||
    complexity === null ||
    openworkRatio === null
  ) {
    return null;
  }

  const lockStr = parts[4];
  if (!/^[0-9A-F]{1,2}$/.test(lockStr)) return null;
  const lockMask = parseInt(lockStr, 16);
  const lockedGenes: Partial<Record<GeneKey, boolean>> = {};
  GENE_KEYS.forEach((k, idx) => {
    if ((lockMask & (1 << idx)) !== 0) {
      lockedGenes[k] = true;
    }
  });

  return createFreeformRecipe(seed, domain, {
    geneSeeds,
    lockedGenes,
    density,
    organicImperfection,
    complexity,
    openworkRatio,
  });
}

export const GENE_LABELS: Record<GeneKey, { short: string; full: string }> = {
  symmetry: { short: 'Sym', full: 'Symmetry' },
  structure: { short: 'Struct', full: 'Structure' },
  motifSpecies: { short: 'Motif', full: 'Motif Species' },
  rhythm: { short: 'Rhythm', full: 'Rhythm' },
  groundNet: { short: 'Net', full: 'Ground Net' },
  edge: { short: 'Edge', full: 'Edge & Picot' },
  artisan: { short: 'Artisan', full: 'Artisan Weight' },
};
