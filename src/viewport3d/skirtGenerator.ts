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
    skirtColor: '#484354',
    skirtRoughness: 0.78,
    satinColor: '#4A3B8C',
    satinRoughness: 0.52,
    laceTint: '#F4EFE6',
    backdropColor: '#111216',
  },
  'twilight-velvet': {
    id: 'twilight-velvet',
    label: 'Twilight Velvet',
    skirtColor: '#1E1B24',
    skirtRoughness: 0.9,
    satinColor: '#3B2D54',
    satinRoughness: 0.52,
    laceTint: '#F4EFE6',
    backdropColor: '#111216',
  },
  'blush-rococo': {
    id: 'blush-rococo',
    label: 'Blush Rococo',
    skirtColor: '#6B5B63',
    skirtRoughness: 0.76,
    satinColor: '#33489B',
    satinRoughness: 0.52,
    laceTint: '#FAF5EC',
    backdropColor: '#111216',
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

function copyUvToUv1(geometry: THREE.BufferGeometry): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  const copy = new Float32Array(uv.array.length);
  copy.set(uv.array as ArrayLike<number>);
  geometry.setAttribute('uv1', new THREE.BufferAttribute(copy, 2));
}

function mergeIndexedGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; materialIndex?: number }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const part of parts) {
    const pos = part.geo.getAttribute('position');
    const idx = part.geo.getIndex();
    if (!pos || !idx) continue;
    totalVerts += pos.count;
    totalIndices += idx.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  const merged = new THREE.BufferGeometry();
  let vertOffset = 0;
  let idxOffset = 0;

  // Coalesce contiguous parts sharing identical materialIndex into single draw groups
  let groupStart = 0;
  let groupCount = 0;
  let currentMatIdx: number | null = null;

  for (const part of parts) {
    const pos = part.geo.getAttribute('position');
    const norm = part.geo.getAttribute('normal');
    const uv = part.geo.getAttribute('uv');
    const idx = part.geo.getIndex();
    if (!pos || !idx) {
      part.geo.dispose();
      continue;
    }

    const vCount = pos.count;
    for (let i = 0; i < vCount; i++) {
      const dst = vertOffset + i;
      positions[dst * 3] = pos.getX(i);
      positions[dst * 3 + 1] = pos.getY(i);
      positions[dst * 3 + 2] = pos.getZ(i);

      if (norm) {
        normals[dst * 3] = norm.getX(i);
        normals[dst * 3 + 1] = norm.getY(i);
        normals[dst * 3 + 2] = norm.getZ(i);
      } else {
        normals[dst * 3 + 1] = 1;
      }

      if (uv) {
        uvs[dst * 2] = uv.getX(i);
        uvs[dst * 2 + 1] = uv.getY(i);
      }
    }

    const iCount = idx.count;
    for (let i = 0; i < iCount; i++) {
      indices[idxOffset + i] = idx.getX(i) + vertOffset;
    }

    const matIdx = part.materialIndex;
    if (matIdx !== undefined) {
      if (currentMatIdx === null) {
        currentMatIdx = matIdx;
        groupStart = idxOffset;
        groupCount = iCount;
      } else if (currentMatIdx === matIdx) {
        groupCount += iCount;
      } else {
        merged.addGroup(groupStart, groupCount, currentMatIdx);
        currentMatIdx = matIdx;
        groupStart = idxOffset;
        groupCount = iCount;
      }
    }

    vertOffset += vCount;
    idxOffset += iCount;
    part.geo.dispose();
  }

  if (currentMatIdx !== null && groupCount > 0) {
    merged.addGroup(groupStart, groupCount, currentMatIdx);
  }

  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  copyUvToUv1(merged);
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function syncRadialSeamNormals(
  geometry: THREE.BufferGeometry,
  radialSegs: number,
  rows: number,
): void {
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const cols = radialSegs + 1;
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
  copyUvToUv1(geometry);
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  syncRadialSeamNormals(geometry, radialSegs, rows);

  if (normalOffset !== 0) {
    const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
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

function buildCageSurfaceSegment(
  radiusFn: (theta: number, v: number) => number,
  height: number,
  vStart: number,
  vEnd: number,
  thetaStart: number,
  thetaEnd: number,
  radialSegs: number,
  vertSegs: number,
  repeatU = 1,
): THREE.BufferGeometry {
  const cols = radialSegs + 1;
  const rows = vertSegs + 1;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let iy = 0; iy < rows; iy++) {
    const t = iy / vertSegs;
    const v = vStart + (vEnd - vStart) * t;
    const y = (1 - v) * height;
    const uvV = 1 - t;

    for (let ix = 0; ix < cols; ix++) {
      const uNorm = ix / radialSegs;
      const theta = thetaStart + (thetaEnd - thetaStart) * uNorm;
      const r = radiusFn(theta, v);
      const idx = iy * cols + ix;
      positions[idx * 3] = r * Math.cos(theta);
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = r * Math.sin(theta);
      uvs[idx * 2] = uNorm * repeatU;
      uvs[idx * 2 + 1] = uvV;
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  copyUvToUv1(geo);
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (Math.abs(thetaEnd - thetaStart - Math.PI * 2) < 1e-4) {
    syncRadialSeamNormals(geo, radialSegs, rows);
  }
  return geo;
}

function buildTieredPetticoatGeometries(
  params: SkirtParams,
  tileWidth: number,
  tileHeight: number,
): GeneratedSkirtMeshes {
  const height = 1.62;
  const rTop = 0.40;
  const rBottom = 1.18;
  const cageRadius = (v: number): number =>
    rTop + (rBottom - rTop) * Math.pow(Math.max(0, v), 0.82);

  // 1. Crinoline Hoop Cage Geometry (Group 0: Yoke + Inner Liner + 8 Stay Tapes, Group 1: 4 Hoop Bands)
  const cageParts: Array<{ geo: THREE.BufferGeometry; materialIndex: number }> = [];

  // Waistband yoke
  cageParts.push({
    geo: buildCageSurfaceSegment(
      (_t, v) => cageRadius(v),
      height,
      0.0,
      0.11,
      0,
      Math.PI * 2,
      96,
      6,
    ),
    materialIndex: 0,
  });

  // Recessed inner liner/underskirt core for authentic sheer depth behind honeycomb lace
  cageParts.push({
    geo: buildCageSurfaceSegment(
      (_t, v) => cageRadius(v) * 0.82,
      height,
      0.09,
      0.95,
      0,
      Math.PI * 2,
      96,
      18,
    ),
    materialIndex: 0,
  });

  // 8 vertical stay tapes down the crinoline frame
  const tapeCount = 8;
  for (let k = 0; k < tapeCount; k++) {
    const centerTheta = (k / tapeCount) * Math.PI * 2;
    cageParts.push({
      geo: buildCageSurfaceSegment(
        (_t, v) => cageRadius(v) - 0.003,
        height,
        0.09,
        0.86,
        centerTheta - 0.022,
        centerTheta + 0.022,
        2,
        18,
      ),
      materialIndex: 0,
    });
  }

  // 4 horizontal ivory boning hoop bands
  const hoopVs = [0.12, 0.36, 0.60, 0.84];
  for (const hv of hoopVs) {
    cageParts.push({
      geo: buildCageSurfaceSegment(
        (_t, v) => {
          const local = (v - (hv - 0.012)) / 0.024;
          const bulge = Math.sin(Math.max(0, Math.min(1, local)) * Math.PI) * 0.006;
          return cageRadius(v) + bulge;
        },
        height,
        hv - 0.012,
        hv + 0.012,
        0,
        Math.PI * 2,
        120,
        4,
      ),
      materialIndex: 1,
    });
  }

  const skirtGeometry = mergeIndexedGeometries(cageParts);

  // 2. 4 Overlapping High-Frequency Gathered Sheer Lace Ruffle Tiers
  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);
  const aspectFactor = Math.max(0.65, Math.min(1.5, (safeH / safeW) / 0.5));
  const tierDepthV = 0.275 * aspectFactor + Math.max(0, params.overhangHeight - 0.14) * 0.25;
  const gatherAmp = Math.max(0.016, Math.min(0.056, params.pleatAmplitude * 0.24));
  const baseRepeat = Math.max(12, Math.min(28, params.repeatCount));

  const tierConfigs = [
    { vStart: 0.118, pleats: 26, repeatMult: 0.80, phase: 0.2 },
    { vStart: 0.358, pleats: 32, repeatMult: 1.00, phase: 1.1 },
    { vStart: 0.598, pleats: 38, repeatMult: 1.15, phase: 2.3 },
    { vStart: 0.838, pleats: 46, repeatMult: 1.30, phase: 0.7 },
  ];

  const radialSegs = 256;
  const vertSegs = 22;
  const laceParts: Array<{ geo: THREE.BufferGeometry }> = [];

  for (const tc of tierConfigs) {
    const rAttach = cageRadius(tc.vStart) + 0.007;
    const tierRepeatU = Math.max(12, Math.round(baseRepeat * tc.repeatMult));
    const vEnd = tc.vStart + tierDepthV;

    const tierGeo = buildCageSurfaceSegment(
      (theta, v) => {
        const t = Math.max(0, Math.min(1, (v - tc.vStart) / Math.max(1e-4, vEnd - tc.vStart)));
        const flare = rAttach + 0.135 * Math.pow(t, 1.06);
        const rippleEnvelope = 0.18 + 0.82 * Math.pow(t, 1.15);
        const wave =
          Math.sin(tc.pleats * theta + tc.phase) +
          0.32 * Math.sin(2 * tc.pleats * theta + tc.phase * 1.7) +
          0.12 * Math.cos(3 * tc.pleats * theta);
        return flare + gatherAmp * rippleEnvelope * wave;
      },
      height,
      tc.vStart,
      vEnd,
      0,
      Math.PI * 2,
      radialSegs,
      vertSegs,
      tierRepeatU,
    );
    laceParts.push({ geo: tierGeo });
  }

  const laceGeometry = mergeIndexedGeometries(laceParts);
  return { skirtGeometry, laceGeometry };
}

function buildSingleGatheredRuffleStripGeometries(
  params: SkirtParams,
  tileWidth: number,
  tileHeight: number,
): GeneratedSkirtMeshes {
  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);
  const stripWidth = 2.2;
  const stripHeight = Math.max(0.50, Math.min(0.95, 1.05 * (safeH / safeW)));
  const topY = 0.62 + stripHeight * 0.5;
  const cols = 220;
  const gatherWaves = Math.max(8, Math.min(22, Math.round(params.pleatCount * 0.9)));
  const gatherAmp = Math.max(0.025, Math.min(0.075, params.pleatAmplitude * 0.34));
  const repeatU = Math.max(3, Math.min(8, Math.round(params.repeatCount * 0.32)));

  const buildStripMesh = (
    yStart: number,
    yEnd: number,
    rows: number,
    zAmpScale: number,
    zOffset: number,
    uRepeats: number,
  ): THREE.BufferGeometry => {
    const colCount = cols + 1;
    const rowCount = rows + 1;
    const vertCount = colCount * rowCount;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let iy = 0; iy < rowCount; iy++) {
      const t = iy / rows;
      const y = yStart + (yEnd - yStart) * t;
      const uvV = 1 - t;
      const rippleEnv = 0.16 + 0.84 * Math.pow(t, 1.12);

      for (let ix = 0; ix < colCount; ix++) {
        const uNorm = ix / cols;
        const x = (uNorm - 0.5) * stripWidth;
        const angle = uNorm * Math.PI * 2;
        const curveArc = Math.cos((uNorm - 0.5) * 0.9) * 0.12 - 0.10;
        const zWave =
          Math.sin(gatherWaves * angle * 0.5) +
          0.28 * Math.sin(2 * gatherWaves * angle * 0.5 + 0.8);
        const z = zOffset + curveArc + gatherAmp * zAmpScale * rippleEnv * zWave;

        const idx = iy * colCount + ix;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;
        uvs[idx * 2] = uNorm * uRepeats;
        uvs[idx * 2 + 1] = uvV;
      }
    }

    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < cols; ix++) {
        const a = iy * colCount + ix;
        const b = a + 1;
        const c = a + colCount;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    copyUvToUv1(geo);
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  // Group 1 header satin binding tape at top edge of strip
  const headerGeo = buildStripMesh(topY + 0.036, topY - 0.004, 4, 0.25, 0.002, 1);
  const skirtGeometry = mergeIndexedGeometries([{ geo: headerGeo, materialIndex: 1 }]);
  const laceGeometry = buildStripMesh(topY, topY - stripHeight, 32, 1.0, 0, repeatU);

  return { skirtGeometry, laceGeometry };
}

function buildDrapedFabricGeometries(
  params: SkirtParams,
  tileWidth: number,
  tileHeight: number,
): GeneratedSkirtMeshes {
  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);
  const panelWidth = 1.65;
  const panelHeight = 1.65;
  const topY = 1.5;
  const cols = 128;
  const rows = 80;
  const amp = Math.max(0.03, Math.min(0.11, params.pleatAmplitude * 0.42));
  const repeatU = Math.max(1, Math.min(6, Math.round(params.repeatCount * 0.18)));
  const repeatV = repeatU * (safeW / safeH);

  const buildDrapePanel = (
    yStart: number,
    yEnd: number,
    segCols: number,
    segRows: number,
    zAmpScale: number,
    zOffset: number,
    normalOffset: number,
    uRep: number,
    vRep: number,
  ): THREE.BufferGeometry => {
    const colCount = segCols + 1;
    const rowCount = segRows + 1;
    const vertCount = colCount * rowCount;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let iy = 0; iy < rowCount; iy++) {
      const t = iy / segRows;
      const y = yStart + (yEnd - yStart) * t;
      const uvV = 1 - t;
      const env = 0.14 + 0.86 * Math.pow(t, 1.25);

      for (let ix = 0; ix < colCount; ix++) {
        const uNorm = ix / segCols;
        const x = (uNorm - 0.5) * panelWidth;
        const uCentered = (uNorm - 0.5) * 2.0;
        const wave =
          Math.cos(3.0 * Math.PI * uCentered) +
          0.42 * Math.cos(5.0 * Math.PI * uCentered + 0.55) +
          0.18 * Math.cos(8.0 * Math.PI * uCentered - 0.35);
        const z = zOffset + amp * zAmpScale * env * wave;

        const idx = iy * colCount + ix;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;
        uvs[idx * 2] = uNorm * uRep;
        uvs[idx * 2 + 1] = uvV * vRep;
      }
    }

    for (let iy = 0; iy < segRows; iy++) {
      for (let ix = 0; ix < segCols; ix++) {
        const a = iy * colCount + ix;
        const b = a + 1;
        const c = a + colCount;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    copyUvToUv1(geo);
    geo.setIndex(indices);
    geo.computeVertexNormals();

    if (normalOffset !== 0) {
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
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

    return geo;
  };

  const laceGeometry = buildDrapePanel(
    topY,
    topY - panelHeight,
    cols,
    rows,
    1.0,
    0.0,
    0.0,
    repeatU,
    repeatV,
  );

  // Dark backing lining offset slightly behind lace along normals to prevent Z-fighting
  const liningGeo = buildDrapePanel(
    topY,
    topY - panelHeight,
    cols,
    rows,
    1.0,
    0.0,
    -0.016,
    1.0,
    1.0,
  );
  const barGeo = buildDrapePanel(
    topY + 0.025,
    topY - 0.005,
    cols,
    4,
    0.2,
    0.003,
    0.0,
    1.0,
    1.0,
  );

  const skirtGeometry = mergeIndexedGeometries([
    { geo: liningGeo, materialIndex: 0 },
    { geo: barGeo, materialIndex: 1 },
  ]);

  return { skirtGeometry, laceGeometry };
}

export interface GeneratedSkirtMeshes {
  skirtGeometry: THREE.BufferGeometry;
  laceGeometry: THREE.BufferGeometry;
}

/**
 * Generates procedural 3D skirt / petticoat / strip / drape BufferGeometries:
 * - 'ruffle-petticoat': 3-4 tier crinoline hoop cage + high-frequency gathered sheer lace ruffles
 * - 'single-strip': Macro-inspection wide gathered lace strip with top binding tape
 * - 'hem-trim': A-line garment skirt with overhanging hem lace trim
 * - 'full-skirt': Full-coverage skirt lace overlay
 * - 'draped-fabric': Vertical hanging fabric panel with gravity folds and dark backing lining
 */
export function generateProceduralSkirtGeometries(
  params: SkirtParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedSkirtMeshes {
  const displayMode = params.displayMode ?? 'hem-trim';

  if (displayMode === 'ruffle-petticoat') {
    return buildTieredPetticoatGeometries(params, tileWidth, tileHeight);
  }
  if (displayMode === 'single-strip') {
    return buildSingleGatheredRuffleStripGeometries(params, tileWidth, tileHeight);
  }
  if (displayMode === 'draped-fabric') {
    return buildDrapedFabricGeometries(params, tileWidth, tileHeight);
  }

  const dims = getDefaultSkirtDimensions(params);
  const skirtGeometry = buildIndexedGridGeometry(dims, 0, 1, 0, true, true, 1);

  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);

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
