import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Command,
  Download,
  FilePlus2,
  FileUp,
  FolderOpen,
  Leaf,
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
import { ProTooltip, SegmentedControl } from './primitives';

interface HistoryDebugBarProps {
  onOpenExport?: () => void;
  onOpenPalette?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

const WORKSPACE_MODES: ReadonlyArray<{ id: WorkspaceMode; label: string }> = [
  { id: '2d-design', label: '2D Design' },
  { id: 'split', label: 'Split' },
  { id: '3d-lookdev', label: '3D LookDev' },
];

export function HistoryDebugBar({
  onOpenExport,
  onOpenPalette,
  onUndo,
  onRedo,
}: HistoryDebugBarProps) {
  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const canUndo = useAppStore((s) => s.canUndo);
  const isToolDrafting = useAppStore((s) => s.ephemeral.isToolDrafting ?? false);
  const canRedo = useAppStore((s) => s.canRedo);
  const undoLabel = useAppStore((s) => s.undoLabel);
  const redoLabel = useAppStore((s) => s.redoLabel);
  const persistenceStatus = useAppStore((s) => s.persistenceStatus);
  const recoveredFromStorage = useAppStore((s) => s.recoveredFromStorage);
  const docName = useAppStore((s) => s.doc.name);
  const inspectorOpen = useAppStore((s) => s.viewport.inspectorOpen);
  const laceShuiOpen = useAppStore((s) => s.laceShuiOpen);
  const botanicalOpen = useAppStore((s) => s.botanicalOpen);

  const setWorkspaceMode = useAppStore((s) => s.setWorkspaceMode);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);
  const setBotanicalOpen = useAppStore((s) => s.setBotanicalOpen);
  const renameDocument = useAppStore((s) => s.renameDocument);
  const clearCanvasToEmpty = useAppStore((s) => s.clearCanvasToEmpty);
  const resetDocument = useAppStore((s) => s.resetDocument);
  const importSvgText = useAppStore((s) => s.importSvgText);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  const [fileOpen, setFileOpen] = useState(false);
  const [fileMenuPos, setFileMenuPos] = useState<{ top: number; left: number }>({ top: 40, left: 12 });
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(docName);

