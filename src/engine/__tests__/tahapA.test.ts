import { areaPathsD } from 'clipper2-ts';
import { describe, expect, it } from 'vitest';
import { migrateDocumentState } from '../document/persistence';
import {
  createDefaultDocument,
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type PathNode,
} from '../document/schema';
import { subPathsToClipperPaths } from '../geometry/booleanSolver';
import { createOffsetPathNode } from '../geometry/offsetPath';
import { createDefaultScallopNode } from '../geometry/procedural';
import { SpatialIndex } from '../geometry/spatialIndex';
import {
  evaluateWidthAtT,
  expandVariableWidthSubPath,
  getPresetWidthProfile,
  upsertWidthProfilePoint,
} from '../geometry/widthProfile';
import {
  applySymmetryTangentLock,
  buildEllipseAnchors,
  buildLineAnchors,
  buildPetalAnchors,
  buildRectAnchors,
  constrainMove45,
  projectDirectionalLock,
} from '../interaction/constraints';
import { computeSmartSnap } from '../interaction/smartGuides';
import {
  applyShapeBuilderAction,
  decomposePlanarFaces,
} from '../tools/shapeBuilderTool';

function makeRectNode(
  x: number,
  y: number,
  w: number,
  h: number,
  name = 'Rect',
): PathNode {
  return {
    id: createNodeId('path'),
    type: 'path',
    name,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({ fillEnabled: true, strokeEnabled: true, strokeWidth: 4 }),
    closed: true,
    cornerRadius: 0,
    anchors: buildRectAnchors(x, y, w, h, 0),
  };
}

