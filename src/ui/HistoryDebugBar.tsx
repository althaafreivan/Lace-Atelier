import {
  CheckCircle2,
  Cloud,
  Command,
  Download,
  Loader2,
  PenTool,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface HistoryDebugBarProps {
  onOpenExport?: () => void;
  onOpenPalette?: () => void;
}

export function HistoryDebugBar({ onOpenExport, onOpenPalette }: HistoryDebugBarProps) {
  const appMode = useAppStore((s) => s.viewport.appMode);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const undoLabel = useAppStore((s) => s.undoLabel);
  const redoLabel = useAppStore((s) => s.redoLabel);
  const undoCount = useAppStore((s) => s.undoCount);
  const redoCount = useAppStore((s) => s.redoCount);
  const persistenceStatus = useAppStore((s) => s.persistenceStatus);
  const recoveredFromStorage = useAppStore((s) => s.recoveredFromStorage);
  const docName = useAppStore((s) => s.doc.name);

  const setAppMode = useAppStore((s) => s.setAppMode);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const resetDocument = useAppStore((s) => s.resetDocument);

  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/95 px-3 text-xs">
      {/* Brand + 2-Mode Switcher */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 font-semibold tracking-wide text-violet-300">
          <span className="inline-block h-2 w-2 rounded-full bg-violet-400" />
          <span className="hidden sm:inline">LACE ATELIER</span>
        </div>

        <nav
          aria-label="Workspace Mode"
          className="flex items-center rounded-md border border-zinc-700/80 bg-zinc-950 p-0.5"
        >
          <button
            type="button"
            onClick={() => setAppMode('procedural')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold transition ${
              appMode === 'procedural'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Procedural Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setAppMode('vector')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold transition ${
              appMode === 'vector'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            <span>Vector Editor</span>
          </button>
        </nav>

        <span className="hidden max-w-[150px] truncate text-zinc-400 lg:inline">{docName}</span>
        {recoveredFromStorage && (
          <span className="rounded border border-emerald-800/60 bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
            Recovered
          </span>
        )}
      </div>

      {/* Permanent Undo / Redo + Export Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to Undo'}
          className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-1 text-zinc-200 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Undo</span>
          <span className="text-[10px] text-zinc-400">({undoCount})</span>
        </button>

        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Nothing to Redo'}
          className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-1 text-zinc-200 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Redo</span>
          <span className="text-[10px] text-zinc-400">({redoCount})</span>
        </button>

        <div className="mx-1 hidden items-center gap-1 text-[11px] text-zinc-400 xl:flex">
          {persistenceStatus === 'saving' && (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span className="text-amber-300">Saving</span>
            </>
          )}
          {persistenceStatus === 'saved' && (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300">Saved</span>
            </>
          )}
          {(persistenceStatus === 'idle' || persistenceStatus === 'error') && (
            <>
              <Cloud className="h-3.5 w-3.5 text-zinc-500" />
              <span>{persistenceStatus === 'error' ? 'Error' : 'IndexedDB'}</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenPalette}
          title="Command Palette (Ctrl+K)"
          className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-1 text-zinc-300 hover:bg-zinc-700"
        >
          <Command className="h-3 w-3" />
          <span className="hidden lg:inline">Ctrl+K</span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 rounded bg-violet-600 px-2.5 py-1 font-semibold text-white transition hover:bg-violet-500"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export PBR / SVG</span>
        </button>

        <button
          type="button"
          onClick={resetDocument}
          title="Reset to default Victorian Rose Scallop"
          className="flex items-center rounded border border-zinc-700/80 bg-zinc-800/60 p-1.5 text-zinc-300 transition hover:bg-zinc-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
