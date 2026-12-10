import type { SymmetryConfig, SymmetryMode, Vec2 } from '../document/schema';
import {
  bboxesIntersect,
  identityMatrix,
  multiplyMatrix,
  scaleMatrix,
  translateBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from './transform';

export interface SymmetryAxisGuide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'mirror' | 'glide' | 'diagonal';
}

export function isFriezeMode(mode: SymmetryMode): boolean {
  return mode === 'frieze-p1' || mode === 'frieze-p1m1' || mode === 'frieze-p11g';
}

export function getWrapAxes(mode: SymmetryMode): { wrapX: boolean; wrapY: boolean } {
  switch (mode) {
    case 'none':
      return { wrapX: false, wrapY: false };
    case 'frieze-p1':
    case 'frieze-p1m1':
    case 'frieze-p11g':
      return { wrapX: true, wrapY: false };
    case 'wall-p1':
    case 'wall-p2mm':
    case 'wall-p4m':
    case 'wall-halfdrop':
      return { wrapX: true, wrapY: true };
  }
}

/**
 * Returns local 3x3 affine transformation matrices inside Master Tile [0, W] x [0, H]
 * per SPEC.md Section 3.2.
 */
export function getSymmetryMatrices(
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): Mat2D[] {
  const I = identityMatrix();
  const mirrorX = multiplyMatrix(translateMatrix(tileWidth, 0), scaleMatrix(-1, 1));
  const mirrorY = multiplyMatrix(translateMatrix(0, tileHeight), scaleMatrix(1, -1));

  switch (mode) {
    case 'none':
    case 'frieze-p1':
    case 'wall-p1':
    case 'wall-halfdrop':
      return [I];

    case 'frieze-p1m1':
      return [I, mirrorX];

    case 'frieze-p11g': {
      // T(W/2, H) * S(1, -1)
      const glide = multiplyMatrix(
        translateMatrix(tileWidth * 0.5, tileHeight),
        scaleMatrix(1, -1),
      );
      return [I, glide];
    }

    case 'wall-p2mm':
      return [I, mirrorX, mirrorY, multiplyMatrix(mirrorX, mirrorY)];

    case 'wall-p4m': {
      // 8-element dihedral group D4 centered at (W/2, H/2)
      const cx = tileWidth * 0.5;
      const cy = tileHeight * 0.5;
      const toCenter = translateMatrix(-cx, -cy);
      const fromCenter = translateMatrix(cx, cy);

      const d4Linear: Mat2D[] = [
        [1, 0, 0, 1, 0, 0], // R0
        [0, 1, -1, 0, 0, 0], // R90
        [-1, 0, 0, -1, 0, 0], // R180
        [0, -1, 1, 0, 0, 0], // R270
        [0, 1, 1, 0, 0, 0], // swap x <-> y
        [-1, 0, 0, 1, 0, 0], // mirror vertical axis
        [0, -1, -1, 0, 0, 0], // swap + negate
        [1, 0, 0, -1, 0, 0], // mirror horizontal axis
      ];

      return d4Linear.map((lin) =>
        multiplyMatrix(fromCenter, multiplyMatrix(lin, toCenter)),
      );
    }
  }
}

/**
 * Computes non-destructive wrap-around translation offsets (dx, dy) so that
 * any geometry transformed by symmetry matrix M_k crossing Master Tile edges
 * re-enters seamlessly from the opposite edge (Section 3.2).
 */