  const fileBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const svgInputRef = useRef<HTMLInputElement | null>(null);
  const projInputRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    if (!fileOpen || !fileBtnRef.current) return;
    const rect = fileBtnRef.current.getBoundingClientRect();
    setFileMenuPos({ top: rect.bottom + 4, left: rect.left });
  }, [fileOpen]);

  useEffect(() => {
    if (!fileOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (fileMenuRef.current?.contains(target)) return;
      if (fileBtnRef.current?.contains(target)) return;
      setFileOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileOpen]);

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

  const statusColor =
    persistenceStatus === 'saving'
      ? 'var(--semantic-hem)'
      : persistenceStatus === 'error'
        ? 'var(--semantic-danger)'
        : 'var(--semantic-success)';
  const statusLabel =
    persistenceStatus === 'saving'
      ? 'Saving changes...'
      : persistenceStatus === 'error'
        ? 'Auto-save error'
        : recoveredFromStorage
          ? 'Recovered from IndexedDB'
          : 'All changes saved';

  return (
    <header
      style={{
        height: '40px',
        backgroundColor: 'var(--bg-panel)',
        boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        zIndex: 'var(--z-panels)',
      }}
      className="relative flex shrink-0 items-center justify-between px-3 text-[12px]"
    >
      {/* Left: File menu, Inline project name, Vertical divider, Undo/Redo, Saved dot */}
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative">
          <button
            ref={fileBtnRef}
            type="button"
            onClick={() => setFileOpen((o) => !o)}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press flex items-center gap-1 px-2 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <span>File</span>
            <ChevronDown size={12} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
          </button>

          {fileOpen &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                ref={fileMenuRef}
                style={{
                  position: 'fixed',
                  top: `${fileMenuPos.top}px`,
                  left: `${fileMenuPos.left}px`,
                  zIndex: 'var(--z-popover)',
                  backgroundColor: 'var(--bg-elevated)',
                  boxShadow: 'var(--specular-hairline)',
                  borderRadius: 'var(--radius-md)',
                }}
                className="flex w-48 flex-col py-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    clearCanvasToEmpty();
                    setFileOpen(false);
                  }}
                  style={{ color: 'var(--text-primary)' }}
                  className="ui-control flex items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-[var(--bg-control-hover)]"
                >
                  <FilePlus2 size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>New Blank Canvas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetDocument();
                    setFileOpen(false);
                  }}
                  style={{ color: 'var(--text-primary)' }}
                  className="ui-control flex items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-[var(--bg-control-hover)]"
                >
                  <RotateCcw size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>Reset Starter Pattern</span>
                </button>
                <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                <button
                  type="button"
                  onClick={() => projInputRef.current?.click()}
                  style={{ color: 'var(--text-primary)' }}
                  className="ui-control flex items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-[var(--bg-control-hover)]"
                >
                  <FolderOpen size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>Open .laceproj</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void downloadProjectFile(documentStore.getDocument());
                    setFileOpen(false);
                  }}
                  style={{ color: 'var(--text-primary)' }}
                  className="ui-control flex items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-[var(--bg-control-hover)]"
                >
                  <Save size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>Save .laceproj</span>
                </button>
                <button
                  type="button"
                  onClick={() => svgInputRef.current?.click()}
                  style={{ color: 'var(--text-primary)' }}
                  className="ui-control flex items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-[var(--bg-control-hover)]"
                >
                  <FileUp size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>Import SVG</span>
                </button>
              </div>,
              document.body,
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
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'inset 0 0 0 1px var(--accent)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="w-40 px-2 text-[11px] font-medium outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(docName);
              setEditingName(true);
            }}
            title="Click to rename project"
            style={{ color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
            className="ui-control max-w-[160px] truncate px-2 py-1 text-[12px] font-medium hover:bg-[var(--bg-control)]"
          >
            {docName}
          </button>
        )}

        <div className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border-default)' }} />

        <div className="flex items-center gap-0.5">
          <ProTooltip
            label={
              isToolDrafting
                ? 'Undo Last Draft Point'
                : undoLabel
                  ? `Undo: ${undoLabel}`
                  : 'Undo'
            }
            shortcut="Ctrl+Z"
          >
            <button
              type="button"
              onClick={onUndo ?? undo}
              disabled={!canUndo && !isToolDrafting}
              aria-label="Undo"
              style={{
                height: 'var(--control-h)',
                width: '28px',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] disabled:opacity-35"
            >
              <Undo2 size={14} strokeWidth={1.5} />
            </button>
          </ProTooltip>

          <ProTooltip label={redoLabel ? `Redo: ${redoLabel}` : 'Redo'} shortcut="Ctrl+Y">
            <button
              type="button"
              onClick={onRedo ?? redo}
              disabled={!canRedo && !isToolDrafting}
              aria-label="Redo"
              style={{
                height: 'var(--control-h)',
                width: '28px',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] disabled:opacity-35"
            >
              <Redo2 size={14} strokeWidth={1.5} />
            </button>
          </ProTooltip>
        </div>

        <ProTooltip label={statusLabel}>
          <span
            aria-label={statusLabel}
            style={{ backgroundColor: statusColor }}
            className="ml-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
          />
        </ProTooltip>
      </div>

      {/* Center: Segmented Workspace Mode Switcher + Neutral Lace-Shui Button */}
      <div className="flex items-center gap-2">
        <SegmentedControl
          ariaLabel="Workspace Mode"
          options={WORKSPACE_MODES}
          value={workspaceMode}
          onChange={setWorkspaceMode}
          size="md"
        />

        <button
          type="button"
          onClick={() => setLaceShuiOpen(!laceShuiOpen)}
          style={{
            height: 'var(--control-h)',
            backgroundColor: laceShuiOpen ? 'var(--accent-subtle)' : 'var(--bg-control)',
            boxShadow: laceShuiOpen
              ? 'inset 0 0 0 1px var(--accent-border)'
              : 'var(--specular-hairline-subtle)',
            borderRadius: 'var(--radius-sm)',
            color: laceShuiOpen ? 'var(--accent)' : 'var(--text-primary)',
          }}
          className="ui-control ui-btn-press flex items-center gap-1.5 px-2.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
        >
          <Sparkles size={14} strokeWidth={1.5} />
          <span>Lace-Shui</span>
        </button>

        <button
          type="button"
          data-testid="btn-topbar-botanical"
          onClick={() => setBotanicalOpen(!botanicalOpen)}
          style={{
            height: 'var(--control-h)',
            backgroundColor: botanicalOpen ? 'var(--accent-subtle)' : 'var(--bg-control)',
            boxShadow: botanicalOpen
              ? 'inset 0 0 0 1px var(--accent-border)'
              : 'var(--specular-hairline-subtle)',
            borderRadius: 'var(--radius-sm)',
            color: botanicalOpen ? 'var(--accent)' : 'var(--text-primary)',
          }}
          className="ui-control ui-btn-press flex items-center gap-1.5 px-2.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
        >
          <Leaf size={14} strokeWidth={1.5} />
          <span>Botanical</span>
        </button>
      </div>

      {/* Right: Command Palette, Inspector Toggle, Solid Accent Export */}
      <div className="flex shrink-0 items-center gap-1.5">
        <ProTooltip label="Command Palette" shortcut="Ctrl+K">
          <button
            type="button"
            onClick={onOpenPalette}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex items-center gap-1.5 px-2 text-[11px] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
          >
            <Command size={12} strokeWidth={1.5} />
            <span className="hidden lg:inline">Ctrl+K</span>
          </button>
        </ProTooltip>

        <ProTooltip label="Toggle Right Inspector" shortcut="Tab">
          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            aria-label="Toggle Right Inspector"
            style={{
              height: 'var(--control-h)',
              width: '28px',
              backgroundColor: inspectorOpen ? 'var(--bg-control-active)' : 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: inspectorOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
          >
            <PanelRight size={14} strokeWidth={1.5} />
          </button>
        </ProTooltip>

        <button
          type="button"
          onClick={onOpenExport}
          style={{
            height: 'var(--control-h)',
            backgroundColor: 'var(--accent)',
            borderRadius: 'var(--radius-sm)',
            color: '#FFFFFF',
          }}
          className="ui-control ui-btn-press flex items-center gap-1.5 px-3 text-[11px] font-semibold hover:bg-[var(--accent-hover)]"
        >
          <Download size={13} strokeWidth={1.75} />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
