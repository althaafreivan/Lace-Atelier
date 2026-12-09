import { describe, expect, it } from 'vitest';
import { computeTargetRasterSize } from '../masterRasterizer';
import {
  computeJfaSteps,
  computeScharrGradients,
  computeScharrNormal,
  computeThreadBevel,
  computeThreadHeight,
  packSeedRGBA8,
  unpackSeedRGBA8,
} from '../pbrMath';

describe('pbrMath & rasterizer sizing', () => {
  it('computes circular thread bevel profile and height modulation', () => {
    expect(computeThreadBevel(0, 12)).toBeCloseTo(0, 6);
    expect(computeThreadBevel(12, 12)).toBeCloseTo(1, 6);
    expect(computeThreadBevel(24, 12)).toBeCloseTo(1, 6);

    const midBevel = computeThreadBevel(6, 12);
    expect(midBevel).toBeCloseTo(Math.sqrt(0.75), 6);

    // Roundness 0 -> flat at elevation regardless of bevel
    expect(computeThreadHeight(1, 0.8, 0, midBevel, 0, 0.2)).toBeCloseTo(0.8, 6);
    // Roundness 1 -> modulated by bevel
    expect(computeThreadHeight(1, 0.8, 1, midBevel, 0, 0.2)).toBeCloseTo(0.8 * midBevel, 6);
  });

  it('computes Scharr 3x3 gradients and OpenGL vs DirectX Y-axis flip', () => {
    // Linear ramp increasing left->right
    const rampX = [
      0, 0.5, 1,
      0, 0.5, 1,
      0, 0.5, 1,
    ];
    const { gx, gy } = computeScharrGradients(rampX);
    expect(gx).toBeCloseTo(0.5, 6);
    expect(gy).toBeCloseTo(0, 6);

    // Linear ramp increasing top->bottom
    const rampY = [
      0, 0, 0,
      0.5, 0.5, 0.5,
      1, 1, 1,
    ];
    const gradY = computeScharrGradients(rampY);
    expect(gradY.gx).toBeCloseTo(0, 6);
    expect(gradY.gy).toBeCloseTo(0.5, 6);

    const nGl = computeScharrNormal(gradY.gx, gradY.gy, 2, 'opengl');
    const nDx = computeScharrNormal(gradY.gx, gradY.gy, 2, 'directx');
    expect(nGl.y).toBeLessThan(0);
    expect(nDx.y).toBeGreaterThan(0);
    expect(nGl.y).toBeCloseTo(-nDx.y, 6);
  });

  it('packs and unpacks 16-bit seed coordinates in RGBA8 fallback accurately', () => {
    const sentinel = packSeedRGBA8(-1, -1);
    expect(unpackSeedRGBA8(...sentinel)).toEqual({ u: -1, v: -1 });

    for (const uv of [
      { u: 0, v: 0 },
      { u: 0.25123, v: 0.78456 },
      { u: 1, v: 1 },
    ]) {
      const packed = packSeedRGBA8(uv.u, uv.v);
      const decoded = unpackSeedRGBA8(...packed);
      expect(decoded.u).toBeCloseTo(uv.u, 4);
      expect(decoded.v).toBeCloseTo(uv.v, 4);
    }
  });

  it('computes JFA steps ending with extra step=1 pass and preserves tile aspect ratio', () => {
    expect(computeJfaSteps(512)).toEqual([256, 128, 64, 32, 16, 8, 4, 2, 1, 1]);
    expect(computeTargetRasterSize(1024, 512, 512)).toEqual({ width: 512, height: 256 });
    expect(computeTargetRasterSize(512, 1024, 1024)).toEqual({ width: 512, height: 1024 });
  });
});
