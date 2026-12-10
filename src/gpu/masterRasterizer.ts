import type {
  BezierAnchor,
  BooleanOp,
  DocumentState,
  SceneNode,
} from '../engine/document/schema';
import {
  evaluateNodeGeometry,
  flattenEvaluatedSubPaths,
  type EvaluatedGeometry,
} from '../engine/geometry/procedural';
import { getSymmetryMatrices, getWrapOffsets } from '../engine/geometry/symmetry';
import {
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  identityMatrix,
  multiplyMatrix,
  padBBox,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from '../engine/geometry/transform';

export interface RasterizedTilePair {
  width: number;
  height: number;
  colorCanvas: HTMLCanvasElement;
  maskCanvas: HTMLCanvasElement;
}

function traceSubPath(
  ctx: CanvasRenderingContext2D,
  anchors: BezierAnchor[],
  closed: boolean,
): void {
  if (anchors.length === 0) return;
  const first = anchors[0];
  ctx.moveTo(first.pos.x, first.pos.y);

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    ctx.bezierCurveTo(
      prev.pos.x + prev.handleOut.x,
      prev.pos.y + prev.handleOut.y,
      curr.pos.x + curr.handleIn.x,
      curr.pos.y + curr.handleIn.y,
      curr.pos.x,
      curr.pos.y,
    );
  }

  if (closed && anchors.length > 1) {
    const last = anchors[anchors.length - 1];
    ctx.bezierCurveTo(
      last.pos.x + last.handleOut.x,
      last.pos.y + last.handleOut.y,
      first.pos.x + first.handleIn.x,
      first.pos.y + first.handleIn.y,
      first.pos.x,
      first.pos.y,
    );
    ctx.closePath();
  }
}

function booleanOpToComposite(op: BooleanOp): GlobalCompositeOperation {
  switch (op) {
    case 'add':
      return 'source-over';
    case 'subtract':
      return 'destination-out';
    case 'intersect':
      return 'source-in';
    case 'exclude':
      return 'xor';
  }
}

function computeEvaluatedBBox(geo: EvaluatedGeometry, strokePad: number): BBox {
  let box = emptyBBox();
  const all = flattenEvaluatedSubPaths(geo);
  for (const sp of all) {
    for (const a of sp.anchors) {
      box = expandBBoxPoint(box, a.pos);
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleIn.x, y: a.pos.y + a.handleIn.y });
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleOut.x, y: a.pos.y + a.handleOut.y });
    }
  }
  return padBBox(box, strokePad);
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
 * Rasterizes Master Tile into two aligned offscreen 2D canvases:
 * - colorCanvas: RGB = albedo, A = alpha
 * - maskCanvas: R = 255, G = elevation * 255, B = threadRoundness * 255, A = alpha
 */
export class MasterRasterizer {
  private readonly colorCanvas: HTMLCanvasElement;
  private readonly colorCtx: CanvasRenderingContext2D;
  private readonly maskCanvas: HTMLCanvasElement;
  private readonly maskCtx: CanvasRenderingContext2D;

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
      this.colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (this.maskCanvas.width !== width || this.maskCanvas.height !== height) {
      this.maskCanvas.width = width;
      this.maskCanvas.height = height;
      this.maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    }

    const scaleX = width / doc.tileWidth;
    const scaleY = height / doc.tileHeight;

    this.colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.colorCtx.clearRect(0, 0, width, height);
    this.colorCtx.save();
    this.colorCtx.scale(scaleX, scaleY);

    this.maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.maskCtx.clearRect(0, 0, width, height);
    this.maskCtx.save();
    this.maskCtx.scale(scaleX, scaleY);

    const symMatrices = getSymmetryMatrices(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    for (const rootId of doc.rootIds) {
      const node = doc.nodes[rootId];
      if (!node || !node.visible) continue;
      this.renderNode(doc, node, symMatrices);
    }

    this.colorCtx.restore();
    this.maskCtx.restore();

    return {
      width,
      height,
      colorCanvas: this.colorCanvas,
      maskCanvas: this.maskCanvas,
    };
  }

  private renderNode(doc: DocumentState, node: SceneNode, symMatrices: Mat2D[]): void {
    if (node.type === 'group') {
      for (const cid of node.childIds) {
        const child = doc.nodes[cid];
        if (child && child.visible) {
          this.renderNode(doc, child, symMatrices);
        }
      }
      return;
    }

    const geo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight);
    const strokeWidth = geo.overrideStrokeWidth ?? node.style.strokeWidth;
    const strokePad = node.style.strokeEnabled ? strokeWidth * 0.5 : 0;
    const localBBox = computeEvaluatedBBox(geo, strokePad);
    const nodeWorld =
      node.type === 'procedural-stamp'
        ? identityMatrix()
        : getNodeWorldMatrix(node, doc.nodes);

