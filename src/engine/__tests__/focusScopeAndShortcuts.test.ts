import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FocusScopeManager,
  isTextInputElement,
  resolveScopeFromElement,
} from '../input/focusScope';
import {
  dispatchShortcutEvent,
  type ShortcutActionHandlers,
  type ShortcutEventLike,
} from '../input/shortcutManager';
import {
  buildContextMenuItems,
  clampMenuPosition,
  computeSubmenuPosition,
  type ContextMenuActionContext,
} from '../../ui/chrome/contextMenuBuilder';
import { documentStore, useAppStore } from '../../store/useAppStore';

function makeKeyEvent(
  key: string,
  opts: Partial<Omit<ShortcutEventLike, 'key' | 'preventDefault' | 'stopPropagation'>> = {},
): ShortcutEventLike & { prevented: boolean } {
  const ev = {
    key,
    code: opts.code ?? (key === ' ' ? 'Space' : key === '[' ? 'BracketLeft' : key === ']' ? 'BracketRight' : key),
    ctrlKey: opts.ctrlKey ?? false,
    metaKey: opts.metaKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    altKey: opts.altKey ?? false,
    target: opts.target ?? null,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
    stopPropagation() {},
  };
  return ev;
}

function makeMockHandlers(overrides: Partial<ShortcutActionHandlers> = {}): ShortcutActionHandlers {
  return {
    toggleCommandPalette: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    saveProject: vi.fn(),
    toggleShortcutSheet: vi.fn(),
    togglePanelsTab: vi.fn(),
    isContextMenuOpen: () => false,
    closeContextMenu: vi.fn(),
    isModalOrPopoverOpen: () => false,
    closeModalOrPopover: vi.fn(),
    isToolDrafting: () => false,
    cancelToolDraft: vi.fn(),
    hasActiveGroupEdit: () => false,
    exitGroupEdit: vi.fn(),
    getSelectedCount: () => 0,
    deselectAll: vi.fn(),
    getActiveTool: () => 'select',
    setActiveTool: vi.fn(),
    selectAll: vi.fn(),
    copySelection: vi.fn(),
    cutSelection: vi.fn(),
    pasteSelection: vi.fn(),
    duplicateSelection: vi.fn(),
    groupSelection: vi.fn(),
    ungroupSelection: vi.fn(),
    deleteSelection: vi.fn(),
    nudgeSelection: vi.fn(),
    arrangeSelection: vi.fn(),
    fitMasterTile: vi.fn(),
    setZoom100: vi.fn(),
    toggleOffset50: vi.fn(),
    toggleHemGuide: vi.fn(),
    toggleGridAndSnap: vi.fn(),
    rollSeed: vi.fn(),
    duplicateStudioSnapshot: vi.fn(),
    toggleStudioOverlay: vi.fn(),
    orbit3DNudge: vi.fn(),
    reset3DCamera: vi.fn(),
    toggle3DLining: vi.fn(),
    ...overrides,
  };
}

function makeMockCtxMenuContext(): ContextMenuActionContext {
  return {
    hasClipboard: true,
    seamOffset50: false,
    showAxes: true,
    showGrid: true,
    showHemLine: true,
    patternDomain: 'trim-1d',
    selectedIds: ['n1', 'n2'],
    canUngroup: true,
    isSelectedHole: true,
    isSelectedKnockout: true,
    isSelectedPunchFond: true,
    isSelectedHidden: false,
    isSelectedLocked: false,
    isLayerExpanded: true,
    isLayerGroup: true,
    skirtDisplayMode: 'ruffle-petticoat',
    materialMode: 'sheer-lace',
    viewport3DChannel: 'final',
    showFabricLining: true,
    paste: vi.fn(),
    selectAll: vi.fn(),
    fitTile: vi.fn(),
    setZoom100: vi.fn(),
    toggleOffset50: vi.fn(),
    toggleAxes: vi.fn(),
    toggleGrid: vi.fn(),
    toggleHemGuide: vi.fn(),
    addQuick: vi.fn(),
    openLaceStudio: vi.fn(),
    openBotanicalStudio: vi.fn(),
    openExport: vi.fn(),
    cut: vi.fn(),
    copy: vi.fn(),
    duplicate: vi.fn(),
    setSemanticRole: vi.fn(),
    toggleKnockout: vi.fn(),
    togglePunchFond: vi.fn(),
    group: vi.fn(),
    ungroup: vi.fn(),
    arrange: vi.fn(),
    align: vi.fn(),
    distribute: vi.fn(),
    makeSymbolInstance: vi.fn(),
    bakeKnockout: vi.fn(),
    toggleVisibility: vi.fn(),
    toggleLock: vi.fn(),
    deleteSelected: vi.fn(),
    startInlineRename: vi.fn(),
    cycleLayerRole: vi.fn(),
    moveToSemanticGroup: vi.fn(),
    soloLayer: vi.fn(),
    setAllGroupsExpanded: vi.fn(),
    rollSeed: vi.fn(),
    setPatternDomain: vi.fn(),
    bakeLaceStudio: vi.fn(),
    copySeedDna: vi.fn(),
    exportCleanSvg: vi.fn(),
    botanicalToggleCompare: vi.fn(),
    botanicalRerunFull: vi.fn(),
    botanicalResetMask: vi.fn(),
    botanicalExportPng: vi.fn(),
    botanicalExportSvg: vi.fn(),
    botanicalInsertCanvas: vi.fn(),
    botanicalBakeLayers: vi.fn(),
    setSkirtDisplayMode: vi.fn(),
    setMaterialMode: vi.fn(),
    set3DChannel: vi.fn(),
    toggle3DLining: vi.fn(),
    reset3DCamera: vi.fn(),
    capture3DSnapshot: vi.fn(),
  };
}

