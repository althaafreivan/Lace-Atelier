import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
import { CanvasRulers } from './CanvasRulers';
import { CanvasZoomHud } from './CanvasZoomHud';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ExportModal } from './ExportModal';
import { FloatingContextBar } from './FloatingContextBar';
import { HistoryDebugBar } from './HistoryDebugBar';
import { LayerPanel } from './LayerPanel';
import { NodeInspector } from './NodeInspector';
import { PBRSkirtInspector } from './PBRSkirtInspector';
import { ProceduralStudioPanel } from './ProceduralStudioPanel';
import { SplitWorkspace } from './SplitWorkspace';
import { StatusBar } from './StatusBar';
import { SymmetryInspector } from './SymmetryInspector';
import { ToolbarLeft } from './ToolbarLeft';

export function AppShell() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport2D | null>(null);
  const pbrRef = useRef<PBRPipeline | null>(null);

  const [symmetryOpen, setSymmetryOpen] = useState(false);
  const [pbrCanvases, setPbrCanvases] = useState<PBRTransferCanvases | null>(null);
  const [pbrVersion, setPbrVersion] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reset3DSignal, setReset3DSignal] = useState(0);
  const [fps, setFps] = useState(60);
  const [floatFboActive, setFloatFboActive] = useState(true);

  const appMode = useAppStore((s) => s.viewport.appMode);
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
    setPbrCanvases(pipeline.getCanvases());
    setFloatFboActive(pipeline.isFloatFboActive());

    pipeline.runLive(documentStore.getDocument());
    setPbrVersion((v) => v + 1);

    const unsub = documentStore.subscribe(() => {
      if (documentStore.consumeDirtyFlag('pbr')) {
        pipeline.scheduleLiveUpdate(documentStore, () => {
          setPbrVersion((v) => v + 1);
        });
      }
    });

    return () => {
      unsub();
      pipeline.dispose();
      pbrRef.current = null;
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
  }, [selectedIds, selectedAnchorIds, showGrid, snapEnabled, appMode]);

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
        const mode = useAppStore.getState().viewport.appMode;

        if (k === 'f') {
          viewportRef.current?.fitMasterTile();
          return;
        }

        if (mode === 'procedural' && k === 'r') {
          useAppStore.getState().randomizeProcedural();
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
        id: 'mode-procedural',
        category: 'Mode',
        label: 'Switch to Procedural Studio',
        run: () => useAppStore.getState().setAppMode('procedural'),
      },
      {
        id: 'mode-vector',
        category: 'Mode',
        label: 'Switch to Vector Editor',
        run: () => useAppStore.getState().setAppMode('vector'),
      },
      {
        id: 'bake-procedural',
        category: 'Procedural',
        label: 'Bake Procedural Lace to Vector Editor',
        run: () => useAppStore.getState().bakeProceduralToVector(),
      },
      {
        id: 'randomize-procedural',
        category: 'Procedural',
        label: 'Randomize Procedural Lace',
        shortcut: 'R',
        run: () => useAppStore.getState().randomizeProcedural(),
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

  const leftCanvasPane = (
    <CanvasRulers>
      <div className="relative h-full w-full overflow-hidden bg-zinc-950">
        <canvas ref={canvasRef} className="block h-full w-full touch-none" />
        <FloatingContextBar />
        <CanvasZoomHud
          onZoomIn={() => viewportRef.current?.zoomByFactor(1.25)}
          onZoomOut={() => viewportRef.current?.zoomByFactor(0.8)}
          onZoom100={() => viewportRef.current?.setZoom100()}
          onFitView={() => viewportRef.current?.fitMasterTile()}
        />
      </div>
    </CanvasRulers>
  );

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <HistoryDebugBar
        onOpenExport={() => setExportOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <div className="flex min-h-0 flex-1">
        {appMode === 'procedural' ? <ProceduralStudioPanel /> : <ToolbarLeft />}

        <SplitWorkspace
          leftPane={leftCanvasPane}
          rightPane={
            <SkirtViewport
              canvases={pbrCanvases}
              pbrVersion={pbrVersion}
              resetSignal={reset3DSignal}
              onFpsUpdate={handleFpsUpdate}
            />
          }
        />

        {/* Right Progressive Disclosure Inspector Sidebar */}
        <aside className="flex h-full w-72 shrink-0 flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-3">
          {appMode === 'vector' && (
            <div className="mb-3 flex flex-col gap-3 border-b border-zinc-800 pb-3">
              <LayerPanel />
              <div className="border-t border-zinc-800 pt-2.5">
                <NodeInspector />
              </div>
            </div>
          )}

          <PBRSkirtInspector />

          <div className="mt-3 border-t border-zinc-800 pt-2">
            <button
              type="button"
              onClick={() => setSymmetryOpen((v) => !v)}
              className="flex w-full items-center justify-between py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
            >
              <span>Symmetry & Master Tile</span>
              {symmetryOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {symmetryOpen && (
              <div className="mt-1">
                <SymmetryInspector />
              </div>
            )}
          </div>
        </aside>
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
