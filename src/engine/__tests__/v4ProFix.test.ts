import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { createDefaultDocument, createDefaultViewportState } from '../document/schema';
import { SpatialIndex } from '../geometry/spatialIndex';
import { createEmptyModifiers } from '../tools/constraints';
import { CurvatureTool } from '../tools/curvatureTool';
import { PenTool } from '../tools/penTool';
import { ToolManager, type ToolContext, type ToolPointerEvent } from '../tools/toolFSM';

function makeToolEnv() {
  const doc = createDefaultDocument('V4 Contextual Undo Test');
  doc.rootIds = [];
  doc.nodes = {};
  const store = new DocumentStore(doc);
  const spatialIndex = new SpatialIndex();
  let selectedIds: string[] = [];
  let selectedAnchorIds: string[] = [];
  let activeTool = 'pen' as const;
  let drafting = false;
  let renders = 0;

  const ctx: ToolContext = {
    store,
    spatialIndex,
    getCamera: () => ({ panX: 0, panY: 0, zoom: 1 }),
    getSnapConfig: () => ({ ...createDefaultViewportState().snapConfig, enabled: false }),
    getModifiers: () => createEmptyModifiers(),
    getSelectedIds: () => selectedIds,
    setSelectedIds: (ids) => {
      selectedIds = ids;
    },
    getSelectedAnchorIds: () => selectedAnchorIds,
    setSelectedAnchorIds: (ids) => {
      selectedAnchorIds = ids;
    },
    setActiveTool: () => {},
    setMarqueeRect: () => {},
    setSnapGuides: () => {},
    setTelemetry: () => {},
    notifyDraftStateChange: (d) => {
      drafting = d;
    },
    requestRender: () => {
      renders += 1;
    },
    capturePointer: () => {},
    releasePointer: () => {},
  };
  void activeTool;
  return { store, ctx, getDrafting: () => drafting, getRenders: () => renders };
}

function ptEvt(x: number, y: number, pid = 1): ToolPointerEvent {
  return {
    worldPos: { x, y },
    screenPos: { x, y },
    button: 0,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    pointerId: pid,
  };
}

describe('SPEC_V4 Stage 1: Contextual Tool-Level Undo / Redo', () => {
  it('PenTool.onUndo() pops draft anchors and onRedo() restores them without touching HistoryManager', () => {
    const { store, ctx, getDrafting } = makeToolEnv();
    const pen = new PenTool();
    const tm = new ToolManager(ctx, [pen]);
    tm.setActiveTool('pen');

    // Commit one reference path first so HistoryManager has undoCount === 1
    tm.handlePointerDown(ptEvt(50, 50, 1));
    tm.handlePointerUp(ptEvt(50, 50, 1));
    tm.handlePointerDown(ptEvt(150, 50, 2));
    tm.handlePointerUp(ptEvt(150, 50, 2));
    tm.handleKeyDown({ key: 'Enter' } as KeyboardEvent);
    expect(store.getHistoryManager().getUndoCount()).toBe(1);
    expect(store.getDocument().rootIds).toHaveLength(1);
    expect(pen.isDrafting()).toBe(false);

    // Start a fresh 3-anchor draft session
    tm.handlePointerDown(ptEvt(200, 100, 3));
    tm.handlePointerUp(ptEvt(200, 100, 3));
    tm.handlePointerDown(ptEvt(300, 100, 4));
    tm.handlePointerUp(ptEvt(300, 100, 4));
    tm.handlePointerDown(ptEvt(360, 180, 5));
    tm.handlePointerUp(ptEvt(360, 180, 5));

    expect(pen.isDrafting()).toBe(true);
    expect(getDrafting()).toBe(true);
    expect(pen.getDraftAnchorCount()).toBe(3);

    // Contextual Undo pops 3rd anchor only; HistoryManager & committed shape stay untouched
    expect(tm.handleUndo()).toBe(true);
    expect(pen.getDraftAnchorCount()).toBe(2);
    expect(store.getHistoryManager().getUndoCount()).toBe(1);
    expect(store.getDocument().rootIds).toHaveLength(1);

    // Redo brings back 3rd anchor
    expect(tm.handleRedo()).toBe(true);
    expect(pen.getDraftAnchorCount()).toBe(3);

    // Undo all 3 draft anchors clears drafting session cleanly and returns false on 4th call
    expect(tm.handleUndo()).toBe(true);
    expect(tm.handleUndo()).toBe(true);
    expect(tm.handleUndo()).toBe(true);
    expect(pen.getDraftAnchorCount()).toBe(0);
    expect(pen.isDrafting()).toBe(false);
    expect(getDrafting()).toBe(false);
    expect(tm.handleUndo()).toBe(false);
    expect(store.getHistoryManager().getUndoCount()).toBe(1);
  });

  it('CurvatureTool.onUndo() & onRedo() step through spline control points without mutating HistoryManager', () => {
    const { store, ctx, getDrafting } = makeToolEnv();
    const curv = new CurvatureTool();
    const tm = new ToolManager(ctx, [curv]);
    tm.setActiveTool('curvature');

    tm.handlePointerDown(ptEvt(100, 200, 1));
    tm.handlePointerDown(ptEvt(200, 160, 2));
    tm.handlePointerDown(ptEvt(300, 220, 3));
    expect(curv.isDrafting()).toBe(true);
    expect(getDrafting()).toBe(true);
    expect(curv.getDraftPointCount()).toBe(3);

    expect(tm.handleUndo()).toBe(true);
    expect(curv.getDraftPointCount()).toBe(2);
    expect(tm.handleRedo()).toBe(true);
    expect(curv.getDraftPointCount()).toBe(3);
    expect(store.getHistoryManager().getUndoCount()).toBe(0);

    // Adding a new point resets redo stack
    expect(tm.handleUndo()).toBe(true);
    tm.handlePointerDown(ptEvt(340, 240, 4));
    expect(tm.handleRedo()).toBe(false);
    expect(curv.getDraftPointCount()).toBe(3);
  });
});
