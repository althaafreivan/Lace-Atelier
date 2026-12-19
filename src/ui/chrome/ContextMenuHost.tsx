import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  ArrowUpDown,
  Box,
  Camera,
  Check,
  ChevronRight,
  ClipboardPaste,
  Combine,
  Copy,
  Dices,
  Download,
  Eye,
  EyeOff,
  Flower2,
  FolderPlus,
  Grid3x3,
  Layers,
  Leaf,
  Lock,
  Maximize2,
  MinusCircle,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  SquareDashedMousePointer,
  Trash2,
  Ungroup,
  Unlock,
  ZoomIn,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { focusScopeManager } from '../../engine/input/focusScope';
import {
  resolveNodeSemantics,
  resolvePatternDomain,
  type LayerRole,
} from '../../engine/document/schema';
import { sanitizeProjectFilename, triggerBrowserDownload } from '../../export/exportManager';
import { exportCleanClippedSvg } from '../../export/svgExporter';
import { encodeFreeformDNA } from '../../engine/procedural/freeform/genome';
import { documentStore, useAppStore } from '../../store/useAppStore';
import {
  buildContextMenuItems,
  clampMenuPosition,
  computeSubmenuPosition,
  type ContextMenuActionContext,
  type ContextMenuIconKey,
  type ContextMenuItem,
} from './contextMenuBuilder';
import { getBotanicalBridge, getViewport3DBridge } from './studioActionBridge';
import {
  SPRING_SNAPPY,
  SlidingRowHighlight,
  SpringPresence,
  useGlassSurface,
} from '../motion';

const SUBMENU_HOVER_INTENT_MS = 160;
const MENU_WIDTH = 228;
const SUBMENU_WIDTH = 204;

