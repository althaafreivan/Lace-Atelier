import * as THREE from 'three';
import type { SkirtParams, SkirtPresetId } from '../engine/document/schema';

export const SKIRT_RADIAL_SEGMENTS = 160;
export const SKIRT_VERTICAL_SEGMENTS = 40;
export const LACE_NORMAL_OFFSET = 0.0025;
export const FULL_SKIRT_NORMAL_OFFSET = 0.002;

export interface SkirtPresetConfig {
  id: SkirtPresetId;
  label: string;
  skirtColor: string;
  skirtRoughness: number;
  satinColor: string;
  satinRoughness: number;
  laceTint: string;
  backdropColor: string;
}

export const SKIRT_PRESETS: Record<SkirtPresetId, SkirtPresetConfig> = {
  'aristocrat-porcelain': {
    id: 'aristocrat-porcelain',
    label: 'Aristocrat Porcelain',
    skirtColor: '#EAECEF',
    skirtRoughness: 0.72,
    satinColor: '#4A3B8C',
    satinRoughness: 0.28,
    laceTint: '#F4EFE6',
    backdropColor: '#0E0E10',
  },
  'twilight-velvet': {
    id: 'twilight-velvet',
    label: 'Twilight Velvet',
    skirtColor: '#1E1B24',
    skirtRoughness: 0.9,
    satinColor: '#3B2D54',
    satinRoughness: 0.36,
    laceTint: '#F4EFE6',
    backdropColor: '#0E0E10',
  },
  'blush-rococo': {
    id: 'blush-rococo',
    label: 'Blush Rococo',
    skirtColor: '#F2D7DC',
    skirtRoughness: 0.68,
    satinColor: '#33489B',
    satinRoughness: 0.3,
    laceTint: '#FAF5EC',
    backdropColor: '#0E0E10',
  },
};

export interface SkirtDimensions {
  height: number;
  rTop: number;
  rBottom: number;
  pleatCount: number;
  pleatAmplitude: number;
  phase: number;
  repeatCount: number;
  trimHeight: number;
  overhangHeight: number;
}

export function getDefaultSkirtDimensions(params: SkirtParams): SkirtDimensions {
  return {
    height: 1.6,
    rTop: 0.42,
    rBottom: 1.18,
    pleatCount: params.pleatCount,
    pleatAmplitude: params.pleatAmplitude,
    phase: 0.4,
    repeatCount: params.repeatCount,
    trimHeight: params.trimHeight,
    overhangHeight: params.overhangHeight,
  };
}

/**
 * Exact radial silhouette equation from SPEC.md §3.8:
 * r(theta, v) = R_top + (R_bottom - R_top) * v + A * v^1.5 * (sin(n * theta) + 0.3 * sin(2n * theta + phi))
 */
export function evaluateSkirtRadius(
  theta: number,
  v: number,
  dims: SkirtDimensions,
): number {
  const vClamped = Math.max(0, v);
  const flare = dims.rTop + (dims.rBottom - dims.rTop) * v;
  const ripple =
    dims.pleatAmplitude *
    Math.pow(vClamped, 1.5) *
    (Math.sin(dims.pleatCount * theta) + 0.3 * Math.sin(2 * dims.pleatCount * theta + dims.phase));
  return flare + ripple;
}

export function evaluateSkirtSurfacePoint(
  theta: number,
  v: number,
  dims: SkirtDimensions,
): THREE.Vector3 {
  const r = evaluateSkirtRadius(theta, v, dims);
  const y = (1 - v) * dims.height;
  return new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta));
}

