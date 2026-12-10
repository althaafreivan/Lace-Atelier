import { createPRNG, hashSeed } from './prng';

/**
 * Deterministic 2D & 4D Simplex Noise mapped onto Circle (Frieze U)
 * and 4D Torus (Wallpaper U, V) so N(0) === N(1) seamlessly.
 */

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const GRAD2: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [1, 0], [-1, 0],
  [0, 1], [0, -1], [0, 1], [0, -1],
];

const F4 = (Math.sqrt(5) - 1) / 4;
const G4 = (5 - Math.sqrt(5)) / 20;

const GRAD4: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 1, 1, 1], [0, 1, 1, -1], [0, 1, -1, 1], [0, 1, -1, -1],
  [0, -1, 1, 1], [0, -1, 1, -1], [0, -1, -1, 1], [0, -1, -1, -1],
  [1, 0, 1, 1], [1, 0, 1, -1], [1, 0, -1, 1], [1, 0, -1, -1],
  [-1, 0, 1, 1], [-1, 0, 1, -1], [-1, 0, -1, 1], [-1, 0, -1, -1],
  [1, 1, 0, 1], [1, 1, 0, -1], [1, -1, 0, 1], [1, -1, 0, -1],
  [-1, 1, 0, 1], [-1, 1, 0, -1], [-1, -1, 0, 1], [-1, -1, 0, -1],
  [1, 1, 1, 0], [1, 1, -1, 0], [1, -1, 1, 0], [1, -1, -1, 0],
  [-1, 1, 1, 0], [-1, 1, -1, 0], [-1, -1, 1, 0], [-1, -1, -1, 0],
];

