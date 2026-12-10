import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Columns2, Maximize2, Minimize2, Move } from 'lucide-react';
import { Viewport2D } from '../engine/renderer/viewport2d';
import {
  copySelectionToSystemClipboard,
  LACE_CLIPBOARD_MIME,
  parseClipboardContent,
} from '../export/clipboardInterop';
import { sanitizeProjectFilename, triggerBrowserDownload } from '../export/exportManager';
import { downloadProjectFile } from '../export/projectIO';
import { exportCleanClippedSvg } from '../export/svgExporter';
import { PBRPipeline, type PBRTransferCanvases } from '../gpu/pbrPipeline';
import { documentStore, persistenceManager, useAppStore } from '../store/useAppStore';
import { SkirtViewport } from '../viewport3d/SkirtViewport';
import { CanvasMiniBar } from './CanvasMiniBar';
import { CanvasRulers } from './CanvasRulers';
import { CanvasZoomHud } from './CanvasZoomHud';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ContextInspector } from './ContextInspector';
import { ExportModal } from './ExportModal';
import { FloatingContextBar } from './FloatingContextBar';
import { HistoryDebugBar } from './HistoryDebugBar';
import { LaceShuiDrawer } from './LaceShuiDrawer';
import { LayerPanel } from './LayerPanel';
import { StatusBar } from './StatusBar';
import { ToolbarLeft } from './ToolbarLeft';

