import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useAppStore } from '../store/useAppStore';

const RULER_SIZE = 20;

function pickTickStep(zoom: number): number {
  const targetPx = 70;
  const raw = targetPx / Math.max(0.05, zoom);
  const steps = [10, 25, 50, 100, 250, 500, 1000];
  for (const s of steps) {
    if (s >= raw) return s;
  }
  return 1000;
}

interface CanvasRulersProps {
  children: ReactNode;
}

/**
 * 20px Top & Left synchronized Tile Space rulers allowing drag-out User Guides
 * stored cleanly in DocumentState.guides (SPEC_V2_OVERHAUL.md §A.1.7).
 */
export function CanvasRulers({ children }: CanvasRulersProps) {
  const camera = useAppStore((s) => s.viewport.camera2D);
  const tileWidth = useAppStore((s) => s.doc.tileWidth);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);
  const addUserGuide = useAppStore((s) => s.addUserGuide);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const topCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [dragPreview, setDragPreview] = useState<{
    axis: 'x' | 'y';
    screenOffset: number;
    tilePos: number;
  } | null>(null);

  useEffect(() => {
    const drawTop = () => {
      const c = topCanvasRef.current;
      if (!c) return;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(rect.width));
      const h = RULER_SIZE;
      if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#151518';
      ctx.fillRect(0, 0, w, h);

      // Highlight Master Tile span [0, tileWidth]
      const mStart = Math.max(0, camera.panX);
      const mEnd = Math.min(w, camera.panX + tileWidth * camera.zoom);
      if (mEnd > mStart) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
        ctx.fillRect(mStart, 0, mEnd - mStart, h);
      }

      const step = pickTickStep(camera.zoom);
      const subStep = step / 5;
      const minWorld = -camera.panX / camera.zoom;
      const maxWorld = (w - camera.panX) / camera.zoom;
      const firstSub = Math.floor(minWorld / subStep) * subStep;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillStyle = '#8E8E98';
      ctx.font = '500 9px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'top';

      for (let wx = firstSub; wx <= maxWorld; wx += subStep) {
        const sx = camera.panX + wx * camera.zoom;
        const isMajor = Math.abs(Math.round(wx / step) * step - wx) < 1e-3;
        ctx.beginPath();
        ctx.moveTo(sx, isMajor ? 2 : 12);
        ctx.lineTo(sx, h);
        ctx.stroke();
        if (isMajor) {
          ctx.fillText(String(Math.round(wx)), sx + 3, 2);
        }
      }
    };

    const drawLeft = () => {
      const c = leftCanvasRef.current;
      if (!c) return;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = RULER_SIZE;
      const h = Math.max(1, Math.floor(rect.height));
      if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#151518';
      ctx.fillRect(0, 0, w, h);

      const mStart = Math.max(0, camera.panY);
      const mEnd = Math.min(h, camera.panY + tileHeight * camera.zoom);
      if (mEnd > mStart) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
        ctx.fillRect(0, mStart, w, mEnd - mStart);
      }

      const step = pickTickStep(camera.zoom);
      const subStep = step / 5;
      const minWorld = -camera.panY / camera.zoom;
      const maxWorld = (h - camera.panY) / camera.zoom;
      const firstSub = Math.floor(minWorld / subStep) * subStep;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillStyle = '#8E8E98';
      ctx.font = '500 9px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

      for (let wy = firstSub; wy <= maxWorld; wy += subStep) {
        const sy = camera.panY + wy * camera.zoom;
        const isMajor = Math.abs(Math.round(wy / step) * step - wy) < 1e-3;
        ctx.beginPath();
        ctx.moveTo(isMajor ? 2 : 12, sy);
        ctx.lineTo(w, sy);
        ctx.stroke();
        if (isMajor) {
          ctx.save();
          ctx.translate(2, sy + 3);
          ctx.rotate(Math.PI / 2);
          ctx.fillText(String(Math.round(wy)), 0, -9);
          ctx.restore();
        }
      }
    };

    drawTop();
    drawLeft();
  }, [camera, tileWidth, tileHeight]);

  const startGuideDrag = (
    axis: 'x' | 'y',
    e: ReactPointerEvent<HTMLCanvasElement>,
  ) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const computePos = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (axis === 'y') {
        const localY = ev.clientY - rect.top - RULER_SIZE;
        return {
          screenOffset: localY,
          tilePos: (localY - camera.panY) / Math.max(0.05, camera.zoom),
        };
      }
      const localX = ev.clientX - rect.left - RULER_SIZE;
      return {
        screenOffset: localX,
        tilePos: (localX - camera.panX) / Math.max(0.05, camera.zoom),
      };
    };

    const onMove = (ev: PointerEvent) => {
      const p = computePos(ev);
      setDragPreview({ axis, ...p });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const p = computePos(ev);
      setDragPreview(null);
      if (p.screenOffset >= 2) {
        addUserGuide(axis, Math.round(p.tilePos));
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div ref={containerRef} className="relative flex h-full w-full flex-col overflow-hidden">
      {/* Top 20px Ruler Row */}
      <div
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-subtle)',
          zIndex: 'var(--z-rulers)',
        }}
        className="flex h-5 shrink-0"
      >
        <div
          style={{
            borderRight: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
            fontFamily: 'var(--font-mono)',
          }}
          className="flex h-5 w-5 shrink-0 items-center justify-center text-[8px] font-medium select-none"
          title="Tile Coordinates (px)"
        >
          px
        </div>
        <canvas
          ref={topCanvasRef}
          data-testid="ruler-top"
          onPointerDown={(e) => startGuideDrag('y', e)}
          title="Drag down to add Horizontal Guide"
          className="h-5 flex-1 cursor-ns-resize select-none"
        />
      </div>

      {/* Left 20px Ruler + Main Canvas Content */}
      <div className="relative flex min-h-0 flex-1">
        <canvas
          ref={leftCanvasRef}
          data-testid="ruler-left"
          onPointerDown={(e) => startGuideDrag('x', e)}
          title="Drag right to add Vertical Guide"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderRight: '1px solid var(--border-subtle)',
            zIndex: 'var(--z-rulers)',
          }}
          className="w-5 shrink-0 cursor-ew-resize select-none"
        />
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {children}
          {dragPreview && dragPreview.screenOffset >= 0 && (
            <div
              className="pointer-events-none absolute"
              style={
                dragPreview.axis === 'y'
                  ? {
                      zIndex: 'var(--z-floating)',
                      borderColor: 'var(--semantic-seam)',
                      left: 0,
                      right: 0,
                      top: `${dragPreview.screenOffset}px`,
                      borderTopWidth: '1px',
                      borderTopStyle: 'dashed',
                    }
                  : {
                      zIndex: 'var(--z-floating)',
                      borderColor: 'var(--semantic-seam)',
                      top: 0,
                      bottom: 0,
                      left: `${dragPreview.screenOffset}px`,
                      borderLeftWidth: '1px',
                      borderLeftStyle: 'dashed',
                    }
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
