import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  Brush,
  ChevronUp,
  Circle,
  CircleDashed,
  Combine,
  Crosshair,
  Dices,
  Download,
  Eraser,
  Eye,
  FileImage,
  Flower2,
  Grid3x3,
  Hand,
  Layers,
  Lock,
  Maximize2,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Paintbrush,
  PenTool,
  Pointer,
  RotateCcw,
  Scissors,
  Sparkles,
  Spline,
  SplitSquareHorizontal,
  Square,
  Stamp,
  Unlock,
  Upload,
  Wand2,
  Waves,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  resolvePatternDomain,
  type ActiveTool,
  type PatternDomain,
  type SymmetryMode,
} from '../../engine/document/schema';
import { useAppStore } from '../../store/useAppStore';
import { useBotanicalStore } from '../../store/useBotanicalStore';
import {
  SPRING_DETENT,
  SPRING_FLUID,
  SPRING_SNAPPY,
  SharedPillIndicator,
  SpecularSurface,
  SpringPresence,
  computeFlipTransition,
  motionDriver,
  useGlassSurface,
  useReducedMotion,
  type MotionValues,
  type OriginRect,
  type PillRect,
} from '../motion';
import { FillSlider, SegmentedControl } from '../primitives';
import type { HeroStudioMode } from './TopCapsuleBar';

type DockPopupId =
  | 'select'
  | 'draw'
  | 'shapes'
  | 'compose'
  | 'view'
  | 'dna-locks'
  | 'bot-upload'
  | 'bot-brush'
  | 'bot-export'
  | 'bot-insert'
  | null;

import {
  GENE_KEYS,
  GENE_LABELS,
  type GeneKey,
} from '../../engine/procedural/freeform/genome';

const DOMAIN_OPTIONS: ReadonlyArray<{ id: PatternDomain; label: string }> = [
  { id: 'trim-1d', label: '1D Trim' },
  { id: 'pattern-2d', label: '2D Pattern' },
];

const SYMMETRY_OPTIONS: ReadonlyArray<{ mode: SymmetryMode; label: string }> = [
  { mode: 'frieze-p1', label: 'Frieze Repeat (p1)' },
  { mode: 'frieze-p1m1', label: 'Frieze Mirror (p1m1)' },
  { mode: 'frieze-p11g', label: 'Frieze Glide (p11g)' },
  { mode: 'wall-p1', label: 'Wallpaper Grid (p1)' },
  { mode: 'wall-p2mm', label: 'Wallpaper Mirror (p2mm)' },
  { mode: 'wall-p4m', label: 'Kaleidoscope (p4m)' },
  { mode: 'wall-halfdrop', label: 'Half-Drop (Brick)' },
  { mode: 'none', label: 'None (Single)' },
];

export function computeDockWavePose(
  slotIndex: number,
  hoveredIndex: number | null,
  pressedIndex: number | null,
  reducedMotion = false,
): { scale: number; y: number } {
  if (reducedMotion) {
    return { scale: 1, y: 0 };
  }
  if (pressedIndex === slotIndex) {
    return { scale: 0.94, y: 0 };
  }
  if (hoveredIndex === slotIndex) {
    return { scale: 1.13, y: -2.5 };
  }
  if (hoveredIndex !== null && Math.abs(slotIndex - hoveredIndex) === 1) {
    return { scale: 1.05, y: -1 };
  }
  return { scale: 1, y: 0 };
}

function composeCenteredTransform(v: MotionValues): string {
  return `translate3d(-50%, ${v.y.toFixed(2)}px, 0) scale3d(${v.scaleX.toFixed(4)}, ${v.scaleY.toFixed(4)}, 1)`;
}

interface FloatingDockProps {
  heroMode: HeroStudioMode;
  onFitTile: () => void;
  onZoom100: () => void;
}

