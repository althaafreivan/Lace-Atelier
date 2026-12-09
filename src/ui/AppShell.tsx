import { useEffect, useRef, useState } from 'react';
import { Viewport2D } from '../engine/renderer/viewport2d';
import { documentStore, persistenceManager, useAppStore } from '../store/useAppStore';
import { HistoryDebugBar } from './HistoryDebugBar';
import { LayerPanel } from './LayerPanel';
import { NodeInspector } from './NodeInspector';
import { SymmetryInspector } from './SymmetryInspector';
import { ToolbarLeft } from './ToolbarLeft';

export function AppShell() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport2D | null>(null);
  const [rightTab, setRightTab] = useState<'design' | 'symmetry'>('design');

  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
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

      // Let active tool consume Delete/Backspace (e.g. Node Edit heal) before deleting whole layer
      if (viewportRef.current?.handleToolKeyDown(e)) {
        e.preventDefault();
        return;
      }

      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') {
          useAppStore.getState().setActiveTool('select');
          return;
        }
        if (k === 'a') {
          useAppStore.getState().setActiveTool('node-edit');
          return;
        }
        if (k === 'p') {
          useAppStore.getState().setActiveTool('pen');
          return;
        }
        if (k === 'c') {
          useAppStore.getState().setActiveTool('curvature');
          return;
        }
        if (k === 'b') {
          useAppStore.getState().setActiveTool('brush');
          return;
        }
        if (k === 's') {
          useAppStore.getState().setActiveTool('stamp');
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (useAppStore.getState().ephemeral.selectedIds.length > 0) {
          e.preventDefault();
          useAppStore.getState().deleteSelectedNodes();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <HistoryDebugBar />

      <div className="flex min-h-0 flex-1">
        <ToolbarLeft onFitView={() => viewportRef.current?.fitMasterTile()} />

        {/* Center 2D Symmetry Canvas */}
        <main className="relative min-w-0 flex-1 overflow-hidden bg-zinc-950">
          <canvas ref={canvasRef} className="block h-full w-full touch-none" />
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded border border-zinc-800/80 bg-zinc-900/85 px-2.5 py-1 text-[11px] text-zinc-300 backdrop-blur">
            <span className="font-semibold uppercase text-violet-300">{activeTool}</span>
            <span>Zoom: {Math.round(zoom * 100)}%</span>
            {cursorTilePos && (
              <span className="tabular-nums text-zinc-400">
                Tile: ({Math.round(cursorTilePos.x)}, {Math.round(cursorTilePos.y)})
              </span>
            )}
            <span className="hidden text-zinc-500 lg:inline">
              Drop .svg onto canvas · V Select · A Node · P Pen · C Curve · B Brush · S Stamp
            </span>
          </div>
        </main>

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
              Layers & Node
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
              Symmetry & Tile
            </button>
          </div>

          {rightTab === 'design' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
              <LayerPanel />
              <div className="border-t border-zinc-800 pt-3">
                <NodeInspector />
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <SymmetryInspector />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
