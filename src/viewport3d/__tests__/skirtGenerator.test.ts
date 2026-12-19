import { describe, expect, it } from 'vitest';
import {
  createDefaultViewportState,
  type SkirtDisplayMode,
} from '../../engine/document/schema';
import {
  evaluateSkirtRadius,
  generateProceduralSkirtGeometries,
  getDefaultSkirtDimensions,
  LACE_NORMAL_OFFSET,
  SKIRT_PRESETS,
  SKIRT_RADIAL_SEGMENTS,
  SKIRT_VERTICAL_SEGMENTS,
} from '../skirtGenerator';

describe('skirtGenerator', () => {
  it('generates 160x40 indexed BufferGeometries for base skirt and overhanging lace trim', () => {
    const vp = createDefaultViewportState();
    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(vp.skirtParams);

    const expectedVerts = (SKIRT_RADIAL_SEGMENTS + 1) * (SKIRT_VERTICAL_SEGMENTS + 1);
    const expectedIndices = SKIRT_RADIAL_SEGMENTS * SKIRT_VERTICAL_SEGMENTS * 6;

    expect(skirtGeometry.getAttribute('position').count).toBe(expectedVerts);
    expect(skirtGeometry.getIndex()!.count).toBe(expectedIndices);
    expect(skirtGeometry.groups).toHaveLength(2); // body + satin hem band

    expect(laceGeometry.getAttribute('position').count).toBe(expectedVerts);
    expect(laceGeometry.getIndex()!.count).toBe(expectedIndices);

    // Check finite vertex normals and synced radial seam normals
    const norms = laceGeometry.getAttribute('normal');
    for (let i = 0; i < norms.count; i++) {
      expect(Number.isFinite(norms.getX(i))).toBe(true);
      expect(Number.isFinite(norms.getY(i))).toBe(true);
      expect(Number.isFinite(norms.getZ(i))).toBe(true);
    }

    const cols = SKIRT_RADIAL_SEGMENTS + 1;
    expect(norms.getX(0)).toBeCloseTo(norms.getX(SKIRT_RADIAL_SEGMENTS), 5);
    expect(norms.getZ(cols)).toBeCloseTo(norms.getZ(cols + SKIRT_RADIAL_SEGMENTS), 5);

    skirtGeometry.dispose();
    laceGeometry.dispose();
  });

  it('satisfies exact radial silhouette equation, normal offset, and UV repeat mapping', () => {
    const vp = createDefaultViewportState();
    vp.skirtParams.pleatCount = 12;
    vp.skirtParams.pleatAmplitude = 0.2;
    vp.skirtParams.repeatCount = 16;

    const dims = getDefaultSkirtDimensions(vp.skirtParams);
    const { laceGeometry } = generateProceduralSkirtGeometries(vp.skirtParams);

    // At v = 0, r == rTop regardless of theta
    expect(evaluateSkirtRadius(1.23, 0, dims)).toBeCloseTo(dims.rTop, 6);

    // Check UV range: U in [0, repeatCount], V in [0, 1]
    const uvAttr = laceGeometry.getAttribute('uv');
    expect(uvAttr.getX(0)).toBeCloseTo(0, 6);
    expect(uvAttr.getX(SKIRT_RADIAL_SEGMENTS)).toBeCloseTo(16, 6);
    expect(uvAttr.getY(0)).toBeCloseTo(1, 6); // top edge -> V = 1
    expect(uvAttr.getY(uvAttr.count - 1)).toBeCloseTo(0, 6); // bottom overhang -> V = 0

    // Verify lace mesh is offset outward by LACE_NORMAL_OFFSET from raw surface at v=1
    const posAttr = laceGeometry.getAttribute('position');
    const normAttr = laceGeometry.getAttribute('normal');
    const cols = SKIRT_RADIAL_SEGMENTS + 1;
    // Find row closest to v=1
    const vStart = 1 - dims.trimHeight;
    const vEnd = 1 + dims.overhangHeight;
    const rowIdx = Math.round(((1 - vStart) / (vEnd - vStart)) * SKIRT_VERTICAL_SEGMENTS);
    const vertIdx = rowIdx * cols;
    const vExact = vStart + (rowIdx / SKIRT_VERTICAL_SEGMENTS) * (vEnd - vStart);
    const rawR = evaluateSkirtRadius(0, vExact, dims);

    const actualX = posAttr.getX(vertIdx) - normAttr.getX(vertIdx) * LACE_NORMAL_OFFSET;
    expect(actualX).toBeCloseTo(rawR, 4);

    laceGeometry.dispose();
  });

  it('populates uv1 matching uv across all 5 display modes for Three.js aoMap', () => {
    const modes: SkirtDisplayMode[] = [
      'hem-trim',
      'full-skirt',
      'ruffle-petticoat',
      'single-strip',
      'draped-fabric',
    ];
    for (const mode of modes) {
      const vp = createDefaultViewportState();
      vp.skirtParams.displayMode = mode;
      const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
        vp.skirtParams,
        1024,
        1024,
      );

      for (const geo of [skirtGeometry, laceGeometry]) {
        const uv = geo.getAttribute('uv');
        const uv1 = geo.getAttribute('uv1');
        expect(uv1, `${mode} missing uv1`).toBeDefined();
        expect(uv1.count).toBe(uv.count);
        expect(uv1.getX(0)).toBeCloseTo(uv.getX(0), 6);
        expect(uv1.getY(uv1.count - 1)).toBeCloseTo(uv.getY(uv.count - 1), 6);
        geo.dispose();
      }
    }
  });

  it('generates draped-fabric panel with gravity folds, 1:1 UVs, and recessed dark lining', () => {
    const vp = createDefaultViewportState();
    vp.skirtParams.displayMode = 'draped-fabric';
    vp.skirtParams.repeatCount = 16;

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      vp.skirtParams,
      1024,
      1024,
    );

    expect(skirtGeometry.groups).toHaveLength(2); // dark lining + top bar

    const posAttr = laceGeometry.getAttribute('position');
    const cols = 128 + 1;
    const rows = 80;

    let topMinZ = Infinity;
    let topMaxZ = -Infinity;
    let botMinZ = Infinity;
    let botMaxZ = -Infinity;
    let laceZSum = 0;
    for (let ix = 0; ix < cols; ix++) {
      const zTop = posAttr.getZ(ix);
      const zBot = posAttr.getZ(rows * cols + ix);
      if (zTop < topMinZ) topMinZ = zTop;
      if (zTop > topMaxZ) topMaxZ = zTop;
      if (zBot < botMinZ) botMinZ = zBot;
      if (zBot > botMaxZ) botMaxZ = zBot;
    }
    for (let i = 0; i < posAttr.count; i++) {
      laceZSum += posAttr.getZ(i);
      expect(Number.isFinite(posAttr.getZ(i))).toBe(true);
    }
    const laceAvgZ = laceZSum / posAttr.count;

    // Gravity folds widen from top to bottom
    expect(botMaxZ - botMinZ).toBeGreaterThan(0.04);
    expect(botMaxZ - botMinZ).toBeGreaterThan(topMaxZ - topMinZ);

    // Uniform 1:1 UV repeat on 1024x1024 tile
    const uvAttr = laceGeometry.getAttribute('uv');
    const maxU = uvAttr.getX(cols - 1);
    const maxV = uvAttr.getY(0);
    expect(maxU).toBeCloseTo(maxV, 5);

    // Dark backing lining (group 0) sits strictly behind lace surface
    const skirtPos = skirtGeometry.getAttribute('position');
    const liningVertCount = cols * (rows + 1);
    let liningZSum = 0;
    for (let i = 0; i < liningVertCount; i++) {
      liningZSum += skirtPos.getZ(i);
    }
    expect(liningZSum / liningVertCount).toBeLessThan(laceAvgZ);

    skirtGeometry.dispose();
    laceGeometry.dispose();
  });

  it('uses high-contrast cloth color and satin roughness 0.52 for garment presets', () => {
    expect(SKIRT_PRESETS['aristocrat-porcelain'].skirtColor).toBe('#484354');
    expect(SKIRT_PRESETS['aristocrat-porcelain'].skirtColor).not.toBe('#EAECEF');
    expect(SKIRT_PRESETS['aristocrat-porcelain'].satinRoughness).toBe(0.52);
    expect(SKIRT_PRESETS['twilight-velvet'].satinRoughness).toBe(0.52);
    expect(SKIRT_PRESETS['blush-rococo'].satinRoughness).toBe(0.52);
  });
});
