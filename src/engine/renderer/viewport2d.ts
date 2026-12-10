import type { DocumentStore } from '../document/documentStore';
import type {
  ActiveTool,
  BooleanOp,
  Camera2D,
  DocumentState,
  NodeId,
  SceneNode,
  SkirtParams,
  SnapConfig,
  SnapGuide,
  SymmetryConfig,
  Vec2,
} from '../document/schema';
import {
  evaluateNodeGeometry,
  flattenEvaluatedSubPaths,
  type EvaluatedGeometry,
} from '../geometry/procedural';
import { SpatialIndex } from '../geometry/spatialIndex';
import {
  getPreviewTileOffsets,
  getSymmetryAxes,
  getSymmetryMatrices,
  getWrapAxes,
  getWrapOffsets,
} from '../geometry/symmetry';
import {
  getSeamShift,
  viewWorldToLogicalWorld,
  wrapModulo,
} from '../geometry/toroidal';
import {
  applyMatrixToPoint,
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  identityMatrix,
  multiplyMatrix,
  padBBox,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from '../geometry/transform';
import { BrushTool } from '../tools/brushTool';
import { createEmptyModifiers, type ModifierState } from '../tools/constraints';
import { CurvatureTool } from '../tools/curvatureTool';
import { PenTool } from '../tools/penTool';
import { EllipseTool, LineTool, PetalTool, RectTool } from '../tools/primitiveTool';
import { SelectTool } from '../tools/selectTool';
import { ShapeBuilderTool } from '../tools/shapeBuilderTool';
import { StampTool } from '../tools/stampTool';
import { ToolManager, type ToolPointerEvent } from '../tools/toolFSM';
import { WidthTool } from '../tools/widthTool';
import {
  computeStyleStrokePad,
  drawStyledSubPaths,
  traceSubPath,
} from './styledPathRenderer';

export const HIT_RADIUS_SCREEN_PX = 9;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 32;

/**
 * Computes all real-time mirror / symmetry phantom cursor coordinates for a given
 * cursor position inside the viewport (SPEC_V2_OVERHAUL.md §A.1.2).
 */
export function computePhantomMirrorPoints(
  cursorWorld: Vec2,
  symmetry: SymmetryConfig,
  tileWidth: number,
  tileHeight: number,
): Vec2[] {
  if (symmetry.mode === 'none') return [];
  const matrices = getSymmetryMatrices(symmetry.mode, tileWidth, tileHeight);
  const points: Vec2[] = [];

  for (let i = 1; i < matrices.length; i++) {
    const mapped = applyMatrixToPoint(matrices[i], cursorWorld);
    if (
      Math.hypot(mapped.x - cursorWorld.x, mapped.y - cursorWorld.y) > 1.0
    ) {
      points.push(mapped);
    }
  }

  // Also show adjacent translational ghost cursors for periodic Frieze / Wallpaper modes
  if (points.length === 0) {
    points.push({ x: cursorWorld.x + tileWidth, y: cursorWorld.y });
    points.push({ x: cursorWorld.x - tileWidth, y: cursorWorld.y });
  }
  return points;
}

export function screenToWorld(screen: Vec2, camera: Camera2D): Vec2 {
  return {
    x: (screen.x - camera.panX) / camera.zoom,
    y: (screen.y - camera.panY) / camera.zoom,
  };
}

export function worldToScreen(world: Vec2, camera: Camera2D): Vec2 {
  return {
    x: world.x * camera.zoom + camera.panX,
    y: world.y * camera.zoom + camera.panY,
  };
}

export function getHitRadiusWorld(camera: Camera2D, screenRadiusPx = HIT_RADIUS_SCREEN_PX): number {
  return screenRadiusPx / Math.max(camera.zoom, MIN_ZOOM);
}

function booleanOpToCompositeOp(op: BooleanOp): GlobalCompositeOperation {
  switch (op) {
    case 'add':
      return 'source-over';
    case 'subtract':
      return 'destination-out';
    case 'intersect':
      return 'source-in';
    case 'exclude':
      return 'xor';
  }
}

function computeEvaluatedLocalBBox(geo: EvaluatedGeometry, strokePad: number): BBox {
  let box = emptyBBox();
  const all = flattenEvaluatedSubPaths(geo);
  for (const sp of all) {
    for (const a of sp.anchors) {
      box = expandBBoxPoint(box, a.pos);
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleIn.x, y: a.pos.y + a.handleIn.y });
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleOut.x, y: a.pos.y + a.handleOut.y });
    }
  }
  return padBBox(box, strokePad);
}

