import { get, set } from 'idb-keyval';
import type { DocumentStore } from './documentStore';
import type { DocumentState } from './schema';

export const AUTOSAVE_STORAGE_KEY = 'lace-atelier:autosave:v1';
export const AUTOSAVE_DEBOUNCE_MS = 1500;

export type PersistenceStatus = 'idle' | 'saving' | 'saved' | 'error';

export function isValidDocumentState(value: unknown): value is DocumentState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.schemaVersion === 1 &&
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.tileWidth === 'number' &&
    candidate.tileWidth > 0 &&
    typeof candidate.tileHeight === 'number' &&
    candidate.tileHeight > 0 &&
    Array.isArray(candidate.rootIds) &&
    typeof candidate.nodes === 'object' &&
    candidate.nodes !== null &&
    typeof candidate.symmetry === 'object' &&
    candidate.symmetry !== null &&
    typeof candidate.pbr === 'object' &&
    candidate.pbr !== null
  );
}

export async function loadRecoveredDocument(): Promise<DocumentState | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const raw = await get<unknown>(AUTOSAVE_STORAGE_KEY);
    if (isValidDocumentState(raw)) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveDocumentNow(doc: DocumentState): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await set(AUTOSAVE_STORAGE_KEY, doc);
}

export class PersistenceManager {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private status: PersistenceStatus = 'idle';
  private lastSavedAt: number | null = null;
  private readonly debounceMs: number;
  private readonly store: DocumentStore;
  private readonly onStatusChange?: (status: PersistenceStatus, lastSavedAt: number | null) => void;
  private unsubscribe: (() => void) | null = null;

  constructor(
    store: DocumentStore,
    onStatusChange?: (status: PersistenceStatus, lastSavedAt: number | null) => void,
    debounceMs = AUTOSAVE_DEBOUNCE_MS,
  ) {
    this.store = store;
    this.onStatusChange = onStatusChange;
    this.debounceMs = debounceMs;
  }

  public start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.store.subscribe(() => {
      if (!this.store.consumeDirtyFlag('persistence')) return;
      this.scheduleSave();
    });
  }

  public stop(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public scheduleSave(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.setStatus('saving');
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  public async flush(): Promise<void> {
    try {
      await saveDocumentNow(this.store.getDocument());
      this.lastSavedAt = Date.now();
      this.setStatus('saved');
    } catch {
      this.setStatus('error');
    }
  }

  public getStatus(): { status: PersistenceStatus; lastSavedAt: number | null } {
    return { status: this.status, lastSavedAt: this.lastSavedAt };
  }

  private setStatus(status: PersistenceStatus): void {
    this.status = status;
    this.onStatusChange?.(this.status, this.lastSavedAt);
  }
}
