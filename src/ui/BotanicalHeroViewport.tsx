import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { GripVertical } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore';
import { useBotanicalStore } from '../store/useBotanicalStore';
import { registerBotanicalBridge } from './chrome/studioActionBridge';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;

/**
 * Full-resolution Hero Viewport for Botanical Studio.
 * Features GPU `clip-path` interactive Before/After Split-Wipe (`Original Scan` ↔
 * `Cleaned / Engrave / Lace Thread`), zoom 25%–400%, pan, drag-and-drop upload,
 * and direct full-resolution Touch-Up Brush (`Keep +` / `Erase −`).
 */
export const BotanicalHeroViewport = memo(function BotanicalHeroViewport() {
  const {
    sourceImage,
    extraction,
    maskRevision,
    splitCompare,
    splitPct,
    previewView,
    brushMode,
    brushRadius,
    heroZoom,
    heroPan,
    isProcessing,
    workerResult,
    uploadTriggerNonce,
    handleFileUpload,
    setSplitPct,
    setHeroZoom,
    setHeroPan,
    resetHeroView,
    paintMaskDisk,
    runExtraction,
    toggleCompare,
    resetMask,
    exportPng,
    exportSvg,
    applyToCanvas,
  } = useBotanicalStore(
    useShallow((s) => ({
      sourceImage: s.sourceImage,
      extraction: s.extraction,
      maskRevision: s.maskRevision,
      splitCompare: s.splitCompare,
      splitPct: s.splitPct,
      previewView: s.previewView,
      brushMode: s.brushMode,
      brushRadius: s.brushRadius,
      heroZoom: s.heroZoom,
      heroPan: s.heroPan,
      isProcessing: s.isProcessing,
      workerResult: s.workerResult,
      uploadTriggerNonce: s.uploadTriggerNonce,
      handleFileUpload: s.handleFileUpload,
      setSplitPct: s.setSplitPct,
      setHeroZoom: s.setHeroZoom,
      setHeroPan: s.setHeroPan,
      resetHeroView: s.resetHeroView,
      paintMaskDisk: s.paintMaskDisk,
      runExtraction: s.runExtraction,
      toggleCompare: s.toggleCompare,
      resetMask: s.resetMask,
      exportPng: s.exportPng,
      exportSvg: s.exportSvg,
      applyToCanvas: s.applyToCanvas,
    })),
  );

  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const splitLineRef = useRef<HTMLDivElement | null>(null);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);
  const extractedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activePreviewBitmapRef = useRef<ImageBitmap | null>(null);

  const containerRectRef = useRef({ left: 0, top: 0, width: 1, height: 1 });
  const stageRectRef = useRef({ left: 0, top: 0, width: 1, height: 1 });
  const splitDraggingRef = useRef(false);
  const panDraggingRef = useRef(false);
  const paintDraggingRef = useRef(false);
  const lastPanPointerRef = useRef({ x: 0, y: 0 });
  const currentSplitRef = useRef(splitPct);
  currentSplitRef.current = splitPct;

  const measureRects = () => {
    if (containerRef.current) {
      const r = containerRef.current.getBoundingClientRect();
      containerRectRef.current = {
        left: r.left,
        top: r.top,
        width: Math.max(1, r.width),
        height: Math.max(1, r.height),
      };
    }
    if (stageRef.current) {
      const r = stageRef.current.getBoundingClientRect();
      stageRectRef.current = {
        left: r.left,
        top: r.top,
        width: Math.max(1, r.width),
        height: Math.max(1, r.height),
      };
    }
  };

  useEffect(() => {
    measureRects();
    const ro = new ResizeObserver(measureRects);
    if (containerRef.current) ro.observe(containerRef.current);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    measureRects();
  }, [heroZoom, heroPan.x, heroPan.y, sourceImage.width, sourceImage.height]);

  useEffect(() => {
    return () => {
      if (activePreviewBitmapRef.current) {
        activePreviewBitmapRef.current.close();
        activePreviewBitmapRef.current = null;
      }
    };
  }, []);

  // Trigger file input from Dock or Inspector button
  const lastNonceRef = useRef(uploadTriggerNonce);
  useEffect(() => {
    if (uploadTriggerNonce !== lastNonceRef.current) {
      lastNonceRef.current = uploadTriggerNonce;
      fileInputRef.current?.click();
    }
  }, [uploadTriggerNonce]);

  // Run worker extraction whenever source, params, or mask changes
  useEffect(() => {
    void runExtraction('preview');
  }, [sourceImage, extraction, maskRevision, runExtraction]);

  // Register context menu / shortcut bridge
  useEffect(() => {
    registerBotanicalBridge({
      toggleCompare: () => toggleCompare(),
      rerunFull: () => {
        void runExtraction('full');
      },
      resetMask: () => resetMask(),
      exportPng: () => {
        void exportPng();
      },
      exportSvg: () => {
        void exportSvg();
      },
      insertCanvas: () => {
        void applyToCanvas(false);
      },
      bakeLayers: () => {
        void applyToCanvas(true);
      },
    });
    return () => registerBotanicalBridge(null);
  }, [toggleCompare, runExtraction, resetMask, exportPng, exportSvg, applyToCanvas]);

  // Draw Original Scan canvas
  useEffect(() => {
    const canvas = originalCanvasRef.current;
    if (!canvas) return;
    const w = sourceImage.width;
    const h = sourceImage.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(sourceImage.data), w, h), 0, 0);
  }, [sourceImage]);

  // Draw Extracted / Engrave / Lace Thread canvas
  useEffect(() => {
    const canvas = extractedCanvasRef.current;
    if (!canvas) return;
    const w = sourceImage.width;
    const h = sourceImage.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);

    if (extraction.transparentBg) {
      const sz = 14;
      for (let y = 0; y < h; y += sz) {
        for (let x = 0; x < w; x += sz) {
          const even = ((x / sz + y / sz) & 1) === 0;
          ctx.fillStyle =
            extraction.extractionMode === 'lace-thread'
              ? even
                ? '#1B1D24'
                : '#23262F'
              : even
                ? '#ECEEF2'
                : '#D9DDE4';
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }

    if (!workerResult || workerResult.colorBuffer.byteLength === 0) {
      return;
    }

    if (workerResult.previewBitmap) {
      if (
        activePreviewBitmapRef.current &&
        activePreviewBitmapRef.current !== workerResult.previewBitmap
      ) {
        activePreviewBitmapRef.current.close();
      }
      activePreviewBitmapRef.current = workerResult.previewBitmap;
      ctx.drawImage(workerResult.previewBitmap, 0, 0, w, h);
      return;
    }

    const rw = workerResult.width;
    const rh = workerResult.height;
    const colorBytes = new Uint8ClampedArray(workerResult.colorBuffer.slice(0));
    if (colorBytes.byteLength !== rw * rh * 4) return;
    let cancelled = false;
    if (typeof createImageBitmap === 'function') {
      void createImageBitmap(new ImageData(colorBytes, rw, rh)).then((bmp) => {
        if (cancelled) {
          bmp.close();
          return;
        }
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close();
      });
      return () => {
        cancelled = true;
      };
    }
    const tmp = document.createElement('canvas');
    tmp.width = rw;
    tmp.height = rh;
    const tCtx = tmp.getContext('2d');
    if (tCtx) {
      tCtx.putImageData(new ImageData(colorBytes, rw, rh), 0, 0);
      ctx.drawImage(tmp, 0, 0, w, h);
    }
  }, [sourceImage, workerResult, extraction.transparentBg, extraction.extractionMode]);

  // Smooth wheel zoom (25%–400%)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const curZoom = useBotanicalStore.getState().heroZoom;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, curZoom * factor));
      setHeroZoom(nextZoom);
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [setHeroZoom]);

  const applySplitDom = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    currentSplitRef.current = clamped;
    if (stageRef.current) {
      stageRef.current.style.setProperty('--botanical-split', `${clamped}%`);
    }
    if (splitLineRef.current) {
      splitLineRef.current.style.transform = `translate3d(${((clamped - 50) / 100) * stageRectRef.current.width}px, 0, 0)`;
    }
  };

  useEffect(() => {
    applySplitDom(splitPct);
  }, [splitPct, heroZoom, splitCompare]);

  const updateBrushCursor = (clientX: number, clientY: number, visible: boolean) => {
    const el = brushCursorRef.current;
    if (!el) return;
    if (!visible || brushMode === 'view') {
      el.style.opacity = '0';
      return;
    }
    const r = stageRectRef.current;
    const scaleX = r.width / Math.max(1, sourceImage.width);
    const pxDiameter = Math.max(8, brushRadius * 2 * scaleX);
    const x = clientX - containerRectRef.current.left - pxDiameter * 0.5;
    const y = clientY - containerRectRef.current.top - pxDiameter * 0.5;
    el.style.width = `${pxDiameter}px`;
    el.style.height = `${pxDiameter}px`;
    el.style.opacity = '1';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };

  const paintAtClient = (clientX: number, clientY: number) => {
    const r = stageRectRef.current;
    if (r.width <= 0 || r.height <= 0) return;
    const x = ((clientX - r.left) / r.width) * sourceImage.width;
    const y = ((clientY - r.top) / r.height) * sourceImage.height;
    paintMaskDisk(x, y);
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    measureRects();
    if (brushMode !== 'view' && e.button === 0) {
      paintDraggingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      paintAtClient(e.clientX, e.clientY);
      return;
    }
    panDraggingRef.current = true;
    lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    updateBrushCursor(e.clientX, e.clientY, true);
    if (paintDraggingRef.current) {
      paintAtClient(e.clientX, e.clientY);
      return;
    }
    if (splitDraggingRef.current) {
      const r = stageRectRef.current;
      const pct = ((e.clientX - r.left) / Math.max(1, r.width)) * 100;
      applySplitDom(pct);
      return;
    }
    if (panDraggingRef.current) {
      const dx = e.clientX - lastPanPointerRef.current.x;
      const dy = e.clientY - lastPanPointerRef.current.y;
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      setHeroPan({ x: heroPan.x + dx, y: heroPan.y + dy });
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paintDraggingRef.current) {
      paintDraggingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
    if (splitDraggingRef.current) {
      splitDraggingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setSplitPct(currentSplitRef.current);
    }
    if (panDraggingRef.current) {
      panDraggingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  const stageStyle: CSSProperties = {
    aspectRatio: `${sourceImage.width} / ${sourceImage.height}`,
    maxWidth: 'calc(100% - 96px)',
    maxHeight: 'calc(100% - 148px)',
    transform: `translate3d(${heroPan.x.toFixed(1)}px, ${heroPan.y.toFixed(1)}px, 0) scale(${heroZoom.toFixed(3)})`,
    transformOrigin: 'center center',
    borderRadius: '14px',
    boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
    // Custom property mutated directly on ref during GPU Split-Wipe drag
    ['--botanical-split' as string]: `${splitPct}%`,
  };

  const clipPathValue = splitCompare
    ? 'inset(0 calc(100% - var(--botanical-split, 50%)) 0 0)'
    : previewView === 'original'
      ? 'inset(0 0 0 0)'
      : 'inset(0 100% 0 0)';

  const rightLabel =
    extraction.extractionMode === 'lace-thread' ? 'Lace Thread' : 'Cleaned / Engrave';

  return (
    <div
      ref={containerRef}
      data-testid="botanical-hero-viewport"
      data-focus-scope="studio-preview"
      data-dropzone="true"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDrop}
      onDoubleClick={resetHeroView}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerLeave={() => {
        if (brushCursorRef.current) brushCursorRef.current.style.opacity = '0';
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'botanical-studio' },
        });
      }}
      style={{
        backgroundColor: isDraggingFile ? 'rgba(139, 156, 255, 0.08)' : 'var(--surface-canvas-void)',
        cursor:
          brushMode !== 'view'
            ? 'none'
            : panDraggingRef.current
              ? 'grabbing'
              : 'grab',
      }}
      className="relative flex h-full w-full items-center justify-center overflow-hidden select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileUpload(f);
          e.target.value = '';
        }}
      />

      {/* Full-Resolution Inspection Stage with GPU clip-path Split-Wipe */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        style={stageStyle}
        className="relative h-[min(78vh,760px)] overflow-hidden"
      >
        {/* Bottom: Cleaned / Engrave / Lace Thread */}
        <canvas
          ref={extractedCanvasRef}
          data-testid="botanical-extracted-canvas"
          className="block h-full w-full"
        />

        {/* Top: Original Scan clipped by GPU clip-path */}
        <canvas
          ref={originalCanvasRef}
          data-testid="botanical-original-canvas"
          style={{
            clipPath: clipPathValue,
            WebkitClipPath: clipPathValue,
            pointerEvents: 'none',
          }}
          className="absolute inset-0 block h-full w-full"
        />

        {/* Subtle Corner Stage Badges */}
        {(splitCompare || previewView === 'original') && (
          <div
            style={{
              backgroundColor: 'rgba(14, 14, 17, 0.68)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: '999px',
              color: 'var(--text-primary)',
            }}
            className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 text-[10.5px] font-medium"
          >
            Original Scan
          </div>
        )}
        {(splitCompare || previewView === 'extracted') && (
          <div
            style={{
              backgroundColor: 'rgba(14, 14, 17, 0.68)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: '999px',
              color: 'var(--text-primary)',
            }}
            className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 text-[10.5px] font-medium"
          >
            {isProcessing ? 'Processing…' : rightLabel}
          </div>
        )}

        {/* Interactive Split-Wipe Hairline & Handle */}
        {splitCompare && (
          <div
            ref={splitLineRef}
            data-testid="botanical-split-handle"
            onPointerDown={(e) => {
              e.stopPropagation();
              measureRects();
              splitDraggingRef.current = true;
              containerRef.current?.setPointerCapture(e.pointerId);
            }}
            style={{
              left: '50%',
              transform: `translate3d(${((splitPct - 50) / 100) * stageRectRef.current.width}px, 0, 0)`,
              width: '24px',
              marginLeft: '-12px',
              cursor: 'ew-resize',
              zIndex: 4,
            }}
            className="absolute inset-y-0 flex items-center justify-center"
          >
            <div
              style={{
                width: '1.5px',
                backgroundColor: 'rgba(255, 255, 255, 0.85)',
                boxShadow: '0 0 8px rgba(0, 0, 0, 0.45)',
              }}
              className="h-full"
            />
            <div
              style={{
                position: 'absolute',
                width: '28px',
                height: '28px',
                borderRadius: '999px',
                backgroundColor: 'var(--surface-solid-3)',
                boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
                color: 'var(--text-primary)',
              }}
              className="flex items-center justify-center"
            >
              <GripVertical size={13} strokeWidth={1.75} />
            </div>
          </div>
        )}
      </div>

      {/* GPU Touch-Up Brush Cursor */}
      <div
        ref={brushCursorRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          opacity: 0,
          borderRadius: '999px',
          pointerEvents: 'none',
          boxShadow:
            brushMode === 'erase'
              ? 'inset 0 0 0 1.5px #F87171, 0 0 0 1px rgba(0,0,0,0.5)'
              : 'inset 0 0 0 1.5px #8B9CFF, 0 0 0 1px rgba(0,0,0,0.5)',
          zIndex: 5,
        }}
      />

      {isDraggingFile && (
        <div
          style={{
            backgroundColor: 'var(--surface-solid-3)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            borderRadius: '18px',
            color: 'var(--text-primary)',
          }}
          className="pointer-events-none absolute px-5 py-3 text-[13px] font-medium"
        >
          Drop botanical scan to load into Hero Viewport
        </div>
      )}
    </div>
  );
});