export interface Viewport2DCallbacks {
  getCamera: () => Camera2D;
  setCamera: (camera: Camera2D) => void;
  getActiveTool: () => ActiveTool;
  setActiveTool: (tool: ActiveTool) => void;
  getSnapConfig: () => SnapConfig;
  getShowGrid: () => boolean;
  getSeamOffset50?: () => boolean;
  getShowHemLine?: () => boolean;
  getSkirtParams?: () => SkirtParams;
  getSelectedIds: () => NodeId[];
  setSelectedIds: (ids: NodeId[]) => void;
  getSelectedAnchorIds: () => string[];
  setSelectedAnchorIds: (ids: string[]) => void;
  getMarqueeRect: () => { x: number; y: number; width: number; height: number } | null;
  setMarqueeRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  getSnapGuides: () => SnapGuide[];
  setSnapGuides: (guides: SnapGuide[]) => void;
  onCursorMove?: (tilePos: Vec2 | null) => void;
  onDropSvg?: (svgText: string, fileName: string) => void;
  onDraftStateChange?: (isDrafting: boolean) => void;
}

export class Viewport2D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly store: DocumentStore;
  private readonly callbacks: Viewport2DCallbacks;
  private readonly spatialIndex = new SpatialIndex();
  private readonly toolManager: ToolManager;

  private readonly tileBuffer: HTMLCanvasElement;
  private readonly tileBufferCtx: CanvasRenderingContext2D;
  private readonly masterOverlayBuffer: HTMLCanvasElement;
  private readonly masterOverlayCtx: CanvasRenderingContext2D;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private dirty = true;
  private hasFittedInitial = false;
  private dpr = 1;
  private cssWidth = 800;
  private cssHeight = 600;

  private modifiers: ModifierState = createEmptyModifiers();
  private panning = false;
  private panPointerId: number | null = null;
  private lastScreenPos: Vec2 = { x: 0, y: 0 };
  private lastWorldPos: Vec2 | null = null;
  private hoverWorldPos: Vec2 | null = null;
  private telemetryText: string | null = null;
  private telemetryScreenPos: Vec2 | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    store: DocumentStore,
    callbacks: Viewport2DCallbacks,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D canvas context');
    }
    this.ctx = ctx;
    this.store = store;
    this.callbacks = callbacks;

    this.tileBuffer = document.createElement('canvas');
    const tbCtx = this.tileBuffer.getContext('2d');
    if (!tbCtx) throw new Error('Failed to acquire offscreen tile 2D context');
    this.tileBufferCtx = tbCtx;

    this.masterOverlayBuffer = document.createElement('canvas');
    const moCtx = this.masterOverlayBuffer.getContext('2d');
    if (!moCtx) throw new Error('Failed to acquire overlay 2D context');
    this.masterOverlayCtx = moCtx;

    this.toolManager = new ToolManager(
      {
        store: this.store,
        spatialIndex: this.spatialIndex,
        getCamera: this.callbacks.getCamera,
        getSnapConfig: this.callbacks.getSnapConfig,
        getModifiers: () => ({ ...this.modifiers }),
        getSelectedIds: this.callbacks.getSelectedIds,
        setSelectedIds: this.callbacks.setSelectedIds,
        getSelectedAnchorIds: this.callbacks.getSelectedAnchorIds,
        setSelectedAnchorIds: this.callbacks.setSelectedAnchorIds,
        setActiveTool: this.callbacks.setActiveTool,
        setMarqueeRect: this.callbacks.setMarqueeRect,
        setSnapGuides: this.callbacks.setSnapGuides,
        setTelemetry: (text, screenPos) => {
          this.telemetryText = text;
          if (screenPos !== undefined) {
            this.telemetryScreenPos = screenPos;
          } else if (text === null) {
            this.telemetryScreenPos = null;
          }
        },
        notifyDraftStateChange: (isDrafting) => {
          this.callbacks.onDraftStateChange?.(isDrafting);
        },
        requestRender: () => this.requestRender(),
        capturePointer: (pid) => {
          if (!this.canvas.hasPointerCapture(pid)) {
            this.canvas.setPointerCapture(pid);
          }
        },
        releasePointer: (pid) => {
          if (this.canvas.hasPointerCapture(pid)) {
            this.canvas.releasePointerCapture(pid);
          }
        },
      },
      [
        new SelectTool('select'),
        new SelectTool('node-edit'),
        new PenTool(),
        new LineTool(),
        new RectTool(),
        new EllipseTool(),
        new PetalTool(),
        new CurvatureTool(),
        new BrushTool(),
        new ShapeBuilderTool(),
        new WidthTool(),
        new StampTool(),
      ],
    );

    this.attachEvents();
    this.updateCanvasSize();
    if (this.cssWidth > 10 && this.cssHeight > 10) {
      this.fitMasterTile();
      this.hasFittedInitial = true;
    }
    this.unsubscribeStore = this.store.subscribe(() => {
      if (this.store.consumeDirtyFlag('spatialIndex')) {
        this.spatialIndex.markDirty();
      }
      if (this.store.consumeDirtyFlag('canvas2d')) {
        this.requestRender();
      }
    });
    this.startLoop();
  }

  public getPhantomCursors(): Vec2[] {
    if (!this.hoverWorldPos) return [];
    const doc = this.store.getDocument();
    return computePhantomMirrorPoints(
      this.hoverWorldPos,
      doc.symmetry,
      doc.tileWidth,
      doc.tileHeight,
    );
  }

  public syncActiveTool(tool: ActiveTool): void {
    this.toolManager.setActiveTool(tool);
    this.updateCursorStyle();
  }

  private updateCursorStyle(): void {
    if (this.panning) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    const active = this.callbacks.getActiveTool();
    if (this.modifiers.space) {
      this.canvas.style.cursor = 'grab';
      return;
    }
    if (
      active === 'pen' ||
      active === 'line' ||
      active === 'rect' ||
      active === 'ellipse' ||
      active === 'petal' ||
      active === 'curvature' ||
      active === 'brush'
    ) {
      this.canvas.style.cursor = 'crosshair';
      return;
    }
    this.canvas.style.cursor = 'default';
  }

  public requestRender(): void {
    this.dirty = true;
  }

  public zoomByFactor(factor: number): void {
    const cam = this.callbacks.getCamera();
    const center = { x: this.cssWidth * 0.5, y: this.cssHeight * 0.5 };
    const worldCenter = screenToWorld(center, cam);
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor));
    this.callbacks.setCamera({
      panX: center.x - worldCenter.x * nextZoom,
      panY: center.y - worldCenter.y * nextZoom,
      zoom: nextZoom,
    });
    this.requestRender();
  }

  public setZoom100(): void {
    const doc = this.store.getDocument();
    const panX = (this.cssWidth - doc.tileWidth) * 0.5;
    const panY = (this.cssHeight - doc.tileHeight) * 0.5;
    this.callbacks.setCamera({ panX, panY, zoom: 1 });
    this.requestRender();
  }

  public fitMasterTile(paddingPx = 48): void {
    const doc = this.store.getDocument();
    const availW = Math.max(100, this.cssWidth - paddingPx * 2);
    const availH = Math.max(100, this.cssHeight - paddingPx * 2);
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.min(availW / doc.tileWidth, availH / doc.tileHeight)),
    );
    const panX = (this.cssWidth - doc.tileWidth * zoom) * 0.5;
    const panY = (this.cssHeight - doc.tileHeight * zoom) * 0.5;
    this.callbacks.setCamera({ panX, panY, zoom });
    this.requestRender();
  }

  public handleToolKeyDown(e: KeyboardEvent): boolean {
    return this.toolManager.handleKeyDown(e);
  }

  public handleToolUndo(): boolean {
    return this.toolManager.handleUndo();
  }

  public handleToolRedo(): boolean {
    return this.toolManager.handleRedo();
  }

  public isToolDrafting(): boolean {
    return this.toolManager.isDrafting();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.detachEvents();
  }

  private attachEvents(): void {
    this.resizeObserver = new ResizeObserver(() => {
      const prevW = this.cssWidth;
      const prevH = this.cssHeight;
      this.updateCanvasSize();
      if (!this.hasFittedInitial && this.cssWidth > 10 && this.cssHeight > 10) {
        this.fitMasterTile();
        this.hasFittedInitial = true;
      } else if (prevW !== this.cssWidth || prevH !== this.cssHeight) {
        // Re-center smoothly only if size changed from collapsed/zero
        if (prevW <= 10 || prevH <= 10) {
          this.fitMasterTile();
        }
      }
      if (this.cssWidth > 10 && this.cssHeight > 10) {
        this.dirty = false;
        this.render();
      } else {
        this.requestRender();
      }
    });
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    } else {
      this.resizeObserver.observe(this.canvas);
    }

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('dragover', this.onDragOver);
    this.canvas.addEventListener('drop', this.onDrop);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('dragover', this.onDragOver);
    this.canvas.removeEventListener('drop', this.onDrop);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
  }

  private updateCanvasSize(): void {
    const rect = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.cssWidth = Math.max(1, Math.floor(rect.width));
    this.cssHeight = Math.max(1, Math.floor(rect.height));
    const pixelW = Math.max(1, Math.floor(this.cssWidth * this.dpr));
    const pixelH = Math.max(1, Math.floor(this.cssHeight * this.dpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    if (
      this.masterOverlayBuffer.width !== pixelW ||
      this.masterOverlayBuffer.height !== pixelH
    ) {
      this.masterOverlayBuffer.width = pixelW;
      this.masterOverlayBuffer.height = pixelH;
    }
  }

  private getCanvasLocalPos(e: PointerEvent | WheelEvent | MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private toLogicalWorld(viewWorld: Vec2): Vec2 {
    const doc = this.store.getDocument();
    const seam50 = this.callbacks.getSeamOffset50?.() ?? false;
    return viewWorldToLogicalWorld(
      viewWorld,
      seam50,
      doc.symmetry.mode,
      doc.tileWidth,
      doc.tileHeight,
    );
  }

  private toToolEvent(e: PointerEvent | MouseEvent, pointerId = 0): ToolPointerEvent {
    const local = this.getCanvasLocalPos(e);
    const cam = this.callbacks.getCamera();
    return {
      screenPos: local,
      worldPos: this.toLogicalWorld(screenToWorld(local, cam)),
      button: e.button,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      pointerId,
    };
  }

  private onDragOver = (e: DragEvent): void => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  private onDrop = (e: DragEvent): void => {
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const svgFile = Array.from(files).find((f) => f.name.toLowerCase().endsWith('.svg'));
    if (!svgFile) return;
    e.preventDefault();
    void svgFile.text().then((text) => {
      this.callbacks.onDropSvg?.(text, svgFile.name);
    });
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onWindowBlur = (): void => {
    const changed =
      this.modifiers.shift ||
      this.modifiers.alt ||
      this.modifiers.ctrl ||
      this.modifiers.meta ||
      this.modifiers.space;
    this.modifiers = createEmptyModifiers();
    this.updateCursorStyle();
    if (changed) {
      this.toolManager.handleModifiersChange({ ...this.modifiers }, this.lastWorldPos);
    }
  };

  private syncModifiersFromEvent(e: KeyboardEvent | PointerEvent | MouseEvent): boolean {
    const prev = this.modifiers;
    const nextShift = e.shiftKey;
    const nextAlt = e.altKey;
    const nextCtrl = e.ctrlKey;
    const nextMeta = e.metaKey;
    const changed =
      prev.shift !== nextShift ||
      prev.alt !== nextAlt ||
      prev.ctrl !== nextCtrl ||
      prev.meta !== nextMeta;
    this.modifiers = {
      ...prev,
      shift: nextShift,
      alt: nextAlt,
      ctrl: nextCtrl,
      meta: nextMeta,
    };
    return changed;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    let changed = this.syncModifiersFromEvent(e);
    if (e.code === 'Space' && !this.isTextInputFocused(e.target)) {
      if (!this.modifiers.space) changed = true;
      this.modifiers.space = true;
      this.updateCursorStyle();
    }
    if (changed) {
      this.toolManager.handleModifiersChange({ ...this.modifiers }, this.lastWorldPos);
    }
    if (!this.isTextInputFocused(e.target)) {
      this.toolManager.handleKeyDown(e);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    let changed = this.syncModifiersFromEvent(e);
    if (e.code === 'Space') {
      if (this.modifiers.space) changed = true;
      this.modifiers.space = false;
      this.updateCursorStyle();
    }
    if (changed) {
      this.toolManager.handleModifiersChange({ ...this.modifiers }, this.lastWorldPos);
    }
    this.toolManager.handleKeyUp(e);
  };

  private isTextInputFocused(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const local = this.getCanvasLocalPos(e);
    const cam = this.callbacks.getCamera();
    const worldBefore = screenToWorld(local, cam);
    const factor = Math.exp(-e.deltaY * 0.0012);
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor));
    const nextPanX = local.x - worldBefore.x * nextZoom;
    const nextPanY = local.y - worldBefore.y * nextZoom;
    this.callbacks.setCamera({ panX: nextPanX, panY: nextPanY, zoom: nextZoom });
    this.requestRender();
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.syncModifiersFromEvent(e);
    const local = this.getCanvasLocalPos(e);
    this.lastScreenPos = local;
    const cam = this.callbacks.getCamera();
    this.lastWorldPos = this.toLogicalWorld(screenToWorld(local, cam));

    const shouldPan =
      e.button === 1 ||
      e.button === 2 ||
      (e.button === 0 && this.modifiers.space);
    if (shouldPan) {
      this.panning = true;
      this.panPointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.updateCursorStyle();
      return;
    }

    this.toolManager.handlePointerDown(this.toToolEvent(e, e.pointerId));
  };

  private onPointerMove = (e: PointerEvent): void => {
    this.syncModifiersFromEvent(e);
    const local = this.getCanvasLocalPos(e);
    const cam = this.callbacks.getCamera();
    const worldPos = this.toLogicalWorld(screenToWorld(local, cam));
    this.lastWorldPos = worldPos;
    this.hoverWorldPos = worldPos;
    this.callbacks.onCursorMove?.(worldPos);

    if (this.panning && e.pointerId === this.panPointerId) {
      const dx = local.x - this.lastScreenPos.x;
      const dy = local.y - this.lastScreenPos.y;
      this.lastScreenPos = local;
      this.callbacks.setCamera({
        ...cam,
        panX: cam.panX + dx,
        panY: cam.panY + dy,
      });
      this.requestRender();
      return;
    }

    this.toolManager.handlePointerMove(this.toToolEvent(e, e.pointerId));
    // Re-render for live Phantom Mirror Cursors
    this.requestRender();
  };

  private onPointerLeave = (): void => {
    this.hoverWorldPos = null;
    this.callbacks.onCursorMove?.(null);
    this.requestRender();
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.syncModifiersFromEvent(e);
    if (this.panning && e.pointerId === this.panPointerId) {
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      this.panning = false;
      this.panPointerId = null;
      this.updateCursorStyle();
      return;
    }

    this.toolManager.handlePointerUp(this.toToolEvent(e, e.pointerId));
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.panning && e.pointerId === this.panPointerId) {
      this.panning = false;
      this.panPointerId = null;
      return;
    }
    this.toolManager.handlePointerUp(this.toToolEvent(e, e.pointerId));
  };

  private onDoubleClick = (e: MouseEvent): void => {
    this.toolManager.handleDoubleClick(this.toToolEvent(e, 0));
  };

  private startLoop(): void {
    const tick = () => {
      if (this.dirty) {
        this.dirty = false;
        this.render();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderTileContentShifted(
    ctx: CanvasRenderingContext2D,
    doc: DocumentState,
    shift: Vec2,
  ): void {
    const W = doc.tileWidth;
    const H = doc.tileHeight;
    const { wrapY } = getWrapAxes(doc.symmetry.mode);
    const dxOffsets = shift.x > 0 ? [shift.x - W, shift.x] : [0];
    const dyOffsets = wrapY && shift.y > 0 ? [shift.y - H, shift.y] : [0];
    for (const dy of dyOffsets) {
      for (const dx of dxOffsets) {
        ctx.save();
        ctx.translate(dx, dy);
        this.renderTileContent(ctx, doc);
        ctx.restore();
      }
    }
  }

  private renderMasterTileToBuffer(doc: DocumentState, scale: number, shift: Vec2): void {
    const bufW = Math.max(1, Math.round(doc.tileWidth * scale));
    const bufH = Math.max(1, Math.round(doc.tileHeight * scale));
    if (this.tileBuffer.width !== bufW || this.tileBuffer.height !== bufH) {
      this.tileBuffer.width = bufW;
      this.tileBuffer.height = bufH;
    }

    const ctx = this.tileBufferCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bufW, bufH);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.rect(0, 0, doc.tileWidth, doc.tileHeight);
    ctx.clip();
    this.renderTileContentShifted(ctx, doc, shift);
    ctx.restore();
  }

  private renderTileContent(ctx: CanvasRenderingContext2D, doc: DocumentState): void {
    const symMatrices = getSymmetryMatrices(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    for (const rootId of doc.rootIds) {
      const node = doc.nodes[rootId];
      if (!node || !node.visible) continue;
      this.renderNodeHierarchy(ctx, doc, node, symMatrices);
    }
  }

  private renderNodeHierarchy(
    ctx: CanvasRenderingContext2D,
    doc: DocumentState,
    node: SceneNode,
    symMatrices: Mat2D[],
  ): void {
    if (node.type === 'group') {
      for (const childId of node.childIds) {
        const child = doc.nodes[childId];
        if (child && child.visible) {
          this.renderNodeHierarchy(ctx, doc, child, symMatrices);
        }
      }
      return;
    }

    const geo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight);
    const strokeWidth = geo.overrideStrokeWidth ?? node.style.strokeWidth;
    let strokePad = computeStyleStrokePad(node.style, strokeWidth);
    if (geo.layers && geo.layers.length > 0) {
      for (const layer of geo.layers) {
        if (layer.strokeEnabled) {
          strokePad = Math.max(
            strokePad,
            computeStyleStrokePad(
              {
                strokeEnabled: layer.strokeEnabled,
                strokeAlign: layer.strokeAlign,
                doubleOutline: layer.doubleOutline,
                doubleOutlineGap: layer.doubleOutlineGap,
                doubleOutlineWidth: layer.doubleOutlineWidth,
              },
              layer.strokeWidth,
            ),
          );
        }
      }
    }
    const localBBox = computeEvaluatedLocalBBox(geo, strokePad);
    const nodeWorld =
      node.type === 'procedural-stamp'
        ? identityMatrix()
        : getNodeWorldMatrix(node, doc.nodes);

    for (const symM of symMatrices) {
      const symCombined = multiplyMatrix(symM, nodeWorld);
      const symBBox = transformBBox(localBBox, symCombined);
      const wraps = getWrapOffsets(symBBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);

      for (const wOff of wraps) {
        const finalMat = multiplyMatrix(translateMatrix(wOff.x, wOff.y), symCombined);
        this.drawEvaluatedGeometry(ctx, node, geo, finalMat, strokeWidth);
      }
    }
  }

  private drawEvaluatedGeometry(
    ctx: CanvasRenderingContext2D,
    node: SceneNode,
    geo: EvaluatedGeometry,
    matrix: Mat2D,
    strokeWidth: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = booleanOpToCompositeOp(node.booleanOp);
    ctx.globalAlpha = node.style.opacity;
    ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

    const fillColor = node.booleanOp === 'subtract' ? '#000000' : node.style.fillColor;
    const strokeColor = node.booleanOp === 'subtract' ? '#000000' : node.style.strokeColor;

    if (geo.layers && geo.layers.length > 0) {
      const tintOverride = node.booleanOp === 'subtract' ? '#000000' : null;
      for (const layer of geo.layers) {
        if (layer.subPaths.length === 0) continue;
        const effectiveOp =
          node.booleanOp === 'subtract' ? 'subtract' : layer.booleanOp;
        ctx.save();
        ctx.globalCompositeOperation = booleanOpToCompositeOp(effectiveOp);
        drawStyledSubPaths(ctx, layer.subPaths, {
          baseAlpha: node.style.opacity * layer.opacity,
          booleanOp: effectiveOp,
          fillEnabled: layer.fillEnabled,
          fillColor: tintOverride ?? layer.fillColor,
          fillPattern: layer.fillPattern ?? 'solid',
          fillHatchSpacing: layer.fillHatchSpacing ?? 5,
          fillHatchAngleDeg: layer.fillHatchAngleDeg ?? 45,
          fillOpacity: layer.fillOpacity ?? 1,
          strokeEnabled: layer.strokeEnabled && effectiveOp !== 'subtract',
          strokeColor: tintOverride ?? layer.strokeColor,
          strokeWidth: layer.strokeWidth,
          strokeAlign: layer.strokeAlign ?? 'center',
          strokeCap: 'round',
          strokeJoin: 'round',
          doubleOutline: layer.doubleOutline ?? false,
          doubleOutlineGap: layer.doubleOutlineGap ?? 6,
          doubleOutlineWidth: layer.doubleOutlineWidth ?? 2.5,
        });
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    if (geo.fillSubPaths && geo.fillSubPaths.length > 0 && node.style.fillEnabled) {
      ctx.save();
      ctx.globalAlpha = node.style.opacity * (node.style.fillOpacity ?? 1);
      ctx.beginPath();
      for (const sp of geo.fillSubPaths) {
        traceSubPath(ctx, sp.anchors, sp.closed);
      }
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.restore();
    }

    if (geo.variableWidthSubPaths && geo.variableWidthSubPaths.length > 0) {
      ctx.beginPath();
      for (const sp of geo.variableWidthSubPaths) {
        traceSubPath(ctx, sp.anchors, sp.closed);
      }
      ctx.fillStyle = strokeColor;
      ctx.fill();
    }

    if (geo.subPaths.length > 0) {
      drawStyledSubPaths(ctx, geo.subPaths, {
        baseAlpha: node.style.opacity,
        booleanOp: node.booleanOp,
        fillEnabled: node.style.fillEnabled && !geo.strokeOnly,
        fillColor,
        fillPattern: node.style.fillPattern ?? 'solid',
        fillHatchSpacing: node.style.fillHatchSpacing ?? 5,
        fillHatchAngleDeg: node.style.fillHatchAngleDeg ?? 45,
        fillOpacity: node.style.fillOpacity ?? 1,
        strokeEnabled: node.style.strokeEnabled && strokeWidth > 0,
        strokeColor,
        strokeWidth,
        strokeAlign: node.style.strokeAlign ?? 'center',
        strokeCap: node.style.strokeCap,
        strokeJoin: node.style.strokeJoin,
        doubleOutline: node.style.doubleOutline ?? false,
        doubleOutlineGap: node.style.doubleOutlineGap ?? 6,
        doubleOutlineWidth: node.style.doubleOutlineWidth ?? 2.5,
      });
    }
    ctx.restore();
  }

  private render(): void {
    const doc = this.store.getDocument();
    const cam = this.callbacks.getCamera();
    const ctx = this.ctx;
    const pixelW = this.canvas.width;
    const pixelH = this.canvas.height;
    if (pixelW <= 1 || pixelH <= 1) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setLineDash([]);
    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, pixelW, pixelH);

    const seam50 = this.callbacks.getSeamOffset50?.() ?? false;
    const shift = getSeamShift(seam50, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    const showHem = this.callbacks.getShowHemLine?.() ?? true;

    const bufferScale = Math.min(2, Math.max(0.5, cam.zoom * this.dpr));
    this.renderMasterTileToBuffer(doc, bufferScale, shift);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(cam.panX, cam.panY);
    ctx.scale(cam.zoom, cam.zoom);

    const previewTiles = getPreviewTileOffsets(doc.symmetry, doc.tileWidth, doc.tileHeight);
    for (const tile of previewTiles) {
      ctx.save();
      if (tile.isMaster) {
        ctx.fillStyle = '#171923';
        ctx.fillRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
        // Subtle transparency checkerboard inside Master Tile
        const cell = 32;
        ctx.fillStyle = '#1d202c';
        for (let cy = 0; cy < doc.tileHeight; cy += cell) {
          const rowOdd = Math.floor(cy / cell) % 2;
          for (let cx = rowOdd * cell; cx < doc.tileWidth; cx += cell * 2) {
            ctx.fillRect(
              cx,
              cy,
              Math.min(cell, doc.tileWidth - cx),
              Math.min(cell, doc.tileHeight - cy),
            );
          }
        }
      } else {
        ctx.fillStyle = '#101117';
        ctx.fillRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
        ctx.globalAlpha = doc.symmetry.ghostOpacity;
        ctx.drawImage(this.tileBuffer, tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      }
      ctx.restore();
    }

    const mCtx = this.masterOverlayCtx;
    mCtx.setTransform(1, 0, 0, 1, 0, 0);
    mCtx.clearRect(0, 0, pixelW, pixelH);
    mCtx.save();
    mCtx.scale(this.dpr, this.dpr);
    mCtx.translate(cam.panX, cam.panY);
    mCtx.scale(cam.zoom, cam.zoom);
    mCtx.beginPath();
    mCtx.rect(0, 0, doc.tileWidth, doc.tileHeight);
    mCtx.clip();
    this.renderTileContentShifted(mCtx, doc, shift);
    mCtx.restore();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.masterOverlayBuffer, 0, 0);
    ctx.restore();

    // Subtle dimming veil outside Master Tile so primary work area reads immediately (SPEC_V2_OVERHAUL §B.3.2)
    ctx.save();
    ctx.fillStyle = 'rgba(10, 12, 18, 0.38)';
    ctx.beginPath();
    ctx.rect(-doc.tileWidth * 4, -doc.tileHeight * 4, doc.tileWidth * 9, doc.tileHeight * 9);
    ctx.rect(0, 0, doc.tileWidth, doc.tileHeight);
    ctx.fill('evenodd');
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1 / cam.zoom;
    for (const tile of previewTiles) {
      if (!tile.isMaster) {
        ctx.strokeRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      }
    }

    if (this.callbacks.getShowGrid()) {
      const gridStep = Math.max(16, this.callbacks.getSnapConfig().gridSize || 64);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.lineWidth = 1 / cam.zoom;
      ctx.beginPath();
      for (let x = gridStep; x < doc.tileWidth; x += gridStep) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, doc.tileHeight);
      }
      for (let y = gridStep; y < doc.tileHeight; y += gridStep) {
        ctx.moveTo(0, y);
        ctx.lineTo(doc.tileWidth, y);
      }
      ctx.stroke();
    }

    // Symmetry Axes (Magenta #E879F9 dashed 4,4, wrapped with seamShift if Seam Check 50% active)
    if (doc.symmetry.showAxes) {
      const axes = getSymmetryAxes(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
      ctx.save();
      ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.72)';
      for (const axis of axes) {
        ctx.beginPath();
        if (Math.abs(axis.x1 - axis.x2) < 1e-3) {
          const sx = wrapModulo(axis.x1 + shift.x, doc.tileWidth);
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, doc.tileHeight);
        } else if (Math.abs(axis.y1 - axis.y2) < 1e-3) {
          const sy = wrapModulo(axis.y1 + shift.y, doc.tileHeight);
          ctx.moveTo(0, sy);
          ctx.lineTo(doc.tileWidth, sy);
        } else {
          ctx.moveTo(axis.x1, axis.y1);
          ctx.lineTo(axis.x2, axis.y2);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hem Line Guide (Gold #F59E0B dashed) synced with 3D skirt trim overhang ratio
    if (showHem && !doc.symmetry.mode.startsWith('wall-')) {
      const skirt = this.callbacks.getSkirtParams?.();
      const trimH = skirt?.trimHeight ?? 0.22;
      const overH = skirt?.overhangHeight ?? 0.14;
      const ratio = trimH / Math.max(0.05, trimH + overH);
      const hemY = doc.tileHeight * Math.min(0.88, Math.max(0.2, ratio));
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
      ctx.lineWidth = 1.25 / cam.zoom;
      ctx.beginPath();
      ctx.moveTo(0, hemY);
      ctx.lineTo(doc.tileWidth, hemY);
      ctx.stroke();
      ctx.restore();
    }

    // Master Tile & Seam Lines in crisp Cyan (#22D3EE)
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)';
    ctx.lineWidth = 1.5 / cam.zoom;
    ctx.strokeRect(0, 0, doc.tileWidth, doc.tileHeight);
    if (seam50) {
      ctx.setLineDash([7 / cam.zoom, 4 / cam.zoom]);
      ctx.beginPath();
      if (shift.x > 0) {
        ctx.moveTo(doc.tileWidth * 0.5, 0);
        ctx.lineTo(doc.tileWidth * 0.5, doc.tileHeight);
      }
      if (shift.y > 0) {
        ctx.moveTo(0, doc.tileHeight * 0.5);
        ctx.lineTo(doc.tileWidth, doc.tileHeight * 0.5);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Master Tile crisp label pill above top-left corner
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const labelAnchor = worldToScreen({ x: 0, y: 0 }, cam);
    const labelText = seam50
      ? `Seam Check 50% · ${doc.tileWidth}×${doc.tileHeight}`
      : `Master Tile · ${doc.tileWidth}×${doc.tileHeight}`;
    ctx.font = '600 10px Inter, ui-sans-serif, system-ui, sans-serif';
    const textW = ctx.measureText(labelText).width;
    const pillW = textW + 14;
    const pillH = 20;
    const pillX = Math.max(8, labelAnchor.x);
    const pillY = Math.max(8, labelAnchor.y - pillH - 6);
    ctx.fillStyle = 'rgba(13, 19, 28, 0.92)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a5f3fc';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillX + 7, pillY + pillH * 0.5);
    ctx.restore();

    // Logical World overlays (User Guides, Smart Guides, Phantoms, Marquee, Tool Gizmos) shifted by seamShift
    ctx.save();
    ctx.translate(shift.x, shift.y);

    // User draggable guides from rulers
    if (doc.guides && doc.guides.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
      ctx.lineWidth = 1 / cam.zoom;
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
      for (const g of doc.guides) {
        ctx.beginPath();
        if (g.axis === 'x') {
          ctx.moveTo(g.position, -doc.tileHeight * 2);
          ctx.lineTo(g.position, doc.tileHeight * 3);
        } else {
          ctx.moveTo(-doc.tileWidth * 2, g.position);
          ctx.lineTo(doc.tileWidth * 3, g.position);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    const snapGuides = this.callbacks.getSnapGuides();
    if (snapGuides.length > 0) {
      const invZoom = 1 / cam.zoom;
      ctx.save();
      ctx.lineWidth = 1 * invZoom;
      for (const g of snapGuides) {
        const isCyan = g.kind === 'tile' || g.kind === 'user-guide';
        ctx.strokeStyle = isCyan ? '#22d3ee' : '#e879f9';
        ctx.setLineDash(
          g.kind === 'tangent' || g.kind === 'perpendicular'
            ? [4 * invZoom, 3 * invZoom]
            : [],
        );
        ctx.beginPath();
        if (g.p1 && g.p2) {
          ctx.moveTo(g.p1.x, g.p1.y);
          ctx.lineTo(g.p2.x, g.p2.y);
        } else if (g.axis === 'x') {
          ctx.moveTo(g.value, -doc.tileHeight * 1.5);
          ctx.lineTo(g.value, doc.tileHeight * 2.5);
        } else {
          ctx.moveTo(-doc.tileWidth * 1.5, g.value);
          ctx.lineTo(doc.tileWidth * 2.5, g.value);
        }
        ctx.stroke();

        if (g.snapPoint) {
          const xs = 3.5 * invZoom;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(g.snapPoint.x - xs, g.snapPoint.y - xs);
          ctx.lineTo(g.snapPoint.x + xs, g.snapPoint.y + xs);
          ctx.moveTo(g.snapPoint.x + xs, g.snapPoint.y - xs);
          ctx.lineTo(g.snapPoint.x - xs, g.snapPoint.y + xs);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Real-time Phantom Mirror Cursors across symmetry transforms (SPEC_V2_OVERHAUL §A.1.2)
    if (this.hoverWorldPos && doc.symmetry.mode !== 'none') {
      const phantoms = computePhantomMirrorPoints(
        this.hoverWorldPos,
        doc.symmetry,
        doc.tileWidth,
        doc.tileHeight,
      );
      if (phantoms.length > 0) {
        const invZoom = 1 / cam.zoom;
        const arm = 5.5 * invZoom;
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#e879f9';
        ctx.fillStyle = '#e879f9';
        ctx.lineWidth = 1.25 * invZoom;
        for (const pt of phantoms) {
          ctx.beginPath();
          ctx.moveTo(pt.x - arm, pt.y);
          ctx.lineTo(pt.x + arm, pt.y);
          ctx.moveTo(pt.x, pt.y - arm);
          ctx.lineTo(pt.x, pt.y + arm);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2 * invZoom, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    const marquee = this.callbacks.getMarqueeRect();
    if (marquee) {
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.25 / cam.zoom;
      ctx.fillRect(marquee.x, marquee.y, marquee.width, marquee.height);
      ctx.strokeRect(marquee.x, marquee.y, marquee.width, marquee.height);
      ctx.restore();
    }

    this.toolManager.renderOverlay(ctx, cam);

    ctx.restore(); // end seamShift Logical World translation

    ctx.restore();

    // Cursor Telemetry HUD floating pill (SPEC_V2_OVERHAUL §A.1.5)
    if (this.telemetryText && this.telemetryScreenPos) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const padX = 7;
      const pillH = 20;
      const textW = ctx.measureText(this.telemetryText).width;
      const pillW = textW + padX * 2;
      const px = Math.min(
        this.cssWidth - pillW - 6,
        Math.max(6, this.telemetryScreenPos.x + 16),
      );
      const py = Math.min(
        this.cssHeight - pillH - 6,
        Math.max(6, this.telemetryScreenPos.y + 18),
      );
      ctx.fillStyle = 'rgba(15, 17, 23, 0.85)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.telemetryText, px + padX, py + pillH * 0.5);
      ctx.restore();
    }
  }
}