    for (const symM of symMatrices) {
      const combined = multiplyMatrix(symM, nodeWorld);
      const symBBox = transformBBox(localBBox, combined);
      const wraps = getWrapOffsets(symBBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
      for (const wOff of wraps) {
        const finalMat = multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined);
        this.drawGeometry(node, geo, finalMat, strokeWidth);
      }
    }
  }

  private drawGeometry(
    node: SceneNode,
    geo: EvaluatedGeometry,
    matrix: Mat2D,
    strokeWidth: number,
  ): void {
    if (geo.layers && geo.layers.length > 0) {
      for (const subLayer of geo.layers) {
        if (subLayer.subPaths.length === 0) continue;
        const effectiveOp =
          node.booleanOp === 'subtract' ? 'subtract' : subLayer.booleanOp;
        const layerComposite = booleanOpToComposite(effectiveOp);
        const layerElevByte = Math.round(Math.max(0, Math.min(1, subLayer.elevation)) * 255);
        const layerRoundByte = Math.round(Math.max(0, Math.min(1, subLayer.threadRoundness)) * 255);
        const layerMaskColor = `rgb(255, ${layerElevByte}, ${layerRoundByte})`;
        const drawSubLayer = (
          ctx: CanvasRenderingContext2D,
          fillStyle: string,
          strokeStyle: string,
        ) => {
          ctx.save();
          ctx.globalCompositeOperation = layerComposite;
          ctx.globalAlpha = node.style.opacity * subLayer.opacity;
          ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
          ctx.beginPath();
          for (const sp of subLayer.subPaths) {
            traceSubPath(ctx, sp.anchors, sp.closed);
          }
          if (subLayer.fillEnabled) {
            ctx.fillStyle = fillStyle;
            ctx.fill('evenodd');
          }
          if (subLayer.strokeEnabled && subLayer.strokeWidth > 0) {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = subLayer.strokeWidth;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
          ctx.restore();
        };

        drawSubLayer(
          this.colorCtx,
          effectiveOp === 'subtract' ? '#000000' : subLayer.fillColor,
          effectiveOp === 'subtract' ? '#000000' : subLayer.strokeColor,
        );
        drawSubLayer(this.maskCtx, layerMaskColor, layerMaskColor);
      }
      return;
    }

    const elevByte = Math.round(Math.max(0, Math.min(1, node.style.elevation)) * 255);
    const roundByte = Math.round(Math.max(0, Math.min(1, node.style.threadRoundness)) * 255);
    const maskColor = `rgb(255, ${elevByte}, ${roundByte})`;
    const compositeOp = booleanOpToComposite(node.booleanOp);

    const drawToCtx = (
      ctx: CanvasRenderingContext2D,
      fillStyle: string,
      strokeStyle: string,
    ) => {
      ctx.save();
      ctx.globalCompositeOperation = compositeOp;
      ctx.globalAlpha = node.style.opacity;
      ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

      if (geo.fillSubPaths && geo.fillSubPaths.length > 0 && node.style.fillEnabled) {
        ctx.beginPath();
        for (const sp of geo.fillSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }

      if (geo.variableWidthSubPaths && geo.variableWidthSubPaths.length > 0) {
        ctx.beginPath();
        for (const sp of geo.variableWidthSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fillStyle = strokeStyle;
        ctx.fill();
      }

      if (geo.subPaths.length > 0) {
        ctx.beginPath();
        for (const sp of geo.subPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        if (node.style.fillEnabled && !geo.strokeOnly) {
          ctx.fillStyle = fillStyle;
          ctx.fill('evenodd');
        }
        if (node.style.strokeEnabled && strokeWidth > 0) {
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = strokeWidth;
          ctx.lineCap = node.style.strokeCap;
          ctx.lineJoin = node.style.strokeJoin;
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    drawToCtx(
      this.colorCtx,
      node.booleanOp === 'subtract' ? '#000000' : node.style.fillColor,
      node.booleanOp === 'subtract' ? '#000000' : node.style.strokeColor,
    );
    drawToCtx(this.maskCtx, maskColor, maskColor);
  }
}