describe('V8 Phase 2: Focus Scope Manager, Scoped Shortcuts & Universal Context Menu', () => {
  beforeEach(() => {
    useAppStore.getState().clearCanvasToEmpty();
    useAppStore.getState().closeContextMenu();
    useAppStore.getState().clearToast();
    useAppStore.getState().setShortcutSheetOpen(false);
    useAppStore.getState().setActiveGroupEditId(null);
  });

  it('resolves FocusScopeManager priority (text-input > context-menu > modal > base)', () => {
    const fsm = new FocusScopeManager();
    const observed: string[] = [];
    fsm.subscribe((s) => observed.push(s));

    expect(fsm.getActiveScope()).toBe('canvas-2d');
    fsm.setBaseScope('layers');
    expect(fsm.getActiveScope()).toBe('layers');
    fsm.setModalOpen(true);
    expect(fsm.getActiveScope()).toBe('modal');
    fsm.setContextMenuOpen(true);
    expect(fsm.getActiveScope()).toBe('context-menu');
    fsm.setTextInputFocused(true);
    expect(fsm.getActiveScope()).toBe('text-input');
    fsm.setTextInputFocused(false);
    expect(fsm.getActiveScope()).toBe('context-menu');
    fsm.setContextMenuOpen(false);
    expect(fsm.getActiveScope()).toBe('modal');
    fsm.setModalOpen(false);
    expect(fsm.getActiveScope()).toBe('layers');
    expect(observed.length).toBeGreaterThanOrEqual(7);

    // Element detection
    expect(isTextInputElement({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget)).toBe(true);
    expect(isTextInputElement({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isTextInputElement({ tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget)).toBe(false);
    expect(
      resolveScopeFromElement({
        tagName: 'DIV',
        getAttribute: () => null,
        parentElement: {
          tagName: 'ASIDE',
          getAttribute: (k: string) => (k === 'data-focus-scope' ? 'viewport-3d' : null),
          parentElement: null,
        },
      } as unknown as EventTarget),
    ).toBe('viewport-3d');
  });

  it('scopes Ctrl/Cmd+A strictly away from webpage text selection and never hijacks text inputs', () => {
    const handlers = makeMockHandlers();

    // In canvas-2d: Ctrl+A selects all and prevents browser text highlight
    const evCanvas = makeKeyEvent('a', { ctrlKey: true });
    const resCanvas = dispatchShortcutEvent(evCanvas, 'canvas-2d', handlers);
    expect(resCanvas).toEqual({ handled: true, command: 'select:all' });
    expect(evCanvas.prevented).toBe(true);
    expect(handlers.selectAll).toHaveBeenCalledTimes(1);

    // In text-input: Ctrl+A is untouched (no preventDefault, no selectAll)
    const evInput = makeKeyEvent('a', {
      ctrlKey: true,
      target: { tagName: 'INPUT', type: 'text' } as unknown as EventTarget,
    });
    const resInput = dispatchShortcutEvent(evInput, 'text-input', handlers);
    expect(resInput.handled).toBe(false);
    expect(evInput.prevented).toBe(false);
    expect(handlers.selectAll).toHaveBeenCalledTimes(1);

    // In studio-preview & viewport-3d: Ctrl+A prevents default without triggering 2D selectAll
    const evStudio = makeKeyEvent('a', { ctrlKey: true });
    expect(dispatchShortcutEvent(evStudio, 'studio-preview', handlers).handled).toBe(true);
    expect(evStudio.prevented).toBe(true);

    const ev3d = makeKeyEvent('a', { metaKey: true });
    expect(dispatchShortcutEvent(ev3d, 'viewport-3d', handlers).handled).toBe(true);
    expect(ev3d.prevented).toBe(true);
    expect(handlers.selectAll).toHaveBeenCalledTimes(1);
  });

  it('dispatches full Phase 2 shortcut matrix across scopes', () => {
    const h = makeMockHandlers();

    dispatchShortcutEvent(makeKeyEvent('A', { ctrlKey: true, shiftKey: true }), 'canvas-2d', h);
    expect(h.deselectAll).toHaveBeenCalledTimes(1);

    dispatchShortcutEvent(makeKeyEvent('c', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('x', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('v', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('d', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('g', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('G', { ctrlKey: true, shiftKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('Delete'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('ArrowRight'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('ArrowUp', { shiftKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent(']', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent(']', { ctrlKey: true, shiftKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('[', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('[', { ctrlKey: true, shiftKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('s', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('0', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('1', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('z', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('Z', { ctrlKey: true, shiftKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('y', { ctrlKey: true }), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('o'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('h'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('g'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('?'), 'canvas-2d', h);
    dispatchShortcutEvent(makeKeyEvent('r'), 'studio-preview', h);
    dispatchShortcutEvent(makeKeyEvent('ArrowLeft'), 'viewport-3d', h);
    dispatchShortcutEvent(makeKeyEvent('o'), 'viewport-3d', h);

    expect(h.copySelection).toHaveBeenCalledTimes(1);
    expect(h.cutSelection).toHaveBeenCalledTimes(1);
    expect(h.pasteSelection).toHaveBeenCalledTimes(1);
    expect(h.duplicateSelection).toHaveBeenCalledTimes(1);
    expect(h.groupSelection).toHaveBeenCalledTimes(1);
    expect(h.ungroupSelection).toHaveBeenCalledTimes(1);
    expect(h.deleteSelection).toHaveBeenCalledTimes(1);
    expect(h.nudgeSelection).toHaveBeenNthCalledWith(1, 1, 0);
    expect(h.nudgeSelection).toHaveBeenNthCalledWith(2, 0, -10);
    expect(h.arrangeSelection).toHaveBeenNthCalledWith(1, 'forward');
    expect(h.arrangeSelection).toHaveBeenNthCalledWith(2, 'front');
    expect(h.arrangeSelection).toHaveBeenNthCalledWith(3, 'backward');
    expect(h.arrangeSelection).toHaveBeenNthCalledWith(4, 'back');
    expect(h.saveProject).toHaveBeenCalledTimes(1);
    expect(h.fitMasterTile).toHaveBeenCalledTimes(1);
    expect(h.setZoom100).toHaveBeenCalledTimes(1);
    expect(h.undo).toHaveBeenCalledTimes(1);
    expect(h.redo).toHaveBeenCalledTimes(2);
    expect(h.toggleOffset50).toHaveBeenCalledTimes(1);
    expect(h.toggleHemGuide).toHaveBeenCalledTimes(1);
    expect(h.toggleGridAndSnap).toHaveBeenCalledTimes(1);
    expect(h.toggleShortcutSheet).toHaveBeenCalledTimes(1);
    expect(h.rollSeed).toHaveBeenCalledTimes(1);
    expect(h.orbit3DNudge).toHaveBeenCalledWith(-4, 0);
    expect(h.toggle3DLining).toHaveBeenCalledTimes(1);
  });

  it('resolves Escape in strict 6-tier priority cascade', () => {
    let ctxOpen = true;
    let modalOpen = true;
    let drafting = true;
    let grpEdit = true;
    let selCount = 2;
    let tool: 'pen' | 'select' = 'pen';

    const h = makeMockHandlers({
      isContextMenuOpen: () => ctxOpen,
      closeContextMenu: () => {
        ctxOpen = false;
      },
      isModalOrPopoverOpen: () => modalOpen,
      closeModalOrPopover: () => {
        modalOpen = false;
      },
      isToolDrafting: () => drafting,
      cancelToolDraft: () => {
        drafting = false;
      },
      hasActiveGroupEdit: () => grpEdit,
      exitGroupEdit: () => {
        grpEdit = false;
      },
      getSelectedCount: () => selCount,
      deselectAll: () => {
        selCount = 0;
      },
      getActiveTool: () => tool,
      setActiveTool: (t) => {
        tool = t === 'select' ? 'select' : 'pen';
      },
    });

    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:close-context-menu');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:close-modal');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:cancel-draft');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:exit-group');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:deselect');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:return-select');
    expect(dispatchShortcutEvent(makeKeyEvent('Escape'), 'canvas-2d', h).command).toBe('esc:noop');
  });

  it('clamps context menu and flips submenu cleanly inside all viewport edges', () => {
    const clampedBR = clampMenuPosition(1500, 950, 228, 300, 1440, 900);
    expect(clampedBR.left).toBe(1440 - 228 - 8);
    expect(clampedBR.top).toBe(900 - 300 - 8);

    const clampedTL = clampMenuPosition(-20, -40, 228, 300, 1440, 900);
    expect(clampedTL.left).toBe(8);
    expect(clampedTL.top).toBe(8);

    const subNormal = computeSubmenuPosition({ left: 100, top: 100, width: 228 }, 204, 200, 1440, 900);
    expect(subNormal.flippedLeft).toBe(false);

    const subFlip = computeSubmenuPosition({ left: 1200, top: 750, width: 228 }, 204, 240, 1440, 900);
    expect(subFlip.flippedLeft).toBe(true);
    expect(subFlip.left).toBeGreaterThanOrEqual(8);
    expect(subFlip.top + 240).toBeLessThanOrEqual(900 - 8);
  });

  it('builds complete Context Menu action registries for all 6 contexts and executes store ops', () => {
    const ctx = makeMockCtxMenuContext();
    expect(buildContextMenuItems({ kind: 'canvas', worldPos: { x: 100, y: 100 } }, ctx).length).toBeGreaterThanOrEqual(8);
    expect(buildContextMenuItems({ kind: 'node', nodeIds: ['n1', 'n2'], worldPos: { x: 100, y: 100 } }, ctx).length).toBeGreaterThanOrEqual(12);
    expect(buildContextMenuItems({ kind: 'layer', nodeId: 'n1' }, ctx).length).toBeGreaterThanOrEqual(9);
    expect(buildContextMenuItems({ kind: 'lace-studio' }, ctx).length).toBeGreaterThanOrEqual(6);
    expect(buildContextMenuItems({ kind: 'botanical-studio' }, ctx).length).toBeGreaterThanOrEqual(7);
    expect(buildContextMenuItems({ kind: 'viewport-3d' }, ctx).length).toBeGreaterThanOrEqual(6);

    // Live store verification: add, selectAll, nudge debounce (1 Undo), group/ungroup, arrange, solo, rename, symbol
    const st = useAppStore.getState();
    const idA = st.addQuickPrimitive('rect', { x: 200, y: 200 });
    const idB = st.addQuickPrimitive('ellipse', { x: 350, y: 200 });
    const selAll = st.selectAllVisibleUnlocked();
    expect(selAll).toEqual([idA, idB]);

    // Rapid consecutive nudges inside 300ms coalesce into 1 Undo step
    const undoBefore = documentStore.getHistoryManager().getUndoCount();
    st.nudgeSelectedNodes(1, 0, 1000);
    st.nudgeSelectedNodes(1, 0, 1100);
    st.nudgeSelectedNodes(0, 10, 1200);
    expect(documentStore.getHistoryManager().getUndoCount()).toBe(undoBefore + 1);
    expect(documentStore.getDocument().nodes[idA].transform.x).toBe(2);
    expect(documentStore.getDocument().nodes[idA].transform.y).toBe(10);

    // Group & Ungroup
    st.groupSelectedNodes();
    const grpId = useAppStore.getState().ephemeral.selectedIds[0];
    expect(documentStore.getDocument().nodes[grpId]?.type).toBe('group');
    expect(st.ungroupSelectedNodes()).toBe(true);
    expect(documentStore.getDocument().nodes[grpId]).toBeUndefined();

    // Arrange, rename, solo, symbol instance
    useAppStore.getState().setSelectedIds([idA]);
    expect(st.arrangeSelectedNodes('front')).toBe(true);
    expect(documentStore.getDocument().rootIds.at(-1)).toBe(idA);

    st.renameNode(idA, 'Hero Motif');
    expect(documentStore.getDocument().nodes[idA].name).toBe('Hero Motif');

    st.soloNodeVisibility(idA);
    expect(documentStore.getDocument().nodes[idA].visible).toBe(true);
    expect(documentStore.getDocument().nodes[idB].visible).toBe(false);

    expect(st.makeSymbolInstanceFromSelection()).toBe(true);
    const updatedA = documentStore.getDocument().nodes[idA];
    expect(updatedA.type === 'path' && Boolean(updatedA.sourceSymbolId)).toBe(true);
  });
});
