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
import { focusScopeManager } from '../engine/input/focusScope';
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
import { SkirtViewport } from '../viewport3d/SkirtViewport';
import { BotanicalStudioDrawer } from './BotanicalStudioDrawer';
import { CanvasRulers } from './CanvasRulers';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ContextInspector } from './ContextInspector';
import { ExportModal } from './ExportModal';
import { HistoryDebugBar } from './HistoryDebugBar';
import { LaceShuiDrawer } from './LaceShuiDrawer';
import { LayerPanel } from './LayerPanel';
import { StatusBar } from './StatusBar';
import { ToolbarLeft } from './ToolbarLeft';
import { Viewport2DHost, type Viewport2DHostHandle } from './Viewport2DHost';
import { ContextMenuHost } from './chrome/ContextMenuHost';
import { FloatingToast } from './chrome/FloatingToast';
import { ShortcutCheatSheet } from './chrome/ShortcutCheatSheet';
import { getBotanicalBridge, getViewport3DBridge } from './chrome/studioActionBridge';
import { useGlassSurface, vibrancyController } from './motion';

export function AppShell() {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const viewportHostRef = useRef<Viewport2DHostHandle | null>(null);
  const pbrRef = useRef<PBRPipeline | null>(null);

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
  const workspaceRef = useRef<HTMLElement | null>(null);

  const {
    workspaceMode,
    layerDrawerOpen,
    inspectorOpen,
    laceShuiOpen,
    botanicalOpen,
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
      displayMode: s.viewport.skirtParams.displayMode ?? 'ruffle-petticoat',
      shortcutSheetOpen: s.shortcutSheetOpen,
      setSkirtDisplayMode: s.setSkirtDisplayMode,
      hydrateRecoveredDocument: s.hydrateRecoveredDocument,
    })),
  );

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
        const bothOpen = st.viewport.layerDrawerOpen && st.viewport.inspectorOpen;
        st.setLayerDrawerOpen(!bothOpen);
        st.setInspectorOpen(!bothOpen);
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
        useAppStore.getState().showToast(`Selected ${ids.length} item${ids.length === 1 ? '' : 's'}`, 'info');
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
        label: 'Switch to 2D Design Mode',
        run: () => useAppStore.getState().setWorkspaceMode('2d-design'),
      },
      {
        id: 'mode-split',
        category: 'Workspace',
        label: 'Switch to Split Mode (60% / 40%)',
        run: () => useAppStore.getState().setWorkspaceMode('split'),
      },
      {
        id: 'mode-3d',
        category: 'Workspace',
        label: 'Switch to 3D LookDev Mode',
        run: () => useAppStore.getState().setWorkspaceMode('3d-lookdev'),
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
    [handleUndo, handleRedo],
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

  const is2DVisible = workspaceMode !== '3d-lookdev';
  const isPiP = workspaceMode === '2d-design';
  const pipGlass = useGlassSurface('pip-minimized', isPiP && pipMinimized);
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
      style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-primary)' }}
      className="flex h-screen w-screen flex-col"
    >
      <HistoryDebugBar
        onOpenExport={() => setExportOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {is2DVisible && <ToolbarLeft />}
        {is2DVisible && botanicalOpen && <BotanicalStudioDrawer />}
        {is2DVisible && !botanicalOpen && laceShuiOpen && <LaceShuiDrawer />}
        {is2DVisible && !botanicalOpen && !laceShuiOpen && layerDrawerOpen && <LayerPanel />}

        {/* Main Center Workspace: keeps BOTH 2D Canvas and 3D WebGL SkirtViewport mounted! */}
        <main
          ref={workspaceRef}
          style={{ backgroundColor: 'var(--bg-well)' }}
          className="relative flex min-w-0 flex-1 overflow-hidden"
        >
          {/* 2D Canvas Pane */}
          <div
            data-testid="canvas-2d-pane"
            style={
              workspaceMode === 'split' ? { width: `${splitPct}%` } : undefined
            }
            className={
              workspaceMode === '3d-lookdev'
                ? 'hidden'
                : workspaceMode === 'split'
                  ? 'relative flex h-full min-w-[280px] flex-col overflow-hidden'
                  : 'relative flex h-full min-w-0 flex-1 flex-col overflow-hidden'
            }
          >
            <CanvasRulers>
              <Viewport2DHost ref={viewportHostRef} />
            </CanvasRulers>
          </div>

          {/* Split Resizable Divider (Strict transition: none) */}
          {workspaceMode === 'split' && (
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={startSplitResize}
              title="Drag to resize 2D / 3D split"
              style={{ backgroundColor: 'var(--border-default)' }}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[var(--accent)]"
            />
          )}

          {/* Persistent Single Three.js 3D Viewport Wrapper (PiP in 2D Design, Pane in Split/3D LookDev) */}
          <div
            style={
              isPiP
                ? pipMinimized
                  ? { width: 0, height: 0, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }
                  : {
                      right: `${12 - pipOffset.x}px`,
                      bottom: `${12 - pipOffset.y}px`,
                      width: '210px',
                      height: '240px',
                      zIndex: 'var(--z-floating)',
                      backgroundColor: 'var(--surface-solid-1)',
                      boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
                      borderRadius: 'var(--radius-lg)',
                    }
                : workspaceMode === 'split'
                  ? { width: `${100 - splitPct}%` }
                  : undefined
            }
            className={
              isPiP
                ? 'absolute flex flex-col overflow-hidden'
                : workspaceMode === 'split'
                  ? 'relative flex h-full min-w-[260px] flex-col overflow-hidden'
                  : 'relative flex h-full w-full flex-col overflow-hidden'
            }
          >
            {isPiP && !pipMinimized && (
              <div
                onPointerDown={startPipDrag}
                style={{
                  height: '24px',
                  backgroundColor: 'var(--surface-solid-1)',
                  boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
                  color: 'var(--text-secondary)',
                }}
                className="flex shrink-0 cursor-grab items-center justify-between px-2 text-[10px] select-none active:cursor-grabbing"
              >
                <span style={{ color: 'var(--text-primary)' }} className="flex items-center gap-1 font-medium">
                  <Move size={11} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
                  <span>3D Preview</span>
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
                    title="Cycle 3D Model Preset (Petticoat / Strip / Hem / Full / Drape)"
                    style={{
                      backgroundColor:
                        displayMode !== 'hem-trim' ? 'var(--accent-subtle)' : 'var(--bg-control)',
                      color: displayMode !== 'hem-trim' ? 'var(--accent)' : 'var(--text-secondary)',
                      borderRadius: '3px',
                    }}
                    className="ui-control px-1.5 py-0.2 text-[9px] font-medium hover:text-[var(--text-primary)]"
                  >
                    {pipShortLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => useAppStore.getState().setWorkspaceMode('split')}
                    title="Expand to Split View"
                    style={{ borderRadius: '3px', color: 'var(--text-secondary)' }}
                    className="ui-control p-0.5 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
                  >
                    <Columns2 size={11} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPipMinimized(true)}
                    title="Minimize 3D PiP"
                    style={{ borderRadius: '3px', color: 'var(--text-secondary)' }}
                    className="ui-control p-0.5 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
                  >
                    <Minimize2 size={11} strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            )}

            <div className="relative min-h-0 flex-1">
              <SkirtViewport
                pipeline={pbrPipeline}
                canvases={pbrCanvases}
                pbrVersion={pbrVersion}
                resetSignal={reset3DSignal}
                compact={isPiP}
                onFpsUpdate={handleFpsUpdate}
              />
            </div>
          </div>

          {isPiP && pipMinimized && (
            <button
              type="button"
              onClick={() => setPipMinimized(false)}
              style={{
                right: '12px',
                bottom: '12px',
                zIndex: 'var(--z-floating)',
                backgroundColor: pipGlass ? undefined : 'var(--surface-solid-2)',
                boxShadow: pipGlass ? undefined : 'var(--shadow-float-sm), var(--specular-hairline)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--text-primary)',
              }}
              className={`${pipGlass ? 'glass-surface ' : ''}ui-control ui-btn-press absolute flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]`}
            >
              <Maximize2 size={12} strokeWidth={1.5} />
              <span>3D Preview</span>
            </button>
          )}
        </main>

        {inspectorOpen && <ContextInspector />}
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
      <ContextMenuHost
        onFitTile={() => viewportHostRef.current?.fitMasterTile()}
        onZoom100={() => viewportHostRef.current?.setZoom100()}
        onOpenExport={() => setExportOpen(true)}
        onReset3DCamera={() => setReset3DSignal((n) => n + 1)}
      />
      <FloatingToast />
      <ShortcutCheatSheet />
    </div>
  );
}
