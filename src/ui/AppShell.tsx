import { useEffect, useRef } from 'react';
import { Circle, Flower2, Maximize2, MinusCircle, Sparkles, Trash2 } from 'lucide-react';
import { Viewport2D } from '../engine/renderer/viewport2d';
import { documentStore, persistenceManager, useAppStore } from '../store/useAppStore';
import { HistoryDebugBar } from './HistoryDebugBar';
import { SymmetryInspector } from './SymmetryInspector';

export function AppShell() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport2D | null>(null);

  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
  const selectedCount = useAppStore((s) => s.ephemeral.selectedIds.length);
  const addSampleMotif = useAppStore((s) => s.addSampleMotif);
  const deleteSelectedNodes = useAppStore((s) => s.deleteSelectedNodes);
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
      getSelectedIds: () => useAppStore.getState().ephemeral.selectedIds,
      setSelectedIds: (ids) => useAppStore.getState().setSelectedIds(ids),
      onCursorMove: (pos) => useAppStore.getState().setCursorTilePos(pos),
    });
    viewportRef.current = vp;

    return () => {
      vp.destroy();
      viewportRef.current = null;
    };
  }, []);

  // Re-render viewport whenever selection changes
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  useEffect(() => {
    viewportRef.current?.requestRender();
  }, [selectedIds]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y, Ctrl+0, Delete)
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
        {/* Left Action Toolbar */}
        <aside className="flex w-14 shrink-0 flex-col items-center gap-2 border-r border-zinc-800 bg-zinc-900/95 py-3">
          <button
            type="button"
            onClick={() => addSampleMotif('petal')}
            title="Add Sample Petal Motif"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-violet-500/70 hover:text-violet-300"
          >
            <Flower2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => addSampleMotif('arch')}
            title="Add Sample Scallop Arch"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-violet-500/70 hover:text-violet-300"
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => addSampleMotif('oval')}
            title="Add Sample Lace Medallion"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-violet-500/70 hover:text-violet-300"
          >
            <Circle className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => addSampleMotif('eyelet')}
            title="Add Sample Subtract Eyelet"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-rose-300 hover:border-rose-500/70"
          >
            <MinusCircle className="h-4 w-4" />
          </button>

          <div className="my-1 h-px w-8 bg-zinc-800" />

          <button
            type="button"
            onClick={() => viewportRef.current?.fitMasterTile()}
            title="Fit Master Tile (Ctrl+0)"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={deleteSelectedNodes}
            title="Delete Selected (Del)"
            className="flex h-10 w-10 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-rose-500/70 hover:text-rose-300 disabled:opacity-35"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </aside>

        {/* Center 2D Symmetry Canvas */}
        <main className="relative min-w-0 flex-1 overflow-hidden bg-zinc-950">
          <canvas ref={canvasRef} className="block h-full w-full touch-none" />
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded border border-zinc-800/80 bg-zinc-900/85 px-2.5 py-1 text-[11px] text-zinc-300 backdrop-blur">
            <span>Zoom: {Math.round(zoom * 100)}%</span>
            {cursorTilePos && (
              <span className="tabular-nums text-zinc-400">
                Tile: ({Math.round(cursorTilePos.x)}, {Math.round(cursorTilePos.y)})
              </span>
            )}
            <span className="hidden text-zinc-500 sm:inline">
              Drag motif across tile edge to test wrap-around · Space/Middle-drag: Pan · Wheel: Zoom · Ctrl+0: Fit
            </span>
          </div>
        </main>

        {/* Right Symmetry Inspector */}
        <SymmetryInspector />
      </div>
    </div>
  );
}