export function AppShell() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport2D | null>(null);
  const pbrRef = useRef<PBRPipeline | null>(null);

  const [pbrCanvases, setPbrCanvases] = useState<PBRTransferCanvases | null>(null);
  const [pbrPipeline, setPbrPipeline] = useState<PBRPipeline | null>(null);
  const [pbrVersion, setPbrVersion] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reset3DSignal, setReset3DSignal] = useState(0);
  const [fps, setFps] = useState(60);
  const [floatFboActive, setFloatFboActive] = useState(true);

  const [splitPct, setSplitPct] = useState(60);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [pipOffset, setPipOffset] = useState({ x: 0, y: 0 });
  const workspaceRef = useRef<HTMLElement | null>(null);

  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const seamOffset50 = useAppStore((s) => s.viewport.seamOffset50);
  const showHemLine = useAppStore((s) => s.viewport.showHemLine);
  const skirtParams = useAppStore((s) => s.viewport.skirtParams);
  const layerDrawerOpen = useAppStore((s) => s.viewport.layerDrawerOpen);
  const inspectorOpen = useAppStore((s) => s.viewport.inspectorOpen);
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const selectedAnchorIds = useAppStore((s) => s.ephemeral.selectedAnchorIds);
  const showGrid = useAppStore((s) => s.viewport.showGrid);
  const snapEnabled = useAppStore((s) => s.viewport.snapConfig.enabled);
  const hydrateRecoveredDocument = useAppStore((s) => s.hydrateRecoveredDocument);

  useEffect(() => {
    persistenceManager.start();
    void hydrateRecoveredDocument();
    return () => {
      persistenceManager.stop();
    };
  }, [hydrateRecoveredDocument]);

  useEffect(() => {
    const pipeline = new PBRPipeline();
    pbrRef.current = pipeline;
    setPbrPipeline(pipeline);
    setPbrCanvases(pipeline.getCanvases());
    setFloatFboActive(pipeline.isFloatFboActive());

    const unsubPipeline = pipeline.subscribe((payload) => {
      setPbrCanvases(payload.canvases);
      setPbrVersion(payload.textureVersion);
    });

    pipeline.runLive(documentStore.getDocument());

    const unsubDoc = documentStore.subscribe(() => {
      if (documentStore.consumeDirtyFlag('pbr')) {
        pipeline.scheduleLiveUpdate(documentStore);
      }
    });

    return () => {
      unsubDoc();
      unsubPipeline();
      pipeline.dispose();
      pbrRef.current = null;
      setPbrPipeline(null);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const vp = new Viewport2D(canvas, documentStore, {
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
    });
    viewportRef.current = vp;
    if (window.__LACE_ATELIER__) {
      window.__LACE_ATELIER__.getPhantomCursors = () => vp.getPhantomCursors();
    }

    return () => {
      vp.destroy();
      viewportRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewportRef.current?.syncActiveTool(activeTool);
  }, [activeTool]);

  useEffect(() => {
    viewportRef.current?.requestRender();
  }, [
    selectedIds,
    selectedAnchorIds,
    showGrid,
    snapEnabled,
    workspaceMode,
    seamOffset50,
    showHemLine,
    skirtParams,
  ]);

  const handleFpsUpdate = useCallback((nextFps: number) => {
    setFps(nextFps);
  }, []);

  // Global keyboard shortcuts with strict text-input focus guard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const isInput =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }

      if (isInput) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        const st = useAppStore.getState();
        const bothOpen = st.viewport.layerDrawerOpen && st.viewport.inspectorOpen;
        st.setLayerDrawerOpen(!bothOpen);
        st.setInspectorOpen(!bothOpen);
        return;
      }

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useAppStore.getState().redo();
        } else {
          useAppStore.getState().undo();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useAppStore.getState().redo();
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        viewportRef.current?.fitMasterTile();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        const sel = useAppStore.getState().ephemeral.selectedIds;
        if (sel.length > 0) {
          e.preventDefault();
          void copySelectionToSystemClipboard(documentStore.getDocument(), sel);
        }
        return;
      }

      if (viewportRef.current?.handleToolKeyDown(e)) {
        e.preventDefault();
        return;
      }

      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'f') {
          viewportRef.current?.fitMasterTile();
          return;
        }
        if (k === 'v') useAppStore.getState().setActiveTool('select');
        else if (k === 'a') useAppStore.getState().setActiveTool('node-edit');
        else if (k === 'p') useAppStore.getState().setActiveTool('pen');
        else if (k === 'l') useAppStore.getState().setActiveTool('line');
        else if (k === 'r') useAppStore.getState().setActiveTool('rect');
        else if (k === 'o') useAppStore.getState().setActiveTool('ellipse');
        else if (k === 's') useAppStore.getState().setActiveTool('petal');
        else if (k === 'c') useAppStore.getState().setActiveTool('curvature');
        else if (k === 'b') useAppStore.getState().setActiveTool('brush');
        else if (k === 'm') useAppStore.getState().setActiveTool('shape-builder');
        else if (k === 'w') useAppStore.getState().setActiveTool('width');
        else if (k === 'g') useAppStore.getState().setActiveTool('stamp');
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (useAppStore.getState().ephemeral.selectedIds.length > 0) {
          e.preventDefault();
          useAppStore.getState().deleteSelectedNodes();
        }
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      const cd = e.clipboardData;
      if (!cd) return;
      const doc = documentStore.getDocument();
      const parsed = parseClipboardContent(
        {
          laceJson: cd.getData(LACE_CLIPBOARD_MIME),
          svgText: cd.getData('image/svg+xml'),
          plainText: cd.getData('text/plain'),
        },
        doc.tileWidth,
        doc.tileHeight,
      );
      if (!parsed) return;
      e.preventDefault();

      const selBefore = useAppStore.getState().ephemeral.selectedIds;
      documentStore.execute(
        parsed.label,
        selBefore,
        (draft) => {
          for (const n of parsed.nodes) {
            draft.nodes[n.id] = n;
          }
          draft.rootIds.push(...parsed.rootIds);
        },
        parsed.rootIds,
      );
      useAppStore.getState().setSelectedIds(parsed.rootIds);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: 'mode-2d',
        category: 'Workspace',
        label: 'Switch to 2D Design Mode',
        run: () => useAppStore.getState().setWorkspaceMode('2d-design'),
      },
      {
        id: 'mode-split',
        category: 'Workspace',
        label: 'Switch to Split Mode (60% / 40%)',
        run: () => useAppStore.getState().setWorkspaceMode('split'),
      },
      {
        id: 'mode-3d',
        category: 'Workspace',
        label: 'Switch to 3D LookDev Mode',
        run: () => useAppStore.getState().setWorkspaceMode('3d-lookdev'),
      },
      {
        id: 'seam-50',
        category: 'View',
        label: 'Toggle Seam Check: Offset 50%',
        run: () => {
          const cur = useAppStore.getState().viewport.seamOffset50;
          useAppStore.getState().setSeamOffset50(!cur);
        },
      },
      {
        id: 'export-modal',
        category: 'Export',
        label: 'Export 4K PBR ZIP / SVG / .laceproj',
        run: () => setExportOpen(true),
      },
      {
        id: 'export-svg',
        category: 'Export',
        label: 'Export Clean Clipped SVG',
        run: () => {
          const doc = documentStore.getDocument();
          const svg = exportCleanClippedSvg(doc);
          triggerBrowserDownload(
            svg,
            `${sanitizeProjectFilename(doc.name)}_Seamless.svg`,
            'image/svg+xml',
          );
        },
      },
      {
        id: 'save-laceproj',
        category: 'File',
        label: 'Save .laceproj Project',
        run: () => {
          void downloadProjectFile(documentStore.getDocument());
        },
      },
      {
        id: 'flatten-boolean',
        category: 'Geometry',
        label: 'Flatten Boolean (Clipper2 Bake)',
        run: () => useAppStore.getState().flattenSelectedBoolean(),
      },
      {
        id: 'convert-procedural',
        category: 'Geometry',
        label: 'Convert Procedural to Editable Path',
        run: () => useAppStore.getState().convertSelectedProceduralToPath(),
      },
      {
        id: 'fit-2d',
        category: 'View',
        label: 'Fit Master Tile in 2D Viewport',
        shortcut: 'F / Ctrl+0',
        run: () => viewportRef.current?.fitMasterTile(),
      },
      {
        id: 'reset-3d-cam',
        category: 'View',
        label: 'Reset 3D Camera (Front Full)',
        run: () => setReset3DSignal((n) => n + 1),
      },
      {
        id: 'undo',
        category: 'History',
        label: 'Undo',
        shortcut: 'Ctrl+Z',
        run: () => useAppStore.getState().undo(),
      },
      {
        id: 'redo',
        category: 'History',
        label: 'Redo',
        shortcut: 'Ctrl+Y',
        run: () => useAppStore.getState().redo(),
      },
    ],
    [],
  );

  const startSplitResize = () => {
    const onMove = (e: PointerEvent) => {
      const el = workspaceRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setSplitPct(Math.max(32, Math.min(70, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startPipDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...pipOffset };
    const onMove = (ev: PointerEvent) => {
      setPipOffset({
        x: Math.max(-600, Math.min(20, orig.x + (ev.clientX - startX))),
        y: Math.max(-420, Math.min(20, orig.y + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const is2DVisible = workspaceMode !== '3d-lookdev';
  const isPiP = workspaceMode === '2d-design';

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <HistoryDebugBar
        onOpenExport={() => setExportOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {is2DVisible && <ToolbarLeft />}
        {is2DVisible && layerDrawerOpen && <LayerPanel />}

        {/* Main Center Workspace: keeps BOTH 2D Canvas and 3D WebGL SkirtViewport mounted! */}
        <main
          ref={workspaceRef}
          className="relative flex min-w-0 flex-1 overflow-hidden bg-zinc-950"
        >
          <LaceShuiDrawer />

          {/* 2D Canvas Pane */}
          <div
            style={
              workspaceMode === 'split' ? { width: `${splitPct}%` } : undefined
            }
            className={
              workspaceMode === '3d-lookdev'
                ? 'hidden'
                : workspaceMode === 'split'
                  ? 'relative flex h-full min-w-[280px] flex-col overflow-hidden'
                  : 'relative flex h-full min-w-0 flex-1 flex-col overflow-hidden'
            }
          >
            <CanvasRulers>
              <div className="relative h-full w-full overflow-hidden bg-zinc-950">
                <canvas ref={canvasRef} className="block h-full w-full touch-none" />
                <CanvasMiniBar
                  onZoom100={() => viewportRef.current?.setZoom100()}
                  onFitView={() => viewportRef.current?.fitMasterTile()}
                />
                <FloatingContextBar />
                <CanvasZoomHud
                  onZoomIn={() => viewportRef.current?.zoomByFactor(1.25)}
                  onZoomOut={() => viewportRef.current?.zoomByFactor(0.8)}
                  onZoom100={() => viewportRef.current?.setZoom100()}
                  onFitView={() => viewportRef.current?.fitMasterTile()}
                />
              </div>
            </CanvasRulers>
          </div>

          {/* Split Resizable Divider */}
          {workspaceMode === 'split' && (
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={startSplitResize}
              title="Drag to resize 2D / 3D split"
              className="w-1.5 shrink-0 cursor-col-resize bg-zinc-800/90 transition hover:bg-sky-500"
            />
          )}

          {/* Persistent Single Three.js 3D Viewport Wrapper (PiP in 2D Design, Pane in Split/3D LookDev) */}
          <div
            style={
              isPiP
                ? pipMinimized
                  ? { width: 0, height: 0, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }
                  : {
                      right: `${14 - pipOffset.x}px`,
                      bottom: `${14 - pipOffset.y}px`,
                      width: '220px',
                      height: '260px',
                    }
                : workspaceMode === 'split'
                  ? { width: `${100 - splitPct}%` }
                  : undefined
            }
            className={
              isPiP
                ? 'absolute z-20 flex flex-col overflow-hidden rounded-lg border border-zinc-700/90 bg-zinc-900 shadow-2xl'
                : workspaceMode === 'split'
                  ? 'relative flex h-full min-w-[260px] flex-col overflow-hidden'
                  : 'relative flex h-full w-full flex-col overflow-hidden'
            }
          >
            {isPiP && !pipMinimized && (
              <div
                onPointerDown={startPipDrag}
                className="flex h-6 shrink-0 cursor-grab items-center justify-between border-b border-zinc-800 bg-zinc-900/95 px-2 text-[10px] text-zinc-300 select-none active:cursor-grabbing"
              >
                <span className="flex items-center gap-1 font-semibold text-violet-300">
                  <Move className="h-2.5 w-2.5" /> 3D Preview
                </span>
                <div
                  className="flex items-center gap-1"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => useAppStore.getState().setWorkspaceMode('split')}
                    title="Expand to Split View"
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <Columns2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => useAppStore.getState().setWorkspaceMode('3d-lookdev')}
                    title="Expand to 3D LookDev"
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPipMinimized(true)}
                    title="Minimize 3D PiP"
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <Minimize2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            <div className="relative min-h-0 flex-1">
              <SkirtViewport
                pipeline={pbrPipeline}
                canvases={pbrCanvases}
                pbrVersion={pbrVersion}
                resetSignal={reset3DSignal}
                compact={isPiP}
                onFpsUpdate={handleFpsUpdate}
              />
            </div>
          </div>

          {isPiP && pipMinimized && (
            <button
              type="button"
              onClick={() => setPipMinimized(false)}
              className="absolute right-3.5 bottom-3.5 z-20 flex items-center gap-1.5 rounded-full border border-violet-500/60 bg-zinc-900/95 px-3 py-1.5 text-[11px] font-semibold text-violet-200 shadow-lg hover:bg-zinc-800"
            >
              <Maximize2 className="h-3 w-3" />
              <span>3D PiP</span>
            </button>
          )}
        </main>

        {inspectorOpen && <ContextInspector />}
      </div>

      <StatusBar fps={fps} floatFboActive={floatFboActive} />

      <ExportModal
        open={exportOpen}
        pipeline={pbrRef.current}
        onClose={() => setExportOpen(false)}
      />
      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
}
