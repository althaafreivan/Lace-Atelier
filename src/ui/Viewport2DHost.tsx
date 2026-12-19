import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from 'react';
import { Viewport2D, type Viewport2DPerfStats } from '../engine/renderer/viewport2d';
import { documentStore, useAppStore } from '../store/useAppStore';
import { FloatingContextBar } from './FloatingContextBar';

export interface Viewport2DHostProps {
  focusScope?: 'canvas-2d' | 'studio-preview';
}

export interface Viewport2DHostHandle {
  fitMasterTile: () => void;
  setZoom100: () => void;
  zoomByFactor: (factor: number) => void;
  handleToolKeyDown: (e: KeyboardEvent) => boolean;
  handleToolUndo: () => boolean;
  handleToolRedo: () => boolean;
  isToolDrafting: () => boolean;
  refreshBounds: () => void;
  getPerfStats: () => Viewport2DPerfStats | null;
}

/**
 * 3-Layer Isolated Compositor Host:
 * - Layer 0 (`data-layer="pattern"`): canonical rasterized pattern canvas (`isolation: isolate; translateZ(0)`)
 * - Layer 1 (`data-layer="overlay"`): lightweight transparent overlay canvas (`pointer-events: none`)
 * - Layer 2 (`data-layer="ui-chrome"`): floating UI pills (`pointer-events: none` wrapper, `auto` on pills)
 *
 * Subscribes imperatively via `useAppStore.subscribe` so hover, pan, zoom, selection,
 * and UI toggles never trigger React re-renders of the Pattern Canvas subtree.
 */
