import type {
  Camera2D,
  DocumentState,
  PatternDomain,
  SymmetryMode,
} from '../document/schema';
import { resolvePatternDomain } from '../document/schema';

export const ZOOM_SETTLE_DEBOUNCE_MS = 140;
export const MAX_TILE_CACHE_EDGE = 2048;
export const SYMBOL_CACHE_MAX_ENTRIES = 64;
export const SYMBOL_CACHE_MAX_BYTES = 48 * 1024 * 1024; // 48 MB

export type TilePreviewQuality = 'full' | 'interactive-proxy';
export type SymbolScaleBucket = 0.5 | 1 | 2;

export interface CacheCanvasBuffer {
  canvas: CanvasImageSource;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  resize: (width: number, height: number) => void;
}

export type CacheBufferFactory = (width: number, height: number) => CacheCanvasBuffer;

export function createDefaultCacheBuffer(width: number, height: number): CacheCanvasBuffer {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(safeW, safeH);
    const offCtx = offscreen.getContext('2d');
    if (offCtx) {
      return {
        canvas: offscreen,
        ctx: offCtx,
        width: safeW,
        height: safeH,
        resize(nextW: number, nextH: number) {
          const w = Math.max(1, Math.round(nextW));
          const h = Math.max(1, Math.round(nextH));
          if (offscreen.width !== w || offscreen.height !== h) {
            offscreen.width = w;
            offscreen.height = h;
          }
          this.width = w;
          this.height = h;
        },
      };
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for tile cache');
  }
  return {
    canvas,
    ctx,
    width: safeW,
    height: safeH,
    resize(nextW: number, nextH: number) {
      const w = Math.max(1, Math.round(nextW));
      const h = Math.max(1, Math.round(nextH));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      this.width = w;
      this.height = h;
    },
  };
}

export interface TileCacheKeyInput {
  docRevision: number;
  tileWidth: number;
  tileHeight: number;
  patternDomain: PatternDomain;
  symmetryMode: SymmetryMode;
  seamOffset50: boolean;
  zoomBucket: number;
  previewQuality: TilePreviewQuality;
}

export function computeZoomBucket(
  effectiveScale: number,
  quality: TilePreviewQuality = 'full',
): number {
  const safeScale = Number.isFinite(effectiveScale) && effectiveScale > 0 ? effectiveScale : 1;
  if (quality === 'interactive-proxy') {
    return safeScale <= 0.6 ? 0.5 : 1;
  }
  if (safeScale <= 0.6) return 0.5;
  if (safeScale <= 1.15) return 1.0;
  if (safeScale <= 1.65) return 1.5;
  if (safeScale <= 2.65) return 2.0;
  if (safeScale <= 4.2) return 3.0;
  return 4.0;
}

export function computeTileBufferDimensions(
  tileWidth: number,
  tileHeight: number,
  zoomBucket: number,
  maxEdge = MAX_TILE_CACHE_EDGE,
): { width: number; height: number; effectiveScale: number } {
  const safeW = Number.isFinite(tileWidth) && tileWidth > 0 ? tileWidth : 1024;
  const safeH = Number.isFinite(tileHeight) && tileHeight > 0 ? tileHeight : 512;
  const safeBucket = Number.isFinite(zoomBucket) && zoomBucket > 0 ? zoomBucket : 1;
  const safeMaxEdge = Number.isFinite(maxEdge) && maxEdge >= 64 ? Math.floor(maxEdge) : MAX_TILE_CACHE_EDGE;

  const maxDim = Math.max(safeW, safeH);
  const clampedScale = Math.min(safeBucket, safeMaxEdge / maxDim);
  const width = Math.max(1, Math.min(safeMaxEdge, Math.round(safeW * clampedScale)));
  const height = Math.max(1, Math.min(safeMaxEdge, Math.round(safeH * clampedScale)));
  return {
    width,
    height,
    effectiveScale: clampedScale,
  };
}

/**
 * Deterministic hash/revision key for the canonical Master Tile bitmap.
 * Intentionally excludes panX, panY, continuous zoom, hover, selection, and UI toggles
 * so panning/hovering never invalidates or re-rasterizes Layer 0.
 */
export function computeTileCacheKey(input: TileCacheKeyInput): string {
  return [
    `r${input.docRevision}`,
    `w${Math.round(input.tileWidth)}`,
    `h${Math.round(input.tileHeight)}`,
    input.patternDomain,
    input.symmetryMode,
    input.seamOffset50 ? 's1' : 's0',
    `z${input.zoomBucket}`,
    input.previewQuality,
  ].join('|');
}

export function sanitizeCameraForBlit(
  camera: Camera2D,
  dpr: number,
): { panX: number; panY: number; zoom: number; dpr: number } {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(4, dpr) : 1;
  const safeZoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const safePanX = Number.isFinite(camera.panX) ? camera.panX : 0;
  const safePanY = Number.isFinite(camera.panY) ? camera.panY : 0;
  return {
    panX: safePanX,
    panY: safePanY,
    zoom: safeZoom,
    dpr: safeDpr,
  };
}

