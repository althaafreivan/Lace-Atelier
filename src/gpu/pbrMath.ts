/**
 * Pure TypeScript mathematical helpers mirroring the WebGL2 PBR shaders
 * for unit verification and CPU-side packing/export utilities.
 */

export function computeThreadBevel(distPx: number, bevelRadiusPx: number): number {
  const r = Math.max(0.001, bevelRadiusPx);
  const t = Math.max(0, Math.min(1, distPx / r));
  const inv = 1 - t;
  return Math.sqrt(Math.max(0, 1 - inv * inv));
}

export function computeThreadHeight(
  alpha: number,
  elevation: number,
  roundness: number,
  bevel: number,
  weaveNoise: number,
  weaveIntensity: number,
): number {
  const profile = 1 * (1 - roundness) + bevel * roundness;
  const raw = alpha * (elevation * profile + weaveIntensity * weaveNoise * bevel);
  return Math.max(0, Math.min(1, raw));
}

export function computeScharrGradients(grid3x3: readonly number[]): { gx: number; gy: number } {
  // grid3x3 row-major: [tl, tc, tr, ml, mc, mr, bl, bc, br]
  const [tl, tc, tr, ml, , mr, bl, bc, br] = grid3x3;
  const gx = (-3 * tl + 3 * tr - 10 * ml + 10 * mr - 3 * bl + 3 * br) / 32;
  const gy = (-3 * tl - 10 * tc - 3 * tr + 3 * bl + 10 * bc + 3 * br) / 32;
  return { gx, gy };
}

export function computeScharrNormal(
  gx: number,
  gy: number,
  strength: number,
  format: 'opengl' | 'directx',
): { x: number; y: number; z: number } {
  const nx = -gx * strength;
  const ny = (format === 'opengl' ? -gy : gy) * strength;
  const nz = 1.0;
  const len = Math.hypot(nx, ny, nz);
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * 16-bit coordinate packing into RGBA8 bytes for GPUs lacking EXT_color_buffer_float.
 * Coordinates in [0, 1] map to 0..65534; sentinel (-1, -1) encodes as (255, 255, 255, 255).
 */
export function packSeedRGBA8(u: number, v: number): [number, number, number, number] {
  if (u < 0 || v < 0) {
    return [255, 255, 255, 255];
  }
  const qx = Math.max(0, Math.min(65534, Math.round(u * 65534)));
  const qy = Math.max(0, Math.min(65534, Math.round(v * 65534)));
  return [(qx >> 8) & 0xff, qx & 0xff, (qy >> 8) & 0xff, qy & 0xff];
}

export function unpackSeedRGBA8(
  r: number,
  g: number,
  b: number,
  a: number,
): { u: number; v: number } {
  if (r === 255 && g === 255) {
    return { u: -1, v: -1 };
  }
  const qx = (r << 8) | g;
  const qy = (b << 8) | a;
  return { u: qx / 65534, v: qy / 65534 };
}

/** Computes JFA step sizes: N/2, N/4, ..., 1, plus final refinement step 1. */
export function computeJfaSteps(maxDim: number): number[] {
  const steps: number[] = [];
  let s = Math.max(1, 1 << Math.ceil(Math.log2(Math.max(2, maxDim))));
  s = Math.max(1, s >> 1);
  while (s >= 1) {
    steps.push(s);
    if (s === 1) break;
    s = s >> 1;
  }
  steps.push(1); // extra refinement step = 1 per SPEC.md §3.7
  return steps;
}
