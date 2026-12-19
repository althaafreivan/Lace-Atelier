import type {
  BooleanOp,
  DocumentState,
  FillPattern,
  LayerRole,
  SceneNode,
  StrokeAlign,
} from '../document/schema';
import { resolveNodeSemantics } from '../document/schema';
import {
  evaluateNodeGeometry,
  flattenEvaluatedSubPaths,
  type EvaluatedGeometry,
} from '../geometry/procedural';
import { getSymmetryMatrices, getWrapOffsets } from '../geometry/symmetry';
import {
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  identityMatrix,
  multiplyMatrix,
  padBBox,
  rotateMatrix,
  scaleMatrix,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from '../geometry/transform';
import {
  computeStyleStrokePad,
  drawStyledSubPaths,
  traceSubPath,
  type StyledDrawOptions,
} from './styledPathRenderer';
import {
  quantizeSymbolScaleBucket,
  SYMBOL_CACHE_MAX_BYTES,
  SYMBOL_CACHE_MAX_ENTRIES,
  SymbolBitmapLRUCache,
  type SymbolCacheStats,
} from './tileCache';
import type { SubPathData } from '../geometry/bezierMath';

export interface CompositorBuffer {
  canvas: CanvasImageSource;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  resize: (width: number, height: number) => void;
}

export type BufferFactory = (width: number, height: number) => CompositorBuffer;

function defaultBrowserBufferFactory(width: number, height: number): CompositorBuffer {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for SemanticCompositor');
  }
  return {
    canvas,
    ctx,
    width: canvas.width,
    height: canvas.height,
    resize(nextW: number, nextH: number) {
      const w = Math.max(1, nextW);
      const h = Math.max(1, nextH);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      this.width = w;
      this.height = h;
    },
  };
}

interface SemanticDrawItem {
  role: LayerRole;
  knockoutBelow: boolean;
  knockoutGapPx: number;
  punchThroughFond: boolean;
  booleanOp: BooleanOp;
  subPaths: SubPathData[];
  fillSubPaths?: SubPathData[];
  variableWidthSubPaths?: SubPathData[];
  strokeOnly?: boolean;
  symbolCacheKey?: string;
  symbolLocalBBox?: BBox;
  styleOpts: StyledDrawOptions;
  maskFillColor: string;
  maskStrokeColor: string;
  matrices: Mat2D[];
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

function computeEvaluatedBBox(
  subPaths: SubPathData[],
  strokePad: number,
): BBox {
  let box = emptyBBox();
  for (const sp of subPaths) {
    for (const a of sp.anchors) {
      box = expandBBoxPoint(box, a.pos);
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleIn.x, y: a.pos.y + a.handleIn.y });
      box = expandBBoxPoint(box, { x: a.pos.x + a.handleOut.x, y: a.pos.y + a.handleOut.y });
    }
  }
  return padBBox(box, strokePad);
}

function toMaskColor(elevation: number, roundness: number): string {
  const elevByte = Math.round(Math.max(0, Math.min(1, elevation)) * 255);
  const roundByte = Math.round(Math.max(0, Math.min(1, roundness)) * 255);
  return `rgb(255, ${elevByte}, ${roundByte})`;
}

/**
 * Shared 4-pass Non-Destructive Semantic Compositor (`Fond` -> `Motif` -> `Hole` -> `Composite`).
 * Used identically by Viewport2D and MasterRasterizer so 2D preview, 3D PBR textures, and
 * clean vector export stay 100% consistent.
 */
export class SemanticCompositor {
  private readonly makeBuffer: BufferFactory;
  private fondColorBuf: CompositorBuffer | null = null;
  private motifColorBuf: CompositorBuffer | null = null;
  private fondMaskBuf: CompositorBuffer | null = null;
  private motifMaskBuf: CompositorBuffer | null = null;
  private readonly symbolBitmapCache = new SymbolBitmapLRUCache<CompositorBuffer>(
    SYMBOL_CACHE_MAX_ENTRIES,
    SYMBOL_CACHE_MAX_BYTES,
  );
  private currentTileScale = 1;

  constructor(createBuffer: BufferFactory = defaultBrowserBufferFactory) {
    this.makeBuffer = createBuffer;
  }

  public getSymbolCacheStats(): SymbolCacheStats {
    return this.symbolBitmapCache.getStats();
  }

  public clearSymbolCache(): void {
    this.symbolBitmapCache.clear();
  }

