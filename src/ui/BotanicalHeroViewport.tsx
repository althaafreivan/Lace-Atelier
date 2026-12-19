import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { GripVertical } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  computeBotanicalStageLayout,
  computeSplitWipeMetrics,
  computeSplitWipeMetricsFromRatio,
  screenToImagePx,
} from '../engine/botanical/splitWipeMath';
import { useAppStore } from '../store/useAppStore';
import { useBotanicalStore } from '../store/useBotanicalStore';
import {
  isImageBitmapUsable,
  safeCloseImageBitmap,
} from '../workers/botanicalWorkerClient';
import { registerBotanicalBridge } from './chrome/studioActionBridge';
import { SPRING_DETENT, SPRING_SNAPPY, motionDriver, useReducedMotion } from './motion';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;
const BADGE_EDGE_HIDE_RATIO = 0.12;
const BADGE_MARGIN_PX = 14;
const BADGE_EST_W_PX = 116;

/**
 * Full-resolution Hero Viewport for Botanical Studio.
 * Uses a Single Viewport Coordinate Space so Processed & Original layers share
 * `position: absolute; inset: 0` with identical inner transforms; `clip-path` and
 * divider `translate3d` read the exact same `splitPx` (0.0 px drift at 25%–400% zoom).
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
  const [rootSize, setRootSize] = useState({ width: 1200, height: 800 });
  const reducedMotion = useReducedMotion();
  const handlePillId = useId();

  const splitRootRef = useRef<HTMLDivElement | null>(null);
  const originalClipRef = useRef<HTMLDivElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);
  const hairlineRef = useRef<HTMLDivElement | null>(null);
  const handlePillRef = useRef<HTMLDivElement | null>(null);
  const originalBadgeRef = useRef<HTMLDivElement | null>(null);
  const resultBadgeRef = useRef<HTMLDivElement | null>(null);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);
  const extractedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rootRectRef = useRef({ left: 0, top: 0, width: 1200, height: 800 });
  const splitDraggingRef = useRef(false);
  const panDraggingRef = useRef(false);
  const paintDraggingRef = useRef(false);
  const dividerEngagedRef = useRef(false);
  const currentSplitPxRef = useRef(600);
  const lastPanPointerRef = useRef({ x: 0, y: 0 });
  const currentSplitPctRef = useRef(splitPct);
  currentSplitPctRef.current = splitPct;

  useLayoutEffect(() => {
    const el = handlePillRef.current;
    if (!el || !splitCompare) return;
    motionDriver.register(
      handlePillId,
      el,
      { scaleX: 1, scaleY: 1, x: 0, y: 0, rotate: 0 },
      { spring: SPRING_SNAPPY },
    );
    return () => {
      motionDriver.unregister(handlePillId);
    };
  }, [handlePillId, splitCompare]);

  const updateBadgesDom = (
    splitPx: number,
    splitRatio: number,
    rootW: number,
    engaged = dividerEngagedRef.current,
  ) => {
    const nearEdge =
      splitCompare &&
      (splitRatio < BADGE_EDGE_HIDE_RATIO || splitRatio > 1 - BADGE_EDGE_HIDE_RATIO);
    const shouldShow = splitCompare ? engaged && !nearEdge : true;

    if (originalBadgeRef.current) {
      const x = splitCompare
        ? Math.max(BADGE_MARGIN_PX, Math.min(rootW - BADGE_EST_W_PX, splitPx - BADGE_EST_W_PX - 12))
        : BADGE_MARGIN_PX;
      originalBadgeRef.current.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      originalBadgeRef.current.style.opacity = shouldShow ? '1' : '0';
    }

    if (resultBadgeRef.current) {
      const x = splitCompare
        ? Math.max(BADGE_MARGIN_PX, Math.min(rootW - BADGE_EST_W_PX, splitPx + 12))
        : Math.max(BADGE_MARGIN_PX, rootW - BADGE_EST_W_PX - BADGE_MARGIN_PX);
      resultBadgeRef.current.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      resultBadgeRef.current.style.opacity = shouldShow ? '1' : '0';
    }
  };

  const setDividerEngaged = (engaged: boolean, dragging = false) => {
    const nextEngaged = engaged || dragging;
    dividerEngagedRef.current = nextEngaged;

    if (handlePillRef.current) {
      const targetScale = dragging ? 1.08 : engaged ? 1.18 : 1.0;
      motionDriver.animateTo(
        handlePillId,
        { scaleX: targetScale, scaleY: targetScale },
        { spring: dragging ? SPRING_DETENT : SPRING_SNAPPY, reducedMotion },
      );
    }

    if (hairlineRef.current) {
      hairlineRef.current.style.opacity = nextEngaged ? '0.96' : '0.72';
    }

    const r = rootRectRef.current;
    const ratio = r.width > 0 ? currentSplitPxRef.current / r.width : 0.5;
    updateBadgesDom(currentSplitPxRef.current, ratio, r.width, nextEngaged);
  };

  const applySplitMetricsDom = (
    splitPx: number,
    splitRatio: number,
    splitPctValue: number,
    clipPath: string,
    dividerTransform: string,
    rootW: number,
  ) => {
    currentSplitPctRef.current = splitPctValue;
    currentSplitPxRef.current = splitPx;

    if (splitRootRef.current) {
      splitRootRef.current.style.setProperty('--botanical-split', `${splitPctValue}%`);
      splitRootRef.current.style.setProperty('--split-pct', `${splitPctValue}%`);
      splitRootRef.current.style.setProperty('--split-px', `${splitPx}`);
    }

    if (originalClipRef.current && splitCompare) {
      originalClipRef.current.style.clipPath = clipPath;
      originalClipRef.current.style.setProperty('-webkit-clip-path', clipPath);
    }

    if (dividerRef.current) {
      dividerRef.current.style.transform = dividerTransform;
    }

    updateBadgesDom(splitPx, splitRatio, rootW, dividerEngagedRef.current);
  };

  const syncSplitFromRatio = (ratio: number) => {
    const r = rootRectRef.current;
    const st = useBotanicalStore.getState();
    const metrics = computeSplitWipeMetricsFromRatio(
      ratio,
      r.left,
      r.width,
      st.heroZoom,
      st.heroPan.x,
    );
    applySplitMetricsDom(
      metrics.splitPx,
      metrics.splitRatio,
      metrics.splitPct,
      metrics.clipPath,
      metrics.dividerTransform,
      r.width,
    );
  };

  const measureRoot = () => {
    const el = splitRootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(1, r.width);
    const height = Math.max(1, r.height);
    rootRectRef.current = { left: r.left, top: r.top, width, height };
    setRootSize((prev) =>
      Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
        ? prev
        : { width, height },
    );
    syncSplitFromRatio(currentSplitPctRef.current / 100);
  };

  useEffect(() => {
    measureRoot();
    const el = splitRootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureRoot);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    syncSplitFromRatio(splitPct / 100);
  }, [splitPct, rootSize.width, heroZoom, splitCompare]);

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

  // Draw Extracted / Engrave / Lace Thread canvas.
  // Lifecycle ownership of workerResult.previewBitmap stays strictly in useBotanicalStore.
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

    if (isImageBitmapUsable(workerResult.previewBitmap)) {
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
        try {
          if (!cancelled && isImageBitmapUsable(bmp)) {
            ctx.drawImage(bmp, 0, 0, w, h);
          }
        } finally {
          safeCloseImageBitmap(bmp);
        }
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
    const root = splitRootRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const curZoom = useBotanicalStore.getState().heroZoom;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, curZoom * factor));
      setHeroZoom(nextZoom);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [setHeroZoom]);

  const stageLayout = computeBotanicalStageLayout(
    rootSize.width,
    rootSize.height,
    sourceImage.width,
    sourceImage.height,
    heroPan.x,
    heroPan.y,
    heroZoom,
  );

  const initialSplitMetrics = computeSplitWipeMetricsFromRatio(
    splitPct / 100,
    rootRectRef.current.left,
    rootSize.width,
    heroZoom,
    heroPan.x,
  );

  const updateBrushCursor = (clientX: number, clientY: number, visible: boolean) => {
    const el = brushCursorRef.current;
    if (!el) return;
    if (!visible || brushMode === 'view') {
      el.style.opacity = '0';
      return;
    }
    const r = rootRectRef.current;
    const st = useBotanicalStore.getState();
    const layout = computeBotanicalStageLayout(
      r.width,
      r.height,
      sourceImage.width,
      sourceImage.height,
      st.heroPan.x,
      st.heroPan.y,
      st.heroZoom,
    );
    const pxDiameter = Math.max(8, brushRadius * 2 * layout.effectiveScale);
    const x = clientX - r.left - pxDiameter * 0.5;
    const y = clientY - r.top - pxDiameter * 0.5;
    el.style.width = `${pxDiameter}px`;
    el.style.height = `${pxDiameter}px`;
    el.style.opacity = '1';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };

  const paintAtClient = (clientX: number, clientY: number) => {
    const r = rootRectRef.current;
    if (r.width <= 0 || r.height <= 0) return;
    const st = useBotanicalStore.getState();
    const pt = screenToImagePx(
      clientX,
      clientY,
      r,
      st.heroPan.x,
      st.heroPan.y,
      st.heroZoom,
      sourceImage.width,
      sourceImage.height,
    );
    paintMaskDisk(pt.x, pt.y);
  };

  const handleRootPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    measureRoot();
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

  const handleRootPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    updateBrushCursor(e.clientX, e.clientY, true);
    if (paintDraggingRef.current) {
      paintAtClient(e.clientX, e.clientY);
      return;
    }
    if (splitDraggingRef.current) {
      const r = rootRectRef.current;
      const st = useBotanicalStore.getState();
      const metrics = computeSplitWipeMetrics(
        e.clientX,
        r,
        r.width,
        st.heroZoom,
        st.heroPan.x,
      );
      applySplitMetricsDom(
        metrics.splitPx,
        metrics.splitRatio,
        metrics.splitPct,
        metrics.clipPath,
        metrics.dividerTransform,
        r.width,
      );
      return;
    }
    if (panDraggingRef.current) {
      const dx = e.clientX - lastPanPointerRef.current.x;
      const dy = e.clientY - lastPanPointerRef.current.y;
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      const curPan = useBotanicalStore.getState().heroPan;
      setHeroPan({ x: curPan.x + dx, y: curPan.y + dy });
      return;
    }
    if (splitCompare && brushMode === 'view') {
      const dist = Math.abs(e.clientX - rootRectRef.current.left - currentSplitPxRef.current);
      const shouldEngage = dist <= 36;
      if (shouldEngage !== dividerEngagedRef.current) {
        setDividerEngaged(shouldEngage, false);
      }
    }
  };

  const handleRootPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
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
      const dist = Math.abs(e.clientX - rootRectRef.current.left - currentSplitPxRef.current);
      setDividerEngaged(dist <= 36, false);
      setSplitPct(currentSplitPctRef.current);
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

  const innerTransformStyle: CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: `${stageLayout.baseW}px`,
    height: `${stageLayout.baseH}px`,
    transform: stageLayout.transform,
    transformOrigin: '0 0',
    borderRadius: '14px',
    overflow: 'hidden',
  };

  const clipPathValue = splitCompare
    ? initialSplitMetrics.clipPath
    : previewView === 'original'
      ? 'inset(0 0px 0 0)'
      : `inset(0 ${Math.max(0, rootSize.width)}px 0 0)`;

  const rightLabel =
    extraction.extractionMode === 'lace-thread' ? 'Lace Thread' : 'Cleaned / Engrave';

  return (
    <div
      ref={splitRootRef}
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
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={handleRootPointerUp}
      onPointerLeave={() => {
        if (brushCursorRef.current) brushCursorRef.current.style.opacity = '0';
        if (!splitDraggingRef.current) {
          setDividerEngaged(false, false);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'botanical-studio' },
        });
      }}
      style={
        {
          backgroundColor: isDraggingFile
            ? 'rgba(139, 156, 255, 0.08)'
            : 'var(--surface-canvas-void)',
          cursor:
            brushMode !== 'view'
              ? 'none'
              : panDraggingRef.current
                ? 'grabbing'
                : 'grab',
          ['--botanical-split']: `${initialSplitMetrics.splitPct}%`,
          ['--split-pct']: `${initialSplitMetrics.splitPct}%`,
          ['--split-px']: `${initialSplitMetrics.splitPx}`,
        } as CSSProperties
      }
      className="relative h-full w-full overflow-hidden select-none"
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

      {/* Bottom Layer (Full Viewport): Processed / Engrave / Lace Thread */}
      <div
        data-testid="botanical-processed-layer"
        style={{ position: 'absolute', inset: 0 }}
        className="overflow-hidden"
      >
        <div
          style={{
            ...innerTransformStyle,
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
          }}
        >
          <canvas
            ref={extractedCanvasRef}
            data-testid="botanical-extracted-canvas"
            className="block h-full w-full"
          />
        </div>
      </div>

      {/* Top Layer (Viewport-Clipped): Original Scan with IDENTICAL inner transform */}
      <div
        ref={originalClipRef}
        data-testid="botanical-original-clip"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          clipPath: clipPathValue,
          WebkitClipPath: clipPathValue,
        }}
        className="overflow-hidden"
      >
        <div style={innerTransformStyle}>
          <canvas
            ref={originalCanvasRef}
            data-testid="botanical-original-canvas"
            className="block h-full w-full"
          />
        </div>
      </div>

      {/* Viewport-Space Divider & Handle (shares exact splitPx with clip-path) */}
      {splitCompare && (
        <div
          ref={dividerRef}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: 0,
            transform: initialSplitMetrics.dividerTransform,
            zIndex: 4,
            pointerEvents: 'none',
          }}
        >
          <div
            data-testid="botanical-split-handle"
            onPointerDown={(e) => {
              e.stopPropagation();
              measureRoot();
              splitDraggingRef.current = true;
              setDividerEngaged(true, true);
              splitRootRef.current?.setPointerCapture(e.pointerId);
            }}
            onPointerEnter={() => {
              setDividerEngaged(true, splitDraggingRef.current);
            }}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              width: '28px',
              transform: 'translateX(-50%)',
              cursor: 'ew-resize',
              pointerEvents: 'auto',
            }}
            className="flex items-center justify-center"
          >
            <div
              ref={hairlineRef}
              style={{
                width: '1.5px',
                backgroundColor: 'rgba(255, 255, 255, 0.96)',
                boxShadow: '0 0 8px rgba(0, 0, 0, 0.45)',
                opacity: 0.72,
              }}
              className="ui-control h-full"
            />
            <div
              ref={handlePillRef}
              data-testid="botanical-split-handle-pill"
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
        </div>
      )}

      {/* Viewport-Anchored Micro Labels (auto-fade on hover & near edges) */}
      {(splitCompare || previewView === 'original') && (
        <div
          ref={originalBadgeRef}
          data-testid="botanical-label-original"
          style={{
            position: 'absolute',
            top: '66px',
            left: 0,
            backgroundColor: 'rgba(14, 14, 17, 0.72)',
            boxShadow: 'var(--specular-hairline-subtle)',
            borderRadius: '999px',
            color: 'var(--text-primary)',
            opacity: splitCompare ? 0 : 1,
            zIndex: 3,
          }}
          className="ui-control pointer-events-none px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap"
        >
          Original
        </div>
      )}
      {(splitCompare || previewView === 'extracted') && (
        <div
          ref={resultBadgeRef}
          data-testid="botanical-label-result"
          style={{
            position: 'absolute',
            top: '66px',
            left: 0,
            backgroundColor: 'rgba(14, 14, 17, 0.72)',
            boxShadow: 'var(--specular-hairline-subtle)',
            borderRadius: '999px',
            color: 'var(--text-primary)',
            opacity: splitCompare ? 0 : 1,
            zIndex: 3,
          }}
          className="ui-control pointer-events-none px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap"
        >
          {isProcessing ? 'Processing…' : splitCompare ? 'Result' : rightLabel}
        </div>
      )}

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
            position: 'absolute',
            inset: 0,
            zIndex: 6,
          }}
          className="pointer-events-none flex items-center justify-center"
        >
          <div
            style={{
              backgroundColor: 'var(--surface-solid-3)',
              boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
              borderRadius: '18px',
              color: 'var(--text-primary)',
            }}
            className="px-5 py-3 text-[13px] font-medium"
          >
            Drop botanical scan to load into Hero Viewport
          </div>
        </div>
      )}
    </div>
  );
});
