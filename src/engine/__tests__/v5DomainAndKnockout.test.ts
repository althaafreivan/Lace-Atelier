import { describe, expect, it } from 'vitest';
import { migrateDocumentState } from '../document/persistence';
import {
  createDefaultDocument,
  createDefaultStyle,
  createDefaultSymmetryConfig,
  createIdentityTransform,
  createSampleMotifNode,
  resolveNodeSemantics,
  resolvePatternDomain,
  type PathNode,
} from '../document/schema';
import { createDefaultTulleNode } from '../geometry/procedural';
import { SpatialIndex, getBBoxForNodes } from '../geometry/spatialIndex';
import { getPreviewTileOffsets, getSymmetryAxes, getWrapAxes } from '../geometry/symmetry';
import { getSeamShift, logicalWorldToViewWorld, viewWorldToLogicalWorld } from '../geometry/toroidal';
import { documentStore, useAppStore } from '../../store/useAppStore';

function makeRect(id: string, x: number, y: number, w = 80, h = 60): PathNode {
  return {
    id,
    type: 'path',
    name: id,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle(),
    closed: true,
    anchors: [
      { id: `${id}_0`, pos: { x, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_1`, pos: { x: x + w, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_2`, pos: { x: x + w, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_3`, pos: { x, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ],
  };
}

describe('SPEC_V5 Item 1.4: Semantic Role UI & Auto-Neatness Tools', () => {
  it('resolveNodeSemantics infers Fond/Motif/Hole defaults cleanly', () => {
    const tulle = createDefaultTulleNode(null);
    delete tulle.layerRole;
    delete tulle.knockoutBelow;
    expect(resolveNodeSemantics(tulle)).toEqual({
      layerRole: 'fond',
      knockoutBelow: false,
      knockoutGapPx: 0,
      punchThroughFond: false,
    });

    const eyelet = createSampleMotifNode('eyelet', 1024, 512);
    delete eyelet.layerRole;
    delete eyelet.punchThroughFond;
    expect(resolveNodeSemantics(eyelet)).toEqual({
      layerRole: 'hole',
      knockoutBelow: false,
      knockoutGapPx: 0,
      punchThroughFond: true,
    });
  });

  it('cycles semantic role, updates knockout gap & eyelet ring, and aligns/distributes with Undo', () => {
    const doc = createDefaultDocument('V5 Neatness');
    const a = makeRect('a', 100, 100, 80, 60);
    const b = makeRect('b', 300, 200, 80, 60);
    const c = makeRect('c', 700, 140, 80, 60);
    doc.rootIds = [a.id, b.id, c.id];
    doc.nodes = { [a.id]: a, [b.id]: b, [c.id]: c };
    documentStore.replaceDocument(doc, true);

    useAppStore.getState().setNodeLayerRole(b.id, 'hole');
    let cur = documentStore.getDocument().nodes[b.id];
    expect(cur.booleanOp).toBe('subtract');
    expect(cur.layerRole).toBe('hole');
    expect(cur.punchThroughFond).toBe(true);

    useAppStore.getState().setSelectedIds([b.id]);
    useAppStore.getState().updateSelectedSemantics({
      eyeletBorderRing: true,
      punchThroughFond: false,
    });
    cur = documentStore.getDocument().nodes[b.id];
    expect(cur.style.strokeEnabled).toBe(true);
    expect(cur.style.strokeAlign).toBe('outside');
    expect(cur.punchThroughFond).toBe(false);

    useAppStore.getState().setNodeLayerRole(a.id, 'motif');
    useAppStore.getState().setSelectedIds([a.id]);
    useAppStore.getState().updateSelectedSemantics({ knockoutGapPx: 4.5, knockoutBelow: true });
    expect(documentStore.getDocument().nodes[a.id].knockoutGapPx).toBe(4.5);

    // Align Top across 3 selected shapes -> all share minY = 100
    useAppStore.getState().setSelectedIds([a.id, b.id, c.id]);
    useAppStore.getState().alignSelectedNodes('top');
    const latestDoc = documentStore.getDocument();
    expect(getBBoxForNodes(latestDoc, [a.id]).minY).toBeCloseTo(100, 2);
    expect(getBBoxForNodes(latestDoc, [b.id]).minY).toBeCloseTo(100, 2);
    expect(getBBoxForNodes(latestDoc, [c.id]).minY).toBeCloseTo(100, 2);

    // Distribute horizontally evenly: center(a)=140, center(c)=740 -> center(b)=440
    useAppStore.getState().distributeSelectedNodes('h');
    const distDoc = documentStore.getDocument();
    const bb = getBBoxForNodes(distDoc, [b.id]);
    expect((bb.minX + bb.maxX) * 0.5).toBeCloseTo(440, 2);

    // Undo restores b back before distribute
    useAppStore.getState().undo();
    const undoneDoc = documentStore.getDocument();
    const bbUndo = getBBoxForNodes(undoneDoc, [b.id]);
    expect((bbUndo.minX + bbUndo.maxX) * 0.5).toBeCloseTo(340, 2);
  });
});

describe('SPEC_V5 Bagian 2: Dual-Domain Workspace & 2D Symmetry Guides', () => {
  it('switches patternDomain cleanly between trim-1d and pattern-2d with Undo & migration', () => {
    const doc = createDefaultDocument('Dual Domain Test');
    documentStore.replaceDocument(doc, true);
    expect(resolvePatternDomain(documentStore.getDocument())).toBe('trim-1d');
    expect(useAppStore.getState().viewport.showHemLine).toBe(true);

    useAppStore.getState().setPatternDomain('pattern-2d');
    const doc2D = documentStore.getDocument();
    expect(doc2D.patternDomain).toBe('pattern-2d');
    expect(doc2D.tileWidth).toBe(1024);
    expect(doc2D.tileHeight).toBe(1024);
    expect(doc2D.symmetry.mode).toBe('wall-p2mm');
    expect(doc2D.symmetry.previewTilesX).toBe(3);
    expect(doc2D.symmetry.previewTilesY).toBe(3);
    expect(getWrapAxes(doc2D.symmetry.mode)).toEqual({ wrapX: true, wrapY: true });
    expect(useAppStore.getState().viewport.showHemLine).toBe(false);

    // Migration preserves 2D domain and infers 2D from wall-* if field absent
    const rawWithoutField = JSON.parse(JSON.stringify(doc2D)) as Record<string, unknown>;
    delete rawWithoutField.patternDomain;
    expect(migrateDocumentState(rawWithoutField)?.patternDomain).toBe('pattern-2d');

    useAppStore.getState().setPatternDomain('trim-1d');
    const doc1D = documentStore.getDocument();
    expect(doc1D.patternDomain).toBe('trim-1d');
    expect(doc1D.tileWidth).toBe(1024);
    expect(doc1D.tileHeight).toBe(512);
    expect(doc1D.symmetry.mode).toBe('frieze-p1m1');
    expect(useAppStore.getState().viewport.showHemLine).toBe(true);

    useAppStore.getState().undo();
    expect(documentStore.getDocument().patternDomain).toBe('pattern-2d');
    expect(documentStore.getDocument().tileHeight).toBe(1024);
  });

  it('emits 4 kaleidoscope axes for wall-p4m and 2D 4-corner Offset 50% shift across both axes', () => {
    const axes = getSymmetryAxes('wall-p4m', 1024, 1024);
    expect(axes).toHaveLength(4);
    expect(axes.filter((a) => a.kind === 'mirror')).toHaveLength(2);
    expect(axes.filter((a) => a.kind === 'diagonal')).toHaveLength(2);

    const shift2D = getSeamShift(true, 'none', 1024, 1024, 'pattern-2d');
    expect(shift2D).toEqual({ x: 512, y: 512 });

    const logicalPt = { x: 120, y: 840 };
    const viewPt = logicalWorldToViewWorld(logicalPt, true, 'wall-p2mm', 1024, 1024, 'pattern-2d');
    expect(viewPt).toEqual({ x: 632, y: 1352 });
    const roundTrip = viewWorldToLogicalWorld(viewPt, true, 'wall-p2mm', 1024, 1024, 'pattern-2d');
    expect(roundTrip).toEqual(logicalPt);
  });

  it('visualizes half-drop odd-row +0.5W brick offsets and hit-tests distant odd/even ghost cells', () => {
    const doc = createDefaultDocument('HalfDrop Hit Test');
    doc.patternDomain = 'pattern-2d';
    doc.tileWidth = 1024;
    doc.tileHeight = 1024;
    doc.symmetry = createDefaultSymmetryConfig('wall-halfdrop');

    const motif = makeRect('hd_rect', 100, 200, 120, 120);
    doc.rootIds = [motif.id];
    doc.nodes = { [motif.id]: motif };

    const offsets = getPreviewTileOffsets(doc.symmetry, 1024, 1024);
    const oddRowCellZero = offsets.find((o) => o.ky === 1 && o.kx === 0);
    expect(oddRowCellZero).toBeDefined();
    expect(oddRowCellZero!.x).toBe(512);
    expect(oddRowCellZero!.y).toBe(1024);

    const idx = new SpatialIndex();
    idx.rebuild(doc);

    // Master Tile center at (160, 260) -> hits motif
    expect(idx.hitTestPath(doc, { x: 160, y: 260 }, 8)).toBe(motif.id);

    // Odd row ky = 1 (+1024 Y, +512 X brick shift) -> (160 + 512, 260 + 1024) = (672, 1284)
    expect(idx.hitTestPath(doc, { x: 672, y: 1284 }, 8)).toBe(motif.id);

    // Distant odd row ky = 3 outside 3x3 preview -> (160 + 512, 260 + 3072) = (672, 3332)
    expect(idx.hitTestPath(doc, { x: 672, y: 3332 }, 8)).toBe(motif.id);

    // Unshifted point in odd row ky = 1 at (160, 1284) is NOT on the brick-shifted motif
    expect(idx.hitTestPath(doc, { x: 160, y: 1284 }, 8)).toBeNull();
  });
});
