import type { Draft } from 'immer';
import { HistoryManager, type HistoryApplyResult } from './historyManager';
import { createDefaultDocument, type DocumentState, type NodeId } from './schema';

export type DirtyFlag = 'canvas2d' | 'spatialIndex' | 'pbr' | 'persistence';

export interface DocumentStoreSnapshot {
  doc: DocumentState;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undoCount: number;
  redoCount: number;
  lastSelection: NodeId[] | null;
}

export type DocumentStoreListener = (snapshot: DocumentStoreSnapshot) => void;

export class DocumentStore {
  private doc: DocumentState;
  private readonly history: HistoryManager;
  private readonly listeners = new Set<DocumentStoreListener>();
  private dirtyFlags: Record<DirtyFlag, boolean> = {
    canvas2d: true,
    spatialIndex: true,
    pbr: true,
    persistence: false,
  };
  private lastSelection: NodeId[] | null = null;

  constructor(initialDoc?: DocumentState) {
    this.doc = initialDoc ?? createDefaultDocument();
    this.history = new HistoryManager();
  }

  public getDocument(): DocumentState {
    return this.doc;
  }

  public getHistoryManager(): HistoryManager {
    return this.history;
  }

  public getSnapshot(): DocumentStoreSnapshot {
    return {
      doc: this.doc,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      undoLabel: this.history.getUndoLabel(),
      redoLabel: this.history.getRedoLabel(),
      undoCount: this.history.getUndoCount(),
      redoCount: this.history.getRedoCount(),
      lastSelection: this.lastSelection,
    };
  }

  public subscribe(listener: DocumentStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public markDirty(flags: DirtyFlag[] = ['canvas2d', 'spatialIndex', 'pbr', 'persistence']): void {
    for (const f of flags) {
      this.dirtyFlags[f] = true;
    }
  }

  public isDirty(flag: DirtyFlag): boolean {
    return this.dirtyFlags[flag];
  }

  public consumeDirtyFlag(flag: DirtyFlag): boolean {
    const val = this.dirtyFlags[flag];
    this.dirtyFlags[flag] = false;
    return val;
  }

  public beginTransaction(label: string, selectionBefore: NodeId[], coalesceKey?: string): void {
    this.history.beginTransaction(this.doc, label, selectionBefore, coalesceKey);
  }

  public updateDraft(mutatorFn: (draft: Draft<DocumentState>) => void): DocumentState {
    const next = this.history.updateDraft(mutatorFn);
    if (next !== this.doc) {
      this.doc = next;
      this.lastSelection = null;
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr']);
      this.notify();
    }
    return this.doc;
  }

  public commitTransaction(selectionAfter: NodeId[], now?: number): boolean {
    const { doc, committed } = this.history.commitTransaction(selectionAfter, now);
    this.doc = doc;
    if (committed) {
      this.lastSelection = [...selectionAfter];
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
      this.notify();
    }
    return committed;
  }

  public abortTransaction(): void {
    const base = this.history.abortTransaction();
    if (base !== this.doc) {
      this.doc = base;
      this.lastSelection = null;
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr']);
      this.notify();
    }
  }

  public execute(
    label: string,
    selectionBefore: NodeId[],
    mutatorFn: (draft: Draft<DocumentState>) => void,
    selectionAfter: NodeId[] = selectionBefore,
    coalesceKey?: string,
    now?: number,
  ): boolean {
    const { doc, committed } = this.history.executeTransaction(
      this.doc,
      label,
      selectionBefore,
      mutatorFn,
      selectionAfter,
      coalesceKey,
      now,
    );
    this.doc = doc;
    if (committed) {
      this.lastSelection = [...selectionAfter];
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
      this.notify();
    }
    return committed;
  }

  public undo(): HistoryApplyResult | null {
    const result = this.history.undo(this.doc);
    if (!result) return null;
    this.doc = result.doc;
    this.lastSelection = [...result.selection];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.notify();
    return result;
  }

  public redo(): HistoryApplyResult | null {
    const result = this.history.redo(this.doc);
    if (!result) return null;
    this.doc = result.doc;
    this.lastSelection = [...result.selection];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.notify();
    return result;
  }

  public replaceDocument(nextDoc: DocumentState, clearHistory = true): void {
    if (clearHistory) {
      this.history.clear();
    }
    this.doc = nextDoc;
    this.lastSelection = [];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
