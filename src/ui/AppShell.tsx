import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Columns2, Maximize2, Minimize2, Move } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { resolvePatternDomain } from '../engine/document/schema';
import { focusScopeManager, isTextInputElement } from '../engine/input/focusScope';
import { ShortcutManager } from '../engine/input/shortcutManager';
import {
  LACE_CLIPBOARD_MIME,
  parseClipboardContent,
} from '../export/clipboardInterop';
import { sanitizeProjectFilename, triggerBrowserDownload } from '../export/exportManager';
import { downloadProjectFile } from '../export/projectIO';
import { exportCleanClippedSvg } from '../export/svgExporter';
import { PBRPipeline, type PBRTransferCanvases } from '../gpu/pbrPipeline';
import { documentStore, persistenceManager, useAppStore } from '../store/useAppStore';
import { useBotanicalStore } from '../store/useBotanicalStore';
import { SkirtViewport } from '../viewport3d/SkirtViewport';
import { BotanicalHeroViewport } from './BotanicalHeroViewport';
import { BotanicalStudioDrawer } from './BotanicalStudioDrawer';
import { CanvasRulers } from './CanvasRulers';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ContextInspector } from './ContextInspector';
import { ExportModal } from './ExportModal';
import { LaceShuiDrawer } from './LaceShuiDrawer';
import { LayerPanel } from './LayerPanel';
import { Viewport2DHost, type Viewport2DHostHandle } from './Viewport2DHost';
import { ContextMenuHost } from './chrome/ContextMenuHost';
import { ViewportErrorBoundary } from './chrome/ErrorBoundary';
import { FloatingDock } from './chrome/FloatingDock';
import { FloatingToast } from './chrome/FloatingToast';
import { ShortcutCheatSheet } from './chrome/ShortcutCheatSheet';
import { TopCapsuleBar, type HeroStudioMode } from './chrome/TopCapsuleBar';
import { getBotanicalBridge, getViewport3DBridge } from './chrome/studioActionBridge';
import {
  ModeMorphStage,
  SPRING_SHEET,
  SpringContentSlide,
  SpringPresence,
  useGlassSurface,
  vibrancyController,
} from './motion';

function BottomLeftCursorCoords() {
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
  if (!cursorTilePos) return null;
  return (
    <span
      style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
      className="tabular-nums hidden text-[10.5px] sm:inline"
    >
      {Math.round(cursorTilePos.x)}, {Math.round(cursorTilePos.y)}
    </span>
  );
}

function BottomLeftTelemetryPill({
  heroMode,
  onFitTile,
}: {
  heroMode: HeroStudioMode;
  onFitTile: () => void;
}) {
  const { zoomPct, patternDomainRaw, symmetryMode, setPatternDomain } = useAppStore(
    useShallow((s) => ({
      zoomPct: Math.round(s.viewport.camera2D.zoom * 100),
      patternDomainRaw: s.doc.patternDomain,
      symmetryMode: s.doc.symmetry.mode,
      setPatternDomain: s.setPatternDomain,
    })),
  );
  const { botW, botH, botZoomPct, botMs, isProcessing, resetHeroView } = useBotanicalStore(
    useShallow((s) => ({
      botW: s.sourceImage.width,
      botH: s.sourceImage.height,
      botZoomPct: Math.round(s.heroZoom * 100),
      botMs: s.workerResult ? Math.round(s.workerResult.elapsedMs) : null,
      isProcessing: s.isProcessing,
      resetHeroView: s.resetHeroView,
    })),
  );

  if (heroMode === '3d') return null;

  const domain = resolvePatternDomain({
    patternDomain: patternDomainRaw,
    symmetry: {
      mode: symmetryMode,
      showAxes: true,
      previewTilesX: 1,
      previewTilesY: 1,
      ghostOpacity: 0.65,
    },
  });

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '12px',
        left: '12px',
        height: '32px',
        borderRadius: '16px',
        backgroundColor: 'var(--surface-solid-2)',
        boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
        color: 'var(--text-secondary)',
        zIndex: 'var(--z-floating)',
      }}
      className="pointer-events-auto flex items-center gap-2 px-2.5 text-[11px] select-none"
    >
      {heroMode === 'botanical' ? (
        <>
          <span
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}
            className="tabular-nums text-[10.5px]"
          >
            {botW}×{botH}
          </span>
          {botMs !== null && (
            <span
              style={{
                color: isProcessing ? 'var(--text-secondary)' : 'var(--semantic-success)',
                fontFamily: 'var(--font-mono)',
              }}
              className="tabular-nums text-[10.5px]"
            >
              {isProcessing ? '…' : `${botMs}ms`}
            </span>
          )}
          <button
            type="button"
            onClick={resetHeroView}
            title="Reset zoom & pan (Double-click canvas)"
            style={{ color: 'var(--text-primary)', borderRadius: '8px' }}
            className="ui-control tabular-nums px-1.5 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-control)]"
          >
            {botZoomPct}%
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() =>
              setPatternDomain(domain === 'pattern-2d' ? 'trim-1d' : 'pattern-2d')
            }
            title="Switch Pattern Domain (1D Trim / 2D Pattern)"
            style={{
              backgroundColor: 'var(--bg-control)',
              color: 'var(--text-primary)',
              borderRadius: '999px',
            }}
            className="ui-control px-2 py-0.5 text-[10px] font-semibold hover:bg-[var(--bg-control-hover)]"
          >
            {domain === 'pattern-2d' ? '2D' : '1D'}
          </button>
          <button
            type="button"
            onClick={onFitTile}
            title="Fit Master Tile (Ctrl+0)"
            style={{ color: 'var(--text-primary)', borderRadius: '8px' }}
            className="ui-control tabular-nums px-1.5 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-control)]"
          >
            {zoomPct}%
          </button>
          <BottomLeftCursorCoords />
        </>
      )}
    </div>
  );
}

