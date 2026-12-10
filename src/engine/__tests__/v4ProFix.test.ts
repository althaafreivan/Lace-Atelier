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
import {
  createDefaultLaceShuiParams,
  LACE_SHUI_ARCHETYPES,
} from '../procedural/laceShui/presets';
import { generateLaceShuiLayers } from '../procedural/laceShui/laceShuiEngine';
import { generateProceduralSkirtGeometries } from '../../viewport3d/skirtGenerator';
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

describe('SPEC_V4 Stage 4: Realistic Textile Procedural Lace Engine', () => {
  function subPathBBox(anchors: PathNode['anchors'], pad = 4) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const a of anchors) {
      minX = Math.min(minX, a.pos.x);
      minY = Math.min(minY, a.pos.y);
      maxX = Math.max(maxX, a.pos.x);
      maxY = Math.max(maxY, a.pos.y);
    }
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  function boxesOverlap(
    a: { minX: number; minY: number; maxX: number; maxY: number },
    b: { minX: number; minY: number; maxX: number; maxY: number },
  ): boolean {
    return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
  }

  it('Raschel Floral Lotus emits 3 thread density tiers, deterministically, in <120ms', () => {
    // Warm up V8 JIT cleanly on a different seed/preset before timing uncached generation
    generateLaceShuiLayers(createDefaultLaceShuiParams('chantilly-sheer-blossom', 11), 1024, 512);

    const pA = createDefaultLaceShuiParams('raschel-floral-lotus', 420801);
    const pB = createDefaultLaceShuiParams('raschel-floral-lotus', 420801);
    const t0 = performance.now();
    const resA = generateLaceShuiLayers(pA, 1024, 512);
    const elapsed = performance.now() - t0;
    const resB = generateLaceShuiLayers(pB, 1024, 512);

    expect(elapsed).toBeLessThan(120);
    expect(JSON.stringify(resA.layers)).toBe(JSON.stringify(resB.layers));

    const hasTier3Honeycomb = resA.layers.some((l) => l.role === 'mesh-picots' && l.elevation <= 0.3 && l.subPaths.length > 50);
    const hasTier2Gauze = resA.layers.some((l) => l.fillPattern === 'gauze-hatch' && Math.abs(l.elevation - 0.45) < 0.05);
    const hasTier1Cordonnet = resA.layers.some((l) => l.elevation >= 0.95 && l.strokeEnabled && !l.fillEnabled);

    expect(hasTier3Honeycomb).toBe(true);
    expect(hasTier2Gauze).toBe(true);
    expect(hasTier1Cordonnet).toBe(true);
  });

  it('guarantees zero floating disconnected motif islands across all 5 textile presets', () => {
    for (let idx = 0; idx < LACE_SHUI_ARCHETYPES.length; idx++) {
      const preset = LACE_SHUI_ARCHETYPES[idx];
      const params = createDefaultLaceShuiParams(preset.id, 77001 + idx * 31);
      const t0 = performance.now();
      const set = generateLaceShuiLayers(params, 1024, 512);
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(120);

      // Collect bounding boxes of all additive structural subPaths (with stroke thickness pad)
      const boxes: Array<{ name: string; minX: number; minY: number; maxX: number; maxY: number }> = [];
      for (const layer of set.layers) {
        if (layer.booleanOp === 'subtract') continue;
        const pad = Math.max(3.5, layer.strokeWidth * 0.75 + 2);
        for (const sp of layer.subPaths) {
          if (sp.anchors.length >= 2) {
            boxes.push({ name: layer.name, ...subPathBBox(sp.anchors, pad) });
          }
        }
      }
      expect(boxes.length).toBeGreaterThan(20);

      // Flood-fill BFS connectivity graph from Top Selvedge (boxes[0..3] or first box)
      const visited = new Uint8Array(boxes.length);
      const queue: number[] = [];
      // Seed from every box anchored near Top Selvedge (y <= 55)
      for (let i = 0; i < boxes.length; i++) {
        if (boxes[i].minY <= 55) {
          visited[i] = 1;
          queue.push(i);
        }
      }
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        const curBox = boxes[cur];
        for (let j = 0; j < boxes.length; j++) {
          if (!visited[j] && boxesOverlap(curBox, boxes[j])) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }

      let disconnected = 0;
      for (let i = 0; i < boxes.length; i++) {
        if (!visited[i]) disconnected += 1;
      }
      expect(disconnected).toBe(0);
    }
  });
});

describe('SPEC_V4 Stage 5: Tiered Lace Petticoat & Single Gathered Ruffle Strip 3D Geometries', () => {
  it('generates 4-tier gathered lace petticoat geometry with hoop cage and high repeatU', () => {
    const vp = createDefaultViewportState();
    vp.skirtParams.displayMode = 'ruffle-petticoat';
    vp.skirtParams.repeatCount = 16;

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      vp.skirtParams,
      1024,
      512,
    );

    expect(skirtGeometry.groups).toHaveLength(2);
    expect(skirtGeometry.getAttribute('position').count).toBeGreaterThan(2000);
    expect(laceGeometry.getAttribute('position').count).toBeGreaterThan(15000);

    const uvAttr = laceGeometry.getAttribute('uv');
    const posAttr = laceGeometry.getAttribute('position');
    const normAttr = laceGeometry.getAttribute('normal');
    let maxU = 0;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      if (u > maxU) maxU = u;
      expect(Number.isFinite(posAttr.getX(i))).toBe(true);
      expect(Number.isFinite(posAttr.getY(i))).toBe(true);
      expect(Number.isFinite(posAttr.getZ(i))).toBe(true);
      expect(Number.isFinite(normAttr.getX(i))).toBe(true);
    }
    expect(maxU).toBeGreaterThanOrEqual(12);

    skirtGeometry.dispose();
    laceGeometry.dispose();
  });

  it('generates single gathered ruffle strip geometry for macro lace inspection', () => {
    const vp = createDefaultViewportState();
    vp.skirtParams.displayMode = 'single-strip';
    vp.skirtParams.repeatCount = 16;

    const { skirtGeometry, laceGeometry } = generateProceduralSkirtGeometries(
      vp.skirtParams,
      1024,
      512,
    );

    expect(skirtGeometry.getAttribute('position').count).toBeGreaterThan(500);
    expect(laceGeometry.getAttribute('position').count).toBeGreaterThan(4000);
    expect(laceGeometry.getIndex()!.count).toBeGreaterThan(12000);

    const posAttr = laceGeometry.getAttribute('position');
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const z = posAttr.getZ(i);
      expect(Number.isFinite(z)).toBe(true);
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    // Gathered wave depth > 0.05m
    expect(maxZ - minZ).toBeGreaterThan(0.05);

    skirtGeometry.dispose();
    laceGeometry.dispose();
  });
});
