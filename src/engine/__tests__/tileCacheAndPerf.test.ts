import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultBotanicalExtractionParams,
  createDefaultDocument,
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type PathNode,
  type SymbolDef,
} from '../document/schema';
import { SemanticCompositor, type CompositorBuffer } from '../renderer/semanticCompositor';
import {
  computeSafeBlitMatrix,
  computeTileBufferDimensions,
  computeTileCacheKey,
  computeZoomBucket,
  MAX_TILE_CACHE_EDGE,
  quantizeSymbolScaleBucket,
  sanitizeCameraForBlit,
  SYMBOL_CACHE_MAX_BYTES,
  SYMBOL_CACHE_MAX_ENTRIES,
  SymbolBitmapLRUCache,
  TileBitmapCache,
  ZOOM_SETTLE_DEBOUNCE_MS,
  ZoomSettleScheduler,
  type CacheCanvasBuffer,
} from '../renderer/tileCache';
import { BotanicalWorkerClient } from '../../workers/botanicalWorkerClient';
import type {
  BotanicalWorkerRequest,
  BotanicalWorkerResponse,
} from '../../workers/botanicalWorker';

function createMockCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const ctxObj = {
    canvas: {},
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    drawImage: noop,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    transform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    rect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    setLineDash: noop,
  };
  return ctxObj as unknown as CanvasRenderingContext2D;
}

function createMockCacheBuffer(width: number, height: number): CacheCanvasBuffer {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return {
    canvas: {} as CanvasImageSource,
    ctx: createMockCtx(),
    width: w,
    height: h,
    resize(nextW: number, nextH: number) {
      this.width = Math.max(1, Math.round(nextW));
      this.height = Math.max(1, Math.round(nextH));
    },
  };
}

function createMockCompositorBuffer(width: number, height: number): CompositorBuffer {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return {
    canvas: {} as CanvasImageSource,
    ctx: createMockCtx(),
    width: w,
    height: h,
    resize(nextW: number, nextH: number) {
      this.width = Math.max(1, Math.round(nextW));
      this.height = Math.max(1, Math.round(nextH));
    },
  };
}

