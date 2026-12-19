/**
 * Unified Deterministic Mulberry32 PRNG, hashing, and seed stepper utilities.
 * Guarantees bit-identical outputs for identical seeds across browsers and engines.
 */

export interface SeededPRNG {
  readonly seed: number;
  /** Uniform float in [0, 1) */
  next(): number;
  /** Uniform float in [min, max) */
  range(min: number, max: number): number;
  /** Uniform integer in [min, max] inclusive */
  int(min: number, max: number): number;
  /** Signed float in [-1, 1) */
  signed(): number;
  /** Bernoulli trial with probability p */
  chance(p: number): boolean;
  /** Deterministic pick from non-empty array */
  pick<T>(items: readonly T[]): T;
  /** Derive a deterministic child PRNG for an isolated sub-stage */
  fork(salt: string | number): SeededPRNG;
}

export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 1337;
  return (Math.floor(seed) >>> 0) || 1;
}

export function hashSeed(baseSeed: number, salt: string | number): number {
  let h = normalizeSeed(baseSeed) ^ 0x9e3779b9;
  if (typeof salt === 'number') {
    h ^= Math.imul(salt | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
    return (h >>> 0) || 1;
  }
  for (let i = 0; i < salt.length; i++) {
    h ^= salt.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) || 1;
}

export function mulberry32(seed: number): () => number {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Weyl + splitmix32 seed stepper replacing unseeded RNG.
 * Always returns a new seed in [1000, 990999] distinct from currentSeed.
 */
export function nextDeterministicSeed(currentSeed: number): number {
  const n = normalizeSeed(currentSeed);
  let z = (n + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  const candidate = 1000 + (z % 990000);
  return candidate === n ? 1000 + ((z + 1) % 990000) : candidate;
}

export function createPRNG(seed: number): SeededPRNG {
  const norm = normalizeSeed(seed);
  const nextRaw = mulberry32(norm);

  const api: SeededPRNG = {
    seed: norm,
    next: () => nextRaw(),
    range: (min: number, max: number) => min + (max - min) * nextRaw(),
    int: (min: number, max: number) => {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (hi <= lo) return lo;
      return lo + Math.floor(nextRaw() * (hi - lo + 1));
    },
    signed: () => nextRaw() * 2 - 1,
    chance: (p: number) => nextRaw() < p,
    pick: <T>(items: readonly T[]): T => {
      const idx = Math.min(items.length - 1, Math.floor(nextRaw() * items.length));
      return items[idx];
    },
    fork: (salt: string | number) => createPRNG(hashSeed(norm, salt)),
  };

  return api;
}

export function createDeterministicIdGen(seed: number, scope: string): (prefix?: string) => string {
  const norm = normalizeSeed(seed).toString(36);
  let seq = 0;
  return (prefix = 'ls') => `${prefix}_${scope}_${norm}_${(++seq).toString(36)}`;
}
