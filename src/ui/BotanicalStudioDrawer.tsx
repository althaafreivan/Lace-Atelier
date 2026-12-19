import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Download,
  Eraser,
  FileImage,
  Layers,
  Leaf,
  Paintbrush,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  createDefaultImageToLaceParams,
  type BotanicalExtractResult,
  type BorderRailStyle,
  type ImageToLaceArchitecture,
  type ImageToLaceParams,
  type RawRgbaImage,
  type TouchUpMode,
} from '../engine/botanical/botanicalTypes';
import { encodeEngravePng } from '../engine/botanical/contourVectorizer';
import { synthesizeBotanicalLaceScene } from '../engine/botanical/imageToLace';
import {
  createSampleBotanicalPlate,
  type BotanicalSampleId,
} from '../engine/botanical/samplePlates';
import { paintTouchUpDisk } from '../engine/botanical/scanCleaner';
import {
  createDefaultBotanicalExtractionParams,
  type BotanicalExtractionParams,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { botanicalWorkerClient } from '../workers/botanicalWorkerClient';
import type { BotanicalWorkerResponse } from '../workers/botanicalWorker';
import { registerBotanicalBridge } from './chrome/studioActionBridge';
import { CollapsibleSection, FillSlider, SegmentedControl } from './primitives';

const EXTRACT_MODE_OPTS: ReadonlyArray<{
  id: BotanicalExtractionParams['extractionMode'];
  label: string;
}> = [
  { id: 'engrave-bw', label: 'B&W Engrave' },
  { id: 'lace-thread', label: 'Lace Thread' },
];

const ARCH_OPTS: ReadonlyArray<{ id: ImageToLaceArchitecture; label: string }> = [
  { id: 'none', label: 'Motif' },
  { id: 'scalloped-trim', label: 'Scallop' },
  { id: 'insertion-band', label: 'Insertion' },
  { id: 'allover-2d', label: '2D Lace' },
];

const RAIL_OPTS: ReadonlyArray<{ id: BorderRailStyle; label: string }> = [
  { id: 'fan-shell', label: 'Fan Shell' },
  { id: 'diamond-chevron', label: 'Chevron' },
  { id: 'scalloped-picot', label: 'Picot' },
];

const PREVIEW_VIEW_OPTS: ReadonlyArray<{ id: 'extracted' | 'original'; label: string }> = [
  { id: 'extracted', label: 'Extracted' },
  { id: 'original', label: 'Original' },
];

const BRUSH_MODE_OPTS: ReadonlyArray<{ id: 'view' | TouchUpMode; label: string }> = [
  { id: 'view', label: 'View' },
  { id: 'keep', label: 'Keep (+)' },
  { id: 'erase', label: 'Erase (-)' },
];

function rgbaToDataUrl(width: number, height: number, data: Uint8ClampedArray): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = new ImageData(new Uint8ClampedArray(data), width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function decodeFileToRawRgba(file: File, maxEdge = 768): Promise<{
  image: RawRgbaImage;
  sourceDataUrl: string;
}> {
  const bitmap = await createImageBitmap(file);
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const exportScale = longest > 2048 ? 2048 / longest : 1;
    const workScale = longest > maxEdge ? maxEdge / longest : 1;

    const ew = Math.max(16, Math.round(bitmap.width * exportScale));
    const eh = Math.max(16, Math.round(bitmap.height * exportScale));
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = ew;
    srcCanvas.height = eh;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) throw new Error('Failed to create offscreen canvas');
    srcCtx.drawImage(bitmap, 0, 0, ew, eh);
    const sourceDataUrl = srcCanvas.toDataURL('image/png');

    const w = Math.max(16, Math.round(bitmap.width * workScale));
    const h = Math.max(16, Math.round(bitmap.height * workScale));
    const workCanvas = document.createElement('canvas');
    workCanvas.width = w;
    workCanvas.height = h;
    const workCtx = workCanvas.getContext('2d');
    if (!workCtx) throw new Error('Failed to create work canvas');
    workCtx.drawImage(bitmap, 0, 0, w, h);
    const imgData = workCtx.getImageData(0, 0, w, h);
    return {
      image: { width: w, height: h, data: new Uint8ClampedArray(imgData.data) },
      sourceDataUrl,
    };
  } finally {
    bitmap.close();
  }
}