/**
 * Returns a strictly finite 2D affine matrix `[scale, 0, 0, scale, tx, ty]`
 * mapping Tile Space to Layer 0 backing pixel coordinates.
 */
export function computeSafeBlitMatrix(
  camera: Camera2D,
  dpr: number,
): [number, number, number, number, number, number] {
  const safe = sanitizeCameraForBlit(camera, dpr);
  const scale = safe.zoom * safe.dpr;
  const tx = safe.panX * safe.dpr;
  const ty = safe.panY * safe.dpr;
  return [
    Number.isFinite(scale) ? scale : 1,
    0,
    0,
    Number.isFinite(scale) ? scale : 1,
    Number.isFinite(tx) ? tx : 0,
    Number.isFinite(ty) ? ty : 0,
  ];
}

export class ZoomSettleScheduler {
  private readonly debounceMs: number;
  private settledBucket = 1;
  private pendingBucket: number | null = null;
  private timerId: ReturnType<typeof setTimeout> | null = null;

  constructor(debounceMs = ZOOM_SETTLE_DEBOUNCE_MS) {
    this.debounceMs = Math.max(0, debounceMs);
  }

  public setSettledBucket(bucket: number): void {
    const safe = Number.isFinite(bucket) && bucket > 0 ? bucket : 1;
    this.settledBucket = safe;
    this.pendingBucket = null;
    this.cancel();
  }

  public getSettledBucket(): number {
    return this.settledBucket;
  }

  public isPending(): boolean {
    return this.timerId !== null;
  }

  public notifyZoom(
    effectiveScale: number,
    onSettle: (bucket: number) => void,
    quality: TilePreviewQuality = 'full',
  ): void {
    const targetBucket = computeZoomBucket(effectiveScale, quality);
    this.pendingBucket = targetBucket;
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
    }
    this.timerId = setTimeout(() => {
      this.timerId = null;
      const nextBucket = this.pendingBucket;
      this.pendingBucket = null;
      if (nextBucket !== null && nextBucket !== this.settledBucket) {
        this.settledBucket = nextBucket;
        onSettle(nextBucket);
      }
    }, this.debounceMs);
  }

  public cancel(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.pendingBucket = null;
  }
}

export function quantizeSymbolScaleBucket(scale: number): SymbolScaleBucket {
  if (!Number.isFinite(scale) || scale <= 0.7) return 0.5;
  if (scale <= 1.4) return 1;
  return 2;
}

export interface SymbolCacheEntry<TBuffer> {
  buf: TBuffer;
  minX: number;
  minY: number;
  scale: SymbolScaleBucket;
  bytes: number;
}

export interface SymbolCacheStats {
  entries: number;
  totalBytes: number;
  maxEntries: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

export class SymbolBitmapLRUCache<TBuffer> {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly map = new Map<string, SymbolCacheEntry<TBuffer>>();
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(
    maxEntries = SYMBOL_CACHE_MAX_ENTRIES,
    maxBytes = SYMBOL_CACHE_MAX_BYTES,
  ) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
    this.maxBytes = Math.max(1, Math.floor(maxBytes));
  }

  public get(key: string): SymbolCacheEntry<TBuffer> | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    // Refresh recency (move to tail of Map insertion order)
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  public set(key: string, entry: SymbolCacheEntry<TBuffer>): boolean {
    if (!Number.isFinite(entry.bytes) || entry.bytes <= 0 || entry.bytes > this.maxBytes) {
      return false;
    }
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.map.delete(key);
    }

