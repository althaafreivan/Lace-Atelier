import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Viewport2D } from '../engine/renderer/viewport2d';
import {
  copySelectionToSystemClipboard,
  LACE_CLIPBOARD_MIME,
  parseClipboardContent,
} from '../export/clipboardInterop';
import { downloadProjectFile } from '../export/projectIO';
import { exportCleanClippedSvg } from '../export/svgExporter';
import { sanitizeProjectFilename, triggerBrowserDownload } from '../export/exportManager';
import { PBRPipeline, type PBRTransferCanvases } from '../gpu/pbrPipeline';
import { documentStore, persistenceManager, useAppStore } from '../store/useAppStore';
import { SkirtViewport } from '../viewport3d/SkirtViewport';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ExportModal } from './ExportModal';
import { HistoryDebugBar } from './HistoryDebugBar';
import { LayerPanel } from './LayerPanel';
import { NodeInspector } from './NodeInspector';
import { PBRSkirtInspector } from './PBRSkirtInspector';
import { SplitWorkspace } from './SplitWorkspace';
import { StatusBar } from './StatusBar';
import { SymmetryInspector } from './SymmetryInspector';
import { ToolbarLeft } from './ToolbarLeft';

export function AppShell() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport2D | null>(null);
  const pbrRef = useRef<PBRPipeline | null>(null);

  const [rightTab, setRightTab] = useState<'design' | 'symmetry' | 'pbr'>('design');
  const [pbrCanvases, setPbrCanvases] = useState<PBRTransferCanvases | null>(null);
  const [pbrVersion, setPbrVersion] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reset3DSignal, setReset3DSignal] = useState(0);
  const [fps, setFps] = useState(60);
  const [floatFboActive, setFloatFboActive] = useState(true);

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
  }, [selectedIds, selectedAnchorIds, showGrid, snapEnabled]);

  const handleFpsUpdate = useCallback((nextFps: number) => {
    setFps(nextFps);
  }, []);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Z/Y, Ctrl+C, Ctrl+0, tool hotkeys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const isInput =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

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
        if (k === 'v') useAppStore.getState().setActiveTool('select');
        else if (k === 'a') useAppStore.getState().setActiveTool('node-edit');
        else if (k === 'p') useAppStore.getState().setActiveTool('pen');
        else if (k === 'c') useAppStore.getState().setActiveTool('curvature');
        else if (k === 'b') useAppStore.getState().setActiveTool('brush');
        else if (k === 's') useAppStore.getState().setActiveTool('stamp');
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
        id: 'export-modal',
        category: 'Export',
        label: 'Export 4K PBR ZIP / SVG / .laceproj',
        shortcut: 'Ctrl+E',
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
        id: 'group-layers',
        category: 'Layers',
        label: 'Group Selected Layers',
        run: () => useAppStore.getState().groupSelectedNodes(),
      },
      {
        id: 'add-scallop',
        category: 'Create',
        label: 'Add Procedural Scallop Arch',
        run: () => useAppStore.getState().addScallopLayer(),
      },
      {
        id: 'add-tulle',
        category: 'Create',
        label: 'Add Procedural Tulle Netting',
        run: () => useAppStore.getState().addTulleLayer(),
      },
      {
        id: 'add-stamp',
        category: 'Create',
        label: 'Attach Picot Stamp to Selected Curve',
        run: () => useAppStore.getState().addStampLayer(),
      },
      {
        id: 'fit-2d',
        category: 'View',
        label: 'Fit Master Tile in 2D Viewport',
        shortcut: 'Ctrl+0',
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
    <div className="relative h-full w-full overflow-hidden bg-zinc-950">
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />
    </div>
  );

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <HistoryDebugBar
        onOpenExport={() => setExportOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <div className="flex min-h-0 flex-1">
        <ToolbarLeft onFitView={() => viewportRef.current?.fitMasterTile()} />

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

        {/* Right Inspector Sidebar */}
        <aside className="flex h-full w-76 shrink-0 flex-col border-l border-zinc-800 bg-zinc-900/95">
          <div className="flex border-b border-zinc-800 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setRightTab('design')}
              className={`flex-1 py-2 transition ${
                rightTab === 'design'
                  ? 'border-b-2 border-violet-400 text-violet-200'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Layers
            </button>
            <button
              type="button"
              onClick={() => setRightTab('symmetry')}
              className={`flex-1 py-2 transition ${
                rightTab === 'symmetry'
                  ? 'border-b-2 border-violet-400 text-violet-200'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Symmetry
            </button>
            <button
              type="button"
              onClick={() => setRightTab('pbr')}
              className={`flex-1 py-2 transition ${
                rightTab === 'pbr'
                  ? 'border-b-2 border-sky-400 text-sky-200'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              PBR & 3D
            </button>
          </div>

          {rightTab === 'design' && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
              <LayerPanel />
              <div className="border-t border-zinc-800 pt-3">
                <NodeInspector />
              </div>
            </div>
          )}
          {rightTab === 'symmetry' && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <SymmetryInspector />
            </div>
          )}
          {rightTab === 'pbr' && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <PBRSkirtInspector />
            </div>
          )}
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
