import type { DocumentStore } from '../document/documentStore';
import {
  resolvePatternDomain,
  type ActiveTool,
  type Camera2D,
  type DocumentState,
  type NodeId,
  type SkirtParams,
  type SnapConfig,
  type SnapGuide,
  type SymmetryConfig,
  type Vec2,
} from '../document/schema';
import { SpatialIndex } from '../geometry/spatialIndex';
import {
  getPreviewTileOffsets,
  getSymmetryAxes,
  getSymmetryMatrices,
  getWrapAxes,
} from '../geometry/symmetry';
import {
  getSeamShift,
  viewWorldToLogicalWorld,
  wrapModulo,
} from '../geometry/toroidal';
import { applyMatrixToPoint } from '../geometry/transform';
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
import { SemanticCompositor } from './semanticCompositor';
import {
  computeZoomBucket,
  TileBitmapCache,
  ZOOM_SETTLE_DEBOUNCE_MS,
  ZoomSettleScheduler,
  type SymbolCacheStats,
  type TileCacheStats,
} from './tileCache';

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
  isHandPanActive?: () => boolean;
  onOpenContextMenu?: (payload: {
    x: number;
    y: number;
    target:
      | { kind: 'canvas'; worldPos: Vec2 }
      | { kind: 'node'; nodeIds: NodeId[]; worldPos: Vec2 };
  }) => void;
}

export interface Viewport2DPerfStats {
  tileCache: TileCacheStats;
  symbolCache: SymbolCacheStats;
  settledZoomBucket: number;
  isInteractiveDragProxy: boolean;
}

export class Viewport2D {
  private readonly patternCanvas: HTMLCanvasElement;
  private readonly patternCtx: CanvasRenderingContext2D;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D;
  private readonly store: DocumentStore;
  private readonly callbacks: Viewport2DCallbacks;
  private readonly spatialIndex = new SpatialIndex();
  private readonly toolManager: ToolManager;

  private readonly tileCache = new TileBitmapCache();
  private readonly zoomScheduler = new ZoomSettleScheduler(ZOOM_SETTLE_DEBOUNCE_MS);
  private readonly semanticCompositor = new SemanticCompositor();

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private patternDirty = true;
  private overlayDirty = true;
  private hasFittedInitial = false;
  private settledZoomBucket = 1;
  private isInteractiveDragProxy = false;
  private botanicalPreviewBitmap: ImageBitmap | null = null;

  private dpr = 1;
  private cssWidth = 800;
  private cssHeight = 600;
  private cachedLeft = 0;
  private cachedTop = 0;

  private modifiers: ModifierState = createEmptyModifiers();
  private panning = false;
  private panPointerId: number | null = null;
  private rightButtonDown = false;
  private rightDownScreenPos: Vec2 = { x: 0, y: 0 };
  private rightDragMoved = false;
  private lastScreenPos: Vec2 = { x: 0, y: 0 };
  private lastWorldPos: Vec2 | null = null;
  private hoverWorldPos: Vec2 | null = null;
  private telemetryText: string | null = null;
  private telemetryScreenPos: Vec2 | null = null;

