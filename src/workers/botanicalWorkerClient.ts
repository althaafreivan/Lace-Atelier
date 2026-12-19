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

class BotanicalWorkerClient {
  private worker: Worker | null = null;
  private nextJobId = 1;
  private activeJob: PendingJob | null = null;
  private queuedJob: PendingJob | null = null;

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      this.worker = new Worker(new URL('./botanicalWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<BotanicalWorkerResponse>) => {
        const res = e.data;
        const active = this.activeJob;
        this.activeJob = null;

        if (active) {
          if (this.queuedJob) {
            // A newer job superseded this one while it was running
            active.resolve({ cancelled: true });
          } else {
            active.resolve({ cancelled: false, result: res });
          }
        }

        if (this.queuedJob) {
          const next = this.queuedJob;
          this.queuedJob = null;
          this.dispatch(next);
        }
      };
    }
    return this.worker;
  }

  private dispatch(job: PendingJob): void {
    this.activeJob = job;
    const worker = this.ensureWorker();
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

    if (!worker) {
      // Synchronous Node/Vitest fallback
      this.activeJob = null;
      const res = runBotanicalJobSync(req);
      job.resolve({ cancelled: false, result: res });
      return;
    }

    const transfer: Transferable[] = [rgbaCopy];
    if (deltaCopy) transfer.push(deltaCopy);
    worker.postMessage(req, transfer);
  }

  public runLatest(input: BotanicalJobInput): Promise<BotanicalJobOutcome> {
    const jobId = this.nextJobId++;
    return new Promise((resolve) => {
      const job: PendingJob = { jobId, input, resolve };
      if (this.activeJob) {
        if (this.queuedJob) {
          this.queuedJob.resolve({ cancelled: true });
        }
        this.queuedJob = job;
      } else {
        this.dispatch(job);
      }
    });
  }
}

export const botanicalWorkerClient = new BotanicalWorkerClient();