export function BotanicalStudioDrawer() {
  const setBotanicalOpen = useAppStore((s) => s.setBotanicalOpen);
  const insertBotanicalMotif = useAppStore((s) => s.insertBotanicalMotif);
  const applySynthesizedBotanicalLace = useAppStore((s) => s.applySynthesizedBotanicalLace);

  const [sampleName, setSampleName] = useState<string>('Orchid Lithograph');
  const [sourceImage, setSourceImage] = useState<RawRgbaImage>(() =>
    createSampleBotanicalPlate('orchid-lithograph', 420, 520),
  );
  const [sourceDataUrl, setSourceDataUrl] = useState<string>('');
  const [deltaMask, setDeltaMask] = useState<Int8Array>(
    () => new Int8Array(420 * 520),
  );
  const [extraction, setExtraction] = useState<BotanicalExtractionParams>(() =>
    createDefaultBotanicalExtractionParams(),
  );
  const [laceParams, setLaceParams] = useState<ImageToLaceParams>(() =>
    createDefaultImageToLaceParams(),
  );

  const [previewView, setPreviewView] = useState<'extracted' | 'original'>('extracted');
  const [brushMode, setBrushMode] = useState<'view' | TouchUpMode>('view');
  const [brushRadius, setBrushRadius] = useState<number>(14);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [workerResult, setWorkerResult] = useState<BotanicalWorkerResponse | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRectRef = useRef({ left: 0, top: 0, width: 0, height: 0 });
  const activePreviewBitmapRef = useRef<ImageBitmap | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const paintingRef = useRef<boolean>(false);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const r = canvas.getBoundingClientRect();
      previewRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (activePreviewBitmapRef.current) {
        activePreviewBitmapRef.current.close();
        activePreviewBitmapRef.current = null;
      }
    };
  }, []);

  const runExtraction = useCallback(
    async (
      img: RawRgbaImage,
      ext: BotanicalExtractionParams,
      mask: Int8Array,
      quality: 'preview' | 'full' = 'preview',
    ): Promise<BotanicalWorkerResponse | null> => {
      setIsProcessing(true);
      const outcome = await botanicalWorkerClient.runLatest({
        width: img.width,
        height: img.height,
        rgbaData: img.data,
        extraction: ext,
        manualDeltaMask: mask,
        quality,
      });
      if (!outcome.cancelled) {
        setWorkerResult(outcome.result);
        setIsProcessing(false);
        return outcome.result;
      }
      return null;
    },
    [],
  );

  useEffect(() => {
    void runExtraction(sourceImage, extraction, deltaMask, 'preview');
  }, [sourceImage, extraction, deltaMask, runExtraction]);

  // Draw live preview onto canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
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
    if (previewView === 'original' || !workerResult || workerResult.colorBuffer.byteLength === 0) {
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(sourceImage.data), w, h),
        0,
        0,
      );
      return;
    }

    // Draw subtle checkerboard when transparent
    if (extraction.transparentBg) {
      const sz = 12;
      for (let y = 0; y < h; y += sz) {
        for (let x = 0; x < w; x += sz) {
          const even = ((x / sz + y / sz) & 1) === 0;
          ctx.fillStyle =
            extraction.extractionMode === 'lace-thread'
              ? even
                ? '#1E2128'
                : '#262A33'
              : even
                ? '#EAECEF'
                : '#D9DDE3';
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }

    const rw = workerResult.width;
    const rh = workerResult.height;

    // Fast-path: blit off-thread ImageBitmap directly when available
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
  }, [sourceImage, workerResult, previewView, extraction.transparentBg, extraction.extractionMode]);

  const loadSample = (sampleId: BotanicalSampleId) => {
    const img = createSampleBotanicalPlate(sampleId, 420, 520);
    setSampleName(
      sampleId === 'orchid-lithograph' ? 'Orchid Lithograph' : 'Rose & Fern Study',
    );
    setSourceImage(img);
    setSourceDataUrl('');
    setDeltaMask(new Int8Array(img.width * img.height));
  };

  const handleFileUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const { image, sourceDataUrl: url } = await decodeFileToRawRgba(file, 2048);
    setSampleName(file.name.replace(/\.[^.]+$/, '') || 'Botanical Scan');
    setSourceImage(image);
    setSourceDataUrl(url);
    setDeltaMask(new Int8Array(image.width * image.height));
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  const paintAtPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (brushMode === 'view') return;
    const rect = previewRectRef.current;
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * sourceImage.width;
    const y = ((e.clientY - rect.top) / rect.height) * sourceImage.height;
    const nextMask = new Int8Array(deltaMask);
    paintTouchUpDisk(
      nextMask,
      sourceImage.width,
      sourceImage.height,
      x,
      y,
      brushRadius,
      brushMode,
    );
    setDeltaMask(nextMask);
  };

  const ensureFullResult = async (): Promise<BotanicalWorkerResponse | null> => {
    if (workerResult && workerResult.quality === 'full' && workerResult.width === sourceImage.width) {
      return workerResult;
    }
    return runExtraction(sourceImage, extraction, deltaMask, 'full');
  };

  const buildExtractResult = (res: BotanicalWorkerResponse): BotanicalExtractResult => ({
    width: res.width,
    height: res.height,
    extractionMode: extraction.extractionMode,
    colorRgba: new Uint8ClampedArray(res.colorBuffer),
    elevationBuffer: new Uint8Array(res.elevationBuffer),
    inkDensity: new Float32Array(res.width * res.height),
    silhouetteMask: new Uint8Array(res.silhouetteMaskBuffer),
    silhouettePolygons: res.silhouettePolygons,
    vectorLayers: res.vectorLayers,
    svgMarkup: res.svgMarkup,
  });

  const handleExportPng = async () => {
    const full = await ensureFullResult();
    if (!full || full.colorBuffer.byteLength === 0) return;
    const bytes = encodeEngravePng(
      {
        width: full.width,
        height: full.height,
        data: new Uint8ClampedArray(full.colorBuffer),
      },
      8,
    );
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    triggerDownload(
      new Blob([copy.buffer], { type: 'image/png' }),
      `${sampleName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engrave.png`,
    );
  };

  const handleExportSvg = async () => {
    const full = await ensureFullResult();
    if (!full || !full.svgMarkup) return;
    triggerDownload(
      new Blob([full.svgMarkup], { type: 'image/svg+xml' }),
      `${sampleName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engrave.svg`,
    );
  };

  const handleApplyToCanvas = async (bakeEditable: boolean) => {
    const full = await ensureFullResult();
    if (!full) return;
    const res = buildExtractResult(full);

    if (laceParams.architecture === 'none') {
      const colorUrl = rgbaToDataUrl(res.width, res.height, res.colorRgba);
      const id = insertBotanicalMotif({
        name: sampleName,
        sourceDataUrl,
        width: res.width,
        height: res.height,
        extraction,
        silhouettePolygons: res.silhouettePolygons,
        vectorLayers: res.vectorLayers,
        cachedColorDataUrl: colorUrl,
      });
      if (bakeEditable) {
        useAppStore.getState().bakeSelectedBotanicalMotifNode(id);
      }
      return;
    }

    const scene = synthesizeBotanicalLaceScene(res, laceParams);
    applySynthesizedBotanicalLace(scene);
  };

  useEffect(() => {
    registerBotanicalBridge({
      toggleCompare: () =>
        setPreviewView((cur) => (cur === 'extracted' ? 'original' : 'extracted')),
      rerunFull: () => {
        void runExtraction(sourceImage, extraction, deltaMask, 'full');
      },
      resetMask: () => {
        setDeltaMask(new Int8Array(sourceImage.width * sourceImage.height));
      },
      exportPng: () => {
        void handleExportPng();
      },
      exportSvg: () => {
        void handleExportSvg();
      },
      insertCanvas: () => {
        void handleApplyToCanvas(false);
      },
      bakeLayers: () => {
        void handleApplyToCanvas(true);
      },
    });
    return () => registerBotanicalBridge(null);
  });

  return (
    <aside
      data-testid="botanical-studio-drawer"
      data-focus-scope="studio-preview"
      onContextMenu={(e) => {
        e.preventDefault();
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'botanical-studio' },
        });
      }}
      style={{
        width: '320px',
        backgroundColor: 'var(--bg-panel)',
        boxShadow: 'inset -1px 0 0 var(--menu-divider)',
        color: 'var(--text-primary)',
      }}
      className="flex h-full shrink-0 flex-col overflow-hidden select-none"
    >
      {/* Header */}
      <div
        style={{
          height: '38px',
          boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        }}
        className="flex shrink-0 items-center justify-between px-3"
      >
        <span className="flex items-center gap-1.5 text-[12px] font-semibold">
          <Leaf size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
          <span>Botanical Studio</span>
        </span>
        <button
          type="button"
          data-testid="btn-close-botanical-studio"
          onClick={() => setBotanicalOpen(false)}
          style={{
            width: '24px',
            height: '24px',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-secondary)',
          }}
          className="ui-control flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          title="Close Botanical Studio"
        >
          <X size={14} strokeWidth={1.6} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex flex-1 flex-col overflow-y-auto px-3 py-2.5 gap-2.5">
        {/* Dropzone & Sample Library */}
        <div
          data-dropzone="true"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          style={{
            backgroundColor: isDraggingFile ? 'var(--accent-subtle)' : 'var(--bg-well)',
            outline: `1px dashed ${isDraggingFile ? 'var(--accent)' : 'rgba(255,255,255,0.16)'}`,
            outlineOffset: '-1px',
            borderRadius: 'var(--radius-md)',
          }}
          className="flex flex-col gap-1.5 p-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="btn-botanical-upload"
              onClick={() => fileInputRef.current?.click()}
              style={{
                height: '26px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex flex-1 items-center justify-center gap-1.5 px-2 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Upload size={12} strokeWidth={1.6} />
              <span>Upload BHL / Scan</span>
            </button>
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="text-[10px] tabular-nums"
            >
              {sourceImage.width}×{sourceImage.height}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="btn-sample-orchid"
              onClick={() => loadSample('orchid-lithograph')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center justify-center gap-1 px-1.5 text-[10px] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
            >
              <FileImage size={11} />
              <span>Orchid (Color)</span>
            </button>
            <button
              type="button"
              data-testid="btn-sample-rose"
              onClick={() => loadSample('rose-fern-study')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center justify-center gap-1 px-1.5 text-[10px] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
            >
              <FileImage size={11} />
              <span>Rose Study (B&W)</span>
            </button>
          </div>
        </div>

        {/* Live Preview & Touch-Up Brush */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <SegmentedControl
              options={PREVIEW_VIEW_OPTS}
              value={previewView}
              onChange={setPreviewView}
              size="sm"
            />
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="text-[10px] tabular-nums"
            >
              {isProcessing
                ? 'Running…'
                : workerResult
                  ? `${Math.round(workerResult.elapsedMs)}ms`
                  : ''}
            </span>
          </div>

          <div
            style={{
              backgroundColor: 'var(--bg-well)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-md)',
            }}
            className="flex items-center justify-center overflow-hidden p-1.5"
          >
            <canvas
              ref={previewCanvasRef}
              data-testid="botanical-preview-canvas"
              onPointerDown={(e) => {
                if (brushMode === 'view') return;
                const r = e.currentTarget.getBoundingClientRect();
                previewRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
                paintingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                paintAtPointer(e);
              }}
              onPointerMove={(e) => {
                if (paintingRef.current) paintAtPointer(e);
              }}
              onPointerUp={() => {
                paintingRef.current = false;
              }}
              style={{
                maxHeight: '190px',
                maxWidth: '100%',
                cursor: brushMode === 'view' ? 'default' : 'crosshair',
                borderRadius: 'var(--radius-sm)',
              }}
              className="block h-auto w-auto object-contain"
            />
          </div>

          <div className="flex items-center justify-between gap-1">
            <SegmentedControl
              options={BRUSH_MODE_OPTS}
              value={brushMode}
              onChange={setBrushMode}
              size="sm"
            />
            <button
              type="button"
              onClick={() => setDeltaMask(new Int8Array(sourceImage.width * sourceImage.height))}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center gap-1 px-2 text-[10px] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
              title="Reset manual touch-up mask"
            >
              <RotateCcw size={11} />
              <span>Reset</span>
            </button>
          </div>
          {brushMode !== 'view' && (
            <div className="flex items-center gap-2">
              {brushMode === 'keep' ? (
                <Paintbrush size={12} style={{ color: 'var(--accent)' }} />
              ) : (
                <Eraser size={12} style={{ color: 'var(--danger, #F87171)' }} />
              )}
              <div className="flex-1">
                <FillSlider
                  label="Touch-Up Brush"
                  value={brushRadius}
                  min={4}
                  max={36}
                  step={1}
                  unit="px"
                  onChange={setBrushRadius}
                />
              </div>
            </div>
          )}
        </div>

        {/* Step 1: Scan Cleanup & Engrave/Inkwash Controls */}
        <CollapsibleSection title="Step 1 · Scan & Engrave" defaultOpen>
          <SegmentedControl
            options={EXTRACT_MODE_OPTS}
            value={extraction.extractionMode}
            onChange={(mode) =>
              setExtraction((cur) => ({ ...cur, extractionMode: mode }))
            }
            size="sm"
          />

          <FillSlider
            label="Denoise & Foxing"
            value={extraction.foxingRemoval}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) =>
              setExtraction((cur) => ({
                ...cur,
                foxingRemoval: v,
                denoiseStrength: Math.min(1, v * 0.9 + 0.05),
              }))
            }
          />
          <FillSlider
            label="Ink Threshold"
            value={extraction.inkThreshold}
            min={0.05}
            max={0.95}
            step={0.01}
            onChange={(v) => setExtraction((cur) => ({ ...cur, inkThreshold: v }))}
          />
          <FillSlider
            label="Line Crispness (XDoG)"
            value={extraction.lineCrispness}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => setExtraction((cur) => ({ ...cur, lineCrispness: v }))}
          />
          <FillSlider
            label="Inkwash Shadow Depth"
            value={extraction.inkwashDepth}
            min={0.3}
            max={2.5}
            step={0.05}
            onChange={(v) => setExtraction((cur) => ({ ...cur, inkwashDepth: v }))}
          />

          {extraction.extractionMode === 'lace-thread' && (
            <>
              <FillSlider
                label="Thread Pitch"
                value={extraction.threadPitchPx}
                min={3}
                max={12}
                step={0.5}
                unit="px"
                onChange={(v) => setExtraction((cur) => ({ ...cur, threadPitchPx: v }))}
              />
              <FillSlider
                label="Cordonnet Width"
                value={extraction.cordonnetWidthPx}
                min={0}
                max={10}
                step={0.5}
                unit="px"
                onChange={(v) =>
                  setExtraction((cur) => ({ ...cur, cordonnetWidthPx: v }))
                }
              />
            </>
          )}

          <div className="flex flex-col gap-1 pt-0.5 text-[11px]">
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Flat-Field Paper Normalize</span>
              <input
                type="checkbox"
                checked={extraction.paperNormalize}
                onChange={(e) =>
                  setExtraction((cur) => ({ ...cur, paperNormalize: e.target.checked }))
                }
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Auto-Remove Caption</span>
              <input
                type="checkbox"
                checked={extraction.autoRemoveCaption}
                onChange={(e) =>
                  setExtraction((cur) => ({
                    ...cur,
                    autoRemoveCaption: e.target.checked,
                  }))
                }
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Transparent Background</span>
              <input
                type="checkbox"
                checked={extraction.transparentBg}
                onChange={(e) =>
                  setExtraction((cur) => ({ ...cur, transparentBg: e.target.checked }))
                }
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              data-testid="btn-export-engrave-png"
              onClick={handleExportPng}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Download size={12} strokeWidth={1.6} />
              <span>Export Engrave PNG</span>
            </button>
            <button
              type="button"
              data-testid="btn-export-engrave-svg"
              onClick={handleExportSvg}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Download size={12} strokeWidth={1.6} />
              <span>Export Vector SVG</span>
            </button>
          </div>
        </CollapsibleSection>

        {/* Step 2: Frame Into Seamless Lace */}
        <CollapsibleSection title="Step 2 · Image-to-Lace" defaultOpen>
          <SegmentedControl
            options={ARCH_OPTS}
            value={laceParams.architecture}
            onChange={(arch) =>
              setLaceParams((cur) => ({ ...cur, architecture: arch }))
            }
            size="sm"
          />

          {laceParams.architecture === 'insertion-band' && (
            <SegmentedControl
              options={RAIL_OPTS}
              value={laceParams.borderRailStyle}
              onChange={(style) =>
                setLaceParams((cur) => ({ ...cur, borderRailStyle: style }))
              }
              size="sm"
            />
          )}

          {laceParams.architecture !== 'none' && (
            <>
              <FillSlider
                label="Repeat Count (k)"
                value={laceParams.repeatCount}
                min={1}
                max={4}
                step={1}
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, repeatCount: Math.round(v) }))
                }
              />
              {laceParams.architecture === 'scalloped-trim' && (
                <FillSlider
                  label="Scallop Margin"
                  value={laceParams.scallopMarginPx}
                  min={12}
                  max={64}
                  step={1}
                  unit="px"
                  onChange={(v) =>
                    setLaceParams((cur) => ({ ...cur, scallopMarginPx: v }))
                  }
                />
              )}
              {laceParams.architecture === 'insertion-band' && (
                <FillSlider
                  label="Filler Tendrils"
                  value={laceParams.fillerTendrils}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) =>
                    setLaceParams((cur) => ({ ...cur, fillerTendrils: v }))
                  }
                />
              )}
              <FillSlider
                label="Ground Net Scale"
                value={laceParams.groundNetScale}
                min={14}
                max={48}
                step={1}
                unit="px"
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, groundNetScale: v }))
                }
              />
              <FillSlider
                label="Knockout Gap"
                value={laceParams.knockoutGapPx}
                min={0}
                max={12}
                step={0.5}
                unit="px"
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, knockoutGapPx: v }))
                }
              />
            </>
          )}

          <div className="flex flex-col gap-1.5 pt-1">
            <button
              type="button"
              data-testid="btn-botanical-insert"
              onClick={() => handleApplyToCanvas(false)}
              disabled={!workerResult}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--accent)',
                color: '#ffffff',
                borderRadius: 'var(--radius-sm)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium disabled:opacity-50"
            >
              <Sparkles size={13} strokeWidth={1.6} />
              <span>Insert Into Canvas</span>
            </button>
            <button
              type="button"
              data-testid="btn-botanical-bake"
              onClick={() => handleApplyToCanvas(true)}
              disabled={!workerResult}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
            >
              <Layers size={13} strokeWidth={1.6} />
              <span>Bake to Editable Layers</span>
            </button>
          </div>
        </CollapsibleSection>
      </div>
    </aside>
  );
}