    while (
      this.map.size >= this.maxEntries ||
      this.totalBytes + entry.bytes > this.maxBytes
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldest) {
        this.totalBytes -= oldest.bytes;
      }
      this.evictions += 1;
    }

    this.map.set(key, entry);
    this.totalBytes += entry.bytes;
    return true;
  }

  public clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }

  public getStats(): SymbolCacheStats {
    return {
      entries: this.map.size,
      totalBytes: this.totalBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

export interface TileRasterizerTarget {
  renderTile: (params: {
    doc: DocumentState;
    targetColorCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    bufferWidth: number;
    bufferHeight: number;
    shiftOffsets?: Array<{ x: number; y: number }>;
  }) => void;
}

export interface PreviewTilePlacement {
  x: number;
  y: number;
  kx: number;
  ky: number;
  isMaster: boolean;
}

export interface TileCacheStats {
  rasterCount: number;
  blitCount: number;
  lastKey: string | null;
  lastZoomBucket: number;
  bufferWidth: number;
  bufferHeight: number;
}

export class TileBitmapCache {
  private readonly makeBuffer: CacheBufferFactory;
  private readonly maxEdge: number;
  private buffer: CacheCanvasBuffer | null = null;
  private lastKey: string | null = null;
  private lastZoomBucket = 1;
  private rasterCount = 0;
  private blitCount = 0;

  constructor(
    createBuffer: CacheBufferFactory = createDefaultCacheBuffer,
    maxEdge = MAX_TILE_CACHE_EDGE,
  ) {
    this.makeBuffer = createBuffer;
    this.maxEdge = maxEdge;
  }

  public invalidate(): void {
    this.lastKey = null;
  }

  public ensureTile(params: {
    doc: DocumentState;
    docRevision: number;
    seamOffset50: boolean;
    zoomBucket: number;
    previewQuality: TilePreviewQuality;
    shiftOffsets: Array<{ x: number; y: number }>;
    compositor: TileRasterizerTarget;
  }): {
    buffer: CacheCanvasBuffer;
    key: string;
    didRasterize: boolean;
    bufferWidth: number;
    bufferHeight: number;
  } {
    const patternDomain = resolvePatternDomain(params.doc);
    const key = computeTileCacheKey({
      docRevision: params.docRevision,
      tileWidth: params.doc.tileWidth,
      tileHeight: params.doc.tileHeight,
      patternDomain,
      symmetryMode: params.doc.symmetry.mode,
      seamOffset50: params.seamOffset50,
      zoomBucket: params.zoomBucket,
      previewQuality: params.previewQuality,
    });

    if (this.buffer && this.lastKey === key) {
      return {
        buffer: this.buffer,
        key,
        didRasterize: false,
        bufferWidth: this.buffer.width,
        bufferHeight: this.buffer.height,
      };
    }

    const dims = computeTileBufferDimensions(
      params.doc.tileWidth,
      params.doc.tileHeight,
      params.zoomBucket,
      this.maxEdge,
    );
    if (!this.buffer) {
      this.buffer = this.makeBuffer(dims.width, dims.height);
    } else {
      this.buffer.resize(dims.width, dims.height);
    }

    params.compositor.renderTile({
      doc: params.doc,
      targetColorCtx: this.buffer.ctx,
      bufferWidth: dims.width,
      bufferHeight: dims.height,
      shiftOffsets: params.shiftOffsets,
    });

    this.lastKey = key;
    this.lastZoomBucket = params.zoomBucket;
    this.rasterCount += 1;

    return {
      buffer: this.buffer,
      key,
      didRasterize: true,
      bufferWidth: dims.width,
      bufferHeight: dims.height,
    };
  }

  public blitTilesToCanvas(
    ctx: CanvasRenderingContext2D,
    params: {
      doc: DocumentState;
      camera: Camera2D;
      dpr: number;
      viewportCssWidth: number;
      viewportCssHeight: number;
      previewTiles: PreviewTilePlacement[];
      backgroundFill?: string;
    },
  ): number {
    const buffer = this.buffer;
    const { doc, previewTiles } = params;
    const safeCam = sanitizeCameraForBlit(params.camera, params.dpr);
    const mat = computeSafeBlitMatrix(safeCam, safeCam.dpr);
    const pixelW = Math.max(1, Math.floor(params.viewportCssWidth * safeCam.dpr));
    const pixelH = Math.max(1, Math.floor(params.viewportCssHeight * safeCam.dpr));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = params.backgroundFill ?? '#0c0c10';
    ctx.fillRect(0, 0, pixelW, pixelH);

    if (!buffer) return 0;

    const minWorldX = -safeCam.panX / safeCam.zoom;
    const minWorldY = -safeCam.panY / safeCam.zoom;
    const maxWorldX = (params.viewportCssWidth - safeCam.panX) / safeCam.zoom;
    const maxWorldY = (params.viewportCssHeight - safeCam.panY) / safeCam.zoom;

    ctx.save();
    ctx.setTransform(mat[0], mat[1], mat[2], mat[3], mat[4], mat[5]);

    let blitted = 0;
    for (const tile of previewTiles) {
      // Frustum cull tiles completely outside the visible viewport
      const outside =
        tile.x + doc.tileWidth < minWorldX ||
        tile.x > maxWorldX ||
        tile.y + doc.tileHeight < minWorldY ||
        tile.y > maxWorldY;
      if (outside && !tile.isMaster) continue;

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
        ctx.drawImage(buffer.canvas, tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      } else {
        ctx.fillStyle = '#101117';
        ctx.fillRect(tile.x, tile.y, doc.tileWidth, doc.tileHeight);
        ctx.globalAlpha = doc.symmetry.ghostOpacity;
        ctx.drawImage(buffer.canvas, tile.x, tile.y, doc.tileWidth, doc.tileHeight);
      }
      ctx.restore();
      blitted += 1;
    }

    // Subtle dimming veil outside Master Tile so primary work area reads immediately
    ctx.save();
    ctx.fillStyle = 'rgba(10, 12, 18, 0.38)';
    ctx.beginPath();
    ctx.rect(-doc.tileWidth * 4, -doc.tileHeight * 4, doc.tileWidth * 9, doc.tileHeight * 9);
    ctx.rect(0, 0, doc.tileWidth, doc.tileHeight);
    ctx.fill('evenodd');
    ctx.restore();

    ctx.restore();
    this.blitCount += blitted;
    return blitted;
  }

  public getStats(): TileCacheStats {
    return {
      rasterCount: this.rasterCount,
      blitCount: this.blitCount,
      lastKey: this.lastKey,
      lastZoomBucket: this.lastZoomBucket,
      bufferWidth: this.buffer?.width ?? 0,
      bufferHeight: this.buffer?.height ?? 0,
    };
  }
}