describe('V8 Phase 1: Tile Bitmap Cache, Zoom Settle, LRU Symbol Cache & Worker Throttle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('invalidates TileBitmapCache only on revision/domain/symmetry/seam/bucket/quality changes, not pan', () => {
    const doc = createDefaultDocument('Cache Test');
    const cache = new TileBitmapCache(createMockCacheBuffer);
    let renderCalls = 0;
    const mockCompositor = {
      renderTile: () => {
        renderCalls += 1;
      },
    };

    const r1 = cache.ensureTile({
      doc,
      docRevision: 1,
      seamOffset50: false,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r1.didRasterize).toBe(true);
    expect(renderCalls).toBe(1);

    // Identical revision & parameters -> cache hit
    const r2 = cache.ensureTile({
      doc,
      docRevision: 1,
      seamOffset50: false,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r2.didRasterize).toBe(false);
    expect(renderCalls).toBe(1);

    // 20 simulated pan/zoom blits never call renderTile
    const screenCtx = createMockCtx();
    const tiles = [
      { x: -1024, y: 0, kx: -1, ky: 0, isMaster: false },
      { x: 0, y: 0, kx: 0, ky: 0, isMaster: true },
      { x: 1024, y: 0, kx: 1, ky: 0, isMaster: false },
    ];
    for (let i = 0; i < 20; i++) {
      cache.blitTilesToCanvas(screenCtx, {
        doc,
        camera: { panX: i * 18 - 100, panY: i * 9 - 40, zoom: 0.95 + i * 0.01 },
        dpr: 1,
        viewportCssWidth: 1200,
        viewportCssHeight: 800,
        previewTiles: tiles,
      });
    }
    expect(renderCalls).toBe(1);
    expect(cache.getStats().blitCount).toBeGreaterThan(20);

    // Hash key is invariant to pan changes
    const kBase = computeTileCacheKey({
      docRevision: 1,
      tileWidth: doc.tileWidth,
      tileHeight: doc.tileHeight,
      patternDomain: 'trim-1d',
      symmetryMode: doc.symmetry.mode,
      seamOffset50: false,
      zoomBucket: 1,
      previewQuality: 'full',
    });
    expect(r1.key).toBe(kBase);

    // Changing docRevision invalidates cache
    const r3 = cache.ensureTile({
      doc,
      docRevision: 2,
      seamOffset50: false,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r3.didRasterize).toBe(true);
    expect(renderCalls).toBe(2);

    // Changing seamOffset50 invalidates cache
    const r4 = cache.ensureTile({
      doc,
      docRevision: 2,
      seamOffset50: true,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r4.didRasterize).toBe(true);
    expect(renderCalls).toBe(3);

    // Changing symmetryMode invalidates cache
    const symDoc = { ...doc, symmetry: { ...doc.symmetry, mode: 'wall-p2mm' as const } };
    const r5 = cache.ensureTile({
      doc: symDoc,
      docRevision: 2,
      seamOffset50: true,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r5.didRasterize).toBe(true);
    expect(renderCalls).toBe(4);

    // Changing patternDomain invalidates cache
    const domDoc = { ...symDoc, patternDomain: 'pattern-2d' as const };
    const r6 = cache.ensureTile({
      doc: domDoc,
      docRevision: 2,
      seamOffset50: true,
      zoomBucket: 1,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r6.didRasterize).toBe(true);
    expect(renderCalls).toBe(5);

    // Changing zoomBucket invalidates cache
    const r7 = cache.ensureTile({
      doc: domDoc,
      docRevision: 2,
      seamOffset50: true,
      zoomBucket: 2,
      previewQuality: 'full',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r7.didRasterize).toBe(true);
    expect(renderCalls).toBe(6);

    // Changing previewQuality invalidates cache
    const r8 = cache.ensureTile({
      doc: domDoc,
      docRevision: 2,
      seamOffset50: true,
      zoomBucket: 2,
      previewQuality: 'interactive-proxy',
      shiftOffsets: [{ x: 0, y: 0 }],
      compositor: mockCompositor,
    });
    expect(r8.didRasterize).toBe(true);
    expect(renderCalls).toBe(7);
  });

  it('debounces zoom bucket settle by 140ms and skips unchanged bucket', () => {
    vi.useFakeTimers();
    const scheduler = new ZoomSettleScheduler(ZOOM_SETTLE_DEBOUNCE_MS);
    const settledBuckets: number[] = [];

    scheduler.setSettledBucket(1);
    scheduler.notifyZoom(1.4, (b) => settledBuckets.push(b));
    vi.advanceTimersByTime(80);
    scheduler.notifyZoom(2.1, (b) => settledBuckets.push(b));
    vi.advanceTimersByTime(80);
    scheduler.notifyZoom(3.0, (b) => settledBuckets.push(b));
    expect(settledBuckets).toEqual([]);

    vi.advanceTimersByTime(ZOOM_SETTLE_DEBOUNCE_MS - 1);
    expect(settledBuckets).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(settledBuckets).toEqual([3]);
    expect(scheduler.getSettledBucket()).toBe(3);

    // Moving away and back to same bucket before 140ms does not trigger re-rasterize
    scheduler.notifyZoom(1.0, (b) => settledBuckets.push(b));
    vi.advanceTimersByTime(50);
    scheduler.notifyZoom(3.0, (b) => settledBuckets.push(b));
    vi.advanceTimersByTime(ZOOM_SETTLE_DEBOUNCE_MS + 20);
    expect(settledBuckets).toEqual([3]);
  });

  it('enforces interactive drag proxy scale, maxEdge <= 2048px, and zero NaN transform matrices', () => {
    expect(computeZoomBucket(3.5, 'interactive-proxy')).toBeLessThanOrEqual(1);
    expect(computeZoomBucket(0.4, 'interactive-proxy')).toBe(0.5);

    const dims = computeTileBufferDimensions(1024, 1024, 4);
    expect(dims.width).toBeLessThanOrEqual(MAX_TILE_CACHE_EDGE);
    expect(dims.height).toBeLessThanOrEqual(MAX_TILE_CACHE_EDGE);
    expect(dims.width).toBe(2048);
    expect(dims.height).toBe(2048);

    const badCam = { panX: Number.NaN, panY: Number.POSITIVE_INFINITY, zoom: -5 };
    const safe = sanitizeCameraForBlit(badCam, Number.NEGATIVE_INFINITY);
    expect(Number.isFinite(safe.panX)).toBe(true);
    expect(Number.isFinite(safe.panY)).toBe(true);
    expect(safe.zoom).toBeGreaterThan(0);
    expect(safe.dpr).toBeGreaterThan(0);

    const mat = computeSafeBlitMatrix(badCam, 0);
    expect(mat).toHaveLength(6);
    for (const v of mat) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('enforces SymbolBitmapLRUCache limits (<= 64 entries / 48 MB) and scale bucket quantization', () => {
    expect(quantizeSymbolScaleBucket(0.3)).toBe(0.5);
    expect(quantizeSymbolScaleBucket(1.0)).toBe(1);
    expect(quantizeSymbolScaleBucket(2.8)).toBe(2);

    const cache = new SymbolBitmapLRUCache<string>(SYMBOL_CACHE_MAX_ENTRIES, SYMBOL_CACHE_MAX_BYTES);
    for (let i = 0; i < 80; i++) {
      if (i === 5) {
        // Touch entry 0 so it stays hotter than entry 1
        expect(cache.get('sym_0')).toBeDefined();
      }
      cache.set(`sym_${i}`, { buf: `b_${i}`, minX: 0, minY: 0, scale: 1, bytes: 1024 });
    }
    const stats = cache.getStats();
    expect(stats.entries).toBeLessThanOrEqual(64);
    expect(stats.evictions).toBeGreaterThan(0);
    expect(cache.get('sym_1')).toBeUndefined();

    // Byte ceiling eviction test
    const byteCache = new SymbolBitmapLRUCache<string>(64, SYMBOL_CACHE_MAX_BYTES);
    const bigBytes = 20 * 1024 * 1024; // 20 MB each
    byteCache.set('a', { buf: 'a', minX: 0, minY: 0, scale: 1, bytes: bigBytes });
    byteCache.set('b', { buf: 'b', minX: 0, minY: 0, scale: 1, bytes: bigBytes });
    byteCache.set('c', { buf: 'c', minX: 0, minY: 0, scale: 1, bytes: bigBytes });
    const bStats = byteCache.getStats();
    expect(bStats.totalBytes).toBeLessThanOrEqual(SYMBOL_CACHE_MAX_BYTES);
    expect(bStats.entries).toBe(2);
    expect(byteCache.get('a')).toBeUndefined();
    expect(byteCache.get('c')).toBeDefined();
  });

  it('caches repeated symbolDefs instances inside SemanticCompositor LRU cache', () => {
    const compositor = new SemanticCompositor(createMockCompositorBuffer);
    const symId = 'sym_test_orchid';
    const subPaths: SymbolDef['subPaths'] = Array.from({ length: 6 }, (_, i) => ({
      closed: true,
      anchors: [
        { id: `a${i}_0`, pos: { x: 0, y: i * 4 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: `a${i}_1`, pos: { x: 30, y: i * 4 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: `a${i}_2`, pos: { x: 15, y: i * 4 + 20 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      ],
    }));

    const doc = createDefaultDocument('Instanced Test');
    doc.symbolDefs = {
      [symId]: {
        id: symId,
        width: 30,
        height: 40,
        subPaths,
      },
    };
    const instanceIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const id = createNodeId('inst');
      const node: PathNode = {
        id,
        type: 'path',
        name: `Orchid ${i}`,
        parentId: null,
        visible: true,
        locked: false,
        booleanOp: 'add',
        layerRole: 'motif',
        knockoutBelow: false,
        transform: { ...createIdentityTransform(120 + i * 160, 180) },
        style: createDefaultStyle({ fillEnabled: true, strokeEnabled: true, strokeWidth: 2 }),
        closed: true,
        anchors: [],
        sourceSymbolId: symId,
      };
      doc.nodes[id] = node;
      instanceIds.push(id);
    }
    doc.rootIds = instanceIds;

    compositor.renderTile({
      doc,
      targetColorCtx: createMockCtx(),
      bufferWidth: 1024,
      bufferHeight: 512,
    });

    const stats = compositor.getSymbolCacheStats();
    expect(stats.entries).toBe(1);
    expect(stats.hits).toBeGreaterThanOrEqual(3);
    expect(stats.totalBytes).toBeGreaterThan(0);
    expect(stats.totalBytes).toBeLessThanOrEqual(SYMBOL_CACHE_MAX_BYTES);
  });

  it('coalesces BotanicalWorkerClient calls with latest-wins rAF throttle and max 1 in-flight job', async () => {
    const rafQueue: Array<() => void> = [];
    let nextRafId = 1;
    let inFlight = 0;
    let maxConcurrent = 0;
    const resolvers: Array<(res: BotanicalWorkerResponse) => void> = [];

    const client = new BotanicalWorkerClient({
      scheduleFrame: (cb) => {
        rafQueue.push(cb);
        return nextRafId++;
      },
      cancelFrame: () => {},
      runner: (req: BotanicalWorkerRequest) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        return new Promise<BotanicalWorkerResponse>((resolve) => {
          resolvers.push((res) => {
            inFlight -= 1;
            resolve(res);
          });
          // Store req.jobId on response via closure
          void req;
        });
      },
    });

    const makeInput = (seedOffset: number) => ({
      width: 16,
      height: 16,
      rgbaData: new Uint8ClampedArray(16 * 16 * 4).fill(seedOffset),
      extraction: createDefaultBotanicalExtractionParams(),
      quality: 'preview' as const,
    });

    const p1 = client.runLatest(makeInput(1));
    const p2 = client.runLatest(makeInput(2));
    const p3 = client.runLatest(makeInput(3));

    // Only 1 rAF scheduled; flush it -> only job 3 runs
    expect(rafQueue).toHaveLength(1);
    rafQueue.shift()?.();
    expect(inFlight).toBe(1);

    // Enqueue 2 more while job 3 is in-flight
    const p4 = client.runLatest(makeInput(4));
    const p5 = client.runLatest(makeInput(5));
    expect(maxConcurrent).toBe(1);

    const makeRes = (jobId: number): BotanicalWorkerResponse => ({
      jobId,
      width: 16,
      height: 16,
      quality: 'preview',
      cleanedRgbaBuffer: new ArrayBuffer(0),
      colorBuffer: new ArrayBuffer(0),
      elevationBuffer: new ArrayBuffer(0),
      silhouetteMaskBuffer: new ArrayBuffer(0),
      silhouettePolygons: [],
      vectorLayers: [],
      svgMarkup: '',
      prunedSpeckleCount: 0,
      prunedCaptionCount: 0,
      elapsedMs: 1,
    });

    // Complete first dispatched job (job 3) -> superseded by queued job 5
    resolvers.shift()?.(makeRes(3));
    expect(await p1).toEqual({ cancelled: true });
    expect(await p2).toEqual({ cancelled: true });
    expect(await p3).toEqual({ cancelled: true });
    expect(await p4).toEqual({ cancelled: true });

    // Next rAF dispatches job 5
    expect(rafQueue).toHaveLength(1);
    rafQueue.shift()?.();
    expect(maxConcurrent).toBe(1);
    resolvers.shift()?.(makeRes(5));

    const outcome5 = await p5;
    expect(outcome5.cancelled).toBe(false);
    if (!outcome5.cancelled) {
      expect(outcome5.result.jobId).toBe(5);
    }
    client.dispose();
  });
});
