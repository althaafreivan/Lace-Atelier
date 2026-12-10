import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import {
  createDefaultDocument,
  createDefaultStyle,
  createDefaultViewportState,
  createIdentityTransform,
  type PathNode,
} from '../document/schema';
import { expandOutlineToPath } from '../geometry/offsetPath';
import { SpatialIndex } from '../geometry/spatialIndex';
import { buildRectAnchors, createEmptyModifiers } from '../tools/constraints';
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

describe('SPEC_V4 Stage 2: Dedicated Outline / Cordonnet Properties', () => {
  function makeRectPath(styleOverrides: Partial<ReturnType<typeof createDefaultStyle>>): PathNode {
    return {
      id: 'rect_test',
      type: 'path',
      name: 'Test Rect',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle(styleOverrides),
      closed: true,
      anchors: buildRectAnchors(100, 100, 100, 60),
    };
  }

  function computePathBBox(node: PathNode) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const all = [node.anchors, ...(node.subPaths ?? []).map((sp) => sp.anchors)];
    for (const ancList of all) {
      for (const a of ancList) {
        minX = Math.min(minX, a.pos.x);
        minY = Math.min(minY, a.pos.y);
        maxX = Math.max(maxX, a.pos.x);
        maxY = Math.max(maxY, a.pos.y);
      }
    }
    return { minX, minY, maxX, maxY };
  }

  it('expandOutlineToPath respects strokeAlign (inside/center/outside) bounding extents', () => {
    const insideRect = makeRectPath({
      strokeEnabled: true,
      strokeWidth: 10,
      strokeAlign: 'inside',
      strokeJoin: 'miter',
    });
    const centerRect = makeRectPath({
      strokeEnabled: true,
      strokeWidth: 10,
      strokeAlign: 'center',
      strokeJoin: 'miter',
    });
    const outsideRect = makeRectPath({
      strokeEnabled: true,
      strokeWidth: 10,
      strokeAlign: 'outside',
      strokeJoin: 'miter',
    });

    const expIn = expandOutlineToPath(insideRect, { [insideRect.id]: insideRect }, 1024, 512);
    const expCen = expandOutlineToPath(centerRect, { [centerRect.id]: centerRect }, 1024, 512);
    const expOut = expandOutlineToPath(outsideRect, { [outsideRect.id]: outsideRect }, 1024, 512);

    expect(expIn).not.toBeNull();
    expect(expCen).not.toBeNull();
    expect(expOut).not.toBeNull();

    const bIn = computePathBBox(expIn!);
    const bCen = computePathBBox(expCen!);
    const bOut = computePathBBox(expOut!);

    // Inside ring outer edge stays right at [100..200]
    expect(bIn.minX).toBeGreaterThanOrEqual(99);
    expect(bIn.maxX).toBeLessThanOrEqual(201);
    // Center ring expands half-width (+/- 5px) -> [95..205]
    expect(bCen.minX).toBeCloseTo(95, 0);
    expect(bCen.maxX).toBeCloseTo(205, 0);
    // Outside ring expands full stroke width (+/- 10px) -> [90..210]
    expect(bOut.minX).toBeCloseTo(90, 0);
    expect(bOut.maxX).toBeCloseTo(210, 0);
  });

  it('expandOutlineToPath emits concentric double outline ring when doubleOutline is enabled', () => {
    const rect = makeRectPath({
      fillEnabled: true,
      fillPattern: 'gauze-hatch',
      fillOpacity: 0.65,
      strokeEnabled: true,
      strokeWidth: 8,
      strokeAlign: 'outside',
      doubleOutline: true,
      doubleOutlineGap: 6,
      doubleOutlineWidth: 3,
      strokeJoin: 'miter',
    });

    const exp = expandOutlineToPath(rect, { [rect.id]: rect }, 1024, 512);
    expect(exp).not.toBeNull();
    expect(exp!.style.fillEnabled).toBe(true);
    expect(exp!.style.strokeEnabled).toBe(false);

    // Expect both inner primary outside-ring hole+outer and parallel outer ring -> >= 3 subPaths total
    const subCount = 1 + (exp!.subPaths?.length ?? 0);
    expect(subCount).toBeGreaterThanOrEqual(3);

    const b = computePathBBox(exp!);
    // 100 - (8 + 6 + 3) = 83
    expect(b.minX).toBeCloseTo(83, 0);
    // 200 + (8 + 6 + 3) = 217
    expect(b.maxX).toBeCloseTo(217, 0);
  });
});
