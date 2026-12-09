import { describe, expect, it } from 'vitest';
import { createDefaultSymmetryConfig, type SymmetryMode } from '../document/schema';
import {
  getPreviewTileOffsets,
  getSymmetryAxes,
  getSymmetryMatrices,
  getWrapAxes,
  getWrapOffsets,
} from '../geometry/symmetry';
import { applyMatrixToPoint } from '../geometry/transform';

describe('symmetry', () => {
  const W = 1024;
  const H = 512;

  it('produces exact symmetry matrices for all 7 symmetry modes + none', () => {
    const p = { x: 200, y: 100 };

    // none & p1 modes have only identity
    for (const mode of ['none', 'frieze-p1', 'wall-p1', 'wall-halfdrop'] as SymmetryMode[]) {
      const mats = getSymmetryMatrices(mode, W, H);
      expect(mats).toHaveLength(1);
      expect(applyMatrixToPoint(mats[0], p)).toEqual(p);
    }

    // frieze-p1m1: mirror across x = W/2
    const p1m1 = getSymmetryMatrices('frieze-p1m1', W, H);
    expect(p1m1).toHaveLength(2);
    expect(applyMatrixToPoint(p1m1[1], p)).toEqual({ x: W - 200, y: 100 });

    // frieze-p11g: glide reflection (x + W/2, H - y)
    const p11g = getSymmetryMatrices('frieze-p11g', W, H);
    expect(p11g).toHaveLength(2);
    expect(applyMatrixToPoint(p11g[1], p)).toEqual({ x: 200 + W * 0.5, y: H - 100 });

    // wall-p2mm: 4 quadrants around (W/2, H/2)
    const p2mm = getSymmetryMatrices('wall-p2mm', W, H);
    expect(p2mm).toHaveLength(4);
    const p2mmPts = p2mm.map((m) => applyMatrixToPoint(m, p));
    expect(p2mmPts).toEqual([
      { x: 200, y: 100 },
      { x: W - 200, y: 100 },
      { x: 200, y: H - 100 },
      { x: W - 200, y: H - 100 },
    ]);

    // wall-p4m: 8-way dihedral D4 group on square tile
    const S = 1024;
    const p4m = getSymmetryMatrices('wall-p4m', S, S);
    expect(p4m).toHaveLength(8);
    const pt = { x: 200, y: 100 }; // relative to center (512, 512): (-312, -412)
    const unique = new Set(
      p4m.map((m) => {
        const res = applyMatrixToPoint(m, pt);
        return `${Math.round(res.x)},${Math.round(res.y)}`;
      }),
    );
    expect(unique.size).toBe(8);
  });

  it('wraps shapes seamlessly across tile boundaries (9-cell wrap-around)', () => {
    // Shape crossing right edge of Master Tile [980..1080] in Frieze
    const crossRight = { minX: 980, minY: 200, maxX: 1080, maxY: 300 };
    const friezeWraps = getWrapOffsets(crossRight, 'frieze-p1m1', W, H);
    expect(friezeWraps).toEqual([
      { x: -W, y: 0 },
      { x: 0, y: 0 },
    ]);

    // Frieze does NOT wrap vertically
    const crossTopAndRight = { minX: 980, minY: -30, maxX: 1080, maxY: 50 };
    expect(getWrapOffsets(crossTopAndRight, 'frieze-p1m1', W, H)).toEqual([
      { x: -W, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(getWrapAxes('frieze-p1m1')).toEqual({ wrapX: true, wrapY: false });

    // Wallpaper p2mm wraps both X and Y (corner overlap produces 4 cells)
    const wallCorner = { minX: -20, minY: -20, maxX: 30, maxY: 30 };
    const wallWraps = getWrapOffsets(wallCorner, 'wall-p2mm', W, H);
    expect(wallWraps).toEqual([
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: 0, y: H },
      { x: W, y: H },
    ]);
    expect(getWrapAxes('wall-p2mm')).toEqual({ wrapX: true, wrapY: true });

    // Mode 'none' does not wrap
    expect(getWrapOffsets(crossRight, 'none', W, H)).toEqual([{ x: 0, y: 0 }]);
    expect(getWrapAxes('none')).toEqual({ wrapX: false, wrapY: false });
  });

  it('handles half-drop vertical wrapping with +-0.5W horizontal shifts', () => {
    // Shape crossing bottom edge near x = 200..300 wraps to top row shifted +0.5*W -> [712..812]
    const bottomEdge = { minX: 200, minY: H - 20, maxX: 300, maxY: H + 30 };
    const wraps = getWrapOffsets(bottomEdge, 'wall-halfdrop', W, H);
    expect(wraps).toContainEqual({ x: 0, y: 0 });
    expect(wraps).toContainEqual({ x: 0.5 * W, y: -H });
  });

  it('handles glide reflection modulo W wrap-around in frieze-p11g', () => {
    const mats = getSymmetryMatrices('frieze-p11g', W, H);
    // Point near x = 700 glides to x = 700 + 512 = 1212, which wraps via -W back to 188
    const glided = applyMatrixToPoint(mats[1], { x: 700, y: 120 });
    expect(glided.x).toBe(1212);
    const wraps = getWrapOffsets(
      { minX: glided.x - 10, minY: glided.y - 10, maxX: glided.x + 10, maxY: glided.y + 10 },
      'frieze-p11g',
      W,
      H,
    );
    expect(wraps).toEqual([{ x: -W, y: 0 }]);
  });

  it('builds 5x1 frieze and 3x3 wallpaper preview tile grids and symmetry axes', () => {
    const friezeCfg = createDefaultSymmetryConfig('frieze-p1m1');
    const friezeTiles = getPreviewTileOffsets(friezeCfg, W, H);
    expect(friezeTiles).toHaveLength(5);
    expect(friezeTiles.filter((t) => t.isMaster)).toHaveLength(1);

    const halfDropCfg = createDefaultSymmetryConfig('wall-halfdrop');
    const wallTiles = getPreviewTileOffsets(halfDropCfg, W, H);
    expect(wallTiles).toHaveLength(9);
    const oddRowTile = wallTiles.find((t) => t.kx === 0 && t.ky === 1);
    expect(oddRowTile?.x).toBe(W * 0.5);

    expect(getSymmetryAxes('wall-p4m', 512, 512)).toHaveLength(4);
    expect(getSymmetryAxes('frieze-p11g', W, H)).toHaveLength(1);
  });
});
