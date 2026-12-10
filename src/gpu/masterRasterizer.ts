import type { DocumentState } from '../engine/document/schema';
import { SemanticCompositor } from '../engine/renderer/semanticCompositor';

export interface RasterizedTilePair {
  width: number;
  height: number;
  colorCanvas: HTMLCanvasElement;
  maskCanvas: HTMLCanvasElement;
}

export function computeTargetRasterSize(
  tileWidth: number,
  tileHeight: number,
  maxDim: number,
): { width: number; height: number } {
  const safeW = Math.max(1, tileWidth);
  const safeH = Math.max(1, tileHeight);
  if (safeW >= safeH) {
    return {
      width: maxDim,
      height: Math.max(64, Math.round(maxDim * (safeH / safeW))),
    };
  }
  return {
    width: Math.max(64, Math.round(maxDim * (safeW / safeH))),
    height: maxDim,
  };
}

/**
 * Rasterizes Master Tile into two aligned offscreen 2D canvases via shared SemanticCompositor:
 * - colorCanvas: RGB = albedo, A = alpha
 * - maskCanvas: R = 255, G = elevation * 255, B = threadRoundness * 255, A = alpha
 */
export class MasterRasterizer {
  private readonly colorCanvas: HTMLCanvasElement;
  private readonly colorCtx: CanvasRenderingContext2D;
  private readonly maskCanvas: HTMLCanvasElement;
  private readonly maskCtx: CanvasRenderingContext2D;
  private readonly compositor = new SemanticCompositor();

  constructor() {
    this.colorCanvas = document.createElement('canvas');
    const cc = this.colorCanvas.getContext('2d');
    if (!cc) throw new Error('Failed to create color offscreen 2D context');
    this.colorCtx = cc;

    this.maskCanvas = document.createElement('canvas');
    const mc = this.maskCanvas.getContext('2d');
    if (!mc) throw new Error('Failed to create mask offscreen 2D context');
    this.maskCtx = mc;
  }

  public rasterize(doc: DocumentState, maxDim: number): RasterizedTilePair {
    const { width, height } = computeTargetRasterSize(
      doc.tileWidth,
      doc.tileHeight,
      maxDim,
    );
    if (this.colorCanvas.width !== width || this.colorCanvas.height !== height) {
      this.colorCanvas.width = width;
      this.colorCanvas.height = height;
    }
    if (this.maskCanvas.width !== width || this.maskCanvas.height !== height) {
      this.maskCanvas.width = width;
      this.maskCanvas.height = height;
    }

    this.compositor.renderTile({
      doc,
      targetColorCtx: this.colorCtx,
      targetMaskCtx: this.maskCtx,
      bufferWidth: width,
      bufferHeight: height,
    });

    return {
      width,
      height,
      colorCanvas: this.colorCanvas,
      maskCanvas: this.maskCanvas,
    };
  }
}
