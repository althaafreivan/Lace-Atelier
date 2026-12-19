import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Box,
  ChevronDown,
  Command,
  Download,
  FilePlus2,
  FileUp,
  Folder,
  FolderOpen,
  Keyboard,
  Leaf,
  PanelRight,
  PenTool,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { decompressProjectBytes, downloadProjectFile } from '../../export/projectIO';
import { documentStore, useAppStore } from '../../store/useAppStore';
import {
  SPRING_DETENT,
  SPRING_SNAPPY,
  SharedPillIndicator,
  SlidingRowHighlight,
  SpecularSurface,
  SpringPresence,
  motionDriver,
  useGlassSurface,
  useReducedMotion,
  type OriginRect,
} from '../motion';
import { ProTooltip } from '../primitives';

export type HeroStudioMode = 'canvas' | 'lace' | 'botanical' | '3d';

const HERO_MODES: ReadonlyArray<{
  id: HeroStudioMode;
  label: string;
  testId: string;
  icon: LucideIcon;
}> = [
  { id: 'canvas', label: 'Canvas', testId: 'mode-tab-canvas', icon: PenTool },
  { id: 'lace', label: 'Lace', testId: 'mode-tab-lace', icon: Sparkles },
  { id: 'botanical', label: 'Botanical', testId: 'mode-tab-botanical', icon: Leaf },
  { id: '3d', label: '3D', testId: 'mode-tab-3d', icon: Box },
];