function buildPermTable(seed: number): { perm: Uint8Array; permMod12: Uint8Array; permMod32: Uint8Array } {
  const prng = createPRNG(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(prng.next() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  const permMod32 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) {
    perm[i] = p[i & 255];
    permMod12[i] = perm[i] % 12;
    permMod32[i] = perm[i] % 32;
  }
  return { perm, permMod12, permMod32 };
}

export interface PeriodicNoiseField {
  noise2D(x: number, y: number): number;
  noise4D(x: number, y: number, z: number, w: number): number;
  /** C^inf seamless 1D noise over u in [0, 1], guaranteed N(0) === N(1) */
  periodic1D(u: number, radius?: number): number;
  /** C^inf seamless 2D noise over (u, v) in [0, 1]^2 via 4D torus embedding */
  periodic2D(u: number, v: number, radiusU?: number, radiusV?: number): number;
  /** Periodic 2-octave fBm over u in [0, 1] */
  periodicFbm1D(u: number, radius?: number, octaves?: number): number;
}

export function createPeriodicNoise(seed: number): PeriodicNoiseField {
  const { perm, permMod12, permMod32 } = buildPermTable(hashSeed(seed, 'simplex'));
  const offsetRng = createPRNG(hashSeed(seed, 'noise-offset'));
  const sx = offsetRng.range(-12, 12);
  const sy = offsetRng.range(-12, 12);
  const sz = offsetRng.range(-8, 8);
  const sw = offsetRng.range(-8, 8);

  const noise2D = (xin: number, yin: number): number => {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);

    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;
    const gi0 = permMod12[ii + perm[jj]];
    const gi1 = permMod12[ii + i1 + perm[jj + j1]];
    const gi2 = permMod12[ii + 1 + perm[jj + 1]];

    let n0 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      t0 *= t0;
      const g = GRAD2[gi0];
      n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
    }

    let n1 = 0;
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      t1 *= t1;
      const g = GRAD2[gi1];
      n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
    }

    let n2 = 0;
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      t2 *= t2;
      const g = GRAD2[gi2];
      n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
    }

    return 70 * (n0 + n1 + n2);
  };

  const noise4D = (x: number, y: number, z: number, w: number): number => {
    const s = (x + y + z + w) * F4;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const l = Math.floor(w + s);
    const t = (i + j + k + l) * G4;

    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const z0 = z - (k - t);
    const w0 = w - (l - t);

    let rankx = 0;
    let ranky = 0;
    let rankz = 0;
    let rankw = 0;
    if (x0 > y0) rankx++; else ranky++;
    if (x0 > z0) rankx++; else rankz++;
    if (x0 > w0) rankx++; else rankw++;
    if (y0 > z0) ranky++; else rankz++;
    if (y0 > w0) ranky++; else rankw++;
    if (z0 > w0) rankz++; else rankw++;

    const i1 = rankx >= 3 ? 1 : 0;
    const j1 = ranky >= 3 ? 1 : 0;
    const k1 = rankz >= 3 ? 1 : 0;
    const l1 = rankw >= 3 ? 1 : 0;

    const i2 = rankx >= 2 ? 1 : 0;
    const j2 = ranky >= 2 ? 1 : 0;
    const k2 = rankz >= 2 ? 1 : 0;
    const l2 = rankw >= 2 ? 1 : 0;

    const i3 = rankx >= 1 ? 1 : 0;
    const j3 = ranky >= 1 ? 1 : 0;
    const k3 = rankz >= 1 ? 1 : 0;
    const l3 = rankw >= 1 ? 1 : 0;

    const x1 = x0 - i1 + G4;
    const y1 = y0 - j1 + G4;
    const z1 = z0 - k1 + G4;
    const w1 = w0 - l1 + G4;

    const x2 = x0 - i2 + 2 * G4;
    const y2 = y0 - j2 + 2 * G4;
    const z2 = z0 - k2 + 2 * G4;
    const w2 = w0 - l2 + 2 * G4;

    const x3 = x0 - i3 + 3 * G4;
    const y3 = y0 - j3 + 3 * G4;
    const z3 = z0 - k3 + 3 * G4;
    const w3 = w0 - l3 + 3 * G4;

    const x4 = x0 - 1 + 4 * G4;
    const y4 = y0 - 1 + 4 * G4;
    const z4 = z0 - 1 + 4 * G4;
    const w4 = w0 - 1 + 4 * G4;

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    const ll = l & 255;

    const contrib = (cx: number, cy: number, cz: number, cw: number, gi: number): number => {
      let ti = 0.6 - cx * cx - cy * cy - cz * cz - cw * cw;
      if (ti < 0) return 0;
      ti *= ti;
      const g = GRAD4[gi];
      return ti * ti * (g[0] * cx + g[1] * cy + g[2] * cz + g[3] * cw);
    };

    const gi0 = permMod32[ii + perm[jj + perm[kk + perm[ll]]]];
    const gi1 = permMod32[ii + i1 + perm[jj + j1 + perm[kk + k1 + perm[ll + l1]]]];
    const gi2 = permMod32[ii + i2 + perm[jj + j2 + perm[kk + k2 + perm[ll + l2]]]];
    const gi3 = permMod32[ii + i3 + perm[jj + j3 + perm[kk + k3 + perm[ll + l3]]]];
    const gi4 = permMod32[ii + 1 + perm[jj + 1 + perm[kk + 1 + perm[ll + 1]]]];

    return 27 * (
      contrib(x0, y0, z0, w0, gi0) +
      contrib(x1, y1, z1, w1, gi1) +
      contrib(x2, y2, z2, w2, gi2) +
      contrib(x3, y3, z3, w3, gi3) +
      contrib(x4, y4, z4, w4, gi4)
    );
  };

  /** Wrap angle accurately onto [0, 2*PI) so u=0 and u=1 share the exact bit-identical point */
  const wrapUnit = (u: number): number => {
    const f = u - Math.floor(u);
    return f === 0 ? 0 : f;
  };

  const periodic1D = (u: number, radius = 1.6): number => {
    const theta = 2 * Math.PI * wrapUnit(u);
    return noise2D(radius * Math.cos(theta) + sx, radius * Math.sin(theta) + sy);
  };

  const periodic2D = (u: number, v: number, radiusU = 1.4, radiusV = 1.4): number => {
    const a = 2 * Math.PI * wrapUnit(u);
    const b = 2 * Math.PI * wrapUnit(v);
    return noise4D(
      radiusU * Math.cos(a) + sx,
      radiusU * Math.sin(a) + sy,
      radiusV * Math.cos(b) + sz,
      radiusV * Math.sin(b) + sw,
    );
  };

  const periodicFbm1D = (u: number, radius = 1.4, octaves = 2): number => {
    let sum = 0;
    let amp = 0.65;
    let norm = 0;
    let rad = radius;
    for (let o = 0; o < octaves; o++) {
      sum += amp * periodic1D(u, rad);
      norm += amp;
      amp *= 0.5;
      rad *= 2.05;
    }
    return sum / (norm || 1);
  };

  return {
    noise2D,
    noise4D,
    periodic1D,
    periodic2D,
    periodicFbm1D,
  };
}