export function AppShell() {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const viewportHostRef = useRef<Viewport2DHostHandle | null>(null);
  const pbrRef = useRef<PBRPipeline | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);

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
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const {
    workspaceMode,
    layerDrawerOpen,
    inspectorOpen,
    laceShuiOpen,
    botanicalOpen,
    showRulers,
    displayMode,
    shortcutSheetOpen,
    setSkirtDisplayMode,
    hydrateRecoveredDocument,
  } = useAppStore(
    useShallow((s) => ({
      workspaceMode: s.viewport.workspaceMode,
      layerDrawerOpen: s.viewport.layerDrawerOpen,
      inspectorOpen: s.viewport.inspectorOpen,
      laceShuiOpen: s.laceShuiOpen,
      botanicalOpen: s.botanicalOpen,
      showRulers: s.showRulers,
      displayMode: s.viewport.skirtParams.displayMode ?? 'ruffle-petticoat',
      shortcutSheetOpen: s.shortcutSheetOpen,
      setSkirtDisplayMode: s.setSkirtDisplayMode,
      hydrateRecoveredDocument: s.hydrateRecoveredDocument,
    })),
  );

  const heroMode: HeroStudioMode =
    workspaceMode === '3d-lookdev'
      ? '3d'
      : botanicalOpen
        ? 'botanical'
        : laceShuiOpen
          ? 'lace'
          : 'canvas';

  const handleSelectHeroMode = useCallback((mode: HeroStudioMode) => {
    const st = useAppStore.getState();
    if (mode === '3d') {
      st.setWorkspaceMode('3d-lookdev');
      st.setInspectorOpen(true);
    } else if (mode === 'botanical') {
      if (st.viewport.workspaceMode === '3d-lookdev') {
        st.setWorkspaceMode('2d-design');
      }
      st.setBotanicalOpen(true);
      st.setInspectorOpen(true);
    } else if (mode === 'lace') {
      if (st.viewport.workspaceMode === '3d-lookdev') {
        st.setWorkspaceMode('2d-design');
      }
      st.setLaceShuiOpen(true);
      st.setInspectorOpen(true);
    } else {
      st.setLaceShuiOpen(false);
      st.setBotanicalOpen(false);
      if (st.viewport.workspaceMode === '3d-lookdev') {
        st.setWorkspaceMode('2d-design');
      }
    }
  }, []);

  // Keep FocusScope aligned with active Hero Mode and clear dangling transient scopes
  useEffect(() => {
    if (useAppStore.getState().contextMenu) {
      useAppStore.getState().closeContextMenu();
    }
    focusScopeManager.setContextMenuOpen(false);
    if (!(document.activeElement && isTextInputElement(document.activeElement))) {
      focusScopeManager.setTextInputFocused(false);
    }
    if (heroMode === '3d') {
      focusScopeManager.setBaseScope('viewport-3d');
    } else if (heroMode === 'lace' || heroMode === 'botanical') {
      focusScopeManager.setBaseScope('studio-preview');
    } else {
      focusScopeManager.setBaseScope('canvas-2d');
    }
  }, [heroMode]);

  useEffect(() => {
    persistenceManager.start();
    void hydrateRecoveredDocument();
    const detachVibrancy = vibrancyController.attachToDocument();
    return () => {
      detachVibrancy();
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

  const handleFpsUpdate = useCallback((nextFps: number) => {
    setFps(nextFps);
  }, []);

  const handleUndo = useCallback(() => {
    if (viewportHostRef.current?.handleToolUndo()) return;
    useAppStore.getState().undo();
  }, []);

  const handleRedo = useCallback(() => {
    if (viewportHostRef.current?.handleToolRedo()) return;
    useAppStore.getState().redo();
  }, []);

  const handleFitTile = useCallback(() => {
    viewportHostRef.current?.fitMasterTile();
  }, []);

  const handleZoom100 = useCallback(() => {
    viewportHostRef.current?.setZoom100();
  }, []);

  // Sync modal focus scope whenever Export / Palette / Shortcut Sheet opens
  useEffect(() => {
    focusScopeManager.setModalOpen(exportOpen || paletteOpen || shortcutSheetOpen);
  }, [exportOpen, paletteOpen, shortcutSheetOpen]);

  // Prevent browser ctrl+wheel page zoom globally inside app shell & sync focus scope
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const onWheelPreventZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    const onPointerDownScope = (e: PointerEvent) => {
      focusScopeManager.syncFromEventTarget(e.target);
    };
    const onFocusInScope = (e: FocusEvent) => {
      focusScopeManager.syncFromEventTarget(e.target);
    };
    const onFocusOutScope = () => {
      requestAnimationFrame(() => {
        focusScopeManager.syncFromEventTarget(document.activeElement);
      });
    };

    shell.addEventListener('wheel', onWheelPreventZoom, { passive: false });
    shell.addEventListener('pointerdown', onPointerDownScope, true);
    shell.addEventListener('focusin', onFocusInScope, true);
    shell.addEventListener('focusout', onFocusOutScope, true);
    return () => {
      shell.removeEventListener('wheel', onWheelPreventZoom);
      shell.removeEventListener('pointerdown', onPointerDownScope, true);
      shell.removeEventListener('focusin', onFocusInScope, true);
      shell.removeEventListener('focusout', onFocusOutScope, true);
    };
  }, []);

  // Centralized capture-phase shortcut router with focus scope isolation
  useEffect(() => {
    const manager = new ShortcutManager({
      toggleCommandPalette: () => setPaletteOpen((open) => !open),
      undo: () => {
        const label = documentStore.getHistoryManager().getUndoLabel();
        handleUndo();
        if (label) useAppStore.getState().showToast(`Undo: ${label}`, 'info');
      },
      redo: () => {
        const label = documentStore.getHistoryManager().getRedoLabel();
        handleRedo();
        if (label) useAppStore.getState().showToast(`Redo: ${label}`, 'info');
      },
      saveProject: () => {
        void downloadProjectFile(documentStore.getDocument());
        useAppStore.getState().showToast('Saved .laceproj', 'success');
      },
      toggleShortcutSheet: () => {
        const cur = useAppStore.getState().shortcutSheetOpen;
        useAppStore.getState().setShortcutSheetOpen(!cur);
      },
      togglePanelsTab: () => {
        const st = useAppStore.getState();
        const next = !st.viewport.inspectorOpen;
        st.setInspectorOpen(next);
        if (!next) st.setLayerDrawerOpen(false);
      },
      isContextMenuOpen: () => useAppStore.getState().contextMenu !== null,
      closeContextMenu: () => useAppStore.getState().closeContextMenu(),
      isModalOrPopoverOpen: () =>
        exportOpen || paletteOpen || useAppStore.getState().shortcutSheetOpen,
      closeModalOrPopover: () => {
        if (useAppStore.getState().shortcutSheetOpen) {
          useAppStore.getState().setShortcutSheetOpen(false);
        } else if (paletteOpen) {
          setPaletteOpen(false);
        } else if (exportOpen) {
          setExportOpen(false);
        }
      },
      isToolDrafting: () => viewportHostRef.current?.isToolDrafting() ?? false,
      cancelToolDraft: () => {
        const fakeEsc = new KeyboardEvent('keydown', { key: 'Escape' });
        viewportHostRef.current?.handleToolKeyDown(fakeEsc);
      },
      hasActiveGroupEdit: () => useAppStore.getState().activeGroupEditId !== null,
      exitGroupEdit: () => useAppStore.getState().setActiveGroupEditId(null),
      getSelectedCount: () => useAppStore.getState().ephemeral.selectedIds.length,
      deselectAll: () => useAppStore.getState().deselectAll(),
      getActiveTool: () => useAppStore.getState().viewport.activeTool,
      setActiveTool: (tool) => useAppStore.getState().setActiveTool(tool),

      selectAll: () => {
        const ids = useAppStore.getState().selectAllVisibleUnlocked();
        useAppStore
          .getState()
          .showToast(`Selected ${ids.length} item${ids.length === 1 ? '' : 's'}`, 'info');
      },
      copySelection: () => {
        if (useAppStore.getState().copySelectionToInternalClipboard()) {
          useAppStore.getState().showToast('Copied', 'info');
        }
      },
      cutSelection: () => {
        if (useAppStore.getState().cutSelection()) {
          useAppStore.getState().showToast('Cut selection', 'info');
        }
      },
      pasteSelection: () => {
        if (useAppStore.getState().pasteFromInternalClipboard()) {
          useAppStore.getState().showToast('Pasted', 'success');
        }
      },
      duplicateSelection: () => {
        useAppStore.getState().duplicateSelectedNodes();
        useAppStore.getState().showToast('Duplicated', 'success');
      },
      groupSelection: () => {
        useAppStore.getState().groupSelectedNodes();
        useAppStore.getState().showToast('Grouped', 'success');
      },
      ungroupSelection: () => {
        if (useAppStore.getState().ungroupSelectedNodes()) {
          useAppStore.getState().showToast('Ungrouped', 'success');
        }
      },
      deleteSelection: () => {
        if (useAppStore.getState().ephemeral.selectedIds.length > 0) {
          useAppStore.getState().deleteSelectedNodes();
          useAppStore.getState().showToast('Deleted', 'info');
        }
      },
      nudgeSelection: (dx, dy) => {
        useAppStore.getState().nudgeSelectedNodes(dx, dy);
      },
      arrangeSelection: (dir) => {
        useAppStore.getState().arrangeSelectedNodes(dir);
      },
      fitMasterTile: () => viewportHostRef.current?.fitMasterTile(),
      setZoom100: () => viewportHostRef.current?.setZoom100(),
      toggleOffset50: () => {
        const st = useAppStore.getState();
        st.setSeamOffset50(!st.viewport.seamOffset50);
      },
      toggleHemGuide: () => {
        const st = useAppStore.getState();
        st.setShowHemLine(!st.viewport.showHemLine);
      },
      toggleGridAndSnap: () => {
        const st = useAppStore.getState();
        const next = !st.viewport.showGrid;
        st.setShowGrid(next);
        st.updateSnapConfig({ enabled: next });
      },
      forwardToolKeyDown: (ev) =>
        ev instanceof KeyboardEvent
          ? (viewportHostRef.current?.handleToolKeyDown(ev) ?? false)
          : false,

      rollSeed: () => {
        useAppStore.getState().rollLaceShuiSeed();
        useAppStore.getState().showToast('Rolled new seed', 'info');
      },
      duplicateStudioSnapshot: () => {
        useAppStore.getState().showToast('DNA snapshot noted', 'info');
      },
      toggleStudioOverlay: () => {
        const st = useAppStore.getState();
        if (st.botanicalOpen) {
          getBotanicalBridge()?.toggleCompare();
        } else {
          st.setSeamOffset50(!st.viewport.seamOffset50);
        }
      },

      orbit3DNudge: (dx, dy) => getViewport3DBridge()?.orbitNudge(dx, dy),
      reset3DCamera: () => setReset3DSignal((n) => n + 1),
      toggle3DLining: () => {
        const st = useAppStore.getState();
        st.updateSkirtParams({
          showFabricLining: !(st.viewport.skirtParams.showFabricLining ?? true),
        });
      },
    });

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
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
      useAppStore.getState().showToast('Pasted', 'success');
    };

    window.addEventListener('paste', onPaste);
    return () => {
      manager.dispose();
      window.removeEventListener('paste', onPaste);
    };
  }, [exportOpen, paletteOpen, handleUndo, handleRedo]);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: 'mode-2d',
        category: 'Workspace',
        label: 'Switch to Canvas Mode',
        run: () => handleSelectHeroMode('canvas'),
      },
      {
        id: 'mode-lace',
        category: 'Workspace',
        label: 'Switch to Lace Studio',
        run: () => handleSelectHeroMode('lace'),
      },
      {
        id: 'mode-botanical',
        category: 'Workspace',
        label: 'Switch to Botanical Studio',
        run: () => handleSelectHeroMode('botanical'),
      },
      {
        id: 'mode-split',
        category: 'Workspace',
        label: 'Switch to Split Mode (60% / 40%)',
        run: () => {
          useAppStore.getState().setLaceShuiOpen(false);
          useAppStore.getState().setBotanicalOpen(false);
          useAppStore.getState().setWorkspaceMode('split');
        },
      },
      {
        id: 'mode-3d',
        category: 'Workspace',
        label: 'Switch to 3D LookDev Mode',
        run: () => handleSelectHeroMode('3d'),
      },
      {
        id: 'domain-1d',
        category: 'Domain',
        label: 'Switch to 1D Edge Trim (2:1)',
        run: () => useAppStore.getState().setPatternDomain('trim-1d'),
      },
      {
        id: 'domain-2d',
        category: 'Domain',
        label: 'Switch to 2D All-Over Pattern (1:1)',
        run: () => useAppStore.getState().setPatternDomain('pattern-2d'),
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
        run: () => viewportHostRef.current?.fitMasterTile(),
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
        run: handleUndo,
      },
      {
        id: 'redo',
        category: 'History',
        label: 'Redo',
        shortcut: 'Ctrl+Y',
        run: handleRedo,
      },
    ],
    [handleSelectHeroMode, handleUndo, handleRedo],
  );

  const startSplitResize = () => {
    const el = workspaceRef.current;
    if (!el) return;
    const cachedRect = el.getBoundingClientRect();
    const onMove = (e: PointerEvent) => {
      const pct = ((e.clientX - cachedRect.left) / Math.max(1, cachedRect.width)) * 100;
      setSplitPct(Math.max(32, Math.min(70, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      viewportHostRef.current?.refreshBounds();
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

  const isSplit = heroMode === 'canvas' && workspaceMode === 'split';
  const isPiP = (heroMode === 'canvas' && workspaceMode === '2d-design') || heroMode === 'lace';
  const showLayersSheet = heroMode === 'canvas' && layerDrawerOpen;
  const showInspectorSheet = inspectorOpen;

  // Strictly max 4 concurrent glass surfaces:
  // 1) 'top-mode-capsule'  2) 'floating-dock'  3) 'floating-inspector'  4) 'floating-layers' (or 'context-menu')
  const useLayerGlass = useGlassSurface('floating-layers', showLayersSheet);
  const useInspectorGlass = useGlassSurface('floating-inspector', showInspectorSheet);

  const pipBaseRight = showInspectorSheet ? 296 : 12;
  const pipRightPx = pipBaseRight - pipOffset.x;
  const pipBottomPx = 12 - pipOffset.y;
  const pipRect = useMemo(
    () => ({
      left: viewportSize.width - pipRightPx - 206,
      top: viewportSize.height - pipBottomPx - 224,
      width: 206,
      height: 224,
    }),
    [viewportSize.width, viewportSize.height, pipRightPx, pipBottomPx],
  );
  const pipShortLabel =
    displayMode === 'ruffle-petticoat'
      ? 'Tier'
      : displayMode === 'single-strip'
        ? 'Strip'
        : displayMode === 'full-skirt'
          ? 'Full'
          : displayMode === 'draped-fabric'
            ? 'Drape'
            : 'Hem';

  return (
    <div
      ref={shellRef}
      data-app-shell="true"
      onDragStart={(e) => {
        const el = e.target;
        if (
          el instanceof HTMLElement &&
          (el.closest('[data-dropzone="true"]') || el.getAttribute('draggable') === 'true')
        ) {
          return;
        }
        e.preventDefault();
      }}
      style={{ backgroundColor: 'var(--surface-canvas-void)', color: 'var(--text-primary)' }}
      className="relative h-screen w-screen overflow-hidden"
    >
      {/* FULL-BLEED UNIFIED HERO VIEWPORT WITH FLUID MODE MORPHING */}
      <main
        ref={workspaceRef}
        style={{ backgroundColor: 'var(--surface-canvas-void)' }}
        className="relative flex h-full w-full overflow-hidden"
      >
        <ModeMorphStage
          heroMode={heroMode}
          isSplit={isSplit}
          isPiP={isPiP}
          pipMinimized={pipMinimized}
          splitPct={splitPct}
          pipRect={pipRect}
          pipStyle={{
            right: `${pipRightPx}px`,
            bottom: `${pipBottomPx}px`,
            width: '206px',
            height: '224px',
            zIndex: 'var(--z-floating)',
            backgroundColor: 'var(--surface-solid-1)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            borderRadius: '18px',
          }}
          render2D={() => (
            <ViewportErrorBoundary
              title={heroMode === 'lace' ? 'Lace Studio Viewport' : '2D Canvas Viewport'}
              resetKey={heroMode}
              onSwitchToCanvas={() => handleSelectHeroMode('canvas')}
            >
              {showRulers && heroMode === 'canvas' ? (
                <CanvasRulers>
                  <Viewport2DHost ref={viewportHostRef} focusScope="canvas-2d" />
                </CanvasRulers>
              ) : (
                <Viewport2DHost
                  ref={viewportHostRef}
                  focusScope={heroMode === 'lace' ? 'studio-preview' : 'canvas-2d'}
                />
              )}
            </ViewportErrorBoundary>
          )}
          renderBotanical={() => (
            <ViewportErrorBoundary
              title="Botanical Studio Viewport"
              resetKey={heroMode}
              onSwitchToCanvas={() => handleSelectHeroMode('canvas')}
            >
              <BotanicalHeroViewport />
            </ViewportErrorBoundary>
          )}
          renderSplitDivider={() => (
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={startSplitResize}
              title="Drag to resize 2D / 3D split"
              style={{ backgroundColor: 'var(--border-default)' }}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[var(--accent)]"
            />
          )}
          render3D={() => (
            <>
              {isPiP && !pipMinimized && (
                <div
                  onPointerDown={startPipDrag}
                  style={{
                    height: '28px',
                    backgroundColor: 'var(--surface-solid-1)',
                    boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
                    color: 'var(--text-secondary)',
                  }}
                  className="flex shrink-0 cursor-grab items-center justify-between px-2.5 text-[10.5px] select-none active:cursor-grabbing"
                >
                  <span style={{ color: 'var(--text-primary)' }} className="flex items-center gap-1 font-medium">
                    <Move size={11} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                    <span>3D PiP</span>
                  </span>
                  <div
                    className="flex items-center gap-1"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSkirtDisplayMode(
                          displayMode === 'ruffle-petticoat'
                            ? 'single-strip'
                            : displayMode === 'single-strip'
                              ? 'hem-trim'
                              : displayMode === 'hem-trim'
                                ? 'full-skirt'
                                : displayMode === 'full-skirt'
                                  ? 'draped-fabric'
                                  : 'ruffle-petticoat',
                        )
                      }
                      title="Cycle 3D Model Preset"
                      style={{
                        backgroundColor:
                          displayMode !== 'hem-trim' ? 'var(--accent-subtle)' : 'var(--bg-control)',
                        color: displayMode !== 'hem-trim' ? 'var(--accent)' : 'var(--text-secondary)',
                        borderRadius: '6px',
                      }}
                      className="ui-control px-1.5 py-0.5 text-[9.5px] font-medium hover:text-[var(--text-primary)]"
                    >
                      {pipShortLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectHeroMode('3d')}
                      title="Expand to Full 3D Viewport"
                      style={{ borderRadius: '6px', color: 'var(--text-secondary)' }}
                      className="ui-control p-0.5 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
                    >
                      <Columns2 size={11} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPipMinimized(true)}
                      title="Minimize 3D PiP"
                      style={{ borderRadius: '6px', color: 'var(--text-secondary)' }}
                      className="ui-control p-0.5 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
                    >
                      <Minimize2 size={11} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              )}

              <div className="relative min-h-0 flex-1">
                <ViewportErrorBoundary
                  title="3D LookDev Viewport"
                  resetKey={heroMode}
                  onSwitchToCanvas={() => handleSelectHeroMode('canvas')}
                >
                  <SkirtViewport
                    pipeline={pbrPipeline}
                    canvases={pbrCanvases}
                    pbrVersion={pbrVersion}
                    resetSignal={reset3DSignal}
                    compact={isPiP}
                    onFpsUpdate={handleFpsUpdate}
                  />
                </ViewportErrorBoundary>
              </div>
            </>
          )}
          renderPipMinimizedButton={() => (
            <button
              type="button"
              onClick={() => setPipMinimized(false)}
              style={{
                right: `${pipBaseRight}px`,
                bottom: '12px',
                zIndex: 'var(--z-floating)',
                backgroundColor: 'var(--surface-solid-2)',
                boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
                borderRadius: '999px',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press fixed flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Maximize2 size={12} strokeWidth={1.6} />
              <span>3D Preview</span>
            </button>
          )}
        />
      </main>

      {/* DETACHED FLOATING CHROME LAYER (12px breathing margins, rounded 18–22px, zero hard borders) */}
      <TopCapsuleBar
        heroMode={heroMode}
        fps={fps}
        floatFboActive={floatFboActive}
        onSelectMode={handleSelectHeroMode}
        onOpenExport={() => setExportOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* Left Detached Floating Layer Sheet */}
      <SpringPresence
        present={showLayersSheet}
        spring={SPRING_SHEET}
        from={{ x: -16, y: 0, scale: 0.985, opacity: 0 }}
        style={{
          position: 'fixed',
          top: '64px',
          left: '12px',
          bottom: '56px',
          width: '240px',
          borderRadius: '18px',
          zIndex: 'var(--z-panels)',
          backgroundColor: useLayerGlass ? undefined : 'var(--surface-solid-1)',
          boxShadow: useLayerGlass
            ? undefined
            : 'var(--shadow-float-lg), var(--specular-hairline)',
        }}
        className={`${useLayerGlass ? 'glass-surface ' : ''}overflow-hidden`}
      >
        <LayerPanel />
      </SpringPresence>

      {/* Right Detached Floating Context / Studio Inspector Sheet (~272px) */}
      <SpringPresence
        present={showInspectorSheet}
        spring={SPRING_SHEET}
        from={{ x: 16, y: 0, scale: 0.985, opacity: 0 }}
        style={{
          position: 'fixed',
          top: '64px',
          right: '12px',
          bottom: '12px',
          width: '272px',
          borderRadius: '18px',
          zIndex: 'var(--z-panels)',
          backgroundColor: useInspectorGlass ? undefined : 'var(--surface-solid-1)',
          boxShadow: useInspectorGlass
            ? undefined
            : 'var(--shadow-float-lg), var(--specular-hairline)',
        }}
        className={`${useInspectorGlass ? 'glass-surface ' : ''}overflow-hidden`}
      >
        <SpringContentSlide contentKey={heroMode} offsetY={6} className="h-full">
          {heroMode === 'lace' ? (
            <LaceShuiDrawer />
          ) : heroMode === 'botanical' ? (
            <BotanicalStudioDrawer />
          ) : (
            <ContextInspector />
          )}
        </SpringContentSlide>
      </SpringPresence>

      {/* Bottom-Center Morphing Floating Tool Dock (6 Slots) */}
      <FloatingDock
        heroMode={heroMode}
        onFitTile={handleFitTile}
        onZoom100={handleZoom100}
      />

      {/* Quiet Bottom-Left Telemetry Pill */}
      <BottomLeftTelemetryPill heroMode={heroMode} onFitTile={handleFitTile} />

      {/* Overlays & Modals */}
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
      <ContextMenuHost
        onFitTile={handleFitTile}
        onZoom100={handleZoom100}
        onOpenExport={() => setExportOpen(true)}
        onReset3DCamera={() => setReset3DSignal((n) => n + 1)}
      />
      <FloatingToast />
      <ShortcutCheatSheet />
    </div>
  );
}
