import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { HeroStudioMode } from '../chrome/TopCapsuleBar';
import { motionDriver } from './motionDriver';
import { SPRING_FLUID, SPRING_GENTLE, type SpringConfig } from './spring';
import { useReducedMotion } from './useReducedMotion';

export const MODE_ORDER: Readonly<Record<HeroStudioMode, number>> = {
  canvas: 0,
  lace: 1,
  botanical: 2,
  '3d': 3,
};

export const SPRING_PIP_MORPH: SpringConfig = {
  mass: 1.05,
  stiffness: 250,
  damping: 28,
};

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PiPFlipDelta {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
}

export function computeMorphDirection(
  from: HeroStudioMode,
  to: HeroStudioMode,
): -1 | 0 | 1 {
  const delta = MODE_ORDER[to] - MODE_ORDER[from];
  if (delta > 0) return 1;
  if (delta < 0) return -1;
  return 0;
}

export function computePiPFlipDelta(
  fromRect: RectLike,
  toRect: RectLike,
): PiPFlipDelta {
  const safeToW = Math.max(1, Number.isFinite(toRect.width) ? toRect.width : 1);
  const safeToH = Math.max(1, Number.isFinite(toRect.height) ? toRect.height : 1);
  const safeFromW = Math.max(1, Number.isFinite(fromRect.width) ? fromRect.width : 1);
  const safeFromH = Math.max(1, Number.isFinite(fromRect.height) ? fromRect.height : 1);
  const dx = Number.isFinite(fromRect.left - toRect.left) ? fromRect.left - toRect.left : 0;
  const dy = Number.isFinite(fromRect.top - toRect.top) ? fromRect.top - toRect.top : 0;
  return {
    dx,
    dy,
    sx: safeFromW / safeToW,
    sy: safeFromH / safeToH,
  };
}

type StageLayer = '2d' | 'botanical' | '3d';

function layerForMode(mode: HeroStudioMode): StageLayer {
  if (mode === 'botanical') return 'botanical';
  if (mode === '3d') return '3d';
  return '2d';
}

export interface ModeMorphStageProps {
  heroMode: HeroStudioMode;
  isSplit: boolean;
  isPiP: boolean;
  pipMinimized: boolean;
  splitPct: number;
  pipRect: RectLike;
  pipStyle: CSSProperties;
  render2D: () => ReactNode;
  renderBotanical: () => ReactNode;
  render3D: () => ReactNode;
  renderSplitDivider?: () => ReactNode;
  renderPipMinimizedButton?: () => ReactNode;
}

/**
 * Coordinates directional depth-parallax transitions across Canvas, Lace, Botanical, and 3D
 * while strictly maintaining a single persistent 3D WebGL context and never closing
 * Botanical store ImageBitmaps during exit morphs.
 */
