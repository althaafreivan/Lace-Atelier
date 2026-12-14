import { describe, expect, it } from 'vitest';
import {
  createDefaultDocument,
  createDefaultStyle,
  createIdentityTransform,
  createSampleMotifNode,
  resolveNodeSemantics,
  type PathNode,
} from '../document/schema';
import { createDefaultTulleNode } from '../geometry/procedural';
import { getBBoxForNodes } from '../geometry/spatialIndex';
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
