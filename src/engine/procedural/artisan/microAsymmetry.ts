import type { Vec2 } from '../../document/schema';
import { createPRNG, hashSeed, type SeededPRNG } from '../shared/prng';

export interface PetalJitterResult {
  /** Multiplier in [0.94, 1.06] at strength = 1 */
  lengthScale: number;
  /** Multiplier in [0.95, 1.05] at strength = 1 */
  widthScale: number;
  /** Angular offset in radians within [-3.5°, +3.5°] at strength = 1 */
  angleOffsetRad: number;
  /** Gentle longitudinal bend ratio within [-0.07, +0.07] at strength = 1 */
  stemBend: number;
  /** Tip skew ratio within [-0.05, +0.05] at strength = 1 */
  tipSkew: number;
}

export interface BreakMirrorOptions {
  /** Tip spiral tension deviation ratio at strength = 1 (default 0.05 = ±5%) */
  spiralTensionJitter?: number;
  /** Angular deviation at strength = 1 in degrees (default 3.5 = ±3.5°) */
  budAngleJitterDeg?: number;
  /** Smooth lateral drift amplitude as fraction of spine length (default 0.045) */
  lateralDriftRatio?: number;
}

const DEG_TO_RAD = Math.PI / 180;

function clamp01(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Deterministic scalar jitter bounded by `±maxRatio * strength`.
 */
export function jitterScalar(
  base: number,
  maxRatio: number,
  rng: SeededPRNG,
  strength = 0.45,
): number {
  const s = clamp01(strength, 0.45);
  if (s === 0 || maxRatio === 0 || !Number.isFinite(base)) return base;
  return base * (1 + rng.signed() * Math.abs(maxRatio) * s);
}

/**
 * Deterministic artisan perturbation for an individual petal/leaf inside a cluster.
 * Keeps deviations organic (±6% length, ±5% width, ±3.5° angle) scaled by `strength`.
 */
export function jitterPetalParams(
  index: number,
  total: number,
  rng: SeededPRNG,
  strength = 0.45,
): PetalJitterResult {
  const s = clamp01(strength, 0.45);
  if (s === 0) {
    return {
      lengthScale: 1,
      widthScale: 1,
      angleOffsetRad: 0,
      stemBend: 0,
      tipSkew: 0,
    };
  }

  const salt = Math.floor(rng.next() * 0xffffffff) || 1;
  const local = createPRNG(hashSeed(salt, index * 31 + Math.max(1, total)));

  return {
    lengthScale: 1 + local.signed() * 0.06 * s,
    widthScale: 1 + local.signed() * 0.05 * s,
    angleOffsetRad: local.signed() * 3.5 * DEG_TO_RAD * s,
    stemBend: local.signed() * 0.07 * s,
    tipSkew: local.signed() * 0.05 * s,
  };
}

/**
 * Produces a quasi-symmetrical mirrored partner across vertical line `x = axisX`.
 * Keeps the root anchored while introducing subtle artisan deviations in tip tension,
 * bud angle, and low-frequency lateral drift so paired scrolls never look stamped.
 */
export function breakMirrorSymmetry(
  spine: Vec2[],
  axisX: number,
  rng: SeededPRNG,
  strength = 0.45,
  options?: BreakMirrorOptions,
): Vec2[] {
  const mirrored: Vec2[] = spine.map((p) => ({
    x: 2 * axisX - p.x,
    y: p.y,
  }));

  const s = clamp01(strength, 0.45);
  if (s === 0 || mirrored.length < 2) {
    return mirrored;
  }

  const arc: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < mirrored.length; i++) {
    const dx = mirrored[i].x - mirrored[i - 1].x;
    const dy = mirrored[i].y - mirrored[i - 1].y;
    const step = Number.isFinite(dx) && Number.isFinite(dy) ? Math.hypot(dx, dy) : 0;
    totalLen += step;
    arc.push(totalLen);
  }
  if (totalLen < 1e-6) {
    return mirrored;
  }

  const tensionDelta = rng.signed() * (options?.spiralTensionJitter ?? 0.05) * s;
  const angleDelta = rng.signed() * (options?.budAngleJitterDeg ?? 3.5) * DEG_TO_RAD * s;
  const lateralAmp = rng.signed() * (options?.lateralDriftRatio ?? 0.045) * totalLen * s;
  const phase = rng.range(0, Math.PI);

  const root = mirrored[0];
  const out: Vec2[] = [{ x: root.x, y: root.y }];
  const lastIdx = mirrored.length - 1;

  for (let i = 1; i <= lastIdx; i++) {
    const u = arc[i] / totalLen;
    const dx = mirrored[i].x - root.x;
    const dy = mirrored[i].y - root.y;

    const radialScale = 1 + tensionDelta * Math.pow(u, 1.35);
    const theta = angleDelta * u;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    const rx = (dx * cos - dy * sin) * radialScale;
    const ry = (dx * sin + dy * cos) * radialScale;

    // Local tangent normal for smooth low-frequency lateral drift
    const prev = mirrored[Math.max(0, i - 1)];
    const next = mirrored[Math.min(lastIdx, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 1e-6) {
      tx /= tLen;
      ty /= tLen;
    } else {
      tx = 1;
      ty = 0;
    }
    const nx = -ty;
    const ny = tx;
    const drift = Math.sin(Math.PI * u) * lateralAmp * Math.cos(Math.PI * u + phase);

    const x = root.x + rx + nx * drift;
    const y = root.y + ry + ny * drift;
    out.push({
      x: Number.isFinite(x) ? x : mirrored[i].x,
      y: Number.isFinite(y) ? y : mirrored[i].y,
    });
  }

  return out;
}
