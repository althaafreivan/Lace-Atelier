import {
  CheckCircle2,
  Cloud,
  Command,
  Download,
  Loader2,
  Redo2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface HistoryDebugBarProps {
  onOpenExport?: () => void;
  onOpenPalette?: () => void;
}

export function HistoryDebugBar({ onOpenExport, onOpenPalette }: HistoryDebugBarProps) {
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const undoLabel = useAppStore((s) => s.undoLabel);
  const redoLabel = useAppStore((s) => s.redoLabel);
  const undoCount = useAppStore((s) => s.undoCount);
  const redoCount = useAppStore((s) => s.redoCount);
  const persistenceStatus = useAppStore((s) => s.persistenceStatus);
  const recoveredFromStorage = useAppStore((s) => s.recoveredFromStorage);
  const docName = useAppStore((s) => s.doc.name);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const resetDocument = useAppStore((s) => s.resetDocument);

  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/95 px-3 text-xs">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 font-semibold tracking-wide text-violet-300">
          <span className="inline-block h-2 w-2 rounded-full bg-violet-400" />
          LACE ATELIER
        </div>
        <span className="text-zinc-600">|</span>
        <span className="font-medium text-zinc-200">{docName}</span>
        {recoveredFromStorage && (
          <span className="rounded border border-emerald-800/60 bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
            Recovered
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to Undo'}
          className="flex items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1 text-zinc-200 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span>Undo</span>
          <span className="text-[10px] text-zinc-400">({undoCount})</span>
        </button>

        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Nothing to Redo'}
          className="flex items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1 text-zinc-200 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" />
          <span>Redo</span>
          <span className="text-[10px] text-zinc-400">({redoCount})</span>
        </button>

        {undoLabel && (
          <span className="ml-2 hidden max-w-[180px] truncate text-[11px] text-zinc-400 xl:inline">
            Last: <span className="text-zinc-200">{undoLabel}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden items-center gap-1.5 text-[11px] text-zinc-400 md:flex">
          {persistenceStatus === 'saving' && (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span className="text-amber-300">Saving...</span>
            </>
          )}
          {persistenceStatus === 'saved' && (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300">Auto-Saved</span>
            </>
          )}
          {(persistenceStatus === 'idle' || persistenceStatus === 'error') && (
            <>
              <Cloud className="h-3.5 w-3.5 text-zinc-500" />
              <span>{persistenceStatus === 'error' ? 'Save Error' : 'IndexedDB'}</span>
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
          <span className="hidden sm:inline">Ctrl+K</span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 rounded bg-violet-600 px-2.5 py-1 font-semibold text-white transition hover:bg-violet-500"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </button>

        <button
          type="button"
          onClick={resetDocument}
          title="Reset to default sample lace document"
          className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/60 px-2 py-1 text-zinc-300 transition hover:bg-zinc-700"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </header>
  );
}