describe('Tahap A — 2D Precision Drafting & Passive Assistance Engine', () => {
  it('enforces universal directional & angle lock (45° and 15°) with projection formula', () => {
    const origin = { x: 100, y: 200 };

    const horiz = projectDirectionalLock(origin, { x: 260, y: 215 }, 45);
    expect(horiz.angleDeg).toBe(0);
    expect(horiz.point.y).toBe(origin.y);
    expect(horiz.point.x).toBeCloseTo(260, 6);

    const vert = projectDirectionalLock(origin, { x: 108, y: 340 }, 45);
    expect(vert.angleDeg).toBe(90);
    expect(vert.point.x).toBe(origin.x);
    expect(vert.point.y).toBeCloseTo(340, 6);

    const diag = projectDirectionalLock(origin, { x: 195, y: 305 }, 45);
    expect(diag.angleDeg).toBe(45);
    expect(
      Math.abs(Math.abs(diag.point.x - origin.x) - Math.abs(diag.point.y - origin.y)),
    ).toBeLessThan(1e-6);

    const rot30 = projectDirectionalLock(origin, { x: 200, y: 256 }, 15);
    expect(rot30.angleDeg).toBe(30);

    const moved = constrainMove45({ x: 120, y: 12 });
    expect(moved.y).toBe(0);
    expect(moved.x).toBe(120);
  });

  it('applies Symmetry Tangent Lock (<1px from mirror axis & +-10 deg -> G1 perpendicular)', () => {
    // Vertical center mirror axis at x = 512 in frieze-p1m1
    const locked = applySymmetryTangentLock(
      { x: 512.4, y: 180 },
      { x: 45, y: 5 },
      'frieze-p1m1',
      1024,
      512,
    );
    expect(locked.locked).toBe(true);
    expect(locked.handle.y).toBe(0);
    expect(locked.handle.x).toBe(45);

    // Steep handle > 10 deg must NOT lock
    const free = applySymmetryTangentLock(
      { x: 512.2, y: 180 },
      { x: 30, y: 25 },
      'frieze-p1m1',
      1024,
      512,
    );
    expect(free.locked).toBe(false);
    expect(free.handle.y).toBe(25);
  });

  it('builds valid Petal and Rounded-Rect primitives', () => {
    const petal = buildPetalAnchors(100, 50, 80, 140);
    expect(petal.length).toBe(4);
    expect(petal[2].mode).toBe('corner'); // sharp cusp bottom
    expect(petal[0].pos.x).toBe(140);

    const rounded = buildRectAnchors(10, 20, 100, 80, 16);
    expect(rounded.length).toBe(8);
    expect(rounded[0].pos).toEqual({ x: 26, y: 20 });
  });

  it('computes Smart Guides with priority hierarchy and Ctrl snap bypass', () => {
    const doc = createDefaultDocument('Snap Test');
    const rect = makeRectNode(200, 150, 120, 80);
    doc.rootIds = [rect.id];
    doc.nodes = { [rect.id]: rect };
    doc.guides = [{ id: 'g1', axis: 'x', position: 380 }];

    const spatial = new SpatialIndex();
    const snapConfig = {
      enabled: true,
      snapToAxes: true,
      snapToTileBounds: true,
      snapToAnchors: true,
      snapToGrid: false,
      gridSize: 32,
    };

    // Snap to User Guide at x=380
    const userGuideSnap = computeSmartSnap(
      { x: 383, y: 220 },
      { doc, spatialIndex: spatial, snapConfig, zoom: 1, bypassSnap: false },
    );
    expect(userGuideSnap.snappedPos.x).toBe(380);
    expect(userGuideSnap.guides.some((g) => g.kind === 'user-guide')).toBe(true);

    // Ctrl bypass disables all snapping
    const bypassed = computeSmartSnap(
      { x: 383, y: 220 },
      { doc, spatialIndex: spatial, snapConfig, zoom: 1, bypassSnap: true },
    );
    expect(bypassed.snappedPos).toEqual({ x: 383, y: 220 });
    expect(bypassed.guides).toHaveLength(0);

    // Tangent/perpendicular inference relative to horizontal prevSegment
    const perpSnap = computeSmartSnap(
      { x: 152, y: 240 },
      {
        doc,
        spatialIndex: spatial,
        snapConfig,
        zoom: 1,
        prevSegment: { from: { x: 50, y: 120 }, to: { x: 150, y: 120 } },
      },
    );
    expect(perpSnap.snappedPos.x).toBeCloseTo(150, 4);
    expect(perpSnap.guides.some((g) => g.kind === 'perpendicular')).toBe(true);
  });

  it('offsets PathNode and ScallopNode via Clipper2 InflatePaths (+d and -d)', () => {
    const rect = makeRectNode(100, 100, 120, 80);
    const out = createOffsetPathNode(rect, { [rect.id]: rect }, 1024, 512, 12, 'round');
    expect(out).not.toBeNull();
    const outArea = Math.abs(
      areaPathsD(subPathsToClipperPaths([{ closed: out!.closed, anchors: out!.anchors }])),
    );
    const origArea = 120 * 80;
    expect(outArea).toBeGreaterThan(origArea + 2000);

    const inset = createOffsetPathNode(rect, { [rect.id]: rect }, 1024, 512, -10, 'miter');
    expect(inset).not.toBeNull();
    const insetArea = Math.abs(
      areaPathsD(subPathsToClipperPaths([{ closed: inset!.closed, anchors: inset!.anchors }])),
    );
    expect(insetArea).toBeLessThan(origArea - 2000);

    const scallop = createDefaultScallopNode(1024, 512);
    const scallopOffset = createOffsetPathNode(
      scallop,
      { [scallop.id]: scallop },
      1024,
      512,
      8,
      'round',
    );
    expect(scallopOffset).not.toBeNull();
    expect(scallopOffset!.anchors.length).toBeGreaterThanOrEqual(4);
  });

  it('evaluates Hermite width profiles and expands variable-width outlines', () => {
    const leaf = getPresetWidthProfile('leaf', 10);
    expect(evaluateWidthAtT(leaf, 0, 10)).toBeLessThan(2);
    expect(evaluateWidthAtT(leaf, 0.5, 10)).toBeGreaterThan(13);

    const edited = upsertWidthProfilePoint(leaf, 0.5, 22);
    expect(evaluateWidthAtT(edited, 0.5, 10)).toBeCloseTo(22, 3);

    const lineSp = { closed: false, anchors: buildLineAnchors({ x: 80, y: 120 }, { x: 320, y: 120 }) };
    const expanded = expandVariableWidthSubPath(lineSp, leaf, 10);
    expect(expanded).not.toBeNull();
    expect(expanded!.closed).toBe(true);
    expect(expanded!.anchors.length).toBeGreaterThanOrEqual(4);
    for (const a of expanded!.anchors) {
      expect(Number.isFinite(a.pos.x)).toBe(true);
      expect(Number.isFinite(a.pos.y)).toBe(true);
    }
  });

  it('decomposes overlapping planar faces in Shape Builder and supports union & punch', () => {
    const rA = makeRectNode(100, 100, 120, 120, 'A');
    const cB: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: 'B',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({ fillEnabled: true, strokeEnabled: true, strokeWidth: 4 }),
      closed: true,
      anchors: buildEllipseAnchors(220, 160, 60, 60),
    };

    const nodes = { [rA.id]: rA, [cB.id]: cB };
    const faces = decomposePlanarFaces([rA, cB], nodes, 1024, 512);
    // Two overlapping shapes -> 3 disjoint planar regions (A\B, A∩B, B\A)
    expect(faces.length).toBe(3);

    const merged = applyShapeBuilderAction(
      faces,
      new Set(faces.map((f) => f.id)),
      'union',
      rA.style,
    );
    expect(merged.mergedNode).not.toBeNull();
    expect(merged.survivingFaces).toHaveLength(0);

    const punched = applyShapeBuilderAction(
      faces,
      new Set([faces[1].id]),
      'subtract',
      rA.style,
    );
    expect(punched.mergedNode).toBeNull();
    expect(punched.survivingFaces).toHaveLength(2);
  });

  it('migrates legacy v1 documents lacking guides while rejecting invalid versions', () => {
    const doc = createDefaultDocument('Migration Check');
    const legacy = { ...doc } as Record<string, unknown>;
    delete legacy.guides;
    const migrated = migrateDocumentState(legacy);
    expect(migrated).not.toBeNull();
    expect(migrated!.guides).toEqual([]);
    expect(migrateDocumentState({ schemaVersion: 99 })).toBeNull();
  });
});
