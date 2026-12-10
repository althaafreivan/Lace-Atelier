import { describe, expect, it } from 'vitest';
import { migrateDocumentState } from '../document/persistence';
import { createDefaultDocument, createDefaultViewportState } from '../document/schema';
import { getWrapOffsets } from '../geometry/symmetry';
import {
  getSeamShift,
  logicalWorldToViewWorld,
  toroidalCoordinateMap,
  viewWorldToLogicalWorld,
} from '../geometry/toroidal';

describe('Tahap B — Toroidal Coordinate Engine & UI Workspace State', () => {
  it('defaults WorkspaceMode cleanly to 2d-design with hem guide enabled', () => {
    const vp = createDefaultViewportState();
    expect(vp.workspaceMode).toBe('2d-design');
    expect(vp.seamOffset50).toBe(false);
    expect(vp.showHemLine).toBe(true);
    expect(vp.layerDrawerOpen).toBe(true);
    expect(vp.inspectorOpen).toBe(true);
  });

  it('maps any ghost-cell world point to canonical Master Tile via toroidalCoordinateMap', () => {
    // Frieze p1m1 (horizontal repeat W = 1024)
    const rightGhost = toroidalCoordinateMap({ x: 1224, y: 210 }, 'frieze-p1m1', 1024, 512);
    expect(rightGhost.cellKx).toBe(1);
    expect(rightGhost.cellKy).toBe(0);
    expect(rightGhost.tilePos).toEqual({ x: 200, y: 210 });

    const leftGhost = toroidalCoordinateMap({ x: -124, y: 210 }, 'frieze-p1m1', 1024, 512);
    expect(leftGhost.cellKx).toBe(-1);
    expect(leftGhost.tilePos).toEqual({ x: 900, y: 210 });

    // Wallpaper half-drop (row 1 shifts +0.5*W = +512)
    const halfDropOdd = toroidalCoordinateMap({ x: 612, y: 600 }, 'wall-halfdrop', 1024, 512);
    expect(halfDropOdd.cellKy).toBe(1);
    expect(halfDropOdd.cellKx).toBe(0);
    expect(halfDropOdd.tilePos).toEqual({ x: 100, y: 88 });
  });

  it('round-trips seamOffset50 viewWorld <-> logicalWorld cleanly', () => {
    const W = 1024;
    const H = 512;
    const shiftFrieze = getSeamShift(true, 'frieze-p1m1', W, H);
    expect(shiftFrieze).toEqual({ x: 512, y: 0 });

    const shiftWall = getSeamShift(true, 'wall-p2mm', 1024, 1024);
    expect(shiftWall).toEqual({ x: 512, y: 512 });

    const original = { x: -45.5, y: 318.25 };
    const viewPt = logicalWorldToViewWorld(original, true, 'wall-p2mm', W, H);
    const recovered = viewWorldToLogicalWorld(viewPt, true, 'wall-p2mm', W, H);
    expect(recovered.x).toBeCloseTo(original.x, 8);
    expect(recovered.y).toBeCloseTo(original.y, 8);
  });

  it('wraps geometries drawn in distant ghost tiles into Master Tile via generalized getWrapOffsets', () => {
    const W = 1024;
    const H = 512;
    // Box completely inside cell kx = +2 ([2048..3072]) crossing its left boundary at 2048
    const box = { minX: 2000, minY: 120, maxX: 2140, maxY: 220 };
    const offsets = getWrapOffsets(box, 'frieze-p1m1', W, H);
    expect(offsets.length).toBeGreaterThanOrEqual(2);
    // -2048 maps box -> [-48..92] (enters left edge of Master Tile)
    // -1024 maps box -> [976..1116] (enters right edge of Master Tile)
    expect(offsets).toContainEqual({ x: -2048, y: 0 });
    expect(offsets).toContainEqual({ x: -1024, y: 0 });
  });

  it('migrates legacy documents safely without corrupting v1 round-trip', () => {
    const doc = createDefaultDocument('V2 Migration');
    const migratedExact = migrateDocumentState(doc);
    expect(migratedExact).toEqual(doc);

    const oldRaw = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    delete oldRaw.guides;
    const upgraded = migrateDocumentState(oldRaw);
    expect(upgraded).not.toBeNull();
    expect(upgraded!.guides).toEqual([]);
  });
});
