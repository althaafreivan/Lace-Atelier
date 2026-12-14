import type { PatternDomain, SymmetryMode, Vec2 } from '../document/schema';
import { getWrapAxes } from './symmetry';

export function wrapModulo(value: number, period: number): number {
  if (period <= 0) return value;
  const r = value % period;
  return r < 0 ? r + period : r;
}

/**
 * Computes visual offset (+W/2, and +H/2 for 2D Wallpaper symmetry or `pattern-2d` domain)
 * when Seam Check: Offset 50% is enabled (`SPEC_V5` §2.2).
 */
export function getSeamShift(
  seamOffset50: boolean,
  mode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
  patternDomain?: PatternDomain,
): Vec2 {
  if (!seamOffset50) return { x: 0, y: 0 };
  const { wrapX, wrapY } = getWrapAxes(mode);
  const shiftBothAxes = wrapY || patternDomain === 'pattern-2d';
  if (!wrapX && !shiftBothAxes) {
    return { x: tileWidth * 0.5, y: 0 };
  }
  return {
    x: wrapX || patternDomain === 'pattern-2d' ? tileWidth * 0.5 : 0,
    y: shiftBothAxes ? tileHeight * 0.5 : 0,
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
  patternDomain?: PatternDomain,
): Vec2 {
  const shift = getSeamShift(seamOffset50, mode, tileWidth, tileHeight, patternDomain);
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
  patternDomain?: PatternDomain,
): Vec2 {
  const shift = getSeamShift(seamOffset50, mode, tileWidth, tileHeight, patternDomain);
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
