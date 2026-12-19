import type { ActiveTool } from '../document/schema';
import {
  focusScopeManager,
  isTextInputElement,
  type FocusScope,
  type FocusScopeManager,
} from './focusScope';

export interface ShortcutEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
  stopPropagation: () => void;
}

export type ArrangeDirection = 'front' | 'forward' | 'backward' | 'back';

export interface ShortcutActionHandlers {
  // Universal
  toggleCommandPalette: () => void;
  undo: () => void;
  redo: () => void;
  saveProject: () => void;
  toggleShortcutSheet: () => void;
  togglePanelsTab: () => void;
  isContextMenuOpen: () => boolean;
  closeContextMenu: () => void;
  isModalOrPopoverOpen: () => boolean;
  closeModalOrPopover: () => void;
  isToolDrafting: () => boolean;
  cancelToolDraft: () => void;
  hasActiveGroupEdit: () => boolean;
  exitGroupEdit: () => void;
  getSelectedCount: () => number;
  deselectAll: () => void;
  getActiveTool: () => ActiveTool;
  setActiveTool: (tool: ActiveTool) => void;

  // Canvas / Layers
  selectAll: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  pasteSelection: () => void;
  duplicateSelection: () => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  deleteSelection: () => void;
  nudgeSelection: (dx: number, dy: number) => void;
  arrangeSelection: (dir: ArrangeDirection) => void;
  fitMasterTile: () => void;
  setZoom100: () => void;
  toggleOffset50: () => void;
  toggleHemGuide: () => void;
  toggleGridAndSnap: () => void;
  forwardToolKeyDown?: (e: ShortcutEventLike) => boolean;

  // Studio Preview
  rollSeed: () => void;
  duplicateStudioSnapshot: () => void;
  toggleStudioOverlay: () => void;

  // 3D Viewport
  orbit3DNudge: (dx: number, dy: number) => void;
  reset3DCamera: () => void;
  toggle3DLining: () => void;
}

export interface ShortcutDispatchResult {
  handled: boolean;
  command: string | null;
}

const CANVAS_SCOPES = new Set<FocusScope>(['canvas-2d', 'layers']);

function isArrowKey(key: string): boolean {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight'
  );
}

function arrowDelta(key: string, step: number): { dx: number; dy: number } {
  switch (key) {
    case 'ArrowUp':
      return { dx: 0, dy: -step };
    case 'ArrowDown':
      return { dx: 0, dy: step };
    case 'ArrowLeft':
      return { dx: -step, dy: 0 };
    case 'ArrowRight':
      return { dx: step, dy: 0 };
    default:
      return { dx: 0, dy: 0 };
  }
}

