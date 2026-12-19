import { describe, expect, it } from 'vitest';
import { createDefaultStyle, createIdentityTransform, type PathNode } from '../document/schema';
import {
  computeCatmullRomAnchors,
  directSegmentDrag,
  evalCubic,
  healDeletedAnchor,
  insertAnchorOnSubPath,
  nearestPointOnCubic,
  splitCubicAt,
} from '../geometry/bezierMath';
import { SpatialIndex } from '../geometry/spatialIndex';

describe('bezierMath', () => {
  it('satisfies exact B_new(t*) = B_orig(t*) + delta for Direct Segment Dragging', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 40, y: 120 };
    const p2 = { x: 140, y: 120 };
    const p3 = { x: 180, y: 0 };

    for (const tStar of [0.15, 0.35, 0.5, 0.72, 0.88]) {
      const origPt = evalCubic(p0, p1, p2, p3, tStar);
      const delta = { x: 25, y: -42 };
      const { p1New, p2New } = directSegmentDrag(p1, p2, tStar, delta);
      const newPt = evalCubic(p0, p1New, p2New, p3, tStar);
      expect(newPt.x).toBeCloseTo(origPt.x + delta.x, 6);
      expect(newPt.y).toBeCloseTo(origPt.y + delta.y, 6);
    }
  });

  it('subdivides cubic via De Casteljau without changing curve geometry', () => {
    const p0 = { x: 10, y: 20 };
    const p1 = { x: 60, y: 140 };
    const p2 = { x: 170, y: -30 };
    const p3 = { x: 240, y: 80 };

    const tSplit = 0.4;
    const { left, right } = splitCubicAt(p0, p1, p2, p3, tSplit);
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const ptLeft = evalCubic(left[0], left[1], left[2], left[3], u);
      const ptOrigLeft = evalCubic(p0, p1, p2, p3, u * tSplit);
      expect(ptLeft.x).toBeCloseTo(ptOrigLeft.x, 6);
      expect(ptLeft.y).toBeCloseTo(ptOrigLeft.y, 6);

      const ptRight = evalCubic(right[0], right[1], right[2], right[3], u);
      const ptOrigRight = evalCubic(p0, p1, p2, p3, tSplit + u * (1 - tSplit));
      expect(ptRight.x).toBeCloseTo(ptOrigRight.x, 6);
      expect(ptRight.y).toBeCloseTo(ptOrigRight.y, 6);
    }

    const anchors = [
      { id: 'a0', pos: p0, handleIn: { x: 0, y: 0 }, handleOut: { x: 50, y: 120 }, mode: 'corner' as const },
      { id: 'a1', pos: p3, handleIn: { x: -70, y: -110 }, handleOut: { x: 0, y: 0 }, mode: 'corner' as const },
    ];
    const inserted = insertAnchorOnSubPath(anchors, false, 0, tSplit);
    expect(inserted.anchors).toHaveLength(3);
    expect(inserted.anchors[1].pos.x).toBeCloseTo(left[3].x, 6);
    expect(inserted.anchors[1].pos.y).toBeCloseTo(left[3].y, 6);
  });

  it('finds nearest point on cubic and heals deleted interior anchors cleanly', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 30, y: 100 };
    const p2 = { x: 90, y: 100 };
    const p3 = { x: 120, y: 0 };
    const targetPt = evalCubic(p0, p1, p2, p3, 0.62);
    const nearest = nearestPointOnCubic(p0, p1, p2, p3, targetPt);
    expect(nearest.t).toBeCloseTo(0.62, 2);
    expect(nearest.distSq).toBeLessThan(1e-3);

    const pts = [
      { x: 0, y: 0 },
      { x: 50, y: 60 },
      { x: 110, y: 40 },
      { x: 160, y: 0 },
    ];
    const smoothAnchors = computeCatmullRomAnchors(pts, false);
    expect(smoothAnchors).toHaveLength(4);
    expect(Math.hypot(smoothAnchors[1].handleOut.x, smoothAnchors[1].handleOut.y)).toBeGreaterThan(1);

    const healed = healDeletedAnchor(smoothAnchors, false, 1);
    expect(healed).toHaveLength(3);
    expect(healed[0].id).toBe(smoothAnchors[0].id);
    expect(healed[1].id).toBe(smoothAnchors[2].id);
  });

  it('supports RBush spatial hit testing and magnetic axis/tile snapping', () => {
    const node: PathNode = {
      id: 'p1',
      type: 'path',
      name: 'Test',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({ fillEnabled: false, strokeEnabled: true, strokeWidth: 8 }),
      closed: false,
      anchors: [
        { id: 'a0', pos: { x: 100, y: 100 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 50, y: 80 }, mode: 'corner' },
        { id: 'a1', pos: { x: 300, y: 100 }, handleIn: { x: -50, y: 80 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      ],
    };

    const doc = {
      schemaVersion: 1 as const,
      id: 'd1',
      name: 'D',
      tileWidth: 1024,
      tileHeight: 512,
      rootIds: ['p1'],
      nodes: { p1: node },
      symmetry: {
        mode: 'frieze-p1m1' as const,
        showAxes: true,
        previewTilesX: 5,
        previewTilesY: 1,
        ghostOpacity: 0.65,
      },
      pbr: {
        previewResolution: 512 as const,
        bevelRadiusPx: 12,
        weaveScale: 48,
        weaveIntensity: 0.18,
        normalStrength: 3.2,
        normalFormat: 'opengl' as const,
        aoStrength: 0.55,
        aoRadiusPx: 14,
        dilationPx: 12,
        baseColorHex: '#F4EFE6',
        roughnessBase: 0.62,
        sheenIntensity: 0.45,
        materialMode: 'sheer-lace' as const,
        brocadeBaseColor: '#23202A',
      },
    };

    const si = new SpatialIndex();
    const mid = evalCubic(
      node.anchors[0].pos,
      { x: 150, y: 180 },
      { x: 250, y: 180 },
      node.anchors[1].pos,
      0.5,
    );
    expect(si.hitTestPath(doc, mid, 10)).toBe('p1');
    expect(si.hitTestPath(doc, { x: 500, y: 450 }, 10)).toBeNull();

    // Magnetic snap near center axis x = 512
    const snap = si.findSnapTargets(
      { x: 515, y: 200 },
      doc,
      {
        enabled: true,
        snapToAxes: true,
        snapToTileBounds: true,
        snapToAnchors: true,
        snapToGrid: false,
        gridSize: 32,
      },
      8,
    );
    expect(snap.snappedPos.x).toBe(512);
    expect(snap.guides[0]).toEqual({ axis: 'x', value: 512, kind: 'axis' });
  });
});