function buildIndexedGridGeometry(
  dims: SkirtDimensions,
  vStart: number,
  vEnd: number,
  normalOffset: number,
  flipV: boolean,
  splitSatinGroup: boolean,
  repeatV = 1,
): THREE.BufferGeometry {
  const radialSegs = SKIRT_RADIAL_SEGMENTS;
  const vertSegs = SKIRT_VERTICAL_SEGMENTS;
  const cols = radialSegs + 1;
  const rows = vertSegs + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let iy = 0; iy < rows; iy++) {
    const tV = iy / vertSegs;
    const v = vStart + (vEnd - vStart) * tV;
    const uvV = flipV ? 1 - tV : tV;

    for (let ix = 0; ix < cols; ix++) {
      const uNorm = ix / radialSegs;
      const theta = uNorm * Math.PI * 2;
      const pt = evaluateSkirtSurfacePoint(theta, v, dims);
      const idx = iy * cols + ix;

      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;

      uvs[idx * 2] = uNorm * dims.repeatCount;
      uvs[idx * 2 + 1] = uvV * repeatV;
    }
  }

  for (let iy = 0; iy < vertSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Synchronize seam normals at ix = 0 and ix = radialSegs for seamless shading
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let iy = 0; iy < rows; iy++) {
    const i0 = iy * cols;
    const iLast = iy * cols + radialSegs;
    const nx = (normAttr.getX(i0) + normAttr.getX(iLast)) * 0.5;
    const ny = (normAttr.getY(i0) + normAttr.getY(iLast)) * 0.5;
    const nz = (normAttr.getZ(i0) + normAttr.getZ(iLast)) * 0.5;
    const len = Math.hypot(nx, ny, nz) || 1;
    normAttr.setXYZ(i0, nx / len, ny / len, nz / len);
    normAttr.setXYZ(iLast, nx / len, ny / len, nz / len);
  }
  normAttr.needsUpdate = true;

  if (normalOffset !== 0) {
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < vertCount; i++) {
      posAttr.setXYZ(
        i,
        posAttr.getX(i) + normAttr.getX(i) * normalOffset,
        posAttr.getY(i) + normAttr.getY(i) * normalOffset,
        posAttr.getZ(i) + normAttr.getZ(i) * normalOffset,
      );
    }
    posAttr.needsUpdate = true;
  }

  if (splitSatinGroup) {
    // Satin hem band covers v in [0.82, 1.0] -> rows where tV >= 0.82
    const satinStartRow = Math.floor(0.82 * vertSegs);
    const bodyIndexCount = satinStartRow * radialSegs * 6;
    const totalIndexCount = indices.length;
    geometry.clearGroups();
    geometry.addGroup(0, bodyIndexCount, 0);
    geometry.addGroup(bodyIndexCount, totalIndexCount - bodyIndexCount, 1);
  }

  return geometry;
}

export interface GeneratedSkirtMeshes {
  skirtGeometry: THREE.BufferGeometry;
  laceGeometry: THREE.BufferGeometry;
}

/**
 * Generates the two 160x40 indexed BufferGeometries specified in SPEC.md §3.8 & SPEC_V3 §1.5:
 * 1) Base Skirt Mesh (v in [0, 1], with satin hem band group on v in [0.82, 1.0])
 * 2) Lace Overlay Mesh:
 *    - 'hem-trim': proportional height clamped cleanly to [0.12, 0.45] for 2:1, 3:1, and 1:1
 *    - 'full-skirt': full skirt coverage v in [0, 1] with aspect-corrected repeatV
 */
export function generateProceduralSkirtGeometries(
  params: SkirtParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSkirtMeshes {
  const dims = getDefaultSkirtDimensions(params);
  const skirtGeometry = buildIndexedGridGeometry(dims, 0, 1, 0, true, true, 1);

  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);
  const displayMode = params.displayMode ?? 'hem-trim';

  if (displayMode === 'full-skirt') {
    const meanRadius = (dims.rTop + dims.rBottom) * 0.5;
    const skirtCircumference = 2 * Math.PI * meanRadius;
    const skirtArcHeight = Math.hypot(dims.height, dims.rBottom - dims.rTop);
    const repeatV = Math.max(
      1,
      dims.repeatCount * (skirtArcHeight / skirtCircumference) * (safeW / safeH),
    );
    const laceGeometry = buildIndexedGridGeometry(
      dims,
      0,
      1,
      FULL_SKIRT_NORMAL_OFFSET,
      true,
      false,
      repeatV,
    );
    return { skirtGeometry, laceGeometry };
  }

  // Scale trim band height proportionally relative to canonical 2:1 (0.5) aspect, clamped [0.12 .. 0.45]
  const aspectRatio = safeH / safeW;
  const aspectFactor = aspectRatio / 0.5;
  const baseTotal = Math.max(0.05, dims.trimHeight + dims.overhangHeight);
  const clampedTotal = Math.max(0.12, Math.min(0.45, baseTotal * aspectFactor));
  const scaleFactor = clampedTotal / baseTotal;
  const vStart = 1 - dims.trimHeight * scaleFactor;
  const vEnd = 1 + dims.overhangHeight * scaleFactor;

  const laceGeometry = buildIndexedGridGeometry(
    dims,
    vStart,
    vEnd,
    LACE_NORMAL_OFFSET,
    true,
    false,
    1,
  );
  return { skirtGeometry, laceGeometry };
}