interface TopCapsuleBarProps {
  heroMode: HeroStudioMode;
  fps: number;
  floatFboActive: boolean;
  onSelectMode: (mode: HeroStudioMode) => void;
  onOpenExport: () => void;
  onOpenPalette: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const TopCapsuleBar = memo(function TopCapsuleBar({
  heroMode,
  fps,
  floatFboActive,
  onSelectMode,
  onOpenExport,
  onOpenPalette,
  onUndo,
  onRedo,
}: TopCapsuleBarProps) {
  const {
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    undoCount,
    redoCount,
    isToolDrafting,
    persistenceStatus,
    recoveredFromStorage,
    docName,
    tileWidth,
    tileHeight,
    nodeCount,
    inspectorOpen,
    setInspectorOpen,
    renameDocument,
    clearCanvasToEmpty,
    resetDocument,
    importSvgText,
    setShortcutSheetOpen,
  } = useAppStore(
    useShallow((s) => ({
      canUndo: s.canUndo,
      canRedo: s.canRedo,
      undoLabel: s.undoLabel,
      redoLabel: s.redoLabel,
      undoCount: s.undoCount,
      redoCount: s.redoCount,
      isToolDrafting: s.ephemeral.isToolDrafting ?? false,
      persistenceStatus: s.persistenceStatus,
      recoveredFromStorage: s.recoveredFromStorage,
      docName: s.doc.name,
      tileWidth: s.doc.tileWidth,
      tileHeight: s.doc.tileHeight,
      nodeCount: Object.keys(s.doc.nodes).length,
      inspectorOpen: s.viewport.inspectorOpen,
      setInspectorOpen: s.setInspectorOpen,
      renameDocument: s.renameDocument,
      clearCanvasToEmpty: s.clearCanvasToEmpty,
      resetDocument: s.resetDocument,
      importSvgText: s.importSvgText,
      setShortcutSheetOpen: s.setShortcutSheetOpen,
    })),
  );

  const [fileOpen, setFileOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [fileOriginRect, setFileOriginRect] = useState<OriginRect | null>(null);
  const [historyOriginRect, setHistoryOriginRect] = useState<OriginRect | null>(null);
  const [hoveredHistoryKey, setHoveredHistoryKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(docName);

  const reducedMotion = useReducedMotion();
  const baseId = useId();
  const undoIconId = `${baseId}-undo-icon`;
  const redoIconId = `${baseId}-redo-icon`;
  const undoIconRef = useRef<HTMLSpanElement | null>(null);
  const redoIconRef = useRef<HTMLSpanElement | null>(null);

  const leftClusterRef = useRef<HTMLDivElement | null>(null);
  const modeTabListRef = useRef<HTMLDivElement | null>(null);
  const modeBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const historyListRef = useRef<HTMLDivElement | null>(null);
  const historyRowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const svgInputRef = useRef<HTMLInputElement | null>(null);
  const projInputRef = useRef<HTMLInputElement | null>(null);

  const useCenterGlass = useGlassSurface('top-mode-capsule', true);
  const activeModeIdx = Math.max(
    0,
    HERO_MODES.findIndex((m) => m.id === heroMode),
  );

  useLayoutEffect(() => {
    if (undoIconRef.current) {
      motionDriver.register(undoIconId, undoIconRef.current, { rotate: 0 }, {
        spring: SPRING_DETENT,
      });
    }
    if (redoIconRef.current) {
      motionDriver.register(redoIconId, redoIconRef.current, { rotate: 0 }, {
        spring: SPRING_DETENT,
      });
    }
    return () => {
      motionDriver.unregister(undoIconId);
      motionDriver.unregister(redoIconId);
    };
  }, [undoIconId, redoIconId]);

  useEffect(() => {
    if (!historyOpen) setHoveredHistoryKey(null);
  }, [historyOpen]);

  useEffect(() => {
    if (!fileOpen && !historyOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (leftClusterRef.current?.contains(target)) return;
      setFileOpen(false);
      setHistoryOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFileOpen(false);
        setHistoryOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileOpen, historyOpen]);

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

  const undoEntries = historyOpen
    ? documentStore.getHistoryManager().getUndoEntries().slice(-12).reverse()
    : [];
  const redoEntries = historyOpen
    ? documentStore.getHistoryManager().getRedoEntries().slice(-5).reverse()
    : [];

  const statusColor =
    persistenceStatus === 'saving'
      ? 'var(--semantic-hem)'
      : persistenceStatus === 'error'
        ? 'var(--semantic-danger)'
        : 'var(--semantic-success)';
  const statusLabel =
    persistenceStatus === 'saving'
      ? 'Saving changes…'
      : persistenceStatus === 'error'
        ? 'Auto-save error'
        : recoveredFromStorage
          ? 'Recovered from IndexedDB'
          : 'All changes saved';

  return (
    <header
      style={{
        position: 'fixed',
        top: '12px',
        left: '12px',
        right: '12px',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
        alignItems: 'center',
        columnGap: '12px',
        zIndex: 'var(--z-panels)',
        pointerEvents: 'none',
      }}
      className="select-none"
    >
      {/* Left Floating Capsule: [Logo · File · Undo/Redo ▾] */}
      <div
        ref={leftClusterRef}
        data-testid="top-left-capsule"
        style={{ justifySelf: 'start', minWidth: 0, maxWidth: '100%' }}
        className="pointer-events-auto relative flex items-center"
      >
        <div
          style={{
            height: '38px',
            borderRadius: '19px',
            backgroundColor: 'var(--surface-solid-2)',
            boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
          }}
          className="flex min-w-0 items-center gap-1 px-2"
        >
          {/* Minimal Geometric Lace Monogram */}
          <div
            aria-hidden="true"
            title="Lace Atelier"
            style={{ color: 'var(--accent)' }}
            className="flex h-7 w-7 shrink-0 items-center justify-center"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 1.5L13.5 8L8 14.5L2.5 8L8 1.5Z"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </div>

          <div className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--menu-divider)' }} />

          {/* File Dropdown Trigger */}
          <ProTooltip label="File">
            <button
              type="button"
              data-testid="btn-file-menu"
              aria-label="File"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setFileOriginRect({ left: r.left, top: r.top, width: r.width, height: r.height });
                setHistoryOpen(false);
                setFileOpen((o) => !o);
              }}
              style={{
                height: '28px',
                borderRadius: '14px',
                backgroundColor: fileOpen ? 'var(--bg-control-active)' : 'transparent',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex shrink-0 items-center gap-1 px-2 text-[12px] font-medium hover:bg-[var(--bg-control)]"
            >
              <Folder size={13} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
              <span className="topbar-compact-label">File</span>
              <ChevronDown size={12} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            </button>
          </ProTooltip>

          {/* Compact Inline Project Name (Desktop) */}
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
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'inset 0 0 0 1px var(--accent)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
              }}
              className="hidden w-32 px-2 text-[11.5px] font-medium outline-none xl:block"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(docName);
                setEditingName(true);
              }}
              title="Click to rename project"
              style={{ color: 'var(--text-secondary)', borderRadius: '10px' }}
              className="ui-control hidden max-w-[132px] truncate px-2 py-1 text-[11.5px] font-medium hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] xl:block"
            >
              {docName}
            </button>
          )}

          <div className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--menu-divider)' }} />

          {/* Undo / Redo + History Popover */}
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
                onClick={() => {
                  if (!reducedMotion) {
                    motionDriver.animateTo(
                      undoIconId,
                      { rotate: 0 },
                      { from: { rotate: -18 }, spring: SPRING_DETENT, reducedMotion },
                    );
                  }
                  onUndo();
                }}
                disabled={!canUndo && !isToolDrafting}
                aria-label="Undo"
                style={{
                  height: '28px',
                  width: '28px',
                  borderRadius: '14px',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] disabled:opacity-35"
              >
                <span ref={undoIconRef} className="inline-flex items-center justify-center">
                  <Undo2 size={14} strokeWidth={1.6} />
                </span>
              </button>
            </ProTooltip>

            <ProTooltip label={redoLabel ? `Redo: ${redoLabel}` : 'Redo'} shortcut="Ctrl+Y">
              <button
                type="button"
                onClick={() => {
                  if (!reducedMotion) {
                    motionDriver.animateTo(
                      redoIconId,
                      { rotate: 0 },
                      { from: { rotate: 18 }, spring: SPRING_DETENT, reducedMotion },
                    );
                  }
                  onRedo();
                }}
                disabled={!canRedo && !isToolDrafting}
                aria-label="Redo"
                style={{
                  height: '28px',
                  width: '28px',
                  borderRadius: '14px',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] disabled:opacity-35"
              >
                <span ref={redoIconRef} className="inline-flex items-center justify-center">
                  <Redo2 size={14} strokeWidth={1.6} />
                </span>
              </button>
            </ProTooltip>

            <ProTooltip label="History & Diagnostics">
              <button
                type="button"
                data-testid="btn-history-popover"
                aria-label="History & Diagnostics"
                aria-expanded={historyOpen}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setHistoryOriginRect({ left: r.left, top: r.top, width: r.width, height: r.height });
                  setFileOpen(false);
                  setHistoryOpen((o) => !o);
                }}
                style={{
                  height: '28px',
                  width: '22px',
                  borderRadius: '11px',
                  backgroundColor: historyOpen ? 'var(--bg-control-active)' : 'transparent',
                  color: 'var(--text-secondary)',
                }}
                className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
              >
                <ChevronDown size={12} strokeWidth={1.6} />
              </button>
            </ProTooltip>
          </div>

          <ProTooltip label={statusLabel}>
            <span
              aria-label={statusLabel}
              style={{ backgroundColor: statusColor }}
              className="mx-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
            />
          </ProTooltip>
        </div>

        {/* Hidden file inputs */}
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

        {/* File Dropdown Popover */}
        <SpringPresence
          present={fileOpen}
          spring={SPRING_SNAPPY}
          originRect={fileOriginRect}
          from={{ x: 0, y: -6, scale: 0.86, opacity: 0 }}
          dataTestId="file-menu-popover"
          style={{
            position: 'absolute',
            top: '48px',
            left: '0px',
            width: '216px',
            borderRadius: '18px',
            backgroundColor: 'var(--surface-solid-3)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            zIndex: 'var(--z-popover)',
          }}
          className="flex flex-col p-1.5 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              clearCanvasToEmpty();
              setFileOpen(false);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <FilePlus2 size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span>New Blank Canvas</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetDocument();
              setFileOpen(false);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <RotateCcw size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span>Reset Starter Pattern</span>
          </button>
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            onClick={() => projInputRef.current?.click()}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <FolderOpen size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span>Open .laceproj</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void downloadProjectFile(documentStore.getDocument());
              setFileOpen(false);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <Save size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span>Save .laceproj</span>
          </button>
          <button
            type="button"
            onClick={() => svgInputRef.current?.click()}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <FileUp size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
            <span>Import SVG</span>
          </button>
          <div className="my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
          <button
            type="button"
            onClick={() => {
              setFileOpen(false);
              onOpenPalette();
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <Command size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
              <span>Command Palette</span>
            </span>
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="tabular-nums text-[10px]"
            >
              Ctrl+K
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFileOpen(false);
              setShortcutSheetOpen(true);
            }}
            style={{ color: 'var(--text-primary)', borderRadius: '10px' }}
            className="ui-control flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
          >
            <span className="flex items-center gap-2">
              <Keyboard size={14} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
              <span>Shortcuts</span>
            </span>
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="text-[10px]"
            >
              ?
            </span>
          </button>
        </SpringPresence>

        {/* Compact History & Diagnostics Popover */}
        <SpringPresence
          present={historyOpen}
          spring={SPRING_SNAPPY}
          originRect={historyOriginRect}
          from={{ x: 0, y: -6, scale: 0.86, opacity: 0 }}
          dataTestId="history-popover"
          style={{
            position: 'absolute',
            top: '48px',
            left: '84px',
            width: '268px',
            borderRadius: '18px',
            backgroundColor: 'var(--surface-solid-3)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            zIndex: 'var(--z-popover)',
          }}
          className="flex flex-col overflow-hidden"
        >
          <div
            style={{ boxShadow: 'inset 0 -1px 0 var(--menu-divider)' }}
            className="flex items-center justify-between px-3.5 py-2.5"
          >
            <span style={{ color: 'var(--text-primary)' }} className="text-[13px] font-semibold">
              History
            </span>
            <span
              style={{ color: 'var(--text-secondary)' }}
              className="flex items-center gap-1.5 text-[11px]"
            >
              <span
                style={{ backgroundColor: statusColor }}
                className="inline-block h-1.5 w-1.5 rounded-full"
              />
              <span>{statusLabel}</span>
            </span>
          </div>

          <div
            ref={historyListRef}
            onPointerLeave={() => setHoveredHistoryKey(null)}
            className="relative flex max-h-[260px] flex-col gap-0.5 overflow-y-auto p-1.5 text-[11.5px]"
          >
            {redoEntries.length > 0 && (
              <>
                <div
                  style={{ color: 'var(--text-muted)' }}
                  className="relative z-10 px-2 pt-1 pb-0.5 text-[10px] font-medium uppercase tracking-[0.04em]"
                >
                  Redo ({redoCount})
                </div>
                {redoEntries.map((entry, idx) => {
                  const rowKey = `redo-${idx}-${entry.timestamp}`;
                  return (
                    <button
                      key={rowKey}
                      ref={(el) => {
                        if (el) historyRowRefs.current.set(rowKey, el);
                        else historyRowRefs.current.delete(rowKey);
                      }}
                      type="button"
                      onPointerEnter={() => setHoveredHistoryKey(rowKey)}
                      onClick={() => {
                        const steps = redoEntries.length - idx;
                        for (let i = 0; i < steps; i++) onRedo();
                      }}
                      style={{ color: 'var(--text-muted)', borderRadius: '9px' }}
                      className="ui-control relative z-10 flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:text-[var(--text-primary)]"
                    >
                      <span className="truncate">{entry.label}</span>
                      <span
                        style={{ fontFamily: 'var(--font-mono)' }}
                        className="tabular-nums shrink-0 text-[10px] opacity-75"
                      >
                        {entry.patchCount}p
                      </span>
                    </button>
                  );
                })}
                <div className="relative z-10 my-1 h-px" style={{ backgroundColor: 'var(--menu-divider)' }} />
              </>
            )}

            <div
              style={{ color: 'var(--text-muted)' }}
              className="relative z-10 px-2 pt-0.5 pb-0.5 text-[10px] font-medium uppercase tracking-[0.04em]"
            >
              Undo ({undoCount})
            </div>

            {undoEntries.length === 0 ? (
              <div style={{ color: 'var(--text-muted)' }} className="relative z-10 px-2 py-3 text-center text-[11px]">
                No edits yet
              </div>
            ) : (
              undoEntries.map((entry, idx) => {
                const rowKey = `undo-${idx}-${entry.timestamp}`;
                return (
                  <button
                    key={rowKey}
                    ref={(el) => {
                      if (el) historyRowRefs.current.set(rowKey, el);
                      else historyRowRefs.current.delete(rowKey);
                    }}
                    type="button"
                    onPointerEnter={() => setHoveredHistoryKey(rowKey)}
                    onClick={() => {
                      for (let i = 0; i <= idx; i++) onUndo();
                    }}
                    style={{
                      color: idx === 0 ? 'var(--text-primary)' : 'var(--text-secondary)',
                      backgroundColor: idx === 0 ? 'var(--bg-control)' : 'transparent',
                      borderRadius: '9px',
                    }}
                    className="ui-control relative z-10 flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:text-[var(--text-primary)]"
                  >
                    <span className="truncate font-medium">{entry.label}</span>
                    <span
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}
                      className="tabular-nums shrink-0 text-[10px]"
                    >
                      {entry.patchCount}p
                    </span>
                  </button>
                );
              })
            )}
            <SlidingRowHighlight
              activeKey={hoveredHistoryKey}
              containerRef={historyListRef}
              getActiveRow={() =>
                hoveredHistoryKey ? (historyRowRefs.current.get(hoveredHistoryKey) ?? null) : null
              }
              insetX={6}
              borderRadius="9px"
              backgroundColor="rgba(255, 255, 255, 0.075)"
              dataTestId="history-sliding-highlight"
            />
          </div>

          <div
            style={{
              boxShadow: 'inset 0 1px 0 var(--menu-divider)',
              color: 'var(--text-secondary)',
              fontFamily: 'var(--font-mono)',
            }}
            className="tabular-nums flex items-center justify-between px-3.5 py-2 text-[10px]"
          >
            <span>
              {tileWidth}×{tileHeight}
            </span>
            <span>{nodeCount} nodes</span>
            <span>{fps > 0 ? `${fps} FPS` : '60 FPS'}</span>
            <span>{floatFboActive ? '16F' : '8B'}</span>
          </div>
        </SpringPresence>
      </div>

      {/* Center Floating Mode Switcher Capsule: [ Canvas | Lace | Botanical | 3D ] */}
      <div
        ref={modeTabListRef}
        role="tablist"
        aria-label="Hero Studio Mode"
        data-testid="top-mode-capsule"
        style={{
          justifySelf: 'center',
          height: '38px',
          padding: '4px',
          borderRadius: '19px',
          backgroundColor: useCenterGlass ? undefined : 'var(--surface-solid-2)',
          boxShadow: useCenterGlass ? undefined : 'var(--shadow-float-sm), var(--specular-hairline)',
        }}
        className={`${useCenterGlass ? 'glass-surface ' : ''}pointer-events-auto relative flex items-center gap-0.5`}
      >
        {HERO_MODES.map((m, idx) => {
          const active = heroMode === m.id;
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              ref={(el) => {
                modeBtnRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              data-testid={m.testId}
              aria-selected={active}
              onClick={() => onSelectMode(m.id)}
              style={{
                height: '30px',
                padding: '0 12px',
                gap: '6px',
                borderRadius: '15px',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
              className="ui-control tabular-nums relative z-10 flex items-center justify-center whitespace-nowrap text-[12.5px] font-medium hover:text-[var(--text-primary)]"
            >
              <Icon size={14} strokeWidth={1.65} className="shrink-0" />
              <span>{m.label}</span>
            </button>
          );
        })}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '19px',
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        >
          <SpecularSurface
            hostRef={modeTabListRef}
            borderRadius="19px"
            dataTestId="topbar-specular-gleam"
          />
          <SharedPillIndicator
            activeKey={heroMode}
            containerRef={modeTabListRef}
            getActiveElement={() => modeBtnRefs.current[activeModeIdx]}
            spring={SPRING_SNAPPY}
            style={{
              backgroundColor: 'var(--bg-control-active)',
              boxShadow: 'var(--specular-hairline)',
              borderRadius: '15px',
            }}
          />
        </div>
      </div>

      {/* Right Floating Capsule: [Command] [Export] [Inspector Toggle] */}
      <div
        data-testid="top-right-capsule"
        style={{
          justifySelf: 'end',
          minWidth: 0,
          maxWidth: '100%',
          height: '38px',
          borderRadius: '19px',
          padding: '4px 5px',
          backgroundColor: 'var(--surface-solid-2)',
          boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
        }}
        className="pointer-events-auto flex items-center gap-1"
      >
        <ProTooltip label="Command Palette" shortcut="Ctrl+K">
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Command Palette"
            style={{
              height: '30px',
              width: '30px',
              borderRadius: '15px',
              color: 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <Command size={14} strokeWidth={1.6} />
          </button>
        </ProTooltip>

        <ProTooltip label="Export">
          <button
            type="button"
            data-testid="btn-export"
            aria-label="Export"
            onClick={onOpenExport}
            style={{
              height: '30px',
              borderRadius: '15px',
              backgroundColor: 'var(--accent)',
              color: '#FFFFFF',
            }}
            className="ui-control ui-btn-press flex shrink-0 items-center gap-1.5 px-2.5 text-[12px] font-semibold hover:bg-[var(--accent-hover)]"
          >
            <Download size={13} strokeWidth={1.8} className="shrink-0" />
            <span className="topbar-compact-label">Export</span>
          </button>
        </ProTooltip>

        <ProTooltip label="Toggle Inspector" shortcut="Tab">
          <button
            type="button"
            data-testid="btn-toggle-inspector"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            aria-label="Toggle Inspector"
            aria-pressed={inspectorOpen}
            style={{
              height: '30px',
              width: '30px',
              borderRadius: '15px',
              backgroundColor: inspectorOpen ? 'var(--bg-control-active)' : 'transparent',
              color: inspectorOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <PanelRight size={14} strokeWidth={1.6} />
          </button>
        </ProTooltip>
      </div>
    </header>
  );
});
