export interface SplitWipeMetrics {
  splitPx: number;
  splitRatio: number;
  splitPct: number;
  rightInsetPx: number;
  clipPath: string;
  dividerTransform: string;
  clipRightEdgeX: number;
  dividerCenterX: number;
  driftPx: number;
  zoom: number;
  panX: number;
}

export interface BotanicalStageLayout {
  baseW: number;
  baseH: number;
  fitScale: number;
  tx: number;
  ty: number;
  effectiveScale: number;
  transform: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function safePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Computes pixel-locked split-wipe metrics inside the single viewport coordinate space
 * (`splitRootRef`). Both the `clip-path` right inset and divider `translate3d` read
 * the exact same `splitPx`, guaranteeing 0.0 px drift at any zoom and pan.
 */
export function computeSplitWipeMetrics(
  clientX: number,
  rootRect: { left: number; width: number },
  rootW: number,
  zoom = 1,
  panX = 0,
): SplitWipeMetrics {
  const safeRootW = safePositive(rootW, safePositive(rootRect.width, 1));
  const safeZoom = safePositive(zoom, 1);
  const safePanX = Number.isFinite(panX) ? panX : 0;
  const safeLeft = Number.isFinite(rootRect.left) ? rootRect.left : 0;

  const splitPx = clamp(clientX - safeLeft, 0, safeRootW);
  const splitRatio = splitPx / safeRootW;
  const splitPct = splitRatio * 100;
  const rightInsetPx = Math.max(0, safeRootW - splitPx);
  const clipPath = `inset(0 ${rightInsetPx}px 0 0)`;
  const dividerTransform = `translate3d(${splitPx}px, 0, 0)`;
  const clipRightEdgeX = safeLeft + (safeRootW - rightInsetPx);
  const dividerCenterX = safeLeft + splitPx;
  const driftPx = Math.abs(dividerCenterX - clipRightEdgeX);

  return {
    splitPx,
    splitRatio,
    splitPct,
    rightInsetPx,
    clipPath,
    dividerTransform,
    clipRightEdgeX,
    dividerCenterX,
    driftPx,
    zoom: safeZoom,
    panX: safePanX,
  };
}

/**
 * Computes pixel-locked split-wipe metrics from a normalized ratio in [0, 1].
 */
export function computeSplitWipeMetricsFromRatio(
  splitRatio: number,
  rootLeft: number,
  rootW: number,
  zoom = 1,
  panX = 0,
): SplitWipeMetrics {
  const safeRootW = safePositive(rootW, 1);
  const safeLeft = Number.isFinite(rootLeft) ? rootLeft : 0;
  const clampedRatio = clamp(splitRatio, 0, 1);
  return computeSplitWipeMetrics(
    safeLeft + clampedRatio * safeRootW,
    { left: safeLeft, width: safeRootW },
    safeRootW,
    zoom,
    panX,
  );
}

/**
 * Computes the identical inner transform box shared by both the Processed layer
 * and the Original clipped layer inside `splitRootRef` (`transform-origin: 0 0`).
 */
export function computeBotanicalStageLayout(
  rootW: number,
  rootH: number,
  imageW: number,
  imageH: number,
  panX: number,
  panY: number,
  zoom: number,
  padX = 96,
  padY = 148,
): BotanicalStageLayout {
  const safeRootW = safePositive(rootW, 1);
  const safeRootH = safePositive(rootH, 1);
  const safeImgW = safePositive(imageW, 1);
  const safeImgH = safePositive(imageH, 1);
  const safeZoom = safePositive(zoom, 1);
  const safePanX = Number.isFinite(panX) ? panX : 0;
  const safePanY = Number.isFinite(panY) ? panY : 0;

  const availW = Math.max(64, safeRootW - padX);
  const availH = Math.max(64, safeRootH - padY);
  const maxStageH = Math.min(availH, safeRootH * 0.78, 760);
  const fitScale = Math.min(availW / safeImgW, maxStageH / safeImgH);
  const baseW = safeImgW * fitScale;
  const baseH = safeImgH * fitScale;

  // Keep zoom centered around the viewport center + user pan offset
  const tx = safeRootW * 0.5 + safePanX - (baseW * 0.5) * safeZoom;
  const ty = safeRootH * 0.5 + safePanY - (baseH * 0.5) * safeZoom;
  const effectiveScale = fitScale * safeZoom;
  const transform = `translate3d(${tx.toFixed(3)}px, ${ty.toFixed(3)}px, 0) scale(${safeZoom.toFixed(5)})`;

  return {
    baseW,
    baseH,
    fitScale,
    tx,
    ty,
    effectiveScale,
    transform,
  };
}

/**
 * Projects a pointer position in screen pixels into Botanical source image pixels.
 * When `imageW` and `imageH` are provided, accounts for the centered stage fit transform.
 */
export function screenToImagePx(
  clientX: number,
  clientY: number,
  rootRect: { left: number; top: number; width: number; height: number },
  panX: number,
  panY: number,
  zoom: number,
  imageW?: number,
  imageH?: number,
): { x: number; y: number } {
  const safeZoom = safePositive(zoom, 1);
  const safePanX = Number.isFinite(panX) ? panX : 0;
  const safePanY = Number.isFinite(panY) ? panY : 0;
  const sx = clientX - rootRect.left;
  const sy = clientY - rootRect.top;

  if (imageW !== undefined && imageH !== undefined) {
    const layout = computeBotanicalStageLayout(
      rootRect.width,
      rootRect.height,
      imageW,
      imageH,
      safePanX,
      safePanY,
      safeZoom,
    );
    return {
      x: (sx - layout.tx) / layout.effectiveScale,
      y: (sy - layout.ty) / layout.effectiveScale,
    };
  }

  return {
    x: (sx - safePanX) / safeZoom,
    y: (sy - safePanY) / safeZoom,
  };
}