export function ModeMorphStage({
  heroMode,
  isSplit,
  isPiP,
  pipMinimized,
  splitPct,
  pipRect,
  pipStyle,
  render2D,
  renderBotanical,
  render3D,
  renderSplitDivider,
  renderPipMinimizedButton,
}: ModeMorphStageProps) {
  const baseId = useId();
  const id2D = `${baseId}-layer-2d`;
  const idBot = `${baseId}-layer-bot`;
  const id3D = `${baseId}-layer-3d`;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const ref2D = useRef<HTMLDivElement | null>(null);
  const refBot = useRef<HTMLDivElement | null>(null);
  const ref3D = useRef<HTMLDivElement | null>(null);

  const reducedMotion = useReducedMotion();
  const [exitingLayer, setExitingLayer] = useState<StageLayer | null>(null);

  const prevModeRef = useRef<HeroStudioMode>(heroMode);
  const prevPipMinimizedRef = useRef<boolean>(pipMinimized);
  const prevPipRectRef = useRef<RectLike>(pipRect);
  const activeLayerRef = useRef<StageLayer>(layerForMode(heroMode));
  const exitingLayerRef = useRef<StageLayer | null>(null);
  exitingLayerRef.current = exitingLayer;
  const exitGenRef = useRef<number>(0);

  const activeLayer = layerForMode(heroMode);
  activeLayerRef.current = activeLayer;

  useLayoutEffect(() => {
    const el2D = ref2D.current;
    if (el2D) {
      motionDriver.register(id2D, el2D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
    }
    const el3D = ref3D.current;
    if (el3D) {
      motionDriver.register(id3D, el3D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
    }
    return () => {
      motionDriver.unregister(id2D);
      motionDriver.unregister(idBot);
      motionDriver.unregister(id3D);
    };
  }, [id2D, idBot, id3D]);

  const showBotanicalLayer = activeLayer === 'botanical' || exitingLayer === 'botanical';
  useLayoutEffect(() => {
    const elBot = refBot.current;
    if (!showBotanicalLayer || !elBot) return;
    motionDriver.register(idBot, elBot, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
  }, [idBot, showBotanicalLayer]);

  useLayoutEffect(() => {
    const prevMode = prevModeRef.current;
    const prevPipMinimized = prevPipMinimizedRef.current;
    const prevPipRect = prevPipRectRef.current;
    prevModeRef.current = heroMode;
    prevPipMinimizedRef.current = pipMinimized;
    prevPipRectRef.current = pipRect;

    if (prevMode === heroMode) return;

    const gen = ++exitGenRef.current;
    const dir = computeMorphDirection(prevMode, heroMode);
    const prevLayer = layerForMode(prevMode);
    const nextLayer = layerForMode(heroMode);
    const wasExiting = exitingLayerRef.current;

    const idFor = (layer: StageLayer) =>
      layer === '2d' ? id2D : layer === 'botanical' ? idBot : id3D;

    const ensureBotRegistered = () => {
      if (refBot.current) {
        motionDriver.register(idBot, refBot.current, {
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
        });
      }
    };

    if (reducedMotion) {
      setExitingLayer(null);
      motionDriver.snapTo(id2D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
      motionDriver.snapTo(id3D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
      if (refBot.current) {
        ensureBotRegistered();
        motionDriver.snapTo(idBot, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
      }
      if (ref3D.current) ref3D.current.style.transformOrigin = '50% 50%';
      return;
    }

    // Canvas <-> Lace: keep 2D host mounted and apply subtle directional parallax nudge
    if (prevLayer === '2d' && nextLayer === '2d') {
      setExitingLayer(null);
      motionDriver.animateTo(
        id2D,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
        {
          spring: SPRING_FLUID,
          from: { x: dir * 20, y: 0, scaleX: 1.018, scaleY: 1.018, opacity: 0.72 },
        },
      );
      return;
    }

    if (nextLayer === 'botanical') {
      ensureBotRegistered();
    }

    const pipToFull3D =
      (prevMode === 'lace' || prevMode === 'canvas') &&
      !prevPipMinimized &&
      heroMode === '3d' &&
      !isSplit;

    const full3DToPiP =
      prevMode === '3d' &&
      (heroMode === 'lace' || heroMode === 'canvas') &&
      !pipMinimized &&
      !isSplit;

    if (pipToFull3D && stageRef.current && ref3D.current) {
      const stageRect = stageRef.current.getBoundingClientRect();
      const flip = computePiPFlipDelta(prevPipRect, stageRect);
      ref3D.current.style.transformOrigin = '0 0';
      setExitingLayer('2d');

      motionDriver.animateTo(
        id2D,
        { x: -dir * 20, y: 0, scaleX: 0.972, scaleY: 0.972, opacity: 0 },
        {
          spring: SPRING_GENTLE,
          onSettle: () => {
            if (gen !== exitGenRef.current || activeLayerRef.current === '2d') return;
            setExitingLayer((cur) => (cur === '2d' ? null : cur));
          },
        },
      );

      motionDriver.animateTo(
        id3D,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
        {
          spring: SPRING_PIP_MORPH,
          from: { x: flip.dx, y: flip.dy, scaleX: flip.sx, scaleY: flip.sy, opacity: 1 },
          onSettle: () => {
            if (gen === exitGenRef.current && ref3D.current) {
              ref3D.current.style.transformOrigin = '50% 50%';
            }
          },
        },
      );
      return;
    }

    if (full3DToPiP && stageRef.current && ref3D.current) {
      const stageRect = stageRef.current.getBoundingClientRect();
      const flip = computePiPFlipDelta(stageRect, pipRect);
      ref3D.current.style.transformOrigin = '0 0';
      setExitingLayer(null);

      motionDriver.animateTo(
        id2D,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
        {
          spring: SPRING_FLUID,
          from:
            wasExiting === '2d'
              ? undefined
              : { x: dir * 20, y: 0, scaleX: 1.018, scaleY: 1.018, opacity: 0 },
        },
      );

      motionDriver.animateTo(
        id3D,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
        {
          spring: SPRING_PIP_MORPH,
          from: { x: flip.dx, y: flip.dy, scaleX: flip.sx, scaleY: flip.sy, opacity: 1 },
          onSettle: () => {
            if (gen === exitGenRef.current && ref3D.current) {
              ref3D.current.style.transformOrigin = '50% 50%';
            }
          },
        },
      );
      return;
    }

    // Standard directional depth-parallax cross-morph between distinct layers
    if (ref3D.current) {
      ref3D.current.style.transformOrigin = '50% 50%';
    }

    const shouldExitPrev = !(prevLayer === '3d' && nextLayer === '2d' && isPiP);
    if (shouldExitPrev) {
      setExitingLayer(prevLayer);
      const prevId = idFor(prevLayer);
      motionDriver.animateTo(
        prevId,
        { x: -dir * 20, y: 0, scaleX: 0.972, scaleY: 0.972, opacity: 0 },
        {
          spring: SPRING_GENTLE,
          onSettle: () => {
            if (gen !== exitGenRef.current || activeLayerRef.current === prevLayer) return;
            setExitingLayer((cur) => (cur === prevLayer ? null : cur));
          },
        },
      );
    } else {
      setExitingLayer(null);
    }

    const nextId = idFor(nextLayer);
    const reEnteringExiting = wasExiting === nextLayer;
    motionDriver.animateTo(
      nextId,
      { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
      {
        spring: SPRING_FLUID,
        from: reEnteringExiting
          ? undefined
          : { x: dir * 20, y: 0, scaleX: 1.018, scaleY: 1.018, opacity: 0 },
      },
    );
  }, [heroMode, id2D, id3D, idBot, isPiP, isSplit, pipMinimized, pipRect, reducedMotion]);

  useEffect(() => {
    if (exitingLayer === null && activeLayer === '2d') {
      motionDriver.snapTo(id2D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
    }
    if (exitingLayer === null && activeLayer === '3d') {
      motionDriver.snapTo(id3D, { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
    }
  }, [activeLayer, exitingLayer, id2D, id3D]);

  const is2DActive = activeLayer === '2d';
  const is2DExiting = exitingLayer === '2d';
  const is2DVisible = is2DActive || is2DExiting;

  const isBotActive = activeLayer === 'botanical';
  const isBotExiting = exitingLayer === 'botanical';

  const is3DActive = activeLayer === '3d';
  const is3DExiting = exitingLayer === '3d';

  const style2D: CSSProperties = !is2DVisible
    ? { display: 'none' }
    : isSplit
      ? {
          width: `${splitPct}%`,
          position: 'relative',
          height: '100%',
          minWidth: '280px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          zIndex: 1,
        }
      : {
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          zIndex: is2DActive ? 2 : 1,
          pointerEvents: is2DExiting ? 'none' : 'auto',
        };

  const style3D: CSSProperties = is3DActive || is3DExiting
    ? {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: is3DActive ? 2 : 1,
        pointerEvents: is3DExiting ? 'none' : 'auto',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }
    : isPiP && !pipMinimized
      ? {
          position: 'fixed',
          ...pipStyle,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }
      : isSplit
        ? {
            position: 'relative',
            width: `${100 - splitPct}%`,
            height: '100%',
            minWidth: '260px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            zIndex: 1,
          }
        : {
            width: 0,
            height: 0,
            overflow: 'hidden',
            opacity: 0,
            pointerEvents: 'none',
            position: 'absolute',
          };

  return (
    <div
      ref={stageRef}
      data-testid="mode-morph-stage"
      style={{
        position: 'relative',
        display: 'flex',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* 2D Canvas / Lace Studio Live Tiled Preview */}
      <div
        ref={ref2D}
        data-testid="canvas-2d-pane"
        aria-hidden={is2DExiting ? true : undefined}
        style={style2D}
      >
        {render2D()}
      </div>

      {/* Full-Resolution Botanical Studio Hero Viewport */}
      {showBotanicalLayer && (
        <div
          ref={refBot}
          data-testid="botanical-morph-pane"
          aria-hidden={isBotExiting ? true : undefined}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            zIndex: isBotActive ? 2 : 1,
            pointerEvents: isBotExiting ? 'none' : 'auto',
          }}
        >
          {renderBotanical()}
        </div>
      )}

      {/* Split Resizable Divider */}
      {isSplit && renderSplitDivider?.()}

      {/* Persistent Single Three.js 3D Viewport Wrapper */}
      <div
        ref={ref3D}
        data-testid="viewport-3d-morph-pane"
        aria-hidden={is3DExiting ? true : undefined}
        style={style3D}
      >
        {render3D()}
      </div>

      {isPiP && pipMinimized && renderPipMinimizedButton?.()}
    </div>
  );
}
