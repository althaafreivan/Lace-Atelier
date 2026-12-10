import type { SymmetryMode, Vec2 } from '../document/schema';
import { getWrapAxes } from './symmetry';

export function wrapModulo(value: number, period: number): number {
  if (period <= 0) return value;
  const r = value % period;
  return r < 0 ? r + period : r;
}

/**
 * Computes visual offset (+W/2, and +H/2 for 2D Wallpaper symmetry) when
 * Seam Check: Offset 50% is enabled (SPEC_V2_OVERHAUL.md §B.3.3).
 */
export function getSeamShift(
  seamOffset50: boolean,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): Vec2 {
  if (!seamOffset50) return { x: 0, y: 0 };
  const { wrapX, wrapY } = getWrapAxes(mode);
  if (!wrapX && !wrapY) {
    // Even in 'none', allow inspecting horizontal seam at center
    return { x: tileWidth * 0.5, y: 0 };
  }
  return {
    x: wrapX ? tileWidth * 0.5 : 0,
    y: wrapY ? tileHeight * 0.5 : 0,
  };
}

/**
 * Inverse transform from View World coordinates (affected by seamOffset50)
 * back to canonical Logical World coordinates. Continuous across seams so
 * strokes never jump mid-drag.
 */
export function viewWorldToLogicalWorld(
  viewWorld: Vec2,
  seamOffset50: boolean,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): Vec2 {
  const shift = getSeamShift(seamOffset50, mode, tileWidth, tileHeight);
  return {
    x: viewWorld.x - shift.x,
    y: viewWorld.y - shift.y,
  };
}

export function logicalWorldToViewWorld(
  logicalWorld: Vec2,
  seamOffset50: boolean,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): Vec2 {
  const shift = getSeamShift(seamOffset50, mode, tileWidth, tileHeight);
  return {
    x: logicalWorld.x + shift.x,
    y: logicalWorld.y + shift.y,
  };
}

export interface ToroidalMappedPoint {
  tilePos: Vec2;
  cellKx: number;
  cellKy: number;
}

/**
 * Maps any continuous Logical World point (even inside distant ghost cells)
 * into canonical Master Tile [0, W) x [0, H) along with integer cell indices (kx, ky).
 * Accounts for `wall-halfdrop` odd-row +0.5*W offset.
 */
export function toroidalCoordinateMap(
  logicalWorld: Vec2,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): ToroidalMappedPoint {
  const { wrapX, wrapY } = getWrapAxes(mode);
  const cellKy = wrapY ? Math.floor(logicalWorld.y / tileHeight) : 0;
  const tileY = wrapY ? wrapModulo(logicalWorld.y, tileHeight) : logicalWorld.y;

  const isOddRow = Math.abs(cellKy % 2) === 1;
  const halfDropShift = mode === 'wall-halfdrop' && isOddRow ? tileWidth * 0.5 : 0;

  const adjX = logicalWorld.x - halfDropShift;
  const cellKx = wrapX ? Math.floor(adjX / tileWidth) : 0;
  const tileX = wrapX ? wrapModulo(adjX, tileWidth) : adjX;

  return {
    tilePos: { x: tileX, y: tileY },
    cellKx,
    cellKy,
  };
}