function MenuIcon({ name }: { name?: ContextMenuIconKey }) {
  if (!name) return <span className="inline-block h-3.5 w-3.5 shrink-0" />;
  const props = { size: 14, strokeWidth: 1.6, className: 'shrink-0 opacity-85' };
  switch (name) {
    case 'paste':
      return <ClipboardPaste {...props} />;
    case 'select-all':
      return <SquareDashedMousePointer {...props} />;
    case 'fit':
      return <Maximize2 {...props} />;
    case 'zoom-100':
      return <ZoomIn {...props} />;
    case 'eye':
      return <Eye {...props} />;
    case 'eye-off':
      return <EyeOff {...props} />;
    case 'lock':
      return <Lock {...props} />;
    case 'unlock':
      return <Unlock {...props} />;
    case 'plus':
      return <Plus {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'leaf':
      return <Leaf {...props} />;
    case 'download':
      return <Download {...props} />;
    case 'cut':
      return <Scissors {...props} />;
    case 'copy':
      return <Copy {...props} />;
    case 'duplicate':
      return <Copy {...props} />;
    case 'layers':
      return <Layers {...props} />;
    case 'group':
      return <FolderPlus {...props} />;
    case 'ungroup':
      return <Ungroup {...props} />;
    case 'arrange':
      return <ArrowUpDown {...props} />;
    case 'align':
      return <AlignCenterHorizontal {...props} />;
    case 'combine':
      return <Combine {...props} />;
    case 'trash':
      return <Trash2 {...props} />;
    case 'rename':
      return <Pencil {...props} />;
    case 'dice':
      return <Dices {...props} />;
    case 'split':
      return <SplitSquareHorizontal {...props} />;
    case 'rotate':
      return <RotateCcw {...props} />;
    case 'grid':
      return <Grid3x3 {...props} />;
    case 'hole':
      return <MinusCircle {...props} />;
    case 'motif':
      return <Flower2 {...props} />;
    case 'box':
      return <Box {...props} />;
    case 'camera':
      return <Camera {...props} />;
    case 'check':
      return <Check {...props} />;
    case 'chevron':
      return <ChevronRight {...props} />;
  }
}

function estimateMenuHeight(items: ContextMenuItem[]): number {
  let h = 10;
  for (const item of items) {
    h += item.kind === 'separator' ? 9 : 28;
  }
  return h;
}

function nextActionableIndex(
  items: ContextMenuItem[],
  startIdx: number,
  delta: 1 | -1,
): number {
  if (items.length === 0) return -1;
  let idx = startIdx;
  for (let i = 0; i < items.length; i++) {
    idx = (idx + delta + items.length) % items.length;
    const item = items[idx];
    if (item.kind !== 'separator' && !item.disabled) {
      return idx;
    }
  }
  return -1;
}

interface ContextMenuHostProps {
  onFitTile: () => void;
  onZoom100: () => void;
  onOpenExport: () => void;
  onReset3DCamera: () => void;
}

export const ContextMenuHost = memo(function ContextMenuHost({
  onFitTile,
  onZoom100,
  onOpenExport,
  onReset3DCamera,
}: ContextMenuHostProps) {
  const { contextMenu, closeContextMenu } = useAppStore(
    useShallow((s) => ({
      contextMenu: s.contextMenu,
      closeContextMenu: s.closeContextMenu,
    })),
  );

  const rootMenuRef = useRef<HTMLDivElement | null>(null);
  const mainListRef = useRef<HTMLDivElement | null>(null);
  const subListRef = useRef<HTMLDivElement | null>(null);
  const mainRowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const subRowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [submenuAnchor, setSubmenuAnchor] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const [subActiveIndex, setSubActiveIndex] = useState<number>(-1);
  const useContextGlass = useGlassSurface('context-menu', Boolean(contextMenu));
  const lastSnapshotRef = useRef<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    focusScopeManager.setContextMenuOpen(contextMenu !== null);
    setActiveIndex(-1);
    setOpenSubmenuId(null);
    setSubmenuAnchor(null);
    setSubActiveIndex(-1);
    clearHoverTimer();
    return () => {
      clearHoverTimer();
    };
  }, [contextMenu, clearHoverTimer]);

  const items = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const st = useAppStore.getState();
    const doc = documentStore.getDocument();
    const selectedIds = st.ephemeral.selectedIds;
    const primaryId =
      contextMenu.target.kind === 'layer'
        ? contextMenu.target.nodeId
        : selectedIds[0];
    const primaryNode = primaryId ? doc.nodes[primaryId] : undefined;
    const sem = primaryNode ? resolveNodeSemantics(primaryNode) : null;
    const domain = resolvePatternDomain(doc);

    const ctx: ContextMenuActionContext = {
      hasClipboard: Boolean(st.internalClipboardJson),
      seamOffset50: st.viewport.seamOffset50,
      showAxes: doc.symmetry.showAxes,
      showGrid: st.viewport.showGrid,
      showHemLine: st.viewport.showHemLine,
      patternDomain: domain,
      selectedIds,
      canUngroup: selectedIds.some((id) => doc.nodes[id]?.type === 'group'),
      isSelectedHole: sem?.layerRole === 'hole',
      isSelectedKnockout: sem?.knockoutBelow ?? false,
      isSelectedPunchFond: sem?.punchThroughFond ?? false,
      isSelectedHidden: primaryNode ? !primaryNode.visible : false,
      isSelectedLocked: primaryNode ? primaryNode.locked : false,
      isLayerExpanded: primaryNode?.type === 'group' ? primaryNode.expanded : false,
      isLayerGroup: primaryNode?.type === 'group',
      skirtDisplayMode: st.viewport.skirtParams.displayMode ?? 'ruffle-petticoat',
      materialMode: doc.pbr.materialMode ?? 'sheer-lace',
      viewport3DChannel: st.viewport.viewport3DChannel,
      showFabricLining: st.viewport.skirtParams.showFabricLining ?? true,

      paste: () => {
        if (st.pasteFromInternalClipboard()) st.showToast('Pasted', 'success');
      },
      selectAll: () => {
        const ids = st.selectAllVisibleUnlocked();
        st.showToast(`Selected ${ids.length} item${ids.length === 1 ? '' : 's'}`, 'info');
      },
      fitTile: onFitTile,
      setZoom100: onZoom100,
      toggleOffset50: () => st.setSeamOffset50(!st.viewport.seamOffset50),
      toggleAxes: () => st.updateSymmetry({ showAxes: !doc.symmetry.showAxes }),
      toggleGrid: () => {
        const next = !st.viewport.showGrid;
        st.setShowGrid(next);
        st.updateSnapConfig({ enabled: next });
      },
      toggleHemGuide: () => st.setShowHemLine(!st.viewport.showHemLine),
      addQuick: (kind, atPos) => {
        st.addQuickPrimitive(kind, atPos);
        st.showToast('Added element', 'success');
      },
      openLaceStudio: () => st.setLaceShuiOpen(true),
      openBotanicalStudio: () => st.setBotanicalOpen(true),
      openExport: onOpenExport,

      cut: () => {
        if (st.cutSelection()) st.showToast('Cut selection', 'info');
      },
      copy: () => {
        if (st.copySelectionToInternalClipboard()) st.showToast('Copied', 'info');
      },
      duplicate: () => {
        st.duplicateSelectedNodes();
        st.showToast('Duplicated', 'success');
      },
      setSemanticRole: (role: LayerRole) => st.updateSelectedSemantics({ layerRole: role }),
      toggleKnockout: () => st.updateSelectedSemantics({ knockoutBelow: !(sem?.knockoutBelow ?? false) }),
      togglePunchFond: () => st.updateSelectedSemantics({ punchThroughFond: !(sem?.punchThroughFond ?? false) }),
      group: () => {
        st.groupSelectedNodes();
        st.showToast('Grouped', 'success');
      },
      ungroup: () => {
        if (st.ungroupSelectedNodes()) st.showToast('Ungrouped', 'success');
      },
      arrange: (dir) => st.arrangeSelectedNodes(dir),
      align: (mode) => st.alignSelectedNodes(mode),
      distribute: (axis) => st.distributeSelectedNodes(axis),
      makeSymbolInstance: () => {
        if (st.makeSymbolInstanceFromSelection()) {
          st.showToast('Converted to Symbol Instance', 'success');
        }
      },
      bakeKnockout: () => {
        st.flattenSelectedBoolean();
        st.showToast('Baked Knockout', 'success');
      },
      toggleVisibility: (id) => {
        const targetId = id ?? selectedIds[0];
        if (targetId) st.toggleNodeVisibility(targetId);
      },
      toggleLock: (id) => {
        const targetId = id ?? selectedIds[0];
        if (targetId) st.toggleNodeLock(targetId);
      },
      deleteSelected: () => {
        st.deleteSelectedNodes();
        st.showToast('Deleted', 'info');
      },

      startInlineRename: (id) => st.setInlineRenameNodeId(id),
      cycleLayerRole: (id) => {
        const target = doc.nodes[id];
        if (!target) return;
        const cur = resolveNodeSemantics(target).layerRole;
        const next: LayerRole =
          cur === 'fond' ? 'motif' : cur === 'motif' ? 'hole' : 'fond';
        st.setNodeLayerRole(id, next);
      },
      moveToSemanticGroup: (id, role) => {
        st.moveNodeToSemanticGroup(id, role);
        st.showToast(`Moved to ${role.toUpperCase()} group`, 'success');
      },
      soloLayer: (id) => {
        st.soloNodeVisibility(id);
      },
      setAllGroupsExpanded: (expanded) => st.setAllGroupsExpanded(expanded),

      rollSeed: () => {
        st.rollLaceShuiSeed();
        st.showToast('Rolled new seed', 'info');
      },
      setPatternDomain: (nextDomain) => st.setPatternDomain(nextDomain),
      bakeLaceStudio: () => {
        st.bakeLaceShuiToLayers();
        st.showToast('Baked to editable layers', 'success');
      },
      dnaLocks: st.laceDnaLocks,
      toggleDnaLock: (gene) => st.toggleLaceDnaLock(gene),
      copySeedDna: () => {
        const p = st.laceShuiParams;
        const code =
          st.laceStudioMode === 'freeform'
            ? encodeFreeformDNA(st.freeformRecipe)
            : p.freeformRecipe
              ? encodeFreeformDNA(p.freeformRecipe)
              : `${p.archetype}:${p.seed}`;
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(code).catch((err) => {
            console.warn('Clipboard copy failed:', err);
          });
        }
        st.showToast(`Copied DNA: ${code}`, 'success');
      },
      exportCleanSvg: () => {
        const svg = exportCleanClippedSvg(documentStore.getDocument());
        triggerBrowserDownload(
          svg,
          `${sanitizeProjectFilename(documentStore.getDocument().name)}_Seamless.svg`,
          'image/svg+xml',
        );
        st.showToast('Exported Clean SVG', 'success');
      },

      botanicalToggleCompare: () => getBotanicalBridge()?.toggleCompare(),
      botanicalRerunFull: () => getBotanicalBridge()?.rerunFull(),
      botanicalResetMask: () => getBotanicalBridge()?.resetMask(),
      botanicalExportPng: () => getBotanicalBridge()?.exportPng(),
      botanicalExportSvg: () => getBotanicalBridge()?.exportSvg(),
      botanicalInsertCanvas: () => getBotanicalBridge()?.insertCanvas(),
      botanicalBakeLayers: () => getBotanicalBridge()?.bakeLayers(),

      setSkirtDisplayMode: (mode) => st.setSkirtDisplayMode(mode),
      setMaterialMode: (mode) => st.updatePBR({ materialMode: mode }),
      set3DChannel: (ch) => st.setViewport3DChannel(ch),
      toggle3DLining: () =>
        st.updateSkirtParams({
          showFabricLining: !(st.viewport.skirtParams.showFabricLining ?? true),
        }),
      reset3DCamera: onReset3DCamera,
      capture3DSnapshot: () => {
        getViewport3DBridge()?.captureSnapshot();
        st.showToast('Captured 3D snapshot', 'success');
      },
    };

    return buildContextMenuItems(contextMenu.target, ctx);
  }, [contextMenu, onFitTile, onZoom100, onOpenExport, onReset3DCamera]);

  const activeSubmenuItem = useMemo(() => {
    if (!openSubmenuId) return null;
    const found = items.find(
      (it): it is Extract<ContextMenuItem, { kind: 'submenu' }> =>
        it.kind === 'submenu' && it.id === openSubmenuId,
    );
    return found ?? null;
  }, [items, openSubmenuId]);

  useEffect(() => {
    if (!contextMenu) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && rootMenuRef.current?.contains(target)) return;
      closeContextMenu();
    };
    const onBlur = () => closeContextMenu();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (openSubmenuId) {
          setOpenSubmenuId(null);
          setSubActiveIndex(-1);
        } else {
          closeContextMenu();
        }
        return;
      }

      if (activeSubmenuItem && openSubmenuId) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setOpenSubmenuId(null);
          setSubActiveIndex(-1);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          setSubActiveIndex((cur) =>
            nextActionableIndex(activeSubmenuItem.items, cur, delta),
          );
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = activeSubmenuItem.items[subActiveIndex];
          if (chosen && chosen.kind === 'action' && !chosen.disabled) {
            closeContextMenu();
            chosen.action();
          }
          return;
        }
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((cur) => nextActionableIndex(items, cur, delta));
      } else if (e.key === 'ArrowRight') {
        const cur = items[activeIndex];
        if (cur && cur.kind === 'submenu' && !cur.disabled) {
          e.preventDefault();
          setOpenSubmenuId(cur.id);
          setSubActiveIndex(nextActionableIndex(cur.items, -1, 1));
        }
      } else if (e.key === 'Enter') {
        const cur = items[activeIndex];
        if (!cur || cur.kind === 'separator' || cur.disabled) return;
        e.preventDefault();
        if (cur.kind === 'submenu') {
          setOpenSubmenuId(cur.id);
          setSubActiveIndex(nextActionableIndex(cur.items, -1, 1));
        } else {
          closeContextMenu();
          cur.action();
        }
      }
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [contextMenu, items, activeIndex, openSubmenuId, activeSubmenuItem, subActiveIndex, closeContextMenu]);

  if (contextMenu && items.length > 0) {
    lastSnapshotRef.current = { x: contextMenu.x, y: contextMenu.y, items };
  }

  const isMenuOpen = Boolean(contextMenu && items.length > 0);
  const displaySnapshot = isMenuOpen ? { x: contextMenu!.x, y: contextMenu!.y, items } : lastSnapshotRef.current;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const mainPos = displaySnapshot
    ? clampMenuPosition(
        displaySnapshot.x,
        displaySnapshot.y,
        MENU_WIDTH,
        estimateMenuHeight(displaySnapshot.items),
        vw,
        vh,
      )
    : { left: 0, top: 0 };
  const subPos =
    activeSubmenuItem && submenuAnchor
      ? computeSubmenuPosition(
          submenuAnchor,
          SUBMENU_WIDTH,
          estimateMenuHeight(activeSubmenuItem.items),
          vw,
          vh,
        )
      : null;

  const renderMenuList = (
    list: ContextMenuItem[],
    highlightedIdx: number,
    isSubmenu: boolean,
  ) => {
    const listRef = isSubmenu ? subListRef : mainListRef;
    const rowRefs = isSubmenu ? subRowRefs : mainRowRefs;
    const activeRowKey =
      highlightedIdx >= 0 && list[highlightedIdx]?.kind !== 'separator'
        ? highlightedIdx
        : null;

    return (
      <div
        ref={listRef}
        onPointerLeave={() => {
          if (isSubmenu) {
            setSubActiveIndex(-1);
          } else if (!openSubmenuId) {
            setActiveIndex(-1);
          }
        }}
        className="relative flex flex-col"
      >
        {list.map((item, idx) => {
          if (item.kind === 'separator') {
            return (
              <div
                key={item.id}
                style={{ backgroundColor: 'var(--menu-divider)', height: '1px' }}
                className="relative z-10 mx-2 my-1"
              />
            );
          }

          const isOpenSub = !isSubmenu && item.kind === 'submenu' && openSubmenuId === item.id;
          const disabled = Boolean(item.disabled);
          const textColor = disabled
            ? 'var(--text-muted)'
            : item.kind === 'action' && item.danger
              ? '#F87171'
              : 'var(--text-primary)';

          return (
            <button
              key={item.id}
              ref={(el) => {
                if (el) rowRefs.current.set(idx, el);
                else rowRefs.current.delete(idx);
              }}
              type="button"
              role="menuitem"
              disabled={disabled}
              aria-haspopup={item.kind === 'submenu' ? 'menu' : undefined}
              aria-expanded={item.kind === 'submenu' ? isOpenSub : undefined}
              data-testid={`ctx-item-${item.id}`}
              onPointerEnter={(e) => {
                if (isSubmenu) {
                  setSubActiveIndex(idx);
                  return;
                }
                setActiveIndex(idx);
                clearHoverTimer();
                if (item.kind === 'submenu' && !disabled) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  hoverTimerRef.current = setTimeout(() => {
                    setSubmenuAnchor({ left: rect.left, top: rect.top, width: rect.width });
                    setOpenSubmenuId(item.id);
                    setSubActiveIndex(-1);
                  }, SUBMENU_HOVER_INTENT_MS);
                } else {
                  hoverTimerRef.current = setTimeout(() => {
                    setOpenSubmenuId(null);
                  }, SUBMENU_HOVER_INTENT_MS);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (disabled) return;
                if (item.kind === 'submenu') {
                  clearHoverTimer();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setSubmenuAnchor({ left: rect.left, top: rect.top, width: rect.width });
                  setOpenSubmenuId(item.id);
                  setSubActiveIndex(-1);
                  return;
                }
                closeContextMenu();
                item.action();
              }}
              style={{
                height: '26px',
                borderRadius: '7px',
                backgroundColor: isOpenSub ? 'rgba(255, 255, 255, 0.08)' : 'transparent',
                color: textColor,
              }}
              className="ui-control relative z-10 flex w-full items-center justify-between gap-3 px-2.5 text-left text-[12px] font-normal disabled:cursor-default"
            >
              <span className="flex min-w-0 items-center gap-2">
                {item.kind === 'action' && item.checked !== undefined ? (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {item.checked ? <Check size={13} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> : null}
                  </span>
                ) : (
                  <MenuIcon name={item.icon} />
                )}
                <span className="truncate">{item.label}</span>
              </span>
              {item.kind === 'submenu' ? (
                <ChevronRight size={13} strokeWidth={1.6} className="shrink-0 opacity-60" />
              ) : item.shortcut ? (
                <span
                  style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}
                  className="tabular-nums shrink-0 text-[10px] opacity-80"
                >
                  {item.shortcut}
                </span>
              ) : null}
            </button>
          );
        })}
        <SlidingRowHighlight
          activeKey={activeRowKey}
          containerRef={listRef}
          getActiveRow={() =>
            activeRowKey !== null ? (rowRefs.current.get(activeRowKey) ?? null) : null
          }
          borderRadius="7px"
          backgroundColor="rgba(255, 255, 255, 0.09)"
          dataTestId={isSubmenu ? 'ctx-sub-sliding-highlight' : 'ctx-sliding-highlight'}
        />
      </div>
    );
  };

  return (
    <div
      ref={rootMenuRef}
      data-focus-scope={isMenuOpen ? 'context-menu' : undefined}
      style={{ zIndex: 'var(--z-context-menu)' }}
      className="pointer-events-none fixed inset-0"
    >
      <SpringPresence
        present={isMenuOpen}
        spring={SPRING_SNAPPY}
        originPoint={displaySnapshot ? { x: displaySnapshot.x, y: displaySnapshot.y } : null}
        from={{ x: 0, y: 4, scale: 0.86, opacity: 0 }}
        dataTestId="context-menu-host"
        role="menu"
        style={{
          left: `${mainPos.left}px`,
          top: `${mainPos.top}px`,
          width: `${MENU_WIDTH}px`,
          backgroundColor: useContextGlass ? undefined : 'var(--surface-solid-3)',
          boxShadow: useContextGlass ? undefined : 'var(--shadow-float-lg), var(--specular-hairline)',
          borderRadius: '12px',
          pointerEvents: isMenuOpen ? 'auto' : 'none',
        }}
        className={`${useContextGlass ? 'glass-surface-elevated ' : ''}fixed flex flex-col p-1.5`}
      >
        {displaySnapshot ? renderMenuList(displaySnapshot.items, activeIndex, false) : null}
      </SpringPresence>

      <SpringPresence
        present={isMenuOpen && Boolean(activeSubmenuItem && subPos)}
        spring={SPRING_SNAPPY}
        originRect={
          submenuAnchor
            ? {
                left: submenuAnchor.left,
                top: submenuAnchor.top,
                width: submenuAnchor.width,
                height: 26,
              }
            : null
        }
        from={{ x: -4, y: 0, scale: 0.9, opacity: 0 }}
        dataTestId={activeSubmenuItem ? `context-submenu-${activeSubmenuItem.id}` : undefined}
        role="menu"
        style={{
          left: `${subPos?.left ?? 0}px`,
          top: `${subPos?.top ?? 0}px`,
          width: `${SUBMENU_WIDTH}px`,
          backgroundColor: 'var(--surface-solid-3)',
          boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
          borderRadius: '12px',
          pointerEvents: isMenuOpen && activeSubmenuItem ? 'auto' : 'none',
        }}
        className="fixed flex flex-col p-1.5"
      >
        {activeSubmenuItem ? renderMenuList(activeSubmenuItem.items, subActiveIndex, true) : null}
      </SpringPresence>
    </div>
  );
});
