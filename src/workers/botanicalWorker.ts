import type { BotanicalExtractionParams, Vec2 } from '../engine/document/schema';
import type { GeneratedSubLayer } from '../engine/procedural/laceShui/grammarTypes';
import { cleanBotanicalScan } from '../engine/botanical/scanCleaner';
import { extractBotanicalMotif } from '../engine/botanical/engraveExtractor';

export interface BotanicalWorkerRequest {
  jobId: number;
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
  extraction: BotanicalExtractionParams;
  manualDeltaBuffer?: ArrayBuffer | null;
}

export interface BotanicalWorkerResponse {
  jobId: number;
  width: number;
  height: number;
  cleanedRgbaBuffer: ArrayBuffer;
  colorBuffer: ArrayBuffer;
  elevationBuffer: ArrayBuffer;
  silhouetteMaskBuffer: ArrayBuffer;
  silhouettePolygons: Vec2[][];
  vectorLayers: GeneratedSubLayer[];
  svgMarkup: string;
  prunedSpeckleCount: number;
  prunedCaptionCount: number;
  elapsedMs: number;
  error?: string;
}

export function runBotanicalJobSync(req: BotanicalWorkerRequest): BotanicalWorkerResponse {
  const t0 = performance.now();
  const rgba = new Uint8ClampedArray(req.rgbaBuffer);
  const manualDeltaMask = req.manualDeltaBuffer
    ? new Int8Array(req.manualDeltaBuffer)
    : undefined;

  const cleaned = cleanBotanicalScan(
    { width: req.width, height: req.height, data: rgba },
    {
      paperNormalize: req.extraction.paperNormalize,
      denoiseStrength: req.extraction.denoiseStrength,
      foxingRemoval: req.extraction.foxingRemoval,
      autoRemoveCaption: req.extraction.autoRemoveCaption,
      manualDeltaMask,
    },
  );

  const extracted = extractBotanicalMotif(cleaned, {
    extractionMode: req.extraction.extractionMode,
    inkThreshold: req.extraction.inkThreshold,
    lineCrispness: req.extraction.lineCrispness,
    inkwashDepth: req.extraction.inkwashDepth,
    threadPitchPx: req.extraction.threadPitchPx,
    cordonnetWidthPx: req.extraction.cordonnetWidthPx,
    transparentBg: req.extraction.transparentBg,
  });

  const elapsedMs = performance.now() - t0;

  return {
    jobId: req.jobId,
    width: req.width,
    height: req.height,
    cleanedRgbaBuffer: cleaned.cleanedRgba.buffer.slice(0) as ArrayBuffer,
    colorBuffer: extracted.colorRgba.buffer.slice(0) as ArrayBuffer,
    elevationBuffer: extracted.elevationBuffer.buffer.slice(0) as ArrayBuffer,
    silhouetteMaskBuffer: extracted.silhouetteMask.buffer.slice(0) as ArrayBuffer,
    silhouettePolygons: extracted.silhouettePolygons,
    vectorLayers: extracted.vectorLayers,
    svgMarkup: extracted.svgMarkup,
    prunedSpeckleCount: cleaned.prunedSpeckleCount,
    prunedCaptionCount: cleaned.prunedCaptionCount,
    elapsedMs,
  };
}

if (typeof self !== 'undefined' && typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function') {
  self.onmessage = (event: MessageEvent<BotanicalWorkerRequest>) => {
    const req = event.data;
    try {
      const res = runBotanicalJobSync(req);
      const transfer: Transferable[] = [
        res.cleanedRgbaBuffer,
        res.colorBuffer,
        res.elevationBuffer,
        res.silhouetteMaskBuffer,
      ];
      (self as unknown as { postMessage: (msg: BotanicalWorkerResponse, transfer: Transferable[]) => void }).postMessage(
        res,
        transfer,
      );
    } catch (err) {
      const empty = new ArrayBuffer(0);
      const failRes: BotanicalWorkerResponse = {
        jobId: req.jobId,
        width: req.width,
        height: req.height,
        cleanedRgbaBuffer: empty,
        colorBuffer: new ArrayBuffer(0),
        elevationBuffer: new ArrayBuffer(0),
        silhouetteMaskBuffer: new ArrayBuffer(0),
        silhouettePolygons: [],
        vectorLayers: [],
        svgMarkup: '',
        prunedSpeckleCount: 0,
        prunedCaptionCount: 0,
        elapsedMs: 0,
        error: err instanceof Error ? err.message : String(err),
      };
      (self as unknown as { postMessage: (msg: BotanicalWorkerResponse) => void }).postMessage(
        failRes,
      );
    }
  };
}