  private ensureBuffers(width: number, height: number, includeMask: boolean): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    if (!this.fondColorBuf) {
      this.fondColorBuf = this.makeBuffer(w, h);
      this.motifColorBuf = this.makeBuffer(w, h);
    } else {
      this.fondColorBuf.resize(w, h);
      this.motifColorBuf!.resize(w, h);
    }
    if (includeMask) {
      if (!this.fondMaskBuf) {
        this.fondMaskBuf = this.makeBuffer(w, h);
        this.motifMaskBuf = this.makeBuffer(w, h);
      } else {
        this.fondMaskBuf.resize(w, h);
        this.motifMaskBuf!.resize(w, h);
      }
    }
  }

  private collectItems(
    doc: DocumentState,
    bufferWidth: number,
    bufferHeight: number,
    offsetTileX = 0,
    offsetTileY = 0,
  ): SemanticDrawItem[] {
    const items: SemanticDrawItem[] = [];
    const symMatrices = getSymmetryMatrices(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    void bufferWidth;
    void bufferHeight;

    const visit = (node: SceneNode, inheritedHole = false) => {
      if (!node.visible) return;
      const sem = resolveNodeSemantics(node);
      const nodeIsHole = inheritedHole || sem.layerRole === 'hole' || node.booleanOp === 'subtract';

      if (node.type === 'group') {
        for (const cid of node.childIds) {
          const child = doc.nodes[cid];
          if (child) visit(child, nodeIsHole);
        }
        return;
      }

      const geo: EvaluatedGeometry = evaluateNodeGeometry(
        node,
        doc.nodes,
        doc.tileWidth,
        doc.tileHeight,
        doc.symbolDefs,
      );
      const nodeWorld =
        node.type === 'procedural-stamp'
          ? identityMatrix()
          : getNodeWorldMatrix(node, doc.nodes);

      const nodeMatricesForBox = (localBox: BBox): Mat2D[] => {
        const mats: Mat2D[] = [];
        for (const symM of symMatrices) {
          const combined = multiplyMatrix(symM, nodeWorld);
          const symBox = transformBBox(localBox, combined);
          const wraps = getWrapOffsets(symBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
          for (const wOff of wraps) {
            mats.push(
              multiplyMatrix(
                translateMatrix(wOff.x + offsetTileX, wOff.y + offsetTileY),
                combined,
              ),
            );
          }
        }
        return mats;
      };

      if (geo.layers && geo.layers.length > 0) {
        for (const subLayer of geo.layers) {
          const symDef =
            subLayer.sourceSymbolId && geo.symbolDefs
              ? geo.symbolDefs[subLayer.sourceSymbolId]
              : undefined;
          const isInstanced = Boolean(
            symDef && subLayer.symbolInstances && subLayer.symbolInstances.length > 0,
          );
          const effectiveSubPaths = isInstanced ? symDef!.subPaths : subLayer.subPaths;
          if (effectiveSubPaths.length === 0) continue;

          const subPad =
            (subLayer.strokeEnabled
              ? computeStyleStrokePad(
                  {
                    strokeEnabled: subLayer.strokeEnabled,
                    strokeAlign: subLayer.strokeAlign,
                    doubleOutline: subLayer.doubleOutline,
                    doubleOutlineGap: subLayer.doubleOutlineGap,
                    doubleOutlineWidth: subLayer.doubleOutlineWidth,
                  },
                  subLayer.strokeWidth,
                )
              : 0) + (subLayer.knockoutGapPx ?? sem.knockoutGapPx);
          const localSubBox = computeEvaluatedBBox(effectiveSubPaths, subPad);

          let subMatrices: Mat2D[];
          if (isInstanced && subLayer.symbolInstances) {
            subMatrices = [];
            for (const inst of subLayer.symbolInstances) {
              const instLocal = multiplyMatrix(
                translateMatrix(inst.x, inst.y),
                multiplyMatrix(rotateMatrix(inst.rotation), scaleMatrix(inst.scaleX, inst.scaleY)),
              );
              const instNode = multiplyMatrix(nodeWorld, instLocal);
              for (const symM of symMatrices) {
                const combined = multiplyMatrix(symM, instNode);
                const symBox = transformBBox(localSubBox, combined);
                const wraps = getWrapOffsets(symBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
                for (const wOff of wraps) {
                  subMatrices.push(
                    multiplyMatrix(
                      translateMatrix(wOff.x + offsetTileX, wOff.y + offsetTileY),
                      combined,
                    ),
                  );
                }
              }
            }
          } else {
            subMatrices = nodeMatricesForBox(localSubBox);
          }
          if (subMatrices.length === 0) continue;

          const role: LayerRole = nodeIsHole
            ? 'hole'
            : subLayer.semanticRole ??
              (subLayer.booleanOp === 'subtract'
                ? 'hole'
                : subLayer.role === 'mesh-picots' && subLayer.elevation < 0.35
                  ? 'fond'
                  : 'motif');
          const effectiveOp: BooleanOp = role === 'hole' ? 'subtract' : subLayer.booleanOp;
          const knockoutGapPx =
            typeof subLayer.knockoutGapPx === 'number'
              ? subLayer.knockoutGapPx
              : sem.knockoutGapPx;
          // Legacy V4 multi-sublayer motifs leave knockoutBelow undefined so internal overlays (veins/cordonnet) preserve their base petal fills.
          const knockoutBelow =
            role === 'motif'
              ? (subLayer.knockoutBelow === true)
              : false;
          const punchThroughFond =
            role === 'hole'
              ? (typeof subLayer.punchThroughFond === 'boolean'
                  ? subLayer.punchThroughFond
                  : sem.punchThroughFond)
              : false;
          const maskColor = toMaskColor(subLayer.elevation, subLayer.threadRoundness);
          const symbolCacheKey = isInstanced && subLayer.sourceSymbolId
            ? `${subLayer.sourceSymbolId}|${subLayer.fillEnabled ? subLayer.fillColor : 'nf'}|${(subLayer.fillOpacity ?? 1).toFixed(2)}|${subLayer.strokeEnabled ? `${subLayer.strokeColor}:${subLayer.strokeWidth.toFixed(2)}` : 'ns'}|${subLayer.elevation.toFixed(2)}|${subLayer.threadRoundness.toFixed(2)}`
            : undefined;

          items.push({
            role,
            knockoutBelow,
            knockoutGapPx,
            punchThroughFond,
            booleanOp: effectiveOp,
            subPaths: effectiveSubPaths,
            symbolCacheKey,
            symbolLocalBBox: symbolCacheKey ? localSubBox : undefined,
            styleOpts: {
              baseAlpha: node.style.opacity * subLayer.opacity,
              booleanOp: role === 'hole' && subLayer.strokeEnabled && subLayer.strokeWidth > 0
                ? 'add'
                : effectiveOp,
              fillEnabled: subLayer.fillEnabled,
              fillColor: subLayer.fillColor,
              fillPattern: (subLayer.fillPattern ?? 'solid') as FillPattern,
              fillHatchSpacing: subLayer.fillHatchSpacing ?? 5,
              fillHatchAngleDeg: subLayer.fillHatchAngleDeg ?? 45,
              fillOpacity: subLayer.fillOpacity ?? 1,
              strokeEnabled: subLayer.strokeEnabled && subLayer.strokeWidth > 0,
              strokeColor: subLayer.strokeColor,
              strokeWidth: subLayer.strokeWidth,
              strokeAlign: (subLayer.strokeAlign ?? 'center') as StrokeAlign,
              strokeCap: 'round',
              strokeJoin: 'round',
              doubleOutline: subLayer.doubleOutline ?? false,
              doubleOutlineGap: subLayer.doubleOutlineGap ?? 6,
              doubleOutlineWidth: subLayer.doubleOutlineWidth ?? 2.5,
              elevation: subLayer.elevation,
              threadRoundness: subLayer.threadRoundness,
            },
            maskFillColor: maskColor,
            maskStrokeColor: maskColor,
            matrices: subMatrices,
          });
        }
        return;
      }

      const strokeWidth = geo.overrideStrokeWidth ?? node.style.strokeWidth;
      const strokePad = computeStyleStrokePad(node.style, strokeWidth) + sem.knockoutGapPx;
      const allSp = flattenEvaluatedSubPaths(geo);
      if (allSp.length === 0) return;

      const localBox = computeEvaluatedBBox(allSp, strokePad);
      const matrices = nodeMatricesForBox(localBox);
      if (matrices.length === 0) return;

      const role: LayerRole = nodeIsHole ? 'hole' : sem.layerRole;
      const effectiveOp: BooleanOp = role === 'hole' ? 'subtract' : node.booleanOp;
      const maskColor = toMaskColor(node.style.elevation, node.style.threadRoundness);
      const symbolCacheKey =
        node.type === 'path' && node.sourceSymbolId
          ? `${node.sourceSymbolId}|${node.style.fillEnabled ? node.style.fillColor : 'nf'}|${(node.style.fillOpacity ?? 1).toFixed(2)}|${node.style.strokeEnabled ? `${node.style.strokeColor}:${strokeWidth.toFixed(2)}` : 'ns'}|${node.style.elevation.toFixed(2)}|${node.style.threadRoundness.toFixed(2)}`
          : undefined;

      items.push({
        role,
        knockoutBelow: role === 'motif' ? sem.knockoutBelow : false,
        knockoutGapPx: sem.knockoutGapPx,
        punchThroughFond: role === 'hole' ? sem.punchThroughFond : false,
        booleanOp: effectiveOp,
        subPaths: geo.subPaths,
        fillSubPaths: geo.fillSubPaths,
        variableWidthSubPaths: geo.variableWidthSubPaths,
        strokeOnly: geo.strokeOnly,
        symbolCacheKey,
        symbolLocalBBox: symbolCacheKey ? localBox : undefined,
        styleOpts: {
          baseAlpha: node.style.opacity,
          booleanOp: effectiveOp,
          fillEnabled: node.style.fillEnabled && !geo.strokeOnly,
          fillColor: node.style.fillColor,
          fillPattern: node.style.fillPattern ?? 'solid',
          fillHatchSpacing: node.style.fillHatchSpacing ?? 5,
          fillHatchAngleDeg: node.style.fillHatchAngleDeg ?? 45,
          fillOpacity: node.style.fillOpacity ?? 1,
          strokeEnabled: node.style.strokeEnabled && strokeWidth > 0,
          strokeColor: node.style.strokeColor,
          strokeWidth,
          strokeAlign: node.style.strokeAlign ?? 'center',
          strokeCap: node.style.strokeCap,
          strokeJoin: node.style.strokeJoin,
          doubleOutline: node.style.doubleOutline ?? false,
          doubleOutlineGap: node.style.doubleOutlineGap ?? 6,
          doubleOutlineWidth: node.style.doubleOutlineWidth ?? 2.5,
          elevation: node.style.elevation,
          threadRoundness: node.style.threadRoundness,
        },
        maskFillColor: maskColor,
        maskStrokeColor: maskColor,
        matrices,
      });
    };

    for (const rootId of doc.rootIds) {
      const node = doc.nodes[rootId];
      if (node) visit(node);
    }
    return items;
  }

  private drawItemVisual(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    item: SemanticDrawItem,
    isMask: boolean,
    compositeOp: GlobalCompositeOperation,
  ): void {
    const fillColor = isMask ? item.maskFillColor : item.styleOpts.fillColor;
    const strokeColor = isMask ? item.maskStrokeColor : item.styleOpts.strokeColor;

    for (const mat of item.matrices) {
      ctx.save();
      ctx.globalCompositeOperation = compositeOp;
      ctx.transform(mat[0], mat[1], mat[2], mat[3], mat[4], mat[5]);

      if (item.fillSubPaths && item.fillSubPaths.length > 0 && item.styleOpts.fillEnabled) {
        ctx.save();
        ctx.globalAlpha = item.styleOpts.baseAlpha * (item.styleOpts.fillOpacity ?? 1);
        ctx.beginPath();
        for (const sp of item.fillSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.restore();
      }

      if (item.variableWidthSubPaths && item.variableWidthSubPaths.length > 0) {
        ctx.save();
        ctx.globalAlpha = item.styleOpts.baseAlpha;
        ctx.beginPath();
        for (const sp of item.variableWidthSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fillStyle = strokeColor;
        ctx.fill();
        ctx.restore();
      }

      if (item.subPaths.length > 0) {
        const maxScale = Math.max(Math.hypot(mat[0], mat[1]), Math.hypot(mat[2], mat[3]));
        const canUseBitmapCache =
          Boolean(item.symbolCacheKey && item.symbolLocalBBox) &&
          compositeOp === 'source-over' &&
          item.subPaths.length >= 4 &&
          maxScale > 0.05 &&
          maxScale <= 4.0;

        if (canUseBitmapCache && item.symbolCacheKey && item.symbolLocalBBox) {
          const effectiveScale = maxScale * this.currentTileScale;
          const scaleBucket = quantizeSymbolScaleBucket(effectiveScale);
          const fullKey = `${isMask ? 'm' : 'c'}|${scaleBucket}|${item.symbolCacheKey}`;
          let entry = this.symbolBitmapCache.get(fullKey);
          const pad = 4;
          const minX = item.symbolLocalBBox.minX - pad;
          const minY = item.symbolLocalBBox.minY - pad;
          const worldW = Math.max(1, item.symbolLocalBBox.maxX - item.symbolLocalBBox.minX + pad * 2);
          const worldH = Math.max(1, item.symbolLocalBBox.maxY - item.symbolLocalBBox.minY + pad * 2);
          const bmpW = Math.max(1, Math.ceil(worldW * scaleBucket));
          const bmpH = Math.max(1, Math.ceil(worldH * scaleBucket));

          if (!entry && bmpW <= 1024 && bmpH <= 1024) {
            const buf = this.makeBuffer(bmpW, bmpH);
            const bCtx = buf.ctx;
            bCtx.save();
            bCtx.setTransform(1, 0, 0, 1, 0, 0);
            bCtx.clearRect(0, 0, bmpW, bmpH);
            bCtx.scale(scaleBucket, scaleBucket);
            bCtx.translate(-minX, -minY);
            drawStyledSubPaths(bCtx as CanvasRenderingContext2D, item.subPaths, {
              ...item.styleOpts,
              fillColor,
              strokeColor,
              isMask,
            });
            bCtx.restore();
            const candidate = {
              buf,
              minX,
              minY,
              scale: scaleBucket,
              bytes: bmpW * bmpH * 4,
            };
            if (this.symbolBitmapCache.set(fullKey, candidate)) {
              entry = candidate;
            }
          }

          if (entry) {
            ctx.drawImage(
              entry.buf.canvas,
              entry.minX,
              entry.minY,
              entry.buf.width / entry.scale,
              entry.buf.height / entry.scale,
            );
            ctx.restore();
            continue;
          }
        }

        drawStyledSubPaths(ctx as CanvasRenderingContext2D, item.subPaths, {
          ...item.styleOpts,
          fillColor,
          strokeColor,
          isMask,
        });
      }
      ctx.restore();
    }
  }

  private drawItemKnockoutSilhouette(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    item: SemanticDrawItem,
  ): void {
    const sw = item.styleOpts.strokeEnabled ? item.styleOpts.strokeWidth : 0;
    const strokePad = computeStyleStrokePad(
      {
        strokeEnabled: item.styleOpts.strokeEnabled,
        strokeAlign: item.styleOpts.strokeAlign,
        doubleOutline: item.styleOpts.doubleOutline,
        doubleOutlineGap: item.styleOpts.doubleOutlineGap,
        doubleOutlineWidth: item.styleOpts.doubleOutlineWidth,
      },
      sw,
    );
    const gap = Math.max(0, item.knockoutGapPx);
    const closedPaths = item.subPaths.filter((sp) => sp.closed);
    const openPaths = item.subPaths.filter((sp) => !sp.closed);

    for (const mat of item.matrices) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000000';
      ctx.strokeStyle = '#000000';
      ctx.lineCap = item.styleOpts.strokeCap;
      ctx.lineJoin = item.styleOpts.strokeJoin;
      ctx.transform(mat[0], mat[1], mat[2], mat[3], mat[4], mat[5]);

      if (item.fillSubPaths && item.fillSubPaths.length > 0) {
        ctx.beginPath();
        for (const sp of item.fillSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fill('evenodd');
        if (gap > 0.05) {
          ctx.lineWidth = gap * 2;
          ctx.stroke();
        }
      }

      if (item.variableWidthSubPaths && item.variableWidthSubPaths.length > 0) {
        ctx.beginPath();
        for (const sp of item.variableWidthSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fill('evenodd');
        if (gap > 0.05) {
          ctx.lineWidth = gap * 2;
          ctx.stroke();
        }
      }

      if (closedPaths.length > 0) {
        if (item.styleOpts.fillEnabled) {
          ctx.beginPath();
          for (const sp of closedPaths) {
            traceSubPath(ctx, sp.anchors, true);
          }
          ctx.fill('evenodd');
          const expandPx = strokePad + gap;
          if (expandPx > 0.05) {
            ctx.lineWidth = expandPx * 2;
            ctx.stroke();
          }
        } else if (sw > 0) {
          ctx.beginPath();
          for (const sp of closedPaths) {
            traceSubPath(ctx, sp.anchors, true);
          }
          ctx.lineWidth = sw + gap * 2;
          ctx.stroke();
        }
      }

      if (openPaths.length > 0 && sw > 0) {
        ctx.beginPath();
        for (const sp of openPaths) {
          traceSubPath(ctx, sp.anchors, false);
        }
        ctx.lineWidth = sw + gap * 2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawHolePunch(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    item: SemanticDrawItem,
  ): void {
    const sw = item.styleOpts.strokeEnabled ? item.styleOpts.strokeWidth : 0;
    const closedPaths = item.subPaths.filter((sp) => sp.closed);
    const openPaths = item.subPaths.filter((sp) => !sp.closed);

    for (const mat of item.matrices) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000000';
      ctx.strokeStyle = '#000000';
      ctx.lineCap = item.styleOpts.strokeCap;
      ctx.lineJoin = item.styleOpts.strokeJoin;
      ctx.transform(mat[0], mat[1], mat[2], mat[3], mat[4], mat[5]);

      if (item.fillSubPaths && item.fillSubPaths.length > 0) {
        ctx.beginPath();
        for (const sp of item.fillSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fill('evenodd');
      }

      if (item.variableWidthSubPaths && item.variableWidthSubPaths.length > 0) {
        ctx.beginPath();
        for (const sp of item.variableWidthSubPaths) {
          traceSubPath(ctx, sp.anchors, sp.closed);
        }
        ctx.fill('evenodd');
      }

      if (closedPaths.length > 0) {
        ctx.beginPath();
        for (const sp of closedPaths) {
          traceSubPath(ctx, sp.anchors, true);
        }
        ctx.fill('evenodd');
      }

      if (openPaths.length > 0) {
        ctx.beginPath();
        for (const sp of openPaths) {
          traceSubPath(ctx, sp.anchors, false);
        }
        ctx.lineWidth = Math.max(1.5, sw);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawHoleEyeletBorder(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    item: SemanticDrawItem,
    isMask: boolean,
  ): void {
    if (!item.styleOpts.strokeEnabled || item.styleOpts.strokeWidth <= 0) return;
    const closedPaths = item.subPaths.filter((sp) => sp.closed);
    if (closedPaths.length === 0) return;
    const strokeColor = isMask ? item.maskStrokeColor : item.styleOpts.strokeColor;

    for (const mat of item.matrices) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.transform(mat[0], mat[1], mat[2], mat[3], mat[4], mat[5]);
      drawStyledSubPaths(ctx as CanvasRenderingContext2D, closedPaths, {
        ...item.styleOpts,
        booleanOp: 'add',
        fillEnabled: false,
        strokeEnabled: true,
        strokeColor,
        strokeAlign: 'outside',
        isMask,
      });
      ctx.restore();
    }
  }

  /**
   * Executes Pass A..D into target contexts using pixel dimensions `(bufferWidth, bufferHeight)`.
   * Caller-supplied `shiftOffsets` allows exact seamless wrap rendering (e.g. Seam Check 50%).
   */
  public renderTile(params: {
    doc: DocumentState;
    targetColorCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    targetMaskCtx?: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    bufferWidth: number;
    bufferHeight: number;
    shiftOffsets?: Array<{ x: number; y: number }>;
  }): void {
    const { doc, targetColorCtx, targetMaskCtx, bufferWidth, bufferHeight } = params;
    const includeMask = Boolean(targetMaskCtx);
    this.ensureBuffers(bufferWidth, bufferHeight, includeMask);

    const fondC = this.fondColorBuf!.ctx;
    const motifC = this.motifColorBuf!.ctx;
    fondC.setTransform(1, 0, 0, 1, 0, 0);
    fondC.globalCompositeOperation = 'source-over';
    fondC.globalAlpha = 1;
    fondC.clearRect(0, 0, bufferWidth, bufferHeight);

    motifC.setTransform(1, 0, 0, 1, 0, 0);
    motifC.globalCompositeOperation = 'source-over';
    motifC.globalAlpha = 1;
    motifC.clearRect(0, 0, bufferWidth, bufferHeight);

    const fondM = includeMask ? this.fondMaskBuf!.ctx : null;
    const motifM = includeMask ? this.motifMaskBuf!.ctx : null;
    if (fondM && motifM) {
      fondM.setTransform(1, 0, 0, 1, 0, 0);
      fondM.globalCompositeOperation = 'source-over';
      fondM.globalAlpha = 1;
      fondM.clearRect(0, 0, bufferWidth, bufferHeight);

      motifM.setTransform(1, 0, 0, 1, 0, 0);
      motifM.globalCompositeOperation = 'source-over';
      motifM.globalAlpha = 1;
      motifM.clearRect(0, 0, bufferWidth, bufferHeight);
    }

    const scaleX = bufferWidth / Math.max(1, doc.tileWidth);
    const scaleY = bufferHeight / Math.max(1, doc.tileHeight);
    this.currentTileScale = Math.max(scaleX, scaleY);
    fondC.save();
    fondC.scale(scaleX, scaleY);
    motifC.save();
    motifC.scale(scaleX, scaleY);
    fondM?.save();
    fondM?.scale(scaleX, scaleY);
    motifM?.save();
    motifM?.scale(scaleX, scaleY);

    const shifts = params.shiftOffsets && params.shiftOffsets.length > 0
      ? params.shiftOffsets
      : [{ x: 0, y: 0 }];

    const items: SemanticDrawItem[] = [];
    for (const s of shifts) {
      items.push(...this.collectItems(doc, bufferWidth, bufferHeight, s.x, s.y));
    }

    // Pass A: Fond Layer Buffer
    for (const item of items) {
      if (item.role !== 'fond') continue;
      this.drawItemVisual(fondC, item, false, 'source-over');
      if (fondM) this.drawItemVisual(fondM, item, true, 'source-over');
    }

    // Pass B: Motif Layer Stack with Painter's Occlusion Auto-Knockout
    for (const item of items) {
      if (item.role !== 'motif') continue;
      if (item.knockoutBelow && item.booleanOp === 'add') {
        this.drawItemKnockoutSilhouette(fondC, item);
        this.drawItemKnockoutSilhouette(motifC, item);
        if (fondM && motifM) {
          this.drawItemKnockoutSilhouette(fondM, item);
          this.drawItemKnockoutSilhouette(motifM, item);
        }
      }
      const compOp = booleanOpToComposite(item.booleanOp);
      this.drawItemVisual(motifC, item, false, compOp);
      if (motifM) this.drawItemVisual(motifM, item, true, compOp);
    }

    // Pass C: Hole / Punch-Through Stack + Optional Eyelet Border Ring
    for (const item of items) {
      if (item.role !== 'hole') continue;
      this.drawHolePunch(motifC, item);
      if (motifM) this.drawHolePunch(motifM, item);

      if (item.punchThroughFond) {
        this.drawHolePunch(fondC, item);
        if (fondM) this.drawHolePunch(fondM, item);
      }

      if (item.styleOpts.strokeEnabled && item.styleOpts.strokeWidth > 0) {
        this.drawHoleEyeletBorder(motifC, item, false);
        if (motifM) this.drawHoleEyeletBorder(motifM, item, true);
      }
    }

    fondC.restore();
    motifC.restore();
    fondM?.restore();
    motifM?.restore();

    // Pass D: Final Composite (Fond underneath Motif)
    targetColorCtx.save();
    targetColorCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetColorCtx.globalCompositeOperation = 'source-over';
    targetColorCtx.globalAlpha = 1;
    targetColorCtx.clearRect(0, 0, bufferWidth, bufferHeight);
    targetColorCtx.drawImage(this.fondColorBuf!.canvas, 0, 0, bufferWidth, bufferHeight);
    targetColorCtx.drawImage(this.motifColorBuf!.canvas, 0, 0, bufferWidth, bufferHeight);
    targetColorCtx.restore();

    if (targetMaskCtx && this.fondMaskBuf && this.motifMaskBuf) {
      targetMaskCtx.save();
      targetMaskCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetMaskCtx.globalCompositeOperation = 'source-over';
      targetMaskCtx.globalAlpha = 1;
      targetMaskCtx.clearRect(0, 0, bufferWidth, bufferHeight);
      targetMaskCtx.drawImage(this.fondMaskBuf.canvas, 0, 0, bufferWidth, bufferHeight);
      targetMaskCtx.drawImage(this.motifMaskBuf.canvas, 0, 0, bufferWidth, bufferHeight);
      targetMaskCtx.restore();
    }
  }
}
