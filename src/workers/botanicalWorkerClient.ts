import type { BotanicalExtractionParams } from '../engine/document/schema';
import {
  runBotanicalJobSync,
  type BotanicalJobQuality,
  type BotanicalWorkerRequest,
  type BotanicalWorkerResponse,
} from './botanicalWorker';

export interface BotanicalJobInput {
  width: number;
  height: number;
  rgbaData: Uint8ClampedArray;
  extraction: BotanicalExtractionParams;
  manualDeltaMask?: Int8Array | null;
  quality?: BotanicalJobQuality;
}

export type BotanicalJobOutcome =
  | { cancelled: true }
  | { cancelled: false; result: BotanicalWorkerResponse };

interface PendingJob {
  jobId: number;
  input: BotanicalJobInput;
  resolve: (outcome: BotanicalJobOutcome) => void;
}

export interface BotanicalWorkerClientOptions {
  runner?: (req: BotanicalWorkerRequest) => Promise<BotanicalWorkerResponse>;
  scheduleFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

const closedBitmaps = new WeakSet<ImageBitmap>();

export function isImageBitmapUsable(
  bmp: ImageBitmap | null | undefined,
): bmp is ImageBitmap {
  if (!bmp || closedBitmaps.has(bmp)) return false;
  try {
    return bmp.width > 0 && bmp.height > 0;
  } catch {
    return false;
  }
}

export function safeCloseImageBitmap(bmp: ImageBitmap | null | undefined): void {
  if (!bmp || closedBitmaps.has(bmp)) return;
  closedBitmaps.add(bmp);
  if (typeof bmp.close === 'function') {
    try {
      bmp.close();
    } catch {
      // Already detached by browser/worker transfer
    }
  }
}

function closePreviewBitmap(res: BotanicalWorkerResponse | undefined): void {
  safeCloseImageBitmap(res?.previewBitmap);
}

export class BotanicalWorkerClient {
  private worker: Worker | null = null;
  private nextJobId = 1;
  private activeJob: PendingJob | null = null;
  private queuedJob: PendingJob | null = null;
  private rafScheduledId: number | null = null;
  private readonly customRunner?: (req: BotanicalWorkerRequest) => Promise<BotanicalWorkerResponse>;
  private readonly scheduleFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;

  constructor(options?: BotanicalWorkerClientOptions) {
    this.customRunner = options?.runner;
    this.scheduleFrame =
      options?.scheduleFrame ??
      ((cb: () => void) => {
        if (typeof requestAnimationFrame === 'function') {
          return requestAnimationFrame(() => cb());
        }
        return setTimeout(cb, 0) as unknown as number;
      });
    this.cancelFrame =
      options?.cancelFrame ??
      ((id: number) => {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(id);
        } else {
          clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
        }
      });
  }

  private ensureWorker(): Worker | null {
    if (this.customRunner) return null;
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      this.worker = new Worker(new URL('./botanicalWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<BotanicalWorkerResponse>) => {
        this.handleJobComplete(e.data);
      };
      this.worker.onerror = (err: ErrorEvent) => {
        console.warn('Botanical worker error:', err.message || err);
        const active = this.activeJob;
        this.activeJob = null;
        if (active) {
          active.resolve({ cancelled: true });
        }
        if (this.queuedJob) {
          this.scheduleDispatch();
        }
      };
    }
    return this.worker;
  }

  private handleJobComplete(res: BotanicalWorkerResponse): void {
    const active = this.activeJob;
    if (!active || res.jobId !== active.jobId) {
      // Ignore stale/out-of-order worker response and release any attached bitmap
      closePreviewBitmap(res);
      return;
    }

    this.activeJob = null;

    if (this.queuedJob) {
      // A newer job superseded this one while it was in-flight
      closePreviewBitmap(res);
      active.resolve({ cancelled: true });
    } else {
      active.resolve({ cancelled: false, result: res });
    }

    if (this.queuedJob) {
      this.scheduleDispatch();
    }
  }

  private scheduleDispatch(): void {
    if (this.rafScheduledId !== null || this.activeJob || !this.queuedJob) return;
    this.rafScheduledId = this.scheduleFrame(() => {
      this.rafScheduledId = null;
      if (this.activeJob || !this.queuedJob) return;
      const next = this.queuedJob;
      this.queuedJob = null;
      this.dispatch(next);
    });
  }

  private buildRequest(job: PendingJob): {
    req: BotanicalWorkerRequest;
    transfer: Transferable[];
  } {
    const rgbaCopy = job.input.rgbaData.slice().buffer as ArrayBuffer;
    const deltaCopy = job.input.manualDeltaMask
      ? (job.input.manualDeltaMask.slice().buffer as ArrayBuffer)
      : null;

    const req: BotanicalWorkerRequest = {
      jobId: job.jobId,
      width: job.input.width,
      height: job.input.height,
      rgbaBuffer: rgbaCopy,
      extraction: job.input.extraction,
      manualDeltaBuffer: deltaCopy,
      quality: job.input.quality ?? 'full',
    };
    const transfer: Transferable[] = [rgbaCopy];
    if (deltaCopy) transfer.push(deltaCopy);
    return { req, transfer };
  }

  private dispatch(job: PendingJob): void {
    this.activeJob = job;
    const { req, transfer } = this.buildRequest(job);

    if (this.customRunner) {
      void this.customRunner(req).then((res) => {
        this.handleJobComplete(res);
      });
      return;
    }

    const worker = this.ensureWorker();
    if (!worker) {
      // Synchronous Node/Vitest fallback
      this.activeJob = null;
      const res = runBotanicalJobSync(req);
      job.resolve({ cancelled: false, result: res });
      return;
    }

    worker.postMessage(req, transfer);
  }

  public runLatest(input: BotanicalJobInput): Promise<BotanicalJobOutcome> {
    const jobId = this.nextJobId++;
    return new Promise((resolve) => {
      const job: PendingJob = { jobId, input, resolve };
      const shouldUseRaf =
        Boolean(this.customRunner) ||
        (typeof Worker !== 'undefined' && typeof requestAnimationFrame === 'function');

      if (!shouldUseRaf) {
        // Immediate synchronous Node/Vitest fallback when no worker/rAF exists
        if (this.activeJob) {
          if (this.queuedJob) {
            this.queuedJob.resolve({ cancelled: true });
          }
          this.queuedJob = job;
          return;
        }
        this.dispatch(job);
        return;
      }

      if (this.queuedJob) {
        this.queuedJob.resolve({ cancelled: true });
      }
      this.queuedJob = job;

      if (!this.activeJob) {
        this.scheduleDispatch();
      }
    });
  }

  public dispose(): void {
    if (this.rafScheduledId !== null) {
      this.cancelFrame(this.rafScheduledId);
      this.rafScheduledId = null;
    }
    if (this.queuedJob) {
      this.queuedJob.resolve({ cancelled: true });
      this.queuedJob = null;
    }
    if (this.activeJob) {
      this.activeJob.resolve({ cancelled: true });
      this.activeJob = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

export const botanicalWorkerClient = new BotanicalWorkerClient();
