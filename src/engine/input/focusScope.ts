export type BaseFocusScope =
  | 'canvas-2d'
  | 'layers'
  | 'studio-preview'
  | 'viewport-3d';

export type FocusScope =
  | BaseFocusScope
  | 'text-input'
  | 'modal'
  | 'context-menu';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
  'range',
]);

const BASE_SCOPES = new Set<string>([
  'canvas-2d',
  'layers',
  'studio-preview',
  'viewport-3d',
]);

const ALL_SCOPES = new Set<string>([
  ...BASE_SCOPES,
  'text-input',
  'modal',
  'context-menu',
]);

interface ElementLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => ElementLike | null;
  parentElement?: ElementLike | null;
}

export function isTextInputElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as ElementLike;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const inputType = typeof el.type === 'string' ? el.type.toLowerCase() : 'text';
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (el.isContentEditable === true) return true;
  const contentEditable = el.getAttribute?.('contenteditable');
  if (contentEditable === 'true' || contentEditable === '') return true;
  return false;
}

export function resolveScopeFromElement(target: EventTarget | null): FocusScope {
  if (isTextInputElement(target)) return 'text-input';
  if (!target || typeof target !== 'object') return 'canvas-2d';
  const el = target as ElementLike;

  if (typeof el.closest === 'function') {
    const match = el.closest('[data-focus-scope]');
    const raw = match?.getAttribute?.('data-focus-scope');
    if (raw && ALL_SCOPES.has(raw)) {
      return raw as FocusScope;
    }
    return 'canvas-2d';
  }

  let cursor: ElementLike | null | undefined = el;
  while (cursor) {
    const raw = cursor.getAttribute?.('data-focus-scope');
    if (raw && ALL_SCOPES.has(raw)) {
      return raw as FocusScope;
    }
    cursor = cursor.parentElement;
  }
  return 'canvas-2d';
}

export type FocusScopeListener = (scope: FocusScope) => void;

export class FocusScopeManager {
  private baseScope: BaseFocusScope = 'canvas-2d';
  private contextMenuOpen = false;
  private modalOpen = false;
  private textInputFocused = false;
  private listeners = new Set<FocusScopeListener>();

  public getBaseScope(): BaseFocusScope {
    return this.baseScope;
  }

  public getActiveScope(): FocusScope {
    if (this.textInputFocused) return 'text-input';
    if (this.contextMenuOpen) return 'context-menu';
    if (this.modalOpen) return 'modal';
    return this.baseScope;
  }

  public setBaseScope(scope: BaseFocusScope): void {
    const prev = this.getActiveScope();
    this.baseScope = scope;
    this.notifyIfChanged(prev);
  }

  public setContextMenuOpen(open: boolean): void {
    const prev = this.getActiveScope();
    this.contextMenuOpen = open;
    this.notifyIfChanged(prev);
  }

  public setModalOpen(open: boolean): void {
    const prev = this.getActiveScope();
    this.modalOpen = open;
    this.notifyIfChanged(prev);
  }

  public setTextInputFocused(focused: boolean): void {
    const prev = this.getActiveScope();
    this.textInputFocused = focused;
    this.notifyIfChanged(prev);
  }

  public syncFromEventTarget(target: EventTarget | null): FocusScope {
    const prev = this.getActiveScope();
    if (isTextInputElement(target)) {
      this.textInputFocused = true;
      this.notifyIfChanged(prev);
      return this.getActiveScope();
    }
    this.textInputFocused = false;
    const resolved = resolveScopeFromElement(target);
    if (BASE_SCOPES.has(resolved)) {
      this.baseScope = resolved as BaseFocusScope;
    }
    this.notifyIfChanged(prev);
    return this.getActiveScope();
  }

  public subscribe(listener: FocusScopeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public reset(): void {
    const prev = this.getActiveScope();
    this.baseScope = 'canvas-2d';
    this.contextMenuOpen = false;
    this.modalOpen = false;
    this.textInputFocused = false;
    this.notifyIfChanged(prev);
  }

  private notifyIfChanged(prev: FocusScope): void {
    const next = this.getActiveScope();
    if (next === prev) return;
    for (const listener of this.listeners) {
      listener(next);
    }
  }
}

export const focusScopeManager = new FocusScopeManager();
