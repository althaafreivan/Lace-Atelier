import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { DocumentState, NodeId } from './schema';

enablePatches();

export const MAX_HISTORY_ENTRIES = 250;
export const COALESCE_WINDOW_MS = 400;

export interface HistoryEntry {
  label: string;
  timestamp: number;
  coalesceKey?: string;
  patches: Patch[];
  inversePatches: Patch[];
  selectionBefore: NodeId[];
  selectionAfter: NodeId[];
}

export interface HistorySummaryItem {
  label: string;
  timestamp: number;
  patchCount: number;
}

interface ActiveTransaction {
  label: string;
  coalesceKey?: string;
  baseDoc: DocumentState;
  currentDoc: DocumentState;
  patches: Patch[];
  inversePatches: Patch[];
  selectionBefore: NodeId[];
}

export interface HistoryApplyResult {
  doc: DocumentState;
  selection: NodeId[];
  label: string;
}

export class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private activeTx: ActiveTransaction | null = null;
  private readonly maxEntries: number;
  private readonly coalesceWindowMs: number;

  constructor(
    maxEntries = MAX_HISTORY_ENTRIES,
    coalesceWindowMs = COALESCE_WINDOW_MS,
  ) {
    this.maxEntries = maxEntries;
    this.coalesceWindowMs = coalesceWindowMs;
  }

  public isTransactionActive(): boolean {
    return this.activeTx !== null;
  }

  public beginTransaction(
    currentDoc: DocumentState,
    label: string,
    selectionBefore: NodeId[],
    coalesceKey?: string,
  ): void {
    if (this.activeTx) {
      throw new Error(`Cannot begin transaction "${label}" while "${this.activeTx.label}" is still active.`);
    }
    this.activeTx = {
      label,
      coalesceKey,
      baseDoc: currentDoc,
      currentDoc,
      patches: [],
      inversePatches: [],
      selectionBefore: [...selectionBefore],
    };
  }

  public updateDraft(mutatorFn: (draft: Draft<DocumentState>) => void): DocumentState {
    if (!this.activeTx) {
      throw new Error('updateDraft called without an active transaction.');
    }
    const [nextDoc, stepPatches, stepInversePatches] = produceWithPatches(
      this.activeTx.currentDoc,
      mutatorFn,
    );
    if (stepPatches.length > 0) {
      this.activeTx.currentDoc = nextDoc;
      this.activeTx.patches.push(...stepPatches);
      this.activeTx.inversePatches = [...stepInversePatches, ...this.activeTx.inversePatches];
    }
    return this.activeTx.currentDoc;
  }

  public commitTransaction(
    selectionAfter: NodeId[],
    now = Date.now(),
  ): { doc: DocumentState; committed: boolean } {
    if (!this.activeTx) {
      throw new Error('commitTransaction called without an active transaction.');
    }
    const tx = this.activeTx;
    this.activeTx = null;

    if (tx.patches.length === 0) {
      return { doc: tx.baseDoc, committed: false };
    }

    this.redoStack = [];

    const last = this.undoStack[this.undoStack.length - 1];
    const canCoalesce =
      tx.coalesceKey !== undefined &&
      last !== undefined &&
      last.coalesceKey === tx.coalesceKey &&
      now - last.timestamp < this.coalesceWindowMs;

    if (canCoalesce && last) {
      last.patches = [...last.patches, ...tx.patches];
      last.inversePatches = [...tx.inversePatches, ...last.inversePatches];
      last.selectionAfter = [...selectionAfter];
      last.timestamp = now;
      last.label = tx.label;
    } else {
      this.undoStack.push({
        label: tx.label,
        timestamp: now,
        coalesceKey: tx.coalesceKey,
        patches: tx.patches,
        inversePatches: tx.inversePatches,
        selectionBefore: tx.selectionBefore,
        selectionAfter: [...selectionAfter],
      });
      if (this.undoStack.length > this.maxEntries) {
        this.undoStack.shift();
      }
    }

    return { doc: tx.currentDoc, committed: true };
  }

  public abortTransaction(): DocumentState {
    if (!this.activeTx) {
      throw new Error('abortTransaction called without an active transaction.');
    }
    const base = this.activeTx.baseDoc;
    this.activeTx = null;
    return base;
  }

  public executeTransaction(
    currentDoc: DocumentState,
    label: string,
    selectionBefore: NodeId[],
    mutatorFn: (draft: Draft<DocumentState>) => void,
    selectionAfter: NodeId[] = selectionBefore,
    coalesceKey?: string,
    now = Date.now(),
  ): { doc: DocumentState; committed: boolean } {
    this.beginTransaction(currentDoc, label, selectionBefore, coalesceKey);
    this.updateDraft(mutatorFn);
    return this.commitTransaction(selectionAfter, now);
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0 && this.activeTx === null;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0 && this.activeTx === null;
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }

  public getUndoLabel(): string | null {
    return this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1].label : null;
  }

  public getRedoLabel(): string | null {
    return this.redoStack.length > 0 ? this.redoStack[this.redoStack.length - 1].label : null;
  }

  public getUndoEntries(): ReadonlyArray<HistorySummaryItem> {
    return this.undoStack.map((entry) => ({
      label: entry.label,
      timestamp: entry.timestamp,
      patchCount: entry.patches.length,
    }));
  }

  public getRedoEntries(): ReadonlyArray<HistorySummaryItem> {
    return this.redoStack.map((entry) => ({
      label: entry.label,
      timestamp: entry.timestamp,
      patchCount: entry.patches.length,
    }));
  }

  public undo(currentDoc: DocumentState): HistoryApplyResult | null {
    if (!this.canUndo()) return null;
    const entry = this.undoStack.pop()!;
    const doc = applyPatches(currentDoc, entry.inversePatches);
    this.redoStack.push(entry);
    return {
      doc,
      selection: [...entry.selectionBefore],
      label: entry.label,
    };
  }

  public redo(currentDoc: DocumentState): HistoryApplyResult | null {
    if (!this.canRedo()) return null;
    const entry = this.redoStack.pop()!;
    const doc = applyPatches(currentDoc, entry.patches);
    this.undoStack.push(entry);
    return {
      doc,
      selection: [...entry.selectionAfter],
      label: entry.label,
    };
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.activeTx = null;
  }
}