export function dispatchShortcutEvent(
  e: ShortcutEventLike,
  scope: FocusScope,
  handlers: ShortcutActionHandlers,
): ShortcutDispatchResult {
  const mod = e.ctrlKey || e.metaKey;
  const keyLower = e.key.toLowerCase();

  // Never hijack text input editing keys (Ctrl+A, Backspace, Delete, arrows, letters, Space).
  if (scope === 'text-input' || isTextInputElement(e.target)) {
    if (mod && keyLower === 'k') {
      e.preventDefault();
      handlers.toggleCommandPalette();
      return { handled: true, command: 'palette:toggle' };
    }
    return { handled: false, command: null };
  }

  // When context menu is open, let ContextMenuHost manage navigation; only Esc closes globally.
  if (scope === 'context-menu') {
    if (e.key === 'Escape') {
      e.preventDefault();
      handlers.closeContextMenu();
      return { handled: true, command: 'esc:close-context-menu' };
    }
    return { handled: false, command: null };
  }

  // When modal/sheet is open, allow Esc, Cmd/Ctrl+K, and ? to close/toggle.
  if (scope === 'modal') {
    if (e.key === 'Escape') {
      e.preventDefault();
      handlers.closeModalOrPopover();
      return { handled: true, command: 'esc:close-modal' };
    }
    if (mod && keyLower === 'k') {
      e.preventDefault();
      handlers.toggleCommandPalette();
      return { handled: true, command: 'palette:toggle' };
    }
    if (!mod && !e.altKey && e.key === '?') {
      e.preventDefault();
      handlers.toggleShortcutSheet();
      return { handled: true, command: 'help:shortcuts' };
    }
    return { handled: false, command: null };
  }

  // Universal non-text shortcuts
  if (mod && keyLower === 'k') {
    e.preventDefault();
    handlers.toggleCommandPalette();
    return { handled: true, command: 'palette:toggle' };
  }
  if (mod && keyLower === 'z') {
    e.preventDefault();
    if (e.shiftKey) {
      handlers.redo();
      return { handled: true, command: 'history:redo' };
    }
    handlers.undo();
    return { handled: true, command: 'history:undo' };
  }
  if (mod && keyLower === 'y') {
    e.preventDefault();
    handlers.redo();
    return { handled: true, command: 'history:redo' };
  }
  if (mod && keyLower === 's') {
    e.preventDefault();
    handlers.saveProject();
    return { handled: true, command: 'file:save' };
  }
  if (!mod && !e.altKey && e.key === '?') {
    e.preventDefault();
    handlers.toggleShortcutSheet();
    return { handled: true, command: 'help:shortcuts' };
  }

  // Tiered Escape Cascade
  if (e.key === 'Escape') {
    e.preventDefault();
    if (handlers.isContextMenuOpen()) {
      handlers.closeContextMenu();
      return { handled: true, command: 'esc:close-context-menu' };
    }
    if (handlers.isModalOrPopoverOpen()) {
      handlers.closeModalOrPopover();
      return { handled: true, command: 'esc:close-modal' };
    }
    if (handlers.isToolDrafting()) {
      handlers.cancelToolDraft();
      return { handled: true, command: 'esc:cancel-draft' };
    }
    if (handlers.hasActiveGroupEdit()) {
      handlers.exitGroupEdit();
      return { handled: true, command: 'esc:exit-group' };
    }
    if (handlers.getSelectedCount() > 0) {
      handlers.deselectAll();
      return { handled: true, command: 'esc:deselect' };
    }
    if (handlers.getActiveTool() !== 'select') {
      handlers.setActiveTool('select');
      return { handled: true, command: 'esc:return-select' };
    }
    return { handled: true, command: 'esc:noop' };
  }

  // Scope: Canvas 2D & Layers
  if (CANVAS_SCOPES.has(scope)) {
    if (mod && keyLower === 'a') {
      e.preventDefault();
      if (e.shiftKey) {
        handlers.deselectAll();
        return { handled: true, command: 'select:none' };
      }
      handlers.selectAll();
      return { handled: true, command: 'select:all' };
    }
    if (mod && keyLower === 'c') {
      e.preventDefault();
      handlers.copySelection();
      return { handled: true, command: 'edit:copy' };
    }
    if (mod && keyLower === 'x') {
      e.preventDefault();
      handlers.cutSelection();
      return { handled: true, command: 'edit:cut' };
    }
    if (mod && keyLower === 'v') {
      e.preventDefault();
      handlers.pasteSelection();
      return { handled: true, command: 'edit:paste' };
    }
    if (mod && keyLower === 'd') {
      e.preventDefault();
      handlers.duplicateSelection();
      return { handled: true, command: 'edit:duplicate' };
    }
    if (mod && keyLower === 'g') {
      e.preventDefault();
      if (e.shiftKey) {
        handlers.ungroupSelection();
        return { handled: true, command: 'edit:ungroup' };
      }
      handlers.groupSelection();
      return { handled: true, command: 'edit:group' };
    }
    if (mod && (e.key === ']' || e.code === 'BracketRight')) {
      e.preventDefault();
      handlers.arrangeSelection(e.shiftKey ? 'front' : 'forward');
      return { handled: true, command: e.shiftKey ? 'arrange:front' : 'arrange:forward' };
    }
    if (mod && (e.key === '[' || e.code === 'BracketLeft')) {
      e.preventDefault();
      handlers.arrangeSelection(e.shiftKey ? 'back' : 'backward');
      return { handled: true, command: e.shiftKey ? 'arrange:back' : 'arrange:backward' };
    }
    if (mod && e.key === '0') {
      e.preventDefault();
      handlers.fitMasterTile();
      return { handled: true, command: 'view:fit' };
    }
    if (mod && e.key === '1') {
      e.preventDefault();
      handlers.setZoom100();
      return { handled: true, command: 'view:zoom-100' };
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (handlers.forwardToolKeyDown?.(e)) {
        return { handled: true, command: 'tool:key' };
      }
      handlers.deleteSelection();
      return { handled: true, command: 'edit:delete' };
    }

    if (!mod && !e.altKey && isArrowKey(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const { dx, dy } = arrowDelta(e.key, step);
      handlers.nudgeSelection(dx, dy);
      return { handled: true, command: `nudge:${dx},${dy}` };
    }

    if (!mod && !e.altKey && e.code === 'Space') {
      e.preventDefault();
      return { handled: true, command: 'view:hand-pan-hold' };
    }

    if (!mod && !e.altKey && e.key === 'Tab') {
      e.preventDefault();
      handlers.togglePanelsTab();
      return { handled: true, command: 'ui:toggle-panels' };
    }

    if (handlers.forwardToolKeyDown?.(e)) {
      e.preventDefault();
      return { handled: true, command: 'tool:key' };
    }

    if (!mod && !e.altKey && !e.shiftKey) {
      if (keyLower === 'o') {
        e.preventDefault();
        handlers.toggleOffset50();
        return { handled: true, command: 'view:offset-50' };
      }
      if (keyLower === 'h') {
        e.preventDefault();
        handlers.toggleHemGuide();
        return { handled: true, command: 'view:hem-guide' };
      }
      if (keyLower === 'g') {
        e.preventDefault();
        handlers.toggleGridAndSnap();
        return { handled: true, command: 'view:grid-snap' };
      }
      if (keyLower === 'f') {
        e.preventDefault();
        handlers.fitMasterTile();
        return { handled: true, command: 'view:fit' };
      }

      const toolMap: Record<string, ActiveTool> = {
        v: 'select',
        a: 'node-edit',
        p: 'pen',
        l: 'line',
        r: 'rect',
        s: 'petal',
        c: 'curvature',
        b: 'brush',
        m: 'shape-builder',
        w: 'width',
      };
      const tool = toolMap[keyLower];
      if (tool) {
        e.preventDefault();
        handlers.setActiveTool(tool);
        return { handled: true, command: `tool:${tool}` };
      }
    }
    return { handled: false, command: null };
  }

  // Scope: Studio Preview (Lace Studio / Botanical Studio)
  if (scope === 'studio-preview') {
    if (mod && keyLower === 'a') {
      e.preventDefault();
      return { handled: true, command: 'studio:select-all-noop' };
    }
    if (mod && keyLower === 'd') {
      e.preventDefault();
      handlers.duplicateStudioSnapshot();
      return { handled: true, command: 'studio:duplicate' };
    }
    if (mod && e.key === '0') {
      e.preventDefault();
      handlers.fitMasterTile();
      return { handled: true, command: 'view:fit' };
    }
    if (mod && e.key === '1') {
      e.preventDefault();
      handlers.setZoom100();
      return { handled: true, command: 'view:zoom-100' };
    }
    if (!mod && !e.altKey && e.code === 'Space') {
      e.preventDefault();
      return { handled: true, command: 'view:hand-pan-hold' };
    }
    if (!mod && !e.altKey && keyLower === 'o') {
      e.preventDefault();
      handlers.toggleStudioOverlay();
      return { handled: true, command: 'studio:toggle-overlay' };
    }
    if (!mod && !e.altKey && keyLower === 'r') {
      e.preventDefault();
      handlers.rollSeed();
      return { handled: true, command: 'studio:roll-seed' };
    }
    return { handled: false, command: null };
  }

  // Scope: 3D Viewport
  if (scope === 'viewport-3d') {
    if (mod && keyLower === 'a') {
      e.preventDefault();
      return { handled: true, command: 'viewport3d:select-all-noop' };
    }
    if (mod && (e.key === '0' || e.key === '1')) {
      e.preventDefault();
      handlers.reset3DCamera();
      return { handled: true, command: 'viewport3d:reset-camera' };
    }
    if (!mod && !e.altKey && isArrowKey(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 4;
      const { dx, dy } = arrowDelta(e.key, step);
      handlers.orbit3DNudge(dx, dy);
      return { handled: true, command: `viewport3d:orbit:${dx},${dy}` };
    }
    if (!mod && !e.altKey && (keyLower === 'o' || keyLower === 'h')) {
      e.preventDefault();
      handlers.toggle3DLining();
      return { handled: true, command: 'viewport3d:toggle-lining' };
    }
    return { handled: false, command: null };
  }

  return { handled: false, command: null };
}

export class ShortcutManager {
  private readonly handlers: ShortcutActionHandlers;
  private readonly scopeManager: FocusScopeManager;
  private readonly listener: (e: KeyboardEvent) => void;

  constructor(
    handlers: ShortcutActionHandlers,
    scopeManager: FocusScopeManager = focusScopeManager,
  ) {
    this.handlers = handlers;
    this.scopeManager = scopeManager;
    this.listener = (e: KeyboardEvent) => {
      const scope = this.scopeManager.getActiveScope();
      dispatchShortcutEvent(e, scope, this.handlers);
    };
    window.addEventListener('keydown', this.listener, { capture: true });
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.listener, { capture: true });
  }
}