  constructor(
    patternCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    store: DocumentStore,
    callbacks: Viewport2DCallbacks,
  ) {
    this.patternCanvas = patternCanvas;
    this.overlayCanvas = overlayCanvas;
    const pCtx = patternCanvas.getContext('2d');
    if (!pCtx) {
      throw new Error('Failed to acquire 2D pattern canvas context');
    }
    const oCtx = overlayCanvas.getContext('2d');
    if (!oCtx) {
      throw new Error('Failed to acquire 2D overlay canvas context');
    }
    this.patternCtx = pCtx;
    this.overlayCtx = oCtx;
    this.store = store;
    this.callbacks = callbacks;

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
        requestRender: () => this.requestOverlayRender(),
        capturePointer: (pid) => {
          if (!this.patternCanvas.hasPointerCapture(pid)) {
            this.patternCanvas.setPointerCapture(pid);
          }
        },
        releasePointer: (pid) => {
          if (this.patternCanvas.hasPointerCapture(pid)) {
            this.patternCanvas.releasePointerCapture(pid);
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
    this.updateCanvasMetrics();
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

  public getPerfStats(): Viewport2DPerfStats {
    return {
      tileCache: this.tileCache.getStats(),
      symbolCache: this.semanticCompositor.getSymbolCacheStats(),
      settledZoomBucket: this.settledZoomBucket,
      isInteractiveDragProxy: this.isInteractiveDragProxy,
    };
  }

  public setBotanicalPreviewBitmap(bitmap: ImageBitmap | null): void {
    this.botanicalPreviewBitmap = bitmap;
    this.patternDirty = true;
  }

  public refreshBounds(): void {
    this.updateCanvasMetrics();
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

  public syncHandPan(): void {
    this.updateCursorStyle();
  }

  private updateCursorStyle(): void {
    if (this.panning) {
      this.patternCanvas.style.cursor = 'grabbing';
      return;
    }
    const active = this.callbacks.getActiveTool();
    if (this.modifiers.space || (this.callbacks.isHandPanActive?.() ?? false)) {
      this.patternCanvas.style.cursor = 'grab';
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
      this.patternCanvas.style.cursor = 'crosshair';
      return;
    }
    this.patternCanvas.style.cursor = 'default';
  }

  public requestPatternRender(): void {
    this.patternDirty = true;
  }

  public requestOverlayRender(): void {
    this.overlayDirty = true;
  }

  public requestRender(): void {
    this.patternDirty = true;
    this.overlayDirty = true;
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
    this.zoomScheduler.notifyZoom(nextZoom * this.dpr, (bucket) => {
      this.settledZoomBucket = bucket;
      this.patternDirty = true;
    });
    this.requestRender();
  }

  public setZoom100(): void {
    const doc = this.store.getDocument();
    const panX = (this.cssWidth - doc.tileWidth) * 0.5;
    const panY = (this.cssHeight - doc.tileHeight) * 0.5;
    this.callbacks.setCamera({ panX, panY, zoom: 1 });
    const nextBucket = computeZoomBucket(this.dpr);
    this.settledZoomBucket = nextBucket;
    this.zoomScheduler.setSettledBucket(nextBucket);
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
    const nextBucket = computeZoomBucket(zoom * this.dpr);
    this.settledZoomBucket = nextBucket;
    this.zoomScheduler.setSettledBucket(nextBucket);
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
    this.zoomScheduler.cancel();
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.detachEvents();
  }

  private onWindowResize = (): void => {
    this.updateCanvasMetrics();
  };

  private attachEvents(): void {
    this.resizeObserver = new ResizeObserver(() => {
      const prevW = this.cssWidth;
      const prevH = this.cssHeight;
      this.updateCanvasMetrics();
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
        this.patternDirty = false;
        this.overlayDirty = false;
        this.renderPatternLayer();
        this.renderOverlayLayer();
      } else {
        this.requestRender();
      }
    });
    const hostEl = this.patternCanvas.parentElement?.parentElement ?? this.patternCanvas.parentElement ?? this.patternCanvas;
    this.resizeObserver.observe(hostEl);

    this.patternCanvas.addEventListener('pointerdown', this.onPointerDown);
    this.patternCanvas.addEventListener('pointermove', this.onPointerMove);
    this.patternCanvas.addEventListener('pointerup', this.onPointerUp);
    this.patternCanvas.addEventListener('pointercancel', this.onPointerCancel);
    this.patternCanvas.addEventListener('pointerleave', this.onPointerLeave);
    this.patternCanvas.addEventListener('dblclick', this.onDoubleClick);
    this.patternCanvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.patternCanvas.addEventListener('contextmenu', this.onContextMenu);
    this.patternCanvas.addEventListener('dragover', this.onDragOver);
    this.patternCanvas.addEventListener('drop', this.onDrop);
    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private detachEvents(): void {
    this.patternCanvas.removeEventListener('pointerdown', this.onPointerDown);
    this.patternCanvas.removeEventListener('pointermove', this.onPointerMove);
    this.patternCanvas.removeEventListener('pointerup', this.onPointerUp);
    this.patternCanvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.patternCanvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.patternCanvas.removeEventListener('dblclick', this.onDoubleClick);
    this.patternCanvas.removeEventListener('wheel', this.onWheel);
    this.patternCanvas.removeEventListener('contextmenu', this.onContextMenu);
    this.patternCanvas.removeEventListener('dragover', this.onDragOver);
    this.patternCanvas.removeEventListener('drop', this.onDrop);
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
  }

  private updateCanvasMetrics(): void {
    const rect = (this.patternCanvas.parentElement ?? this.patternCanvas).getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.cachedLeft = rect.left;
    this.cachedTop = rect.top;
    this.cssWidth = Math.max(1, Math.floor(rect.width));
    this.cssHeight = Math.max(1, Math.floor(rect.height));
    const pixelW = Math.max(1, Math.floor(this.cssWidth * this.dpr));
    const pixelH = Math.max(1, Math.floor(this.cssHeight * this.dpr));
    if (this.patternCanvas.width !== pixelW || this.patternCanvas.height !== pixelH) {
      this.patternCanvas.width = pixelW;
      this.patternCanvas.height = pixelH;
      this.patternDirty = true;
    }
    if (this.overlayCanvas.width !== pixelW || this.overlayCanvas.height !== pixelH) {
      this.overlayCanvas.width = pixelW;
      this.overlayCanvas.height = pixelH;
      this.overlayDirty = true;
    }
  }

  private getCanvasLocalPos(e: PointerEvent | WheelEvent | MouseEvent): Vec2 {
    return {
      x: e.clientX - this.cachedLeft,
      y: e.clientY - this.cachedTop,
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
      resolvePatternDomain(doc),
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

  private clampPanBounds(camera: Camera2D): Camera2D {
    const doc = this.store.getDocument();
    const scaledW = doc.tileWidth * camera.zoom;
    const scaledH = doc.tileHeight * camera.zoom;
    const marginX = Math.max(120, this.cssWidth * 0.65);
    const marginY = Math.max(120, this.cssHeight * 0.65);
    const minPanX = -scaledW - marginX;
    const maxPanX = this.cssWidth + marginX;
    const minPanY = -scaledH - marginY;
    const maxPanY = this.cssHeight + marginY;
    return {
      ...camera,
      panX: Math.min(maxPanX, Math.max(minPanX, camera.panX)),
      panY: Math.min(maxPanY, Math.max(minPanY, camera.panY)),
    };
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (this.rightDragMoved) {
      this.rightDragMoved = false;
      return;
    }
    const local = this.getCanvasLocalPos(e);
    const cam = this.callbacks.getCamera();
    const worldPos = this.toLogicalWorld(screenToWorld(local, cam));
    const doc = this.store.getDocument();
    const hitRadius = getHitRadiusWorld(cam);
    const hitId = this.spatialIndex.hitTestPath(doc, worldPos, hitRadius);
    if (hitId) {
      const currentSel = this.callbacks.getSelectedIds();
      const nodeIds = currentSel.includes(hitId) ? currentSel : [hitId];
      if (!currentSel.includes(hitId)) {
        this.callbacks.setSelectedIds([hitId]);
      }
      this.callbacks.onOpenContextMenu?.({
        x: e.clientX,
        y: e.clientY,
        target: { kind: 'node', nodeIds, worldPos },
      });
    } else {
      this.callbacks.onOpenContextMenu?.({
        x: e.clientX,
        y: e.clientY,
        target: { kind: 'canvas', worldPos },
      });
    }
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
    // Fast-path GPU blit immediately during zoom; re-rasterize crisp bucket 140ms after settle
    this.patternDirty = true;
    this.overlayDirty = true;
    this.zoomScheduler.notifyZoom(nextZoom * this.dpr, (bucket) => {
      this.settledZoomBucket = bucket;
      this.patternDirty = true;
    });
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.syncModifiersFromEvent(e);
    const local = this.getCanvasLocalPos(e);
    this.lastScreenPos = local;
    const cam = this.callbacks.getCamera();
    this.lastWorldPos = this.toLogicalWorld(screenToWorld(local, cam));

    if (e.button === 2) {
      this.rightButtonDown = true;
      this.rightDownScreenPos = local;
      this.rightDragMoved = false;
      this.panPointerId = e.pointerId;
      this.patternCanvas.setPointerCapture(e.pointerId);
      return;
    }

    const shouldPan =
      e.button === 1 ||
      (e.button === 0 && (this.modifiers.space || (this.callbacks.isHandPanActive?.() ?? false)));
    if (shouldPan) {
      this.panning = true;
      this.panPointerId = e.pointerId;
      this.patternCanvas.setPointerCapture(e.pointerId);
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

    if (
      this.rightButtonDown &&
      !this.panning &&
      e.pointerId === this.panPointerId &&
      Math.hypot(local.x - this.rightDownScreenPos.x, local.y - this.rightDownScreenPos.y) > 4
    ) {
      this.panning = true;
      this.rightDragMoved = true;
      this.lastScreenPos = local;
      this.updateCursorStyle();
    }

    if (this.panning && e.pointerId === this.panPointerId) {
      const dx = local.x - this.lastScreenPos.x;
      const dy = local.y - this.lastScreenPos.y;
      this.lastScreenPos = local;
      this.callbacks.setCamera(
        this.clampPanBounds({
          ...cam,
          panX: cam.panX + dx,
          panY: cam.panY + dy,
        }),
      );
      // Cache key is pan-independent: fast GPU drawImage blit only
      this.patternDirty = true;
      this.overlayDirty = true;
      return;
    }

    this.toolManager.handlePointerMove(this.toToolEvent(e, e.pointerId));
    if (this.store.getHistoryManager().isTransactionActive()) {
      this.isInteractiveDragProxy = true;
    }
    // Hovering updates ONLY Layer 1 Overlay Canvas (never Layer 0 Pattern Canvas)
    this.requestOverlayRender();
  };

  private onPointerLeave = (): void => {
    this.hoverWorldPos = null;
    this.callbacks.onCursorMove?.(null);
    this.requestOverlayRender();
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.syncModifiersFromEvent(e);
    if (e.button === 2 && this.rightButtonDown && e.pointerId === this.panPointerId) {
      this.rightButtonDown = false;
      this.panning = false;
      this.panPointerId = null;
      if (this.patternCanvas.hasPointerCapture(e.pointerId)) {
        this.patternCanvas.releasePointerCapture(e.pointerId);
      }
      this.updateCursorStyle();
      return;
    }
    if (this.panning && e.pointerId === this.panPointerId) {
      if (this.patternCanvas.hasPointerCapture(e.pointerId)) {
        this.patternCanvas.releasePointerCapture(e.pointerId);
      }
      this.panning = false;
      this.panPointerId = null;
      this.updateCursorStyle();
      return;
    }

    this.toolManager.handlePointerUp(this.toToolEvent(e, e.pointerId));
    if (this.isInteractiveDragProxy) {
      this.isInteractiveDragProxy = false;
      this.patternDirty = true;
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.panning && e.pointerId === this.panPointerId) {
      this.panning = false;
      this.panPointerId = null;
      return;
    }
    this.toolManager.handlePointerUp(this.toToolEvent(e, e.pointerId));
    if (this.isInteractiveDragProxy) {
      this.isInteractiveDragProxy = false;
      this.patternDirty = true;
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    this.toolManager.handleDoubleClick(this.toToolEvent(e, 0));
  };

  private startLoop(): void {
    const tick = () => {
      if (this.patternDirty) {
        this.patternDirty = false;
        this.renderPatternLayer();
      }
      if (this.overlayDirty) {
        this.overlayDirty = false;
        this.renderOverlayLayer();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private buildSeamShiftOffsets(doc: DocumentState, shift: Vec2): Array<{ x: number; y: number }> {
    const W = doc.tileWidth;
    const H = doc.tileHeight;
    const { wrapY } = getWrapAxes(doc.symmetry.mode);
    const domain = resolvePatternDomain(doc);
    const allowY = wrapY || domain === 'pattern-2d';
    const dxOffsets = shift.x > 0 ? [shift.x - W, shift.x] : [0];
    const dyOffsets = allowY && shift.y > 0 ? [shift.y - H, shift.y] : [0];
    const out: Array<{ x: number; y: number }> = [];
    for (const dy of dyOffsets) {
      if (doc.symmetry.mode === 'wall-halfdrop' && Math.abs(dy) > 1e-3 && dy < 0) {
        const halfOffsets = [-W, 0, W].map((k) => shift.x + 0.5 * W + k);
        for (const dx of halfOffsets) {
          out.push({ x: dx, y: dy });
        }
      } else {
        for (const dx of dxOffsets) {
          out.push({ x: dx, y: dy });
        }
      }
    }
    return out;
  }

  /**
   * Layer 0 — Pattern Canvas Layer:
   * Only re-rasterizes the canonical Master Tile when docRevision, domain, symmetry,
   * seamOffset50, settled zoom bucket, or preview quality changes. Pan & zoom blit via drawImage.
   */
  private renderPatternLayer(): void {
    const pixelW = this.patternCanvas.width;
    const pixelH = this.patternCanvas.height;
    if (pixelW <= 1 || pixelH <= 1) return;

    const doc = this.store.getDocument();
    const cam = this.callbacks.getCamera();
    const seam50 = this.callbacks.getSeamOffset50?.() ?? false;
    const domain = resolvePatternDomain(doc);
    const shift = getSeamShift(
      seam50,
      doc.symmetry.mode,
      doc.tileWidth,
      doc.tileHeight,
      domain,
    );
    const previewQuality = this.isInteractiveDragProxy ? 'interactive-proxy' : 'full';
    const zoomBucket =
      previewQuality === 'interactive-proxy'
        ? computeZoomBucket(this.settledZoomBucket, 'interactive-proxy')
        : this.settledZoomBucket;

    this.tileCache.ensureTile({
      doc,
      docRevision: this.store.getGeometryRevision(),
      seamOffset50: seam50,
      zoomBucket,
      previewQuality,
      shiftOffsets: this.buildSeamShiftOffsets(doc, shift),
      compositor: this.semanticCompositor,
    });

    const previewTiles = getPreviewTileOffsets(doc.symmetry, doc.tileWidth, doc.tileHeight);
    this.tileCache.blitTilesToCanvas(this.patternCtx, {
      doc,
      camera: cam,
      dpr: this.dpr,
      viewportCssWidth: this.cssWidth,
      viewportCssHeight: this.cssHeight,
      previewTiles,
      backgroundFill: '#0c0c10',
    });

    if (this.botanicalPreviewBitmap) {
      const ctx = this.patternCtx;
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.translate(cam.panX, cam.panY);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.drawImage(this.botanicalPreviewBitmap, 0, 0, doc.tileWidth, doc.tileHeight);
      ctx.restore();
    }
  }

  /**
   * Layer 1 — Interactive Overlay Canvas Layer:
   * Lightweight transparent pass for guides, selection boxes, handles, phantom cursors, and HUD.
   */
  private renderOverlayLayer(): void {
    const pixelW = this.overlayCanvas.width;
    const pixelH = this.overlayCanvas.height;
    if (pixelW <= 1 || pixelH <= 1) return;

    const doc = this.store.getDocument();
    const cam = this.callbacks.getCamera();
    const ctx = this.overlayCtx;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setLineDash([]);
    ctx.clearRect(0, 0, pixelW, pixelH);

    const seam50 = this.callbacks.getSeamOffset50?.() ?? false;
    const domain = resolvePatternDomain(doc);
    const shift = getSeamShift(
      seam50,
      doc.symmetry.mode,
      doc.tileWidth,
      doc.tileHeight,
      domain,
    );
    const showHem = (this.callbacks.getShowHemLine?.() ?? true) && domain === 'trim-1d';

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(cam.panX, cam.panY);
    ctx.scale(cam.zoom, cam.zoom);

    const previewTiles = getPreviewTileOffsets(doc.symmetry, doc.tileWidth, doc.tileHeight);

    // Ghost tile boundaries (with clear staggered brick framing & alignment ticks in half-drop)
    ctx.save();
    ctx.lineWidth = 1 / cam.zoom;
    const isHalfDrop = doc.symmetry.mode === 'wall-halfdrop';
    if (isHalfDrop) {
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
    }
    for (const tile of previewTiles) {
      if (tile.isMaster) continue;
      const isOddRow = Math.abs(tile.ky % 2) === 1;
      ctx.strokeStyle =
        isHalfDrop && isOddRow
          ? 'rgba(34, 211, 238, 0.24)'
          : 'rgba(255, 255, 255, 0.1)';
      ctx.strokeRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      if (isHalfDrop && isOddRow) {
        const midX = tile.x + doc.tileWidth * 0.5;
        const tick = 8 / cam.zoom;
        ctx.beginPath();
        ctx.moveTo(midX, tile.y - tick);
        ctx.lineTo(midX, tile.y + tick);
        ctx.moveTo(midX, tile.y + doc.tileHeight - tick);
        ctx.lineTo(midX, tile.y + doc.tileHeight + tick);
        ctx.stroke();
      }
    }
    ctx.restore();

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

    // Symmetry Axes (Magenta #E879F9 dashed 4,4, clipped cleanly under seamShift)
    if (doc.symmetry.showAxes) {
      const axes = getSymmetryAxes(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
      if (axes.length > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, doc.tileWidth, doc.tileHeight);
        ctx.clip();
        ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
        ctx.lineWidth = 1.5 / cam.zoom;
        for (const axis of axes) {
          ctx.strokeStyle =
            axis.kind === 'diagonal'
              ? 'rgba(232, 121, 249, 0.56)'
              : 'rgba(232, 121, 249, 0.76)';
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
            const dxList = shift.x > 0 ? [-doc.tileWidth + shift.x, shift.x] : [0];
            const dyList = shift.y > 0 ? [-doc.tileHeight + shift.y, shift.y] : [0];
            for (const dy of dyList) {
              for (const dx of dxList) {
                ctx.moveTo(axis.x1 + dx, axis.y1 + dy);
                ctx.lineTo(axis.x2 + dx, axis.y2 + dy);
              }
            }
          }
          ctx.stroke();
        }
        if (doc.symmetry.mode === 'wall-p4m') {
          const cx = wrapModulo(doc.tileWidth * 0.5 + shift.x, doc.tileWidth);
          const cy = wrapModulo(doc.tileHeight * 0.5 + shift.y, doc.tileHeight);
          ctx.setLineDash([]);
          ctx.strokeStyle = 'rgba(232, 121, 249, 0.45)';
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(doc.tileWidth, doc.tileHeight) * 0.04, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Hem Line Guide (Gold #F59E0B dashed) only in 1D Trim mode
    if (showHem) {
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

      if (shift.x > 0 && shift.y > 0) {
        const jx = doc.tileWidth * 0.5;
        const jy = doc.tileHeight * 0.5;
        const invZoom = 1 / cam.zoom;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(jx, jy, 10 * invZoom, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = `600 ${Math.round(10 * invZoom)}px ui-monospace, monospace`;
        ctx.fillStyle = '#22d3ee';
        ctx.fillText('Y', jx + 6 * invZoom, 14 * invZoom);
        ctx.fillText('X', 8 * invZoom, jy - 6 * invZoom);
      }
    }
    ctx.restore();

    // Master Tile crisp label pill above top-left corner
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const labelAnchor = worldToScreen({ x: 0, y: 0 }, cam);
    const labelText = seam50
      ? shift.y > 0
        ? `Seam Check 50% (4-Corner) · ${doc.tileWidth}×${doc.tileHeight}`
        : `Seam Check 50% · ${doc.tileWidth}×${doc.tileHeight}`
      : `${domain === 'pattern-2d' ? '2D Tile' : 'Master Tile'} · ${doc.tileWidth}×${doc.tileHeight}`;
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
