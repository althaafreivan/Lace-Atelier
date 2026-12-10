import { useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Cloud,
  Command,
  Download,
  FilePlus2,
  FileUp,
  FolderOpen,
  Layers,
  Loader2,
  PanelRight,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { WorkspaceMode } from '../engine/document/schema';
import { decompressProjectBytes, downloadProjectFile } from '../export/projectIO';
import { documentStore, useAppStore } from '../store/useAppStore';

interface HistoryDebugBarProps {
  onOpenExport?: () => void;
  onOpenPalette?: () => void;
}

const WORKSPACE_MODES: Array<{ id: WorkspaceMode; label: string }> = [
  { id: '2d-design', label: '2D Design' },
  { id: 'split', label: 'Split' },
  { id: '3d-lookdev', label: '3D LookDev' },
];

export function HistoryDebugBar({ onOpenExport, onOpenPalette }: HistoryDebugBarProps) {
  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const undoLabel = useAppStore((s) => s.undoLabel);
  const redoLabel = useAppStore((s) => s.redoLabel);
  const undoCount = useAppStore((s) => s.undoCount);
  const redoCount = useAppStore((s) => s.redoCount);
  const persistenceStatus = useAppStore((s) => s.persistenceStatus);
  const recoveredFromStorage = useAppStore((s) => s.recoveredFromStorage);
  const docName = useAppStore((s) => s.doc.name);
  const layerDrawerOpen = useAppStore((s) => s.viewport.layerDrawerOpen);
  const inspectorOpen = useAppStore((s) => s.viewport.inspectorOpen);
  const laceShuiOpen = useAppStore((s) => s.laceShuiOpen);

  const setWorkspaceMode = useAppStore((s) => s.setWorkspaceMode);
  const setLayerDrawerOpen = useAppStore((s) => s.setLayerDrawerOpen);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);
  const renameDocument = useAppStore((s) => s.renameDocument);
  const clearCanvasToEmpty = useAppStore((s) => s.clearCanvasToEmpty);
  const resetDocument = useAppStore((s) => s.resetDocument);
  const importSvgText = useAppStore((s) => s.importSvgText);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  const [fileOpen, setFileOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(docName);

  const svgInputRef = useRef<HTMLInputElement | null>(null);
  const projInputRef = useRef<HTMLInputElement | null>(null);

  const handleLoadProj = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = await decompressProjectBytes(bytes);
      documentStore.replaceDocument(loaded, true);
      useAppStore.getState().setSelectedIds([]);
    } finally {
      e.target.value = '';
      setFileOpen(false);
    }
  };

  const handleLoadSvg = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const txt = await file.text();
    importSvgText(txt, file.name.replace(/\.svg$/i, ''));
    e.target.value = '';
    setFileOpen(false);
  };

  return (
    <header className="relative z-30 flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/95 px-3 text-xs">
      {/* Left: Brand, File Menu, Project Name, Undo/Redo, Auto-Save */}
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex shrink-0 items-center gap-1.5 font-semibold tracking-wide text-violet-300">
          <span className="inline-block h-2 w-2 rounded-full bg-cyan-400" />
          <span className="hidden lg:inline">LACE ATELIER</span>
        </div>

        {/* File Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setFileOpen((o) => !o)}
            className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
          >
            <span>File</span>
            <ChevronDown className="h-3 w-3 text-zinc-400" />
          </button>

          {fileOpen && (
            <div
              onMouseLeave={() => setFileOpen(false)}
              className="absolute top-full left-0 z-50 mt-1 flex w-48 flex-col rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-xl"
            >
              <button
                type="button"
                onClick={() => {
                  clearCanvasToEmpty();
                  setFileOpen(false);
                }}
                className="flex items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-zinc-400" />
                <span>New Blank Canvas</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetDocument();
                  setFileOpen(false);
                }}
                className="flex items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
              >
                <RotateCcw className="h-3.5 w-3.5 text-violet-300" />
                <span>Reset Starter Pattern</span>
              </button>
              <div className="my-1 h-px bg-zinc-800" />
              <button
                type="button"
                onClick={() => projInputRef.current?.click()}
                className="flex items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                <span>Open .laceproj</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void downloadProjectFile(documentStore.getDocument());
                  setFileOpen(false);
                }}
                className="flex items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
              >
                <Save className="h-3.5 w-3.5 text-sky-300" />
                <span>Save .laceproj</span>
              </button>
              <button
                type="button"
                onClick={() => svgInputRef.current?.click()}
                className="flex items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
              >
                <FileUp className="h-3.5 w-3.5 text-cyan-300" />
                <span>Import SVG</span>
              </button>
            </div>
          )}
          <input
            ref={projInputRef}
            type="file"
            accept=".laceproj,.json"
            onChange={(e) => void handleLoadProj(e)}
            className="hidden"
          />
          <input
            ref={svgInputRef}
            type="file"
            accept=".svg,image/svg+xml"
            onChange={(e) => void handleLoadSvg(e)}
            className="hidden"
          />
        </div>

        {/* Editable Project Name */}
        {editingName ? (
          <input
            type="text"
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={() => {
              renameDocument(draftName);
              setEditingName(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                renameDocument(draftName);
                setEditingName(false);
              } else if (e.key === 'Escape') {
                setEditingName(false);
              }
            }}
            className="w-32 rounded border border-cyan-500 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-100 outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(docName);
              setEditingName(true);
            }}
            title="Click to rename project"
            className="hidden max-w-[130px] truncate rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800 md:inline"
          >
            {docName}
          </button>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to Undo'}
            className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-1.5 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="text-[10px] text-zinc-400">({undoCount})</span>
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Nothing to Redo'}
            className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800/80 px-1.5 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span className="text-[10px] text-zinc-400">({redoCount})</span>
          </button>
        </div>

        <div className="hidden items-center gap-1 text-[10px] text-zinc-400 xl:flex">
          {persistenceStatus === 'saving' && (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
              <span className="text-amber-300">Saving</span>
            </>
          )}
          {persistenceStatus === 'saved' && (
            <>
              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-300">Auto-Saved</span>
            </>
          )}
          {(persistenceStatus === 'idle' || persistenceStatus === 'error') && (
            <>
              <Cloud className="h-3 w-3 text-zinc-500" />
              <span>{recoveredFromStorage ? 'Recovered' : 'Auto-Save'}</span>
            </>
          )}
        </div>
      </div>

      {/* Center: 3 Workspace Modes Segmented Switcher */}
      <nav
        aria-label="Workspace Mode"
        className="flex items-center rounded-md border border-zinc-700/80 bg-zinc-950 p-0.5"
      >
        {WORKSPACE_MODES.map(({ id, label }) => {
          const active = workspaceMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setWorkspaceMode(id)}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                active
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {/* Right: Lace-Shui + Drawer Toggles + Command Palette + Export */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setLaceShuiOpen(!laceShuiOpen)}
          title="Lace-Shui Procedural Grammar Studio"
          className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition ${
            laceShuiOpen
              ? 'border-violet-400 bg-violet-600/35 text-violet-100'
              : 'border-violet-500/45 bg-violet-950/50 text-violet-200 hover:bg-violet-900/60'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-violet-300" />
          <span>Lace-Shui</span>
        </button>

        {workspaceMode !== '3d-lookdev' && (
          <button
            type="button"
            onClick={() => setLayerDrawerOpen(!layerDrawerOpen)}
            title="Toggle Layers Drawer"
            className={`rounded border p-1 transition ${
              layerDrawerOpen
                ? 'border-sky-500/60 bg-sky-950/50 text-sky-300'
                : 'border-zinc-700/80 bg-zinc-800/70 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setInspectorOpen(!inspectorOpen)}
          title="Toggle Right Inspector (Tab Focus Mode)"
          className={`rounded border p-1 transition ${
            inspectorOpen
              ? 'border-sky-500/60 bg-sky-950/50 text-sky-300'
              : 'border-zinc-700/80 bg-zinc-800/70 text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>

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
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
