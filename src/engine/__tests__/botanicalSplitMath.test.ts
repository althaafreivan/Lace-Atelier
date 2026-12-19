import { describe, expect, it, vi } from 'vitest';
import {
  computeBotanicalStageLayout,
  computeSplitWipeMetrics,
  computeSplitWipeMetricsFromRatio,
  screenToImagePx,
} from '../botanical/splitWipeMath';
import {
  isImageBitmapUsable,
  safeCloseImageBitmap,
} from '../../workers/botanicalWorkerClient';

const ZOOMS = [0.25, 0.5, 1, 2, 4] as const;
const PANS = [-600, -120, 0, 150, 800] as const;
const RATIOS = [0, 0.25, 0.5, 0.75, 1] as const;

describe('botanicalSplitMath (Single Viewport Coordinate Space)', () => {
  it('maintains exact 0.0 px drift between divider handle and clip-path across all zoom and pan combinations', () => {
    const rootRect = { left: 48, width: 1200 };

    for (const zoom of ZOOMS) {
      for (const panX of PANS) {
        for (const ratio of RATIOS) {
          const clientX = rootRect.left + ratio * rootRect.width;
          const m = computeSplitWipeMetrics(clientX, rootRect, rootRect.width, zoom, panX);

          expect(m.driftPx).toBe(0);
          expect(Math.abs(m.dividerCenterX - m.clipRightEdgeX)).toBe(0);
          expect(m.splitPx).toBeCloseTo(ratio * rootRect.width, 6);
          expect(m.clipPath).toBe(`inset(0 ${m.rightInsetPx}px 0 0)`);
          expect(m.dividerTransform).toBe(`translate3d(${m.splitPx}px, 0, 0)`);
        }
      }
    }
  });

  it('clamps out-of-bounds drag coordinates and ratios cleanly', () => {
    const rootRect = { left: 100, width: 800 };

    const low = computeSplitWipeMetrics(20, rootRect, rootRect.width, 2, -120);
    expect(low.splitPx).toBe(0);
    expect(low.splitRatio).toBe(0);
    expect(low.rightInsetPx).toBe(800);
    expect(low.driftPx).toBe(0);

    const high = computeSplitWipeMetrics(1200, rootRect, rootRect.width, 2, 150);
    expect(high.splitPx).toBe(800);
    expect(high.splitRatio).toBe(1);
    expect(high.rightInsetPx).toBe(0);
    expect(high.driftPx).toBe(0);

    const fromLow = computeSplitWipeMetricsFromRatio(-0.5, 100, 800);
    expect(fromLow.splitRatio).toBe(0);
    expect(fromLow.driftPx).toBe(0);

    const fromHigh = computeSplitWipeMetricsFromRatio(1.4, 100, 800);
    expect(fromHigh.splitRatio).toBe(1);
    expect(fromHigh.driftPx).toBe(0);
  });

  it('projects screenToImagePx accurately for Touch-Up Brush across zooms and pans', () => {
    const rootRect = { left: 24, top: 16, width: 1200, height: 800 };
    const imageW = 420;
    const imageH = 520;

    for (const zoom of ZOOMS) {
      for (const panX of PANS) {
        const panY = -panX * 0.25;
        const layout = computeBotanicalStageLayout(
          rootRect.width,
          rootRect.height,
          imageW,
          imageH,
          panX,
          panY,
          zoom,
        );

        // Test center pixel and an arbitrary off-center pixel
        for (const target of [
          { x: imageW * 0.5, y: imageH * 0.5 },
          { x: 112, y: 340 },
        ]) {
          const clientX = rootRect.left + layout.tx + target.x * layout.effectiveScale;
          const clientY = rootRect.top + layout.ty + target.y * layout.effectiveScale;
          const projected = screenToImagePx(
            clientX,
            clientY,
            rootRect,
            panX,
            panY,
            zoom,
            imageW,
            imageH,
          );
          expect(projected.x).toBeCloseTo(target.x, 4);
          expect(projected.y).toBeCloseTo(target.y, 4);
        }
      }
    }

    // Direct inverse form without stage fit
    const direct = screenToImagePx(224, 116, rootRect, 100, -50, 2);
    expect(direct.x).toBeCloseTo((224 - 24 - 100) / 2, 6);
    expect(direct.y).toBeCloseTo((116 - 16 - -50) / 2, 6);
  });

  it('guards ImageBitmap usability and closes idempotently', () => {
    const closeSpy = vi.fn();
    const fakeBmp = { width: 320, height: 240, close: closeSpy } as unknown as ImageBitmap;

    expect(isImageBitmapUsable(fakeBmp)).toBe(true);
    expect(isImageBitmapUsable(null)).toBe(false);
    expect(isImageBitmapUsable(undefined)).toBe(false);
    expect(isImageBitmapUsable({ width: 0, height: 240, close: vi.fn() } as unknown as ImageBitmap)).toBe(false);

    safeCloseImageBitmap(fakeBmp);
    expect(isImageBitmapUsable(fakeBmp)).toBe(false);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Second close must be a no-op
    safeCloseImageBitmap(fakeBmp);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
