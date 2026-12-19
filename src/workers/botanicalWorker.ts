import type { BotanicalExtractionParams, Vec2 } from '../engine/document/schema';
import type { GeneratedSubLayer } from '../engine/procedural/laceShui/grammarTypes';
import { cleanBotanicalScan } from '../engine/botanical/scanCleaner';
import { extractBotanicalMotif } from '../engine/botanical/engraveExtractor';

export type BotanicalJobQuality = 'preview' | 'full';

export interface BotanicalWorkerRequest {
  jobId: number;
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
  extraction: BotanicalExtractionParams;
  manualDeltaBuffer?: ArrayBuffer | null;
  quality?: BotanicalJobQuality;
}

export interface BotanicalWorkerResponse {
  jobId: number;
  width: number;
  height: number;
  quality: BotanicalJobQuality;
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
  previewBitmap?: ImageBitmap;
  error?: string;
}

function downscaleRgbaAndDelta(
  srcW: number,
  srcH: number,
  srcRgba: Uint8ClampedArray,
  srcDelta: Int8Array | undefined,
  maxEdge: number,
): { width: number; height: number; rgba: Uint8ClampedArray; delta?: Int8Array } {
  const longest = Math.max(srcW, srcH);
  if (longest <= maxEdge) {
    return { width: srcW, height: srcH, rgba: srcRgba, delta: srcDelta };
  }
  const scale = maxEdge / longest;
  const dstW = Math.max(16, Math.round(srcW * scale));
  const dstH = Math.max(16, Math.round(srcH * scale));
  const rgba = new Uint8ClampedArray(dstW * dstH * 4);
  const delta = srcDelta ? new Int8Array(dstW * dstH) : undefined;
  const ratioX = srcW / dstW;
  const ratioY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * ratioY));
    const sRow = sy * srcW;
    const dRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * ratioX));
      const sIdx = (sRow + sx) * 4;
      const dIdx = (dRow + x) * 4;
      rgba[dIdx] = srcRgba[sIdx];
      rgba[dIdx + 1] = srcRgba[sIdx + 1];
      rgba[dIdx + 2] = srcRgba[sIdx + 2];
      rgba[dIdx + 3] = srcRgba[sIdx + 3];
      if (delta && srcDelta) {
        delta[dRow + x] = srcDelta[sRow + sx];
      }
    }
  }
  return { width: dstW, height: dstH, rgba, delta };
}

export function runBotanicalJobSync(req: BotanicalWorkerRequest): BotanicalWorkerResponse {
  const t0 = performance.now();
  const quality: BotanicalJobQuality = req.quality ?? 'full';
  const maxEdge = quality === 'preview' ? 360 : 2048;

  const rawRgba = new Uint8ClampedArray(req.rgbaBuffer);
  const rawDelta = req.manualDeltaBuffer
    ? new Int8Array(req.manualDeltaBuffer)
    : undefined;
  const scaled = downscaleRgbaAndDelta(req.width, req.height, rawRgba, rawDelta, maxEdge);

  const cleaned = cleanBotanicalScan(
    { width: scaled.width, height: scaled.height, data: scaled.rgba },
    {
      paperNormalize: req.extraction.paperNormalize,
      denoiseStrength: req.extraction.denoiseStrength,
      foxingRemoval: req.extraction.foxingRemoval,
      autoRemoveCaption: req.extraction.autoRemoveCaption,
      manualDeltaMask: scaled.delta,
      quality,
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
    quality,
  });

  const elapsedMs = performance.now() - t0;

  return {
    jobId: req.jobId,
    width: scaled.width,
    height: scaled.height,
    quality,
    cleanedRgbaBuffer: cleaned.cleanedRgba.buffer as ArrayBuffer,
    colorBuffer: extracted.colorRgba.buffer as ArrayBuffer,
    elevationBuffer: extracted.elevationBuffer.buffer as ArrayBuffer,
    silhouetteMaskBuffer: extracted.silhouetteMask.buffer as ArrayBuffer,
    silhouettePolygons: extracted.silhouettePolygons,
    vectorLayers: extracted.vectorLayers,
    svgMarkup: extracted.svgMarkup,
    prunedSpeckleCount: cleaned.prunedSpeckleCount,
    prunedCaptionCount: cleaned.prunedCaptionCount,
    elapsedMs,
  };
}

if (typeof self !== 'undefined' && typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function') {
  self.onmessage = async (event: MessageEvent<BotanicalWorkerRequest>) => {
    const req = event.data;
    try {
      const res = runBotanicalJobSync(req);
      const transfer: Transferable[] = [
        res.cleanedRgbaBuffer,
        res.colorBuffer,
        res.elevationBuffer,
        res.silhouetteMaskBuffer,
      ];
      if (
        res.quality === 'preview' &&
        res.colorBuffer.byteLength === res.width * res.height * 4 &&
        typeof createImageBitmap === 'function' &&
        typeof ImageData === 'function'
      ) {
        try {
          const imgData = new ImageData(
            new Uint8ClampedArray(res.colorBuffer),
            res.width,
            res.height,
          );
          const bmp = await createImageBitmap(imgData);
          res.previewBitmap = bmp;
          transfer.push(bmp);
        } catch (bmpErr) {
          console.warn('Preview ImageBitmap creation skipped:', bmpErr);
        }
      }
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
        quality: req.quality ?? 'full',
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