export const FloatingDock = memo(function FloatingDock({
  heroMode,
  onFitTile,
  onZoom100,
}: FloatingDockProps) {
  const {
    workspaceMode,
    activeTool,
    handPanActive,
    layerDrawerOpen,
    seamOffset50,
    showHemLine,
    showGrid,
    showAxes,
    showRulers,
    snapEnabled,
    rootCount,
    selectedCount,
    patternDomainRaw,
    symmetryMode,
    laceStudioMode,
    laceDnaLocks,
    rollFreeformGene,
    setActiveTool,
    setHandPanActive,
    setLayerDrawerOpen,
    setPatternDomain,
    setSymmetryMode,
    setSeamOffset50,
    setShowHemLine,
    setShowGrid,
    setShowRulers,
    updateSnapConfig,
    updateSymmetry,
    setWorkspaceMode,
    setLaceStudioMode,
    toggleLaceDnaLock,
    rollLaceShuiSeed,
    bakeLaceShuiToLayers,
    addScallopLayer,
    addTulleLayer,
    addQuickPrimitive,
    alignSelectedCenter,
    flattenSelectedBoolean,
    updateSelectedSemantics,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      workspaceMode: s.viewport.workspaceMode,
      activeTool: s.viewport.activeTool,
      handPanActive: s.handPanActive,
      layerDrawerOpen: s.viewport.layerDrawerOpen,
      seamOffset50: s.viewport.seamOffset50,
      showHemLine: s.viewport.showHemLine,
      showGrid: s.viewport.showGrid,
      showAxes: s.doc.symmetry.showAxes,
      showRulers: s.showRulers,
      snapEnabled: s.viewport.snapConfig.enabled,
      rootCount: s.doc.rootIds.length,
      selectedCount: s.ephemeral.selectedIds.length,
      patternDomainRaw: s.doc.patternDomain,
      symmetryMode: s.doc.symmetry.mode,
      laceStudioMode: s.laceStudioMode,
      laceDnaLocks: s.laceDnaLocks,
      rollFreeformGene: s.rollFreeformGene,
      setActiveTool: s.setActiveTool,
      setHandPanActive: s.setHandPanActive,
      setLayerDrawerOpen: s.setLayerDrawerOpen,
      setPatternDomain: s.setPatternDomain,
      setSymmetryMode: s.setSymmetryMode,
      setSeamOffset50: s.setSeamOffset50,
      setShowHemLine: s.setShowHemLine,
      setShowGrid: s.setShowGrid,
      setShowRulers: s.setShowRulers,
      updateSnapConfig: s.updateSnapConfig,
      updateSymmetry: s.updateSymmetry,
      setWorkspaceMode: s.setWorkspaceMode,
      setLaceStudioMode: s.setLaceStudioMode,
      toggleLaceDnaLock: s.toggleLaceDnaLock,
      rollLaceShuiSeed: s.rollLaceShuiSeed,
      bakeLaceShuiToLayers: s.bakeLaceShuiToLayers,
      addScallopLayer: s.addScallopLayer,
      addTulleLayer: s.addTulleLayer,
      addQuickPrimitive: s.addQuickPrimitive,
      alignSelectedCenter: s.alignSelectedCenter,
      flattenSelectedBoolean: s.flattenSelectedBoolean,
      updateSelectedSemantics: s.updateSelectedSemantics,
      showToast: s.showToast,
    })),
  );

  const {
    activeStep,
    splitCompare,
    brushMode,
    brushRadius,
    hasBotanicalResult,
    setActiveStep,
    setSplitCompare,
    setBrushMode,
    setBrushRadius,
    resetMask,
    loadSample,
    triggerFileUpload,
    exportPng,
    exportSvg,
    applyToCanvas,
  } = useBotanicalStore(
    useShallow((s) => ({
      activeStep: s.activeStep,
      splitCompare: s.splitCompare,
      brushMode: s.brushMode,
      brushRadius: s.brushRadius,
      hasBotanicalResult: s.workerResult !== null,
      setActiveStep: s.setActiveStep,
      setSplitCompare: s.setSplitCompare,
      setBrushMode: s.setBrushMode,
      setBrushRadius: s.setBrushRadius,
      resetMask: s.resetMask,
      loadSample: s.loadSample,
      triggerFileUpload: s.triggerFileUpload,
      exportPng: s.exportPng,
      exportSvg: s.exportSvg,
      applyToCanvas: s.applyToCanvas,
    })),
  );

  const domain = resolvePatternDomain({
    patternDomain: patternDomainRaw,
    symmetry: {
      mode: symmetryMode,
      showAxes,
      previewTilesX: 1,
      previewTilesY: 1,
      ghostOpacity: 0.65,
    },
  });

  const [openPopup, setOpenPopup] = useState<DockPopupId>(null);
  const [popupOriginRect, setPopupOriginRect] = useState<OriginRect | null>(null);
  const [hoveredSlotIdx, setHoveredSlotIdx] = useState<number | null>(null);
  const [pressedSlotIdx, setPressedSlotIdx] = useState<number | null>(null);
  const [lastSelectTool, setLastSelectTool] = useState<'select' | 'node-edit' | 'hand-pan'>(
    'select',
  );
  const [lastDrawTool, setLastDrawTool] = useState<'pen' | 'curvature' | 'brush' | 'width'>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<
    'rect' | 'ellipse' | 'line' | 'petal' | 'stamp'
  >('rect');

  const reducedMotion = useReducedMotion();
  const baseId = useId();
  const dockPillBgId = `${baseId}-pill-bg`;
  const hoverPillId = `${baseId}-hover-pill`;
  const layersIconId = `${baseId}-layers-icon`;
  const diceSpinId = `${baseId}-dice-spin`;

  const [dockEl, setDockEl] = useState<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const setDockContainerRef = (node: HTMLDivElement | null) => {
    dockRef.current = node;
    setDockEl(node);
  };
  const dockPillBgRef = useRef<HTMLDivElement | null>(null);
  const hoverPillRef = useRef<HTMLDivElement | null>(null);
  const slotContainerRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const diceIconRef = useRef<HTMLSpanElement | null>(null);
  const layersIconRef = useRef<HTMLSpanElement | null>(null);
  const diceRotationRef = useRef(0);
  const lastDockWidthRef = useRef(0);
  const lastHoverRectRef = useRef<PillRect | null>(null);
  const hoverWasVisibleRef = useRef(false);
  const hasMountedModeRef = useRef(false);
  const staggerGenRef = useRef(0);
  const staggerTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const visible = heroMode !== '3d';
  const useDockGlass = useGlassSurface('floating-dock', visible);

  const slotTrackId = (idx: number) => `${baseId}-slot-${idx}`;

  useEffect(() => {
    setOpenPopup(null);
    setHoveredSlotIdx(null);
    setPressedSlotIdx(null);
  }, [heroMode]);

  useLayoutEffect(() => {
    if (!dockEl) return;
    const bgEl = dockPillBgRef.current;
    if (bgEl) {
      motionDriver.register(
        dockPillBgId,
        bgEl,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 },
        {
          spring: SPRING_FLUID,
          composeTransform: (v) => `scale3d(${v.scaleX.toFixed(5)}, 1, 1)`,
        },
      );
    }
    const hoverEl = hoverPillRef.current;
    if (hoverEl) {
      motionDriver.register(
        hoverPillId,
        hoverEl,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 0 },
        { spring: SPRING_SNAPPY },
      );
    }
    return () => {
      motionDriver.unregister(dockPillBgId);
      motionDriver.unregister(hoverPillId);
    };
  }, [dockPillBgId, hoverPillId, dockEl]);

  useEffect(() => {
    if (!dockEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const w = dockEl.offsetWidth;
      if (w > 0 && motionDriver.getActiveCount() === 0) {
        lastDockWidthRef.current = w;
      }
    });
    ro.observe(dockEl);
    return () => ro.disconnect();
  }, [dockEl]);

  useLayoutEffect(() => {
    const el = diceIconRef.current;
    if (!el || !dockEl) return;
    motionDriver.register(diceSpinId, el, { rotate: diceRotationRef.current }, {
      spring: SPRING_DETENT,
    });
    return () => {
      motionDriver.unregister(diceSpinId);
    };
  }, [diceSpinId, heroMode, dockEl]);

  useLayoutEffect(() => {
    const el = layersIconRef.current;
    if (!el || !dockEl) return;
    motionDriver.register(
      layersIconId,
      el,
      { y: 0, scaleX: 1, scaleY: 1, rotate: 0 },
      { spring: SPRING_DETENT },
    );
    return () => {
      motionDriver.unregister(layersIconId);
    };
  }, [layersIconId, heroMode, dockEl]);

  // Register 6 dock slots, GPU scaleX width-morph background, and 18ms staggered icon entry
  useLayoutEffect(() => {
    if (!dockEl || !visible) return;
    for (const t of staggerTimersRef.current) clearTimeout(t);
    staggerTimersRef.current = [];
    const gen = ++staggerGenRef.current;

    for (let i = 0; i < 6; i++) {
      const btn = slotRefs.current[i];
      if (btn) {
        motionDriver.register(
          slotTrackId(i),
          btn,
          { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 1 },
          { spring: SPRING_SNAPPY },
        );
      }
    }

    const prevW = lastDockWidthRef.current;
    const nextW = dockEl.offsetWidth;

    if (hasMountedModeRef.current && !reducedMotion) {
      if (prevW > 0 && nextW > 0 && Math.abs(prevW - nextW) > 0.5) {
        motionDriver.animateTo(
          dockPillBgId,
          { scaleX: 1 },
          {
            spring: SPRING_FLUID,
            from: { scaleX: prevW / nextW },
            reducedMotion,
          },
        );
      }

      for (let i = 0; i < 6; i++) {
        motionDriver.snapTo(slotTrackId(i), {
          y: 6,
          scaleX: 0.78,
          scaleY: 0.78,
          opacity: 0,
        });
        const timer = setTimeout(() => {
          if (gen !== staggerGenRef.current) return;
          motionDriver.animateTo(
            slotTrackId(i),
            { y: 0, scaleX: 1, scaleY: 1, opacity: 1 },
            { spring: SPRING_SNAPPY, reducedMotion },
          );
        }, i * 18);
        staggerTimersRef.current.push(timer);
      }
    } else {
      motionDriver.snapTo(dockPillBgId, { scaleX: 1 });
      for (let i = 0; i < 6; i++) {
        motionDriver.snapTo(slotTrackId(i), { y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
      }
    }

    if (nextW > 0) {
      lastDockWidthRef.current = nextW;
    }
    hasMountedModeRef.current = true;

    return () => {
      for (const t of staggerTimersRef.current) clearTimeout(t);
      staggerTimersRef.current = [];
      for (let i = 0; i < 6; i++) {
        motionDriver.unregister(slotTrackId(i));
      }
    };
  }, [heroMode, visible, dockEl, dockPillBgId, reducedMotion]);

  // Restrained macOS magnification wave + detent press + sliding hover pill
  useLayoutEffect(() => {
    if (!dockEl || !visible) return;
    const spring = pressedSlotIdx !== null ? SPRING_DETENT : SPRING_SNAPPY;
    for (let i = 0; i < 6; i++) {
      const pose = computeDockWavePose(i, hoveredSlotIdx, pressedSlotIdx, reducedMotion);
      motionDriver.animateTo(
        slotTrackId(i),
        { y: pose.y, scaleX: pose.scale, scaleY: pose.scale },
        { spring, reducedMotion },
      );
    }

    const hoverEl = hoverPillRef.current;
    const hoveredBtn = hoveredSlotIdx !== null ? slotRefs.current[hoveredSlotIdx] : null;
    if (!hoverEl || !hoveredBtn || hoveredSlotIdx === null) {
      hoverWasVisibleRef.current = false;
      motionDriver.animateTo(hoverPillId, { opacity: 0 }, { spring: SPRING_SNAPPY, reducedMotion });
      return;
    }

    const next: PillRect = {
      x: hoveredBtn.offsetLeft,
      y: hoveredBtn.offsetTop,
      width: hoveredBtn.offsetWidth,
      height: hoveredBtn.offsetHeight,
    };
    hoverEl.style.width = `${next.width}px`;
    hoverEl.style.height = `${next.height}px`;

    if (!hoverWasVisibleRef.current || !lastHoverRectRef.current || reducedMotion) {
      motionDriver.snapTo(hoverPillId, {
        x: next.x,
        y: next.y,
        scaleX: 1,
        scaleY: 1,
      });
      motionDriver.animateTo(hoverPillId, { opacity: 1 }, { spring: SPRING_SNAPPY, reducedMotion });
    } else {
      const flip = computeFlipTransition(lastHoverRectRef.current, next);
      motionDriver.animateTo(
        hoverPillId,
        { x: flip.targetX, y: flip.targetY, scaleX: 1, scaleY: 1, opacity: 1 },
        {
          spring: SPRING_SNAPPY,
          from: {
            x: flip.startX,
            y: flip.startY,
            scaleX: flip.startScaleX,
            scaleY: flip.startScaleY,
          },
          reducedMotion,
        },
      );
    }
    lastHoverRectRef.current = next;
    hoverWasVisibleRef.current = true;
  }, [hoveredSlotIdx, pressedSlotIdx, heroMode, hoverPillId, reducedMotion, visible, dockEl]);

  useEffect(() => {
    if (!openPopup) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (dockRef.current?.contains(target)) return;
      setOpenPopup(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopup(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openPopup]);

  const isSelectGroup =
    handPanActive || activeTool === 'select' || activeTool === 'node-edit';
  const isDrawGroup =
    !handPanActive &&
    (activeTool === 'pen' ||
      activeTool === 'curvature' ||
      activeTool === 'brush' ||
      activeTool === 'width');
  const isShapeGroup =
    !handPanActive &&
    (activeTool === 'rect' ||
      activeTool === 'ellipse' ||
      activeTool === 'line' ||
      activeTool === 'petal' ||
      activeTool === 'stamp');
  const isComposeGroup = !handPanActive && activeTool === 'shape-builder';

  const activeSlotIdx =
    heroMode === 'canvas'
      ? isSelectGroup
        ? 0
        : isDrawGroup
          ? 1
          : isShapeGroup
            ? 2
            : isComposeGroup
              ? 3
              : openPopup === 'view'
                ? 4
                : layerDrawerOpen
                  ? 5
                  : -1
      : heroMode === 'lace'
        ? openPopup === 'dna-locks'
          ? 2
          : seamOffset50
            ? 4
            : 0
        : splitCompare
          ? 2
          : brushMode !== 'view'
            ? 3
            : openPopup === 'bot-upload'
              ? 0
              : openPopup === 'bot-export'
                ? 4
                : 1;

  const activeSlotKey = `${heroMode}-${activeSlotIdx}`;
  const lockCount = Object.values(laceDnaLocks).filter(Boolean).length;

  const activateTool = (tool: ActiveTool) => {
    setHandPanActive(false);
    setActiveTool(tool);
    setOpenPopup(null);
  };

  const triggerDiceSpin = () => {
    diceRotationRef.current += 180;
    motionDriver.animateTo(
      diceSpinId,
      { rotate: diceRotationRef.current },
      { spring: SPRING_DETENT },
    );
    rollLaceShuiSeed();
    showToast('Rolled new seed', 'info');
  };

  const popupStyle = {
    position: 'absolute' as const,
    bottom: 'calc(100% + 10px)',
    left: '50%',
    borderRadius: '18px',
    backgroundColor: 'var(--surface-solid-3)',
    boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
    zIndex: 'var(--z-popover)',
  };

  const togglePopupFromEvent = (id: Exclude<DockPopupId, null>, e: ReactMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPopupOriginRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    setOpenPopup((cur) => (cur === id ? null : id));
  };

  const renderSlotBtn = (
    idx: number,
    active: boolean,
    label: string,
    icon: React.ReactNode,
    onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void,
    options?: {
      testId?: string;
      hasChevron?: boolean;
      accent?: boolean;
      badge?: string | number;
      onContextMenu?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
    },
  ) => (
    <button
      ref={(el) => {
        slotRefs.current[idx] = el;
      }}
      type="button"
      data-testid={options?.testId}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      onPointerEnter={() => setHoveredSlotIdx(idx)}
      onPointerDown={() => setPressedSlotIdx(idx)}
      onPointerUp={() => setPressedSlotIdx(null)}
      onPointerCancel={() => setPressedSlotIdx(null)}
      onContextMenu={options?.onContextMenu}
      style={{
        height: '36px',
        borderRadius: '16px',
        backgroundColor: options?.accent ? 'var(--accent)' : 'transparent',
        color: options?.accent
          ? '#FFFFFF'
          : active
            ? 'var(--text-primary)'
            : 'var(--text-secondary)',
      }}
      className={`ui-control relative z-10 flex items-center gap-1.5 whitespace-nowrap px-3 text-[12px] font-medium ${
        options?.accent
          ? 'hover:bg-[var(--accent-hover)]'
          : 'hover:text-[var(--text-primary)]'
      }`}
    >
      {icon}
      <span>{label}</span>
      {options?.badge !== undefined && (
        <span
          style={{
            backgroundColor: active ? 'rgba(255,255,255,0.14)' : 'var(--bg-control)',
            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            fontFamily: 'var(--font-mono)',
            borderRadius: '999px',
          }}
          className="tabular-nums px-1.5 py-0 text-[10px] leading-[15px]"
        >
          {options.badge}
        </span>
      )}
      {options?.hasChevron && (
        <ChevronUp size={11} strokeWidth={1.6} className="opacity-60" />
      )}
    </button>
  );

  const popupItemStyle = (active: boolean) => ({
    backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
    color: active ? 'var(--accent)' : 'var(--text-primary)',
    borderRadius: '10px',
  });

  const SelectIcon =
    lastSelectTool === 'node-edit'
      ? Pointer
      : lastSelectTool === 'hand-pan'
        ? Hand
        : MousePointer2;
  const DrawIcon =
    lastDrawTool === 'curvature'
      ? Spline
      : lastDrawTool === 'brush'
        ? Brush
        : lastDrawTool === 'width'
          ? MoveHorizontal
          : PenTool;
  const ShapeIcon =
    lastShapeTool === 'ellipse'
      ? Circle
      : lastShapeTool === 'line'
        ? Minus
        : lastShapeTool === 'petal'
          ? Flower2
          : lastShapeTool === 'stamp'
            ? Stamp
            : Square;

  return (
    <SpringPresence
      present={visible}
      spring={SPRING_FLUID}
      from={{ x: 0, y: 20, scale: 0.96, opacity: 0 }}
      composeTransform={composeCenteredTransform}
      dataTestId="floating-dock"
      style={{
        position: 'fixed',
        bottom: '12px',
        left: '50%',
        zIndex: 'var(--z-panels)',
        borderRadius: '22px',
        padding: '5px',
      }}
      className="select-none"
    >
      {/* GPU scaleX width-morphing glass capsule background (zero CSS width animation) */}
      <div
        ref={dockPillBgRef}
        aria-hidden="true"
        data-testid="floating-dock-pill-bg"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '22px',
          transformOrigin: 'center center',
          backgroundColor: useDockGlass ? undefined : 'var(--surface-solid-2)',
          boxShadow: useDockGlass ? undefined : 'var(--shadow-float-lg), var(--specular-hairline)',
          pointerEvents: 'none',
          zIndex: 0,
        }}
        className={useDockGlass ? 'glass-surface' : undefined}
      >
        <SpecularSurface
          hostRef={dockRef}
          borderRadius="22px"
          dataTestId="dock-specular-gleam"
        />
      </div>

      <div ref={setDockContainerRef} className="relative z-10 flex items-center">
        {/* Contextual Popups anchored above dock */}
        <SpringPresence
          present={openPopup === 'select'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-select"
          style={{ ...popupStyle, width: '216px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              setLastSelectTool('select');
              activateTool('select');
            }}
            style={popupItemStyle(!handPanActive && activeTool === 'select')}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <MousePointer2 size={14} strokeWidth={1.6} /> Select & Transform
            </span>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
              V
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLastSelectTool('node-edit');
              activateTool('node-edit');
            }}
            style={popupItemStyle(!handPanActive && activeTool === 'node-edit')}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <Pointer size={14} strokeWidth={1.6} /> Direct Select / Node
            </span>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
              A
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLastSelectTool('hand-pan');
              setHandPanActive(true);
              setOpenPopup(null);
            }}
            style={popupItemStyle(handPanActive)}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <Hand size={14} strokeWidth={1.6} /> Hand Pan
            </span>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
              Space
            </span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'draw'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-draw"
          style={{ ...popupStyle, width: '212px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          {(
            [
              ['pen', 'Bezier Pen', 'P', PenTool],
              ['curvature', 'Curvature Spline', 'C', Spline],
              ['brush', 'Stabilized Brush', 'B', Brush],
              ['width', 'Width / Taper Tool', 'W', MoveHorizontal],
            ] as const
          ).map(([toolId, label, key, Icon]) => (
            <button
              key={toolId}
              type="button"
              onClick={() => {
                setLastDrawTool(toolId);
                activateTool(toolId);
              }}
              style={popupItemStyle(!handPanActive && activeTool === toolId)}
              className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <span className="flex items-center gap-2">
                <Icon size={14} strokeWidth={1.6} /> {label}
              </span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                {key}
              </span>
            </button>
          ))}
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'shapes'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-shapes"
          style={{ ...popupStyle, width: '216px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          {(
            [
              ['rect', 'Rectangle', 'R', Square],
              ['ellipse', 'Ellipse / Eyelet', 'O', Circle],
              ['line', 'Line', 'L', Minus],
              ['petal', 'Petal / Teardrop', 'S', Flower2],
              ['stamp', 'Path Stamp / Picot', 'G', Stamp],
            ] as const
          ).map(([toolId, label, key, Icon]) => (
            <button
              key={toolId}
              type="button"
              onClick={() => {
                setLastShapeTool(toolId);
                activateTool(toolId);
              }}
              style={popupItemStyle(!handPanActive && activeTool === toolId)}
              className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <span className="flex items-center gap-2">
                <Icon size={14} strokeWidth={1.6} /> {label}
              </span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                {key}
              </span>
            </button>
          ))}
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            onClick={() => {
              addQuickPrimitive('eyelet-hole');
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <CircleDashed size={14} strokeWidth={1.6} style={{ color: 'var(--role-hole)' }} />
            <span>Insert Eyelet Hole</span>
          </button>
          <button
            type="button"
            onClick={() => {
              addQuickPrimitive('blossom-motif');
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Flower2 size={14} strokeWidth={1.6} style={{ color: 'var(--role-motif)' }} />
            <span>Insert Blossom Motif</span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'compose'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-compose"
          style={{ ...popupStyle, width: '220px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            onClick={() => activateTool('shape-builder')}
            style={popupItemStyle(!handPanActive && activeTool === 'shape-builder')}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <Combine size={14} strokeWidth={1.6} /> Shape Builder
            </span>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
              M
            </span>
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => {
              updateSelectedSemantics({ knockoutBelow: true });
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
          >
            <Wand2 size={14} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
            <span>Enable Auto-Knockout</span>
          </button>
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            onClick={() => {
              addQuickPrimitive('ground-net-fond');
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Grid3x3 size={14} strokeWidth={1.6} style={{ color: 'var(--role-fond)' }} />
            <span>Add Ground Net Fond</span>
          </button>
          <button
            type="button"
            onClick={() => {
              addScallopLayer();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Waves size={14} strokeWidth={1.6} />
            <span>Add Scallop Arch</span>
          </button>
          <button
            type="button"
            onClick={() => {
              addTulleLayer();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Grid3x3 size={14} strokeWidth={1.6} />
            <span>Add Tulle Netting</span>
          </button>
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => {
              alignSelectedCenter();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
          >
            <Crosshair size={14} strokeWidth={1.6} />
            <span>Center in Master Tile</span>
          </button>
          <button
            type="button"
            disabled={selectedCount < 2}
            onClick={() => {
              flattenSelectedBoolean();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--semantic-hem)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
          >
            <Combine size={14} strokeWidth={1.6} />
            <span>Bake Knockout (Clipper2)</span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'view'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-view"
          style={{ ...popupStyle, width: '256px' }}
          className="flex flex-col gap-2 p-2.5 text-[11.5px]"
        >
          <div data-testid="domain-switcher-minibar">
            <SegmentedControl
              ariaLabel="Pattern Domain Mode"
              options={DOMAIN_OPTIONS}
              value={domain}
              onChange={setPatternDomain}
              size="sm"
              fullWidth
            />
          </div>

          <select
            aria-label="Symmetry Mode Quick Select"
            value={symmetryMode}
            onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
            style={{
              height: '28px',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: '10px',
              color: 'var(--text-primary)',
            }}
            className="w-full px-2 text-[11.5px] outline-none"
          >
            {SYMMETRY_OPTIONS.map((opt) => (
              <option key={opt.mode} value={opt.mode}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onFitTile();
                setOpenPopup(null);
              }}
              style={{
                height: '28px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: '9px',
                color: 'var(--text-primary)',
              }}
              className="ui-control flex items-center justify-center gap-1.5 font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Maximize2 size={12} strokeWidth={1.6} />
              <span>Fit Tile</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onZoom100();
                setOpenPopup(null);
              }}
              style={{
                height: '28px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: '9px',
                color: 'var(--text-primary)',
              }}
              className="ui-control tabular-nums flex items-center justify-center font-medium hover:bg-[var(--bg-control-hover)]"
            >
              Zoom 100%
            </button>
          </div>

          <div className="my-0.5 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="seam-offset-50-btn"
              onClick={() => setSeamOffset50(!seamOffset50)}
              style={{
                height: '28px',
                backgroundColor: seamOffset50 ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: seamOffset50 ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                borderRadius: '9px',
                color: seamOffset50 ? 'var(--semantic-seam)' : 'var(--text-primary)',
              }}
              className="ui-control flex items-center justify-center gap-1 font-medium"
            >
              <SplitSquareHorizontal size={12} strokeWidth={1.6} />
              <span>Offset 50%</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !showGrid;
                setShowGrid(next);
                updateSnapConfig({ enabled: next });
              }}
              style={{
                height: '28px',
                backgroundColor: showGrid ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: showGrid ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                borderRadius: '9px',
                color: showGrid ? 'var(--accent)' : 'var(--text-primary)',
              }}
              className="ui-control font-medium"
            >
              Grid {snapEnabled ? '& Snap' : 'Only'}
            </button>

            <button
              type="button"
              onClick={() => updateSymmetry({ showAxes: !showAxes })}
              style={{
                height: '28px',
                backgroundColor: showAxes ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: showAxes ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                borderRadius: '9px',
                color: showAxes ? 'var(--accent)' : 'var(--text-primary)',
              }}
              className="ui-control font-medium"
            >
              Sym Axes
            </button>

            <button
              type="button"
              onClick={() => setShowRulers(!showRulers)}
              style={{
                height: '28px',
                backgroundColor: showRulers ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: showRulers ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                borderRadius: '9px',
                color: showRulers ? 'var(--accent)' : 'var(--text-primary)',
              }}
              className="ui-control font-medium"
            >
              Rulers
            </button>

            {domain === 'trim-1d' && (
              <button
                type="button"
                data-testid="hem-guide-btn"
                onClick={() => setShowHemLine(!showHemLine)}
                style={{
                  height: '28px',
                  backgroundColor: showHemLine ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-control)',
                  boxShadow: showHemLine ? 'inset 0 0 0 1px rgba(245, 158, 11, 0.45)' : 'none',
                  borderRadius: '9px',
                  color: showHemLine ? 'var(--semantic-hem)' : 'var(--text-primary)',
                }}
                className="ui-control flex items-center justify-center gap-1 font-medium"
              >
                <Scissors size={12} strokeWidth={1.6} />
                <span>Hem Guide</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setWorkspaceMode(workspaceMode === 'split' ? '2d-design' : 'split');
                setOpenPopup(null);
              }}
              style={{
                height: '28px',
                backgroundColor:
                  workspaceMode === 'split' ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow:
                  workspaceMode === 'split' ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                borderRadius: '9px',
                color: workspaceMode === 'split' ? 'var(--accent)' : 'var(--text-primary)',
              }}
              className="ui-control font-medium"
            >
              {workspaceMode === 'split' ? 'Exit Split' : 'Split 2D/3D'}
            </button>
          </div>
        </SpringPresence>

        {/* Lace DNA Lock Popup */}
        <SpringPresence
          present={openPopup === 'dna-locks'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          dataTestId="dock-popup-dna-locks"
          style={{ ...popupStyle, width: '210px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <div
            style={{ color: 'var(--text-muted)' }}
            className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-[0.04em]"
          >
            Lock DNA Genes
          </div>
          {GENE_KEYS.map((gene: GeneKey) => {
            const locked = laceDnaLocks[gene];
            return (
              <div
                key={gene}
                style={{
                  backgroundColor: locked ? 'var(--accent-subtle)' : 'transparent',
                  color: locked ? 'var(--text-primary)' : 'var(--text-secondary)',
                  borderRadius: '10px',
                }}
                className="flex items-center justify-between px-1.5 py-0.5 hover:bg-[var(--bg-control-hover)]"
              >
                <button
                  type="button"
                  onClick={() => toggleLaceDnaLock(gene)}
                  className="ui-control flex flex-1 items-center gap-2 px-1 py-1 text-left"
                >
                  {locked ? (
                    <Lock size={12} strokeWidth={1.7} style={{ color: 'var(--accent)' }} />
                  ) : (
                    <Unlock size={12} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
                  )}
                  <span className="font-medium">{GENE_LABELS[gene].full}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Roll ${GENE_LABELS[gene].full}`}
                  onClick={() => rollFreeformGene(gene)}
                  style={{ color: 'var(--text-secondary)' }}
                  className="ui-control rounded-full p-1 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
                >
                  <Dices size={12} strokeWidth={1.6} />
                </button>
              </div>
            );
          })}
        </SpringPresence>

        {/* Botanical Popups */}
        <SpringPresence
          present={openPopup === 'bot-upload'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          style={{ ...popupStyle, width: '220px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              triggerFileUpload();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Upload size={14} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
            <span>Upload BHL / Scan…</span>
          </button>
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            onClick={() => {
              loadSample('orchid-lithograph');
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <FileImage size={14} strokeWidth={1.6} />
            <span>Orchid Lithograph (Color)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              loadSample('rose-fern-study');
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <FileImage size={14} strokeWidth={1.6} />
            <span>Rose & Fern Study (B&W)</span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'bot-brush'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          style={{ ...popupStyle, width: '232px' }}
          className="flex flex-col gap-2 p-2.5 text-[11.5px]"
        >
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['view', 'View', Eye],
                ['keep', 'Keep +', Paintbrush],
                ['erase', 'Erase −', Eraser],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBrushMode(mode)}
                style={{
                  height: '28px',
                  backgroundColor:
                    brushMode === mode ? 'var(--accent-subtle)' : 'var(--bg-control)',
                  boxShadow:
                    brushMode === mode ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                  borderRadius: '9px',
                  color:
                    brushMode === mode
                      ? mode === 'erase'
                        ? 'var(--role-hole)'
                        : 'var(--accent)'
                      : 'var(--text-secondary)',
                }}
                className="ui-control flex items-center justify-center gap-1 text-[10.5px] font-medium"
              >
                <Icon size={12} strokeWidth={1.6} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <FillSlider
            label="Brush Size"
            value={brushRadius}
            min={4}
            max={36}
            step={1}
            unit="px"
            onChange={setBrushRadius}
          />
          <button
            type="button"
            onClick={() => {
              resetMask();
              setOpenPopup(null);
            }}
            style={{
              height: '26px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: '9px',
              color: 'var(--text-secondary)',
            }}
            className="ui-control flex items-center justify-center gap-1.5 text-[11px] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw size={12} strokeWidth={1.6} />
            <span>Reset Touch-Up Mask</span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'bot-export'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          style={{ ...popupStyle, width: '204px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              void exportPng();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Download size={14} strokeWidth={1.6} />
            <span>Export Engrave PNG</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void exportSvg();
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Download size={14} strokeWidth={1.6} />
            <span>Export Vector SVG</span>
          </button>
        </SpringPresence>

        <SpringPresence
          present={openPopup === 'bot-insert'}
          spring={SPRING_SNAPPY}
          originRect={popupOriginRect}
          from={{ x: 0, y: 6, scale: 0.86, opacity: 0 }}
          composeTransform={composeCenteredTransform}
          style={{ ...popupStyle, width: '210px' }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            disabled={!hasBotanicalResult}
            onClick={() => {
              void applyToCanvas(false);
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)] disabled:opacity-40"
          >
            <Sparkles size={14} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
            <span>Insert Into Canvas</span>
          </button>
          <button
            type="button"
            disabled={!hasBotanicalResult}
            onClick={() => {
              void applyToCanvas(true);
              setOpenPopup(null);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)] disabled:opacity-40"
          >
            <Layers size={14} strokeWidth={1.6} />
            <span>Bake to Editable Layers</span>
          </button>
        </SpringPresence>

        {/* Main 6-Slot Morphing Dock Track */}
        <div
          ref={slotContainerRef}
          onPointerLeave={() => {
            setHoveredSlotIdx(null);
            setPressedSlotIdx(null);
          }}
          className="relative flex items-center gap-0.5"
        >
          {heroMode === 'canvas' && (
            <>
              {renderSlotBtn(
                0,
                isSelectGroup,
                lastSelectTool === 'hand-pan' ? 'Pan' : 'Select',
                <SelectIcon size={15} strokeWidth={1.6} />,
                (e) => {
                  if (isSelectGroup) {
                    togglePopupFromEvent('select', e);
                  } else if (lastSelectTool === 'hand-pan') {
                    setHandPanActive(true);
                  } else {
                    activateTool(lastSelectTool);
                  }
                },
                {
                  testId: 'dock-slot-select',
                  hasChevron: true,
                  onContextMenu: (e) => {
                    e.preventDefault();
                    togglePopupFromEvent('select', e);
                  },
                },
              )}

              {renderSlotBtn(
                1,
                isDrawGroup,
                'Draw',
                <DrawIcon size={15} strokeWidth={1.6} />,
                (e) => {
                  if (isDrawGroup) {
                    togglePopupFromEvent('draw', e);
                  } else {
                    activateTool(lastDrawTool);
                  }
                },
                {
                  testId: 'dock-slot-draw',
                  hasChevron: true,
                  onContextMenu: (e) => {
                    e.preventDefault();
                    togglePopupFromEvent('draw', e);
                  },
                },
              )}

              {renderSlotBtn(
                2,
                isShapeGroup,
                'Shapes',
                <ShapeIcon size={15} strokeWidth={1.6} />,
                (e) => {
                  if (isShapeGroup) {
                    togglePopupFromEvent('shapes', e);
                  } else {
                    activateTool(lastShapeTool);
                  }
                },
                {
                  testId: 'dock-slot-shapes',
                  hasChevron: true,
                  onContextMenu: (e) => {
                    e.preventDefault();
                    togglePopupFromEvent('shapes', e);
                  },
                },
              )}

              {renderSlotBtn(
                3,
                isComposeGroup,
                'Compose',
                <Combine size={15} strokeWidth={1.6} />,
                (e) => togglePopupFromEvent('compose', e),
                { testId: 'dock-slot-compose', hasChevron: true },
              )}

              {renderSlotBtn(
                4,
                openPopup === 'view' || seamOffset50,
                'View',
                <Eye size={15} strokeWidth={1.6} />,
                (e) => togglePopupFromEvent('view', e),
                { testId: 'dock-slot-view', hasChevron: true },
              )}

              {renderSlotBtn(
                5,
                layerDrawerOpen,
                'Layers',
                <span ref={layersIconRef} className="inline-flex items-center justify-center">
                  <Layers size={15} strokeWidth={1.6} />
                </span>,
                () => {
                  if (!reducedMotion) {
                    motionDriver.animateTo(
                      layersIconId,
                      { y: 0, scaleX: 1, scaleY: 1 },
                      {
                        from: { y: -3.5, scaleX: 1.08, scaleY: 0.92 },
                        spring: SPRING_DETENT,
                        reducedMotion,
                      },
                    );
                  }
                  setLayerDrawerOpen(!layerDrawerOpen);
                  setOpenPopup(null);
                },
                { testId: 'dock-slot-layers', badge: rootCount },
              )}
            </>
          )}

          {heroMode === 'lace' && (
            <>
              {renderSlotBtn(
                0,
                laceStudioMode === 'freeform',
                laceStudioMode === 'freeform' ? 'Freeform' : 'Curated',
                <Sparkles size={15} strokeWidth={1.6} />,
                () =>
                  setLaceStudioMode(
                    laceStudioMode === 'freeform' ? 'curated' : 'freeform',
                  ),
                { testId: 'dock-lace-mode' },
              )}

              {renderSlotBtn(
                1,
                false,
                'Roll Seed',
                <span ref={diceIconRef} className="inline-flex items-center justify-center">
                  <Dices size={15} strokeWidth={1.7} />
                </span>,
                triggerDiceSpin,
                { testId: 'dock-lace-roll', accent: true },
              )}

              {renderSlotBtn(
                2,
                openPopup === 'dna-locks' || lockCount > 0,
                'Lock DNA',
                lockCount > 0 ? (
                  <Lock size={15} strokeWidth={1.6} />
                ) : (
                  <Unlock size={15} strokeWidth={1.6} />
                ),
                (e) => togglePopupFromEvent('dna-locks', e),
                {
                  testId: 'dock-lace-locks',
                  hasChevron: true,
                  badge: lockCount > 0 ? lockCount : undefined,
                },
              )}

              {renderSlotBtn(
                3,
                domain === 'pattern-2d',
                domain === 'pattern-2d' ? '2D' : '1D',
                <Grid3x3 size={15} strokeWidth={1.6} />,
                () =>
                  setPatternDomain(domain === 'pattern-2d' ? 'trim-1d' : 'pattern-2d'),
                { testId: 'dock-lace-domain' },
              )}

              {renderSlotBtn(
                4,
                seamOffset50,
                'Offset 50%',
                <SplitSquareHorizontal size={15} strokeWidth={1.6} />,
                () => setSeamOffset50(!seamOffset50),
                { testId: 'dock-lace-offset' },
              )}

              {renderSlotBtn(
                5,
                false,
                'Bake',
                <Layers size={15} strokeWidth={1.6} />,
                bakeLaceShuiToLayers,
                { testId: 'dock-lace-bake' },
              )}
            </>
          )}

          {heroMode === 'botanical' && (
            <>
              {renderSlotBtn(
                0,
                openPopup === 'bot-upload',
                'Samples',
                <Upload size={15} strokeWidth={1.6} />,
                (e) => togglePopupFromEvent('bot-upload', e),
                { testId: 'dock-bot-upload', hasChevron: true },
              )}

              {renderSlotBtn(
                1,
                activeStep === 'frame',
                activeStep === 'clean' ? '1. Clean' : '2. Frame',
                <Wand2 size={15} strokeWidth={1.6} />,
                () => setActiveStep(activeStep === 'clean' ? 'frame' : 'clean'),
                { testId: 'dock-bot-step' },
              )}

              {renderSlotBtn(
                2,
                splitCompare,
                'Split Compare',
                <SplitSquareHorizontal size={15} strokeWidth={1.6} />,
                () => setSplitCompare(!splitCompare),
                { testId: 'dock-bot-split' },
              )}

              {renderSlotBtn(
                3,
                brushMode !== 'view' || openPopup === 'bot-brush',
                brushMode === 'keep'
                  ? 'Keep +'
                  : brushMode === 'erase'
                    ? 'Erase −'
                    : 'Touch-Up',
                brushMode === 'erase' ? (
                  <Eraser size={15} strokeWidth={1.6} />
                ) : (
                  <Paintbrush size={15} strokeWidth={1.6} />
                ),
                (e) => togglePopupFromEvent('bot-brush', e),
                { testId: 'dock-bot-brush', hasChevron: true },
              )}

              {renderSlotBtn(
                4,
                openPopup === 'bot-export',
                'Export B&W',
                <Download size={15} strokeWidth={1.6} />,
                (e) => togglePopupFromEvent('bot-export', e),
                { testId: 'dock-bot-export', hasChevron: true },
              )}

              {renderSlotBtn(
                5,
                false,
                'Insert',
                <Sparkles size={15} strokeWidth={1.7} />,
                (e) => togglePopupFromEvent('bot-insert', e),
                { testId: 'dock-bot-insert', accent: true, hasChevron: true },
              )}
            </>
          )}

          {/* Internal clipped layer for sliding hover pill & elastic active pill (rendered last so sibling refs attach first in React 19) */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '18px',
              overflow: 'hidden',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          >
            <div
              ref={hoverPillRef}
              data-testid="dock-hover-pill"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                opacity: 0,
                transformOrigin: '0 0',
                backgroundColor: 'rgba(255, 255, 255, 0.065)',
                borderRadius: '16px',
                pointerEvents: 'none',
              }}
            />
            <SharedPillIndicator
              activeKey={activeSlotKey}
              containerRef={slotContainerRef}
              getActiveElement={() =>
                activeSlotIdx >= 0 ? slotRefs.current[activeSlotIdx] : null
              }
              spring={SPRING_FLUID}
              style={{
                backgroundColor: 'var(--bg-control-active)',
                boxShadow: 'var(--specular-hairline)',
                borderRadius: '16px',
                opacity: activeSlotIdx >= 0 && heroMode === 'canvas' ? 1 : 0,
              }}
            />
          </div>
        </div>
      </div>
    </SpringPresence>
  );
});
