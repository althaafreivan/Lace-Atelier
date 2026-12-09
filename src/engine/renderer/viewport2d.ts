import type { DocumentStore } from '../document/documentStore';
import type {
  BezierAnchor,
  BooleanOp,
  Camera2D,
  DocumentState,
  NodeId,
  PathNode,
  SceneNode,
  Vec2,
} from '../document/schema';
import {
  getPreviewTileOffsets,
  getSymmetryAxes,
  getSymmetryMatrices,
  getWrapOffsets,
} from '../geometry/symmetry';
import {
  applyMatrixToPoint,
  computePathLocalBBox,
  getNodeWorldMatrix,
  invertMatrix,
  multiplyMatrix,
  padBBox,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from '../geometry/transform';

export const HIT_RADIUS_SCREEN_PX = 9;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 32;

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

function traceSubPath(
  ctx: CanvasRenderingContext2D,
  anchors: BezierAnchor[],
  closed: boolean,
): void {
  if (anchors.length === 0) return;
  const first = anchors[0];
  ctx.moveTo(first.pos.x, first.pos.y);

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    ctx.bezierCurveTo(
      prev.pos.x + prev.handleOut.x,
      prev.pos.y + prev.handleOut.y,
      curr.pos.x + curr.handleIn.x,
      curr.pos.y + curr.handleIn.y,
      curr.pos.x,
      curr.pos.y,
    );
  }

  if (closed && anchors.length > 1) {
    const last = anchors[anchors.length - 1];
    ctx.bezierCurveTo(
      last.pos.x + last.handleOut.x,
      last.pos.y + last.handleOut.y,
      first.pos.x + first.handleIn.x,
      first.pos.y + first.handleIn.y,
      first.pos.x,
      first.pos.y,
    );
    ctx.closePath();
  }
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

export interface Viewport2DCallbacks {
  getCamera: () => Camera2D;
  setCamera: (camera: Camera2D) => void;
  getSelectedIds: () => NodeId[];
  setSelectedIds: (ids: NodeId[]) => void;
  onCursorMove?: (tilePos: Vec2 | null) => void;
}

export class Viewport2D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly store: DocumentStore;
  private readonly callbacks: Viewport2DCallbacks;

  private readonly tileBuffer: HTMLCanvasElement;
  private readonly tileBufferCtx: CanvasRenderingContext2D;
  private readonly masterOverlayBuffer: HTMLCanvasElement;
  private readonly masterOverlayCtx: CanvasRenderingContext2D;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private dirty = true;
  private dpr = 1;
  private cssWidth = 800;
  private cssHeight = 600;

  private spaceDown = false;
  private dragMode: 'none' | 'pan' | 'move-node' = 'none';
  private activePointerId: number | null = null;
  private lastScreenPos: Vec2 = { x: 0, y: 0 };
  private dragStartWorld: Vec2 = { x: 0, y: 0 };
  private dragInitialTransforms: Record<NodeId, { x: number; y: number }> = {};
  private dragCoalesceKey = '';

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

    this.attachEvents();
    this.updateCanvasSize();
    this.fitMasterTile();
    this.unsubscribeStore = this.store.subscribe(() => {
      if (this.store.consumeDirtyFlag('canvas2d')) {
        this.requestRender();
      }
    });
    this.startLoop();
  }

  public requestRender(): void {
    this.dirty = true;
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
      this.updateCanvasSize();
      this.requestRender();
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
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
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
      this.masterOverlayBuffer.width = pixelW;
      this.masterOverlayBuffer.height = pixelH;
    }
  }

  private getCanvasLocalPos(e: PointerEvent | WheelEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && !this.isTextInputFocused(e.target)) {
      this.spaceDown = true;
      this.canvas.style.cursor = 'grab';
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spaceDown = false;
      if (this.dragMode !== 'pan') {
        this.canvas.style.cursor = 'default';
      }
    }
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
    const local = this.getCanvasLocalPos(e);
    this.lastScreenPos = local;

    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.dragMode = 'pan';
      this.activePointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (e.button !== 0) return;

    const cam = this.callbacks.getCamera();
    const worldPos = screenToWorld(local, cam);
    const hitId = this.hitTestNodes(worldPos, getHitRadiusWorld(cam));

    if (hitId) {
      const currentSel = this.callbacks.getSelectedIds();
      let nextSel = currentSel;
      if (e.shiftKey) {
        nextSel = currentSel.includes(hitId)
          ? currentSel.filter((id) => id !== hitId)
          : [...currentSel, hitId];
      } else if (!currentSel.includes(hitId)) {
        nextSel = [hitId];
      }
      this.callbacks.setSelectedIds(nextSel);

      const doc = this.store.getDocument();
      const movableIds = nextSel.filter((id) => {
        const node = doc.nodes[id];
        return node !== undefined && !node.locked;
      });
      if (movableIds.length > 0) {
        this.dragMode = 'move-node';
        this.activePointerId = e.pointerId;
        this.dragStartWorld = worldPos;
        this.dragInitialTransforms = {};
        for (const id of movableIds) {
          const n = doc.nodes[id];
          if (n) {
            this.dragInitialTransforms[id] = { x: n.transform.x, y: n.transform.y };
          }
        }
        this.dragCoalesceKey = `move:${movableIds.join(',')}`;
        this.store.beginTransaction(
          movableIds.length > 1 ? `Move ${movableIds.length} Layers` : `Move ${doc.nodes[movableIds[0]]?.name ?? 'Layer'}`,
          currentSel,
          this.dragCoalesceKey,
        );
        this.canvas.setPointerCapture(e.pointerId);
      }
      this.requestRender();
    } else {
      this.callbacks.setSelectedIds([]);
      this.requestRender();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const local = this.getCanvasLocalPos(e);
    const cam = this.callbacks.getCamera();
    const worldPos = screenToWorld(local, cam);
    this.callbacks.onCursorMove?.(worldPos);

    if (this.dragMode === 'pan' && e.pointerId === this.activePointerId) {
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

    if (this.dragMode === 'move-node' && e.pointerId === this.activePointerId) {
      const dx = worldPos.x - this.dragStartWorld.x;
      const dy = worldPos.y - this.dragStartWorld.y;
      this.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(this.dragInitialTransforms)) {
          const node = draft.nodes[id];
          if (node) {
            node.transform.x = orig.x + dx;
            node.transform.y = orig.y + dy;
          }
        }
      });
      this.requestRender();
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    if (this.dragMode === 'move-node') {
      this.store.commitTransaction(this.callbacks.getSelectedIds());
    }

    this.dragMode = 'none';
    this.activePointerId = null;
    this.dragInitialTransforms = {};
    this.canvas.style.cursor = this.spaceDown ? 'grab' : 'default';
    this.requestRender();
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }
    if (this.dragMode === 'move-node' && this.store.getHistoryManager().isTransactionActive()) {
      this.store.abortTransaction();
    }
    this.dragMode = 'none';
    this.activePointerId = null;
    this.dragInitialTransforms = {};
    this.canvas.style.cursor = 'default';
    this.requestRender();
  };

  private hitTestNodes(worldPos: Vec2, hitRadiusWorld: number): NodeId | null {
    const doc = this.store.getDocument();
    const symMatrices = getSymmetryMatrices(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    const localPoint = {
      x: ((worldPos.x % doc.tileWidth) + doc.tileWidth) % doc.tileWidth,
      y: ((worldPos.y % doc.tileHeight) + doc.tileHeight) % doc.tileHeight,
    };

    const candidates = worldPos.x >= 0 && worldPos.x <= doc.tileWidth && worldPos.y >= 0 && worldPos.y <= doc.tileHeight
      ? [worldPos]
      : [worldPos, localPoint];

    for (let i = doc.rootIds.length - 1; i >= 0; i--) {
      const id = doc.rootIds[i];
      const node = doc.nodes[id];
      if (!node || !node.visible) continue;
      const bbox = this.getNodeLocalBBox(node);
      if (!bbox) continue;
      const nodeWorld = getNodeWorldMatrix(node, doc.nodes);

      for (const symM of symMatrices) {
        const combined = multiplyMatrix(symM, nodeWorld);
        const symBBox = transformBBox(bbox, combined);
        const wraps = getWrapOffsets(symBBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
        for (const wOff of wraps) {
          const finalMat = multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined);
          const inv = invertMatrix(finalMat);
          if (!inv) continue;
          const padded = padBBox(bbox, hitRadiusWorld);
          for (const testPt of candidates) {
            const pLocal = applyMatrixToPoint(inv, testPt);
            if (
              pLocal.x >= padded.minX &&
              pLocal.x <= padded.maxX &&
              pLocal.y >= padded.minY &&
              pLocal.y <= padded.maxY
            ) {
              return node.id;
            }
          }
        }
      }
    }
    return null;
  }

  private getNodeLocalBBox(node: SceneNode): BBox | null {
    if (node.type === 'path') {
      return computePathLocalBBox(node);
    }
    return null;
  }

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

  private renderMasterTileToBuffer(doc: DocumentState, scale: number): void {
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
    this.renderTileContent(ctx, doc);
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

    if (node.type !== 'path') return;

    const localBBox = computePathLocalBBox(node);
    const nodeWorld = getNodeWorldMatrix(node, doc.nodes);

    for (const symM of symMatrices) {
      const symCombined = multiplyMatrix(symM, nodeWorld);
      const symBBox = transformBBox(localBBox, symCombined);
      const wraps = getWrapOffsets(symBBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);

      for (const wOff of wraps) {
        const finalMat = multiplyMatrix(translateMatrix(wOff.x, wOff.y), symCombined);
        this.drawPathNode(ctx, node, finalMat);
      }
    }
  }

  private drawPathNode(
    ctx: CanvasRenderingContext2D,
    node: PathNode,
    matrix: Mat2D,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = booleanOpToCompositeOp(node.booleanOp);
    ctx.globalAlpha = node.style.opacity;
    ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

    ctx.beginPath();
    traceSubPath(ctx, node.anchors, node.closed);
    if (node.subPaths) {
      for (const sp of node.subPaths) {
        traceSubPath(ctx, sp.anchors, sp.closed);
      }
    }

    if (node.style.fillEnabled) {
      ctx.fillStyle = node.booleanOp === 'subtract' ? '#000000' : node.style.fillColor;
      ctx.fill();
    }
    if (node.style.strokeEnabled && node.style.strokeWidth > 0) {
      ctx.strokeStyle = node.booleanOp === 'subtract' ? '#000000' : node.style.strokeColor;
      ctx.lineWidth = node.style.strokeWidth;
      ctx.lineCap = node.style.strokeCap;
      ctx.lineJoin = node.style.strokeJoin;
      ctx.stroke();
    }
    ctx.restore();
  }

  private render(): void {
    const doc = this.store.getDocument();
    const cam = this.callbacks.getCamera();
    const ctx = this.ctx;
    const pixelW = this.canvas.width;
    const pixelH = this.canvas.height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, pixelW, pixelH);

    // Prepare cached Master Tile raster for ghost tiles & fast zoomed-out rendering
    const bufferScale = Math.min(2, Math.max(0.5, cam.zoom * this.dpr));
    this.renderMasterTileToBuffer(doc, bufferScale);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(cam.panX, cam.panY);
    ctx.scale(cam.zoom, cam.zoom);

    const previewTiles = getPreviewTileOffsets(doc.symmetry, doc.tileWidth, doc.tileHeight);

    // Draw tile backgrounds and ghost tiles
    for (const tile of previewTiles) {
      ctx.save();
      ctx.fillStyle = tile.isMaster ? '#14151c' : '#101116';
      ctx.fillRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);

      if (!tile.isMaster) {
        ctx.globalAlpha = doc.symmetry.ghostOpacity;
        ctx.drawImage(this.tileBuffer, tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      }
      ctx.restore();
    }

    // Draw crisp Master Tile into isolated viewport-space overlay buffer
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
    this.renderTileContent(mCtx, doc);
    mCtx.restore();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.masterOverlayBuffer, 0, 0);
    ctx.restore();

    // Draw ghost tile borders
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1 / cam.zoom;
    for (const tile of previewTiles) {
      if (!tile.isMaster) {
        ctx.strokeRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      }
    }

    // Draw Master Tile grid (subtle)
    const gridStep = 64;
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

    // Draw symmetry axes inside Master Tile
    if (doc.symmetry.showAxes) {
      const axes = getSymmetryAxes(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
      ctx.save();
      ctx.setLineDash([8 / cam.zoom, 6 / cam.zoom]);
      ctx.lineWidth = 1.5 / cam.zoom;
      for (const axis of axes) {
        ctx.strokeStyle =
          axis.kind === 'mirror'
            ? 'rgba(167, 139, 250, 0.65)'
            : axis.kind === 'glide'
              ? 'rgba(56, 189, 248, 0.65)'
              : 'rgba(244, 114, 182, 0.55)';
        ctx.beginPath();
        ctx.moveTo(axis.x1, axis.y1);
        ctx.lineTo(axis.x2, axis.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Master Tile crisp border
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.strokeRect(0, 0, doc.tileWidth, doc.tileHeight);

    // Selected node bounding box highlight
    const selectedIds = this.callbacks.getSelectedIds();
    for (const selId of selectedIds) {
      const node = doc.nodes[selId];
      if (!node || !node.visible) continue;
      const localBBox = this.getNodeLocalBBox(node);
      if (!localBBox) continue;
      const worldBBox = transformBBox(localBBox, getNodeWorldMatrix(node, doc.nodes));
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.strokeRect(
        worldBBox.minX,
        worldBBox.minY,
        worldBBox.maxX - worldBBox.minX,
        worldBBox.maxY - worldBBox.minY,
      );
      ctx.restore();
    }

    ctx.restore();
  }
}
