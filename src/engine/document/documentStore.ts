import type { Draft } from 'immer';
import { HistoryManager, type HistoryApplyResult } from './historyManager';
import { createDefaultDocument, type DocumentState, type NodeId } from './schema';

export type DirtyFlag = 'canvas2d' | 'spatialIndex' | 'pbr' | 'persistence';

export interface DocumentChangeMeta {
  geometryDirty: boolean;
  tileSizeChanged: boolean;
}

export interface DocumentChangedEvent extends DocumentChangeMeta {
  geometryRevision: number;
  doc: DocumentState;
}

export interface DocumentStoreSnapshot {
  doc: DocumentState;
  geometryRevision: number;
  lastChangeMeta: DocumentChangeMeta;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undoCount: number;
  redoCount: number;
  lastSelection: NodeId[] | null;
}

export type DocumentStoreListener = (snapshot: DocumentStoreSnapshot) => void;
export type DocumentChangedListener = (event: DocumentChangedEvent) => void;

export class DocumentStore {
  private doc: DocumentState;
  private readonly history: HistoryManager;
  private readonly listeners = new Set<DocumentStoreListener>();
  private readonly changeListeners = new Set<DocumentChangedListener>();
  private dirtyFlags: Record<DirtyFlag, boolean> = {
    canvas2d: true,
    spatialIndex: true,
    pbr: true,
    persistence: false,
  };
  private geometryRevision = 0;
  private lastChangeMeta: DocumentChangeMeta = {
    geometryDirty: true,
    tileSizeChanged: false,
  };
  private lastSelection: NodeId[] | null = null;

  constructor(initialDoc?: DocumentState) {
    this.doc = initialDoc ?? createDefaultDocument();
    this.history = new HistoryManager();
  }

  public getDocument(): DocumentState {
    return this.doc;
  }

  public getGeometryRevision(): number {
    return this.geometryRevision;
  }

  public getHistoryManager(): HistoryManager {
    return this.history;
  }

  public getSnapshot(): DocumentStoreSnapshot {
    return {
      doc: this.doc,
      geometryRevision: this.geometryRevision,
      lastChangeMeta: { ...this.lastChangeMeta },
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

  public onDocumentChanged(listener: DocumentChangedListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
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
    const prevDoc = this.doc;
    const next = this.history.updateDraft(mutatorFn);
    if (next !== prevDoc) {
      const tileSizeChanged =
        prevDoc.tileWidth !== next.tileWidth || prevDoc.tileHeight !== next.tileHeight;
      this.doc = next;
      this.lastSelection = null;
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr']);
      this.emitChange({ geometryDirty: true, tileSizeChanged });
    }
    return this.doc;
  }

  public commitTransaction(selectionAfter: NodeId[], now?: number): boolean {
    const prevDoc = this.doc;
    const { doc, committed } = this.history.commitTransaction(selectionAfter, now);
    this.doc = doc;
    if (committed) {
      const tileSizeChanged =
        prevDoc.tileWidth !== doc.tileWidth || prevDoc.tileHeight !== doc.tileHeight;
      this.lastSelection = [...selectionAfter];
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
      this.emitChange({ geometryDirty: true, tileSizeChanged });
    }
    return committed;
  }

  public abortTransaction(): void {
    const prevDoc = this.doc;
    const base = this.history.abortTransaction();
    if (base !== prevDoc) {
      const tileSizeChanged =
        prevDoc.tileWidth !== base.tileWidth || prevDoc.tileHeight !== base.tileHeight;
      this.doc = base;
      this.lastSelection = null;
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr']);
      this.emitChange({ geometryDirty: true, tileSizeChanged });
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
    const prevDoc = this.doc;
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
      const tileSizeChanged =
        prevDoc.tileWidth !== doc.tileWidth || prevDoc.tileHeight !== doc.tileHeight;
      this.lastSelection = [...selectionAfter];
      this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
      this.emitChange({ geometryDirty: true, tileSizeChanged });
    }
    return committed;
  }

  public setTileSize(
    tileWidth: number,
    tileHeight: number,
    selectionBefore: NodeId[] = [],
    coalesceKey?: string,
  ): boolean {
    const w = Math.max(64, Math.min(4096, Math.round(tileWidth)));
    const h = Math.max(64, Math.min(4096, Math.round(tileHeight)));
    const mutate = (draft: Draft<DocumentState>) => {
      draft.tileWidth = w;
      draft.tileHeight = h;
      if (draft.symmetry.mode === 'wall-p4m' && w !== h) {
        draft.symmetry.mode = 'wall-p2mm';
      }
    };
    if (this.history.isTransactionActive()) {
      this.updateDraft(mutate);
      return true;
    }
    return this.execute(
      `Resize Tile ${w}×${h}`,
      selectionBefore,
      mutate,
      selectionBefore,
      coalesceKey,
    );
  }

  public undo(): HistoryApplyResult | null {
    const prevDoc = this.doc;
    const result = this.history.undo(this.doc);
    if (!result) return null;
    const tileSizeChanged =
      prevDoc.tileWidth !== result.doc.tileWidth ||
      prevDoc.tileHeight !== result.doc.tileHeight;
    this.doc = result.doc;
    this.lastSelection = [...result.selection];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.emitChange({ geometryDirty: true, tileSizeChanged });
    return result;
  }

  public redo(): HistoryApplyResult | null {
    const prevDoc = this.doc;
    const result = this.history.redo(this.doc);
    if (!result) return null;
    const tileSizeChanged =
      prevDoc.tileWidth !== result.doc.tileWidth ||
      prevDoc.tileHeight !== result.doc.tileHeight;
    this.doc = result.doc;
    this.lastSelection = [...result.selection];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.emitChange({ geometryDirty: true, tileSizeChanged });
    return result;
  }

  public replaceDocument(nextDoc: DocumentState, clearHistory = true): void {
    const prevDoc = this.doc;
    if (clearHistory) {
      this.history.clear();
    }
    const tileSizeChanged =
      prevDoc.tileWidth !== nextDoc.tileWidth || prevDoc.tileHeight !== nextDoc.tileHeight;
    this.doc = nextDoc;
    this.lastSelection = [];
    this.markDirty(['canvas2d', 'spatialIndex', 'pbr', 'persistence']);
    this.emitChange({ geometryDirty: true, tileSizeChanged });
  }

  private emitChange(meta: DocumentChangeMeta): void {
    this.geometryRevision += 1;
    this.lastChangeMeta = meta;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    const evt: DocumentChangedEvent = {
      ...meta,
      geometryRevision: this.geometryRevision,
      doc: this.doc,
    };
    for (const listener of this.changeListeners) {
      listener(evt);
    }
  }
}