export const Viewport2DHost = memo(
  forwardRef<Viewport2DHostHandle, Viewport2DHostProps>(function Viewport2DHost(
    { focusScope = 'canvas-2d' },
    ref,
  ) {
    const patternCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const viewportRef = useRef<Viewport2D | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        fitMasterTile: () => viewportRef.current?.fitMasterTile(),
        setZoom100: () => viewportRef.current?.setZoom100(),
        zoomByFactor: (factor: number) => viewportRef.current?.zoomByFactor(factor),
        handleToolKeyDown: (e: KeyboardEvent) =>
          viewportRef.current?.handleToolKeyDown(e) ?? false,
        handleToolUndo: () => viewportRef.current?.handleToolUndo() ?? false,
        handleToolRedo: () => viewportRef.current?.handleToolRedo() ?? false,
        isToolDrafting: () => viewportRef.current?.isToolDrafting() ?? false,
        refreshBounds: () => viewportRef.current?.refreshBounds(),
        getPerfStats: () => viewportRef.current?.getPerfStats() ?? null,
      }),
      [],
    );

    useEffect(() => {
      const patternCanvas = patternCanvasRef.current;
      const overlayCanvas = overlayCanvasRef.current;
      if (!patternCanvas || !overlayCanvas) return;

      const vp = new Viewport2D(patternCanvas, overlayCanvas, documentStore, {
        getCamera: () => useAppStore.getState().viewport.camera2D,
        setCamera: (cam) => useAppStore.getState().setCamera2D(cam),
        getActiveTool: () => useAppStore.getState().viewport.activeTool,
        setActiveTool: (tool) => useAppStore.getState().setActiveTool(tool),
        getSnapConfig: () => useAppStore.getState().viewport.snapConfig,
        getShowGrid: () => useAppStore.getState().viewport.showGrid,
        getSeamOffset50: () => useAppStore.getState().viewport.seamOffset50,
        getShowHemLine: () => useAppStore.getState().viewport.showHemLine,
        getSkirtParams: () => useAppStore.getState().viewport.skirtParams,
        getSelectedIds: () => useAppStore.getState().ephemeral.selectedIds,
        setSelectedIds: (ids) => useAppStore.getState().setSelectedIds(ids),
        getSelectedAnchorIds: () => useAppStore.getState().ephemeral.selectedAnchorIds,
        setSelectedAnchorIds: (ids) => useAppStore.getState().setSelectedAnchorIds(ids),
        getMarqueeRect: () => useAppStore.getState().ephemeral.marqueeRect,
        setMarqueeRect: (rect) => useAppStore.getState().setMarqueeRect(rect),
        getSnapGuides: () => useAppStore.getState().ephemeral.snapGuides,
        setSnapGuides: (guides) => useAppStore.getState().setSnapGuides(guides),
        onCursorMove: (pos) => useAppStore.getState().setCursorTilePos(pos),
        onDropSvg: (svgText, fileName) =>
          useAppStore.getState().importSvgText(svgText, fileName.replace(/\.svg$/i, '')),
        onDraftStateChange: (isDrafting) => useAppStore.getState().setToolDrafting(isDrafting),
        isHandPanActive: () => useAppStore.getState().handPanActive,
        onOpenContextMenu: (payload) => {
          if (useAppStore.getState().laceShuiOpen) {
            useAppStore.getState().openContextMenu({
              x: payload.x,
              y: payload.y,
              target: { kind: 'lace-studio' },
            });
            return;
          }
          useAppStore.getState().openContextMenu(payload);
        },
      });
      viewportRef.current = vp;

      if (window.__LACE_ATELIER__) {
        window.__LACE_ATELIER__.getPhantomCursors = () => vp.getPhantomCursors();
      }

      let fitRaf1 = 0;
      let fitRaf2 = 0;
      const scheduleLayoutFit = () => {
        vp.refreshBounds();
        if (fitRaf1) cancelAnimationFrame(fitRaf1);
        if (fitRaf2) cancelAnimationFrame(fitRaf2);
        fitRaf1 = requestAnimationFrame(() => {
          fitRaf2 = requestAnimationFrame(() => {
            fitRaf1 = 0;
            fitRaf2 = 0;
            vp.refreshBounds();
            vp.fitMasterTile();
          });
        });
      };

      const unsubApp = useAppStore.subscribe((state, prev) => {
        if (state.viewport.activeTool !== prev.viewport.activeTool) {
          vp.syncActiveTool(state.viewport.activeTool);
        }

        if (state.handPanActive !== prev.handPanActive) {
          vp.syncHandPan();
        }

        if (state.viewport.seamOffset50 !== prev.viewport.seamOffset50) {
          vp.requestPatternRender();
          vp.requestOverlayRender();
        }

        if (
          state.ephemeral.selectedIds !== prev.ephemeral.selectedIds ||
          state.ephemeral.selectedAnchorIds !== prev.ephemeral.selectedAnchorIds ||
          state.ephemeral.marqueeRect !== prev.ephemeral.marqueeRect ||
          state.ephemeral.snapGuides !== prev.ephemeral.snapGuides ||
          state.viewport.showGrid !== prev.viewport.showGrid ||
          state.viewport.snapConfig !== prev.viewport.snapConfig ||
          state.viewport.showHemLine !== prev.viewport.showHemLine ||
          state.viewport.skirtParams !== prev.viewport.skirtParams
        ) {
          vp.requestOverlayRender();
        }

        const layoutChanged =
          state.viewport.workspaceMode !== prev.viewport.workspaceMode ||
          state.laceShuiOpen !== prev.laceShuiOpen ||
          state.botanicalOpen !== prev.botanicalOpen ||
          state.viewport.layerDrawerOpen !== prev.viewport.layerDrawerOpen ||
          state.viewport.inspectorOpen !== prev.viewport.inspectorOpen ||
          state.doc.tileWidth !== prev.doc.tileWidth ||
          state.doc.tileHeight !== prev.doc.tileHeight ||
          state.fitRequestNonce !== prev.fitRequestNonce ||
          state.doc.patternDomain !== prev.doc.patternDomain;

        if (layoutChanged && state.viewport.workspaceMode !== '3d-lookdev') {
          scheduleLayoutFit();
        }
      });

      return () => {
        unsubApp();
        if (fitRaf1) cancelAnimationFrame(fitRaf1);
        if (fitRaf2) cancelAnimationFrame(fitRaf2);
        vp.destroy();
        viewportRef.current = null;
      };
    }, []);

    return (
      <div
        data-focus-scope={focusScope}
        data-canvas-container="true"
        style={{ backgroundColor: 'var(--bg-well)' }}
        className="relative h-full w-full overflow-hidden"
      >
        {/* Layer 0: Pattern Canvas Layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            contain: 'layout paint style',
            isolation: 'isolate',
            transform: 'translateZ(0)',
            zIndex: 1,
          }}
        >
          <canvas
            ref={patternCanvasRef}
            data-layer="pattern"
            className="block h-full w-full touch-none"
          />
        </div>

        {/* Layer 1: Interactive Overlay Canvas Layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            contain: 'layout paint style',
            transform: 'translateZ(0)',
            pointerEvents: 'none',
            zIndex: 2,
          }}
        >
          <canvas
            ref={overlayCanvasRef}
            data-layer="overlay"
            className="pointer-events-none block h-full w-full"
          />
        </div>

        {/* Layer 2: Fluid UI Chrome Layer */}
        <div
          data-layer="ui-chrome"
          style={{
            position: 'absolute',
            inset: 0,
            contain: 'layout paint style',
            transform: 'translateZ(0)',
            pointerEvents: 'none',
            zIndex: 'var(--z-floating)',
          }}
        >
          <FloatingContextBar />
        </div>
      </div>
    );
  }),
);
