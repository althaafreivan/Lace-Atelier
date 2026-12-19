import { create } from 'zustand';
import {
  createDefaultImageToLaceParams,
  type BotanicalExtractResult,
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
import type { BotanicalWorkerResponse } from '../workers/botanicalWorker';
import {
  botanicalWorkerClient,
  safeCloseImageBitmap,
} from '../workers/botanicalWorkerClient';
import { useAppStore } from './useAppStore';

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

async function decodeFileToRawRgba(
  file: File,
  maxEdge = 2048,
): Promise<{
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

function buildExtractResult(
  res: BotanicalWorkerResponse,
  extraction: BotanicalExtractionParams,
): BotanicalExtractResult {
  return {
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
  };
}

export type BotanicalStudioStep = 'clean' | 'frame';

interface BotanicalStoreState {
  sampleName: string;
  sourceImage: RawRgbaImage;
  sourceDataUrl: string;
  deltaMask: Int8Array;
  maskRevision: number;
  extraction: BotanicalExtractionParams;
  laceParams: ImageToLaceParams;
  splitCompare: boolean;
  splitPct: number;
  previewView: 'extracted' | 'original';
  activeStep: BotanicalStudioStep;
  brushMode: 'view' | TouchUpMode;
  brushRadius: number;
  heroZoom: number;
  heroPan: { x: number; y: number };
  isProcessing: boolean;
  workerResult: BotanicalWorkerResponse | null;
  bitmapGenerationId: number;
  uploadTriggerNonce: number;

  loadSample: (sampleId: BotanicalSampleId) => void;
  handleFileUpload: (file: File) => Promise<void>;
  triggerFileUpload: () => void;
  setExtraction: (
    updater: (cur: BotanicalExtractionParams) => BotanicalExtractionParams,
  ) => void;
  setLaceParams: (updater: (cur: ImageToLaceParams) => ImageToLaceParams) => void;
  setSplitCompare: (enabled: boolean) => void;
  setSplitPct: (pct: number) => void;
  toggleCompare: () => void;
  setPreviewView: (view: 'extracted' | 'original') => void;
  setActiveStep: (step: BotanicalStudioStep) => void;
  setBrushMode: (mode: 'view' | TouchUpMode) => void;
  setBrushRadius: (radius: number) => void;
  paintMaskDisk: (x: number, y: number) => void;
  resetMask: () => void;
  setHeroZoom: (zoom: number) => void;
  setHeroPan: (pan: { x: number; y: number }) => void;
  resetHeroView: () => void;
  runExtraction: (quality?: 'preview' | 'full') => Promise<BotanicalWorkerResponse | null>;
  exportPng: () => Promise<void>;
  exportSvg: () => Promise<void>;
  applyToCanvas: (bakeEditable: boolean) => Promise<void>;
}

const initialSample = createSampleBotanicalPlate('orchid-lithograph', 420, 520);
let latestExtractionRequestId = 0;

export const useBotanicalStore = create<BotanicalStoreState>((set, get) => ({
  sampleName: 'Orchid Lithograph',
  sourceImage: initialSample,
  sourceDataUrl: '',
  deltaMask: new Int8Array(initialSample.width * initialSample.height),
  maskRevision: 0,
  extraction: createDefaultBotanicalExtractionParams(),
  laceParams: createDefaultImageToLaceParams(),
  splitCompare: true,
  splitPct: 50,
  previewView: 'extracted',
  activeStep: 'clean',
  brushMode: 'view',
  brushRadius: 14,
  heroZoom: 1,
  heroPan: { x: 0, y: 0 },
  isProcessing: false,
  workerResult: null,
  bitmapGenerationId: 0,
  uploadTriggerNonce: 0,

  loadSample: (sampleId) => {
    latestExtractionRequestId += 1;
    const img = createSampleBotanicalPlate(sampleId, 420, 520);
    set((s) => ({
      sampleName:
        sampleId === 'orchid-lithograph' ? 'Orchid Lithograph' : 'Rose & Fern Study',
      sourceImage: img,
      sourceDataUrl: '',
      deltaMask: new Int8Array(img.width * img.height),
      maskRevision: s.maskRevision + 1,
      heroZoom: 1,
      heroPan: { x: 0, y: 0 },
    }));
  },

  handleFileUpload: async (file) => {
    if (!file.type.startsWith('image/')) return;
    latestExtractionRequestId += 1;
    const { image, sourceDataUrl } = await decodeFileToRawRgba(file, 2048);
    set((s) => ({
      sampleName: file.name.replace(/\.[^.]+$/, '') || 'Botanical Scan',
      sourceImage: image,
      sourceDataUrl,
      deltaMask: new Int8Array(image.width * image.height),
      maskRevision: s.maskRevision + 1,
      heroZoom: 1,
      heroPan: { x: 0, y: 0 },
    }));
  },

  triggerFileUpload: () => set((s) => ({ uploadTriggerNonce: s.uploadTriggerNonce + 1 })),

  setExtraction: (updater) => set((s) => ({ extraction: updater(s.extraction) })),

  setLaceParams: (updater) => set((s) => ({ laceParams: updater(s.laceParams) })),

  setSplitCompare: (splitCompare) => set({ splitCompare }),

  setSplitPct: (pct) => set({ splitPct: Math.max(0, Math.min(100, pct)) }),

  toggleCompare: () =>
    set((s) => {
      if (s.splitCompare) {
        return {
          splitCompare: false,
          previewView: s.previewView === 'extracted' ? 'original' : 'extracted',
        };
      }
      return { splitCompare: true, previewView: 'extracted' };
    }),

  setPreviewView: (previewView) => set({ previewView }),

  setActiveStep: (activeStep) => set({ activeStep }),

  setBrushMode: (brushMode) => set({ brushMode }),

  setBrushRadius: (brushRadius) =>
    set({ brushRadius: Math.max(4, Math.min(36, Math.round(brushRadius))) }),

  paintMaskDisk: (x, y) => {
    const { brushMode, brushRadius, deltaMask, sourceImage } = get();
    if (brushMode === 'view') return;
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
    set((s) => ({
      deltaMask: nextMask,
      maskRevision: s.maskRevision + 1,
    }));
  },

  resetMask: () =>
    set((s) => ({
      deltaMask: new Int8Array(s.sourceImage.width * s.sourceImage.height),
      maskRevision: s.maskRevision + 1,
    })),

  setHeroZoom: (zoom) => set({ heroZoom: Math.max(0.25, Math.min(4.0, zoom)) }),

  setHeroPan: (heroPan) => set({ heroPan }),

  resetHeroView: () => set({ heroZoom: 1, heroPan: { x: 0, y: 0 } }),

  runExtraction: async (quality = 'preview') => {
    const requestId = ++latestExtractionRequestId;
    const { sourceImage, extraction, deltaMask } = get();
    set({ isProcessing: true });
    const outcome = await botanicalWorkerClient.runLatest({
      width: sourceImage.width,
      height: sourceImage.height,
      rgbaData: sourceImage.data,
      extraction,
      manualDeltaMask: deltaMask,
      quality,
    });
    if (outcome.cancelled) {
      if (requestId === latestExtractionRequestId) {
        set({ isProcessing: false });
      }
      return null;
    }
    if (requestId !== latestExtractionRequestId) {
      safeCloseImageBitmap(outcome.result.previewBitmap);
      return null;
    }
    const prevBitmap = get().workerResult?.previewBitmap;
    set((s) => ({
      workerResult: outcome.result,
      bitmapGenerationId: s.bitmapGenerationId + 1,
      isProcessing: false,
    }));
    if (prevBitmap && prevBitmap !== outcome.result.previewBitmap) {
      safeCloseImageBitmap(prevBitmap);
    }
    return outcome.result;
  },

  exportPng: async () => {
    const st = get();
    const full =
      st.workerResult &&
      st.workerResult.quality === 'full' &&
      st.workerResult.width === st.sourceImage.width
        ? st.workerResult
        : await st.runExtraction('full');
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
      `${st.sampleName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engrave.png`,
    );
  },

  exportSvg: async () => {
    const st = get();
    const full =
      st.workerResult &&
      st.workerResult.quality === 'full' &&
      st.workerResult.width === st.sourceImage.width
        ? st.workerResult
        : await st.runExtraction('full');
    if (!full || !full.svgMarkup) return;
    triggerDownload(
      new Blob([full.svgMarkup], { type: 'image/svg+xml' }),
      `${st.sampleName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engrave.svg`,
    );
  },

  applyToCanvas: async (bakeEditable) => {
    const st = get();
    const full =
      st.workerResult &&
      st.workerResult.quality === 'full' &&
      st.workerResult.width === st.sourceImage.width
        ? st.workerResult
        : await st.runExtraction('full');
    if (!full) return;
    const res = buildExtractResult(full, st.extraction);
    const appState = useAppStore.getState();

    if (st.laceParams.architecture === 'none') {
      const colorUrl = rgbaToDataUrl(res.width, res.height, res.colorRgba);
      const id = appState.insertBotanicalMotif({
        name: st.sampleName,
        sourceDataUrl: st.sourceDataUrl,
        width: res.width,
        height: res.height,
        extraction: st.extraction,
        silhouettePolygons: res.silhouettePolygons,
        vectorLayers: res.vectorLayers,
        cachedColorDataUrl: colorUrl,
      });
      if (bakeEditable) {
        useAppStore.getState().bakeSelectedBotanicalMotifNode(id);
      }
      return;
    }

    const scene = synthesizeBotanicalLaceScene(res, st.laceParams);
    appState.applySynthesizedBotanicalLace(scene);
  },
}));