export function getWrapOffsets(
  transformedBBox: BBox,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): Vec2[] {
  const tileBox: BBox = { minX: 0, minY: 0, maxX: tileWidth, maxY: tileHeight };
  const { wrapX, wrapY } = getWrapAxes(mode);

  if (!wrapX && !wrapY) {
    return bboxesIntersect(transformedBBox, tileBox) ? [{ x: 0, y: 0 }] : [];
  }

  const candidateOffsets: Vec2[] = [];
  const centerX = (transformedBBox.minX + transformedBBox.maxX) * 0.5;
  const centerY = (transformedBBox.minY + transformedBBox.maxY) * 0.5;
  const baseShiftKx = wrapX ? -Math.floor(centerX / tileWidth) : 0;
  const baseShiftKy = wrapY ? -Math.floor(centerY / tileHeight) : 0;

  if (mode === 'wall-halfdrop') {
    const dyIndices = [-1, 0, 1].map((d) => baseShiftKy + d);
    for (const kyShift of dyIndices) {
      const dy = kyShift * tileHeight;
      const isOddShift = Math.abs(kyShift % 2) === 1;
      const halfDrop = isOddShift ? 0.5 * tileWidth : 0;
      const dxBase = [-1, 0, 1].map((d) => (baseShiftKx + d) * tileWidth - halfDrop);
      const dxExtra = isOddShift ? [(baseShiftKx + 2) * tileWidth - halfDrop] : [];
      for (const dx of [...dxBase, ...dxExtra]) {
        candidateOffsets.push({ x: dx, y: dy });
      }
    }
  } else {
    const dxList = wrapX
      ? [-1, 0, 1].map((d) => (baseShiftKx + d) * tileWidth)
      : [0];
    const dyList = wrapY
      ? [-1, 0, 1].map((d) => (baseShiftKy + d) * tileHeight)
      : [0];
    for (const dy of dyList) {
      for (const dx of dxList) {
        candidateOffsets.push({ x: dx, y: dy });
      }
    }
  }

  const result: Vec2[] = [];
  for (const offset of candidateOffsets) {
    const shifted = translateBBox(transformedBBox, offset.x, offset.y);
    if (bboxesIntersect(shifted, tileBox)) {
      result.push(offset);
    }
  }
  return result;
}

export interface PreviewTileOffset {
  kx: number;
  ky: number;
  x: number;
  y: number;
  isMaster: boolean;
}

/**
 * Generates tiling preview grid offsets around Master Tile (0, 0).
 * For Frieze (previewTilesY === 1), ky = 0; odd ky in wall-halfdrop adds +0.5*W.
 */
export function getPreviewTileOffsets(
  symmetry: SymmetryConfig,
  tileWidth: number,
  tileHeight: number,
): PreviewTileOffset[] {
  const countX = Math.max(1, Math.floor(symmetry.previewTilesX));
  const countY = isFriezeMode(symmetry.mode) || symmetry.mode === 'none'
    ? 1
    : Math.max(1, Math.floor(symmetry.previewTilesY));

  const minKx = -Math.floor((countX - 1) / 2);
  const maxKx = minKx + countX - 1;
  const minKy = -Math.floor((countY - 1) / 2);
  const maxKy = minKy + countY - 1;

  const offsets: PreviewTileOffset[] = [];
  for (let ky = minKy; ky <= maxKy; ky++) {
    const isOddRow = Math.abs(ky % 2) === 1;
    const halfDropShift = symmetry.mode === 'wall-halfdrop' && isOddRow ? tileWidth * 0.5 : 0;
    for (let kx = minKx; kx <= maxKx; kx++) {
      offsets.push({
        kx,
        ky,
        x: kx * tileWidth + halfDropShift,
        y: ky * tileHeight,
        isMaster: kx === 0 && ky === 0,
      });
    }
  }
  return offsets;
}

/**
 * Returns visual guide lines inside Master Tile [0, W] x [0, H] for symmetry axes.
 */
export function getSymmetryAxes(
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): SymmetryAxisGuide[] {
  switch (mode) {
    case 'none':
    case 'frieze-p1':
    case 'wall-p1':
    case 'wall-halfdrop':
      return [];
    case 'frieze-p1m1':
      return [
        {
          x1: tileWidth * 0.5,
          y1: 0,
          x2: tileWidth * 0.5,
          y2: tileHeight,
          kind: 'mirror',
        },
      ];
    case 'frieze-p11g':
      return [
        {
          x1: 0,
          y1: tileHeight * 0.5,
          x2: tileWidth,
          y2: tileHeight * 0.5,
          kind: 'glide',
        },
      ];
    case 'wall-p2mm':
      return [
        { x1: tileWidth * 0.5, y1: 0, x2: tileWidth * 0.5, y2: tileHeight, kind: 'mirror' },
        { x1: 0, y1: tileHeight * 0.5, x2: tileWidth, y2: tileHeight * 0.5, kind: 'mirror' },
      ];
    case 'wall-p4m':
      return [
        { x1: tileWidth * 0.5, y1: 0, x2: tileWidth * 0.5, y2: tileHeight, kind: 'mirror' },
        { x1: 0, y1: tileHeight * 0.5, x2: tileWidth, y2: tileHeight * 0.5, kind: 'mirror' },
        { x1: 0, y1: 0, x2: tileWidth, y2: tileHeight, kind: 'diagonal' },
        { x1: tileWidth, y1: 0, x2: 0, y2: tileHeight, kind: 'diagonal' },
      ];
  }
}
