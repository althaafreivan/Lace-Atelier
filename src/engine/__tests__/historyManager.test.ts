import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { HistoryManager } from '../document/historyManager';
import { isValidDocumentState } from '../document/persistence';
import { createDefaultDocument, createSampleMotifNode } from '../document/schema';

describe('HistoryManager & DocumentStore', () => {
  it('commits, undoes, and redoes mutations while restoring selection', () => {
    const hm = new HistoryManager();
    let doc = createDefaultDocument('Test');
    const firstId = doc.rootIds[0];

    const res1 = hm.executeTransaction(
      doc,
      'Rename Doc',
      [firstId],
      (draft) => {
        draft.name = 'Updated Lace';
      },
      [],
    );
    expect(res1.committed).toBe(true);
    doc = res1.doc;
    expect(doc.name).toBe('Updated Lace');
    expect(hm.canUndo()).toBe(true);
    expect(hm.canRedo()).toBe(false);

    const undoRes = hm.undo(doc);
    expect(undoRes).not.toBeNull();
    expect(undoRes!.doc.name).toBe('Test');
    expect(undoRes!.selection).toEqual([firstId]);
    expect(hm.canRedo()).toBe(true);

    const redoRes = hm.redo(undoRes!.doc);
    expect(redoRes).not.toBeNull();
    expect(redoRes!.doc.name).toBe('Updated Lace');
    expect(redoRes!.selection).toEqual([]);
  });

  it('ignores no-op transactions and rolls back aborted multi-step drafts', () => {
    const hm = new HistoryManager();
    const doc = createDefaultDocument();

    // No-op commit
    hm.beginTransaction(doc, 'Noop', []);
    hm.updateDraft((draft) => {
      draft.tileWidth = doc.tileWidth; // unchanged
    });
    const noop = hm.commitTransaction([]);
    expect(noop.committed).toBe(false);
    expect(hm.getUndoCount()).toBe(0);

    // Multi-step draft then abort
    hm.beginTransaction(doc, 'Move', []);
    const d1 = hm.updateDraft((draft) => {
      draft.name = 'Midway';
    });
    expect(d1.name).toBe('Midway');
    const d2 = hm.updateDraft((draft) => {
      draft.tileWidth = 2048;
    });
    expect(d2.tileWidth).toBe(2048);

    const rolledBack = hm.abortTransaction();
    expect(rolledBack).toBe(doc);
    expect(rolledBack.name).toBe('Untitled Lace Trim');
    expect(rolledBack.tileWidth).toBe(1024);
    expect(hm.getUndoCount()).toBe(0);
  });

  it('coalesces transactions within 400ms and splits after 400ms', () => {
    const hm = new HistoryManager(250, 400);
    let doc = createDefaultDocument();
    const targetId = doc.rootIds[0];
    const startX = doc.nodes[targetId].transform.x;

    // 1st move at t = 1000
    doc = hm.executeTransaction(
      doc,
      'Move',
      [targetId],
      (draft) => {
        draft.nodes[targetId].transform.x = startX + 10;
      },
      [targetId],
      `move:${targetId}`,
      1000,
    ).doc;

    // 2nd move at t = 1250 (< 400ms) -> coalesces into 1 entry
    doc = hm.executeTransaction(
      doc,
      'Move',
      [targetId],
      (draft) => {
        draft.nodes[targetId].transform.x = startX + 35;
      },
      [targetId],
      `move:${targetId}`,
      1250,
    ).doc;

    expect(hm.getUndoCount()).toBe(1);

    // 3rd move at t = 1800 (>= 400ms after 1250) -> new entry
    doc = hm.executeTransaction(
      doc,
      'Move',
      [targetId],
      (draft) => {
        draft.nodes[targetId].transform.x = startX + 80;
      },
      [targetId],
      `move:${targetId}`,
      1800,
    ).doc;

    expect(hm.getUndoCount()).toBe(2);

    // Undo 1st time goes back to +35
    const u1 = hm.undo(doc)!;
    expect(u1.doc.nodes[targetId].transform.x).toBe(startX + 35);

    // Undo 2nd time restores original startX (both coalesced moves undone together)
    const u2 = hm.undo(u1.doc)!;
    expect(u2.doc.nodes[targetId].transform.x).toBe(startX);

    // Redo restores +35 then +80
    const r1 = hm.redo(u2.doc)!;
    expect(r1.doc.nodes[targetId].transform.x).toBe(startX + 35);
    const r2 = hm.redo(r1.doc)!;
    expect(r2.doc.nodes[targetId].transform.x).toBe(startX + 80);
  });

  it('caps undo stack at 250 entries', () => {
    const hm = new HistoryManager(250, 400);
    let doc = createDefaultDocument();

    for (let i = 1; i <= 275; i++) {
      doc = hm.executeTransaction(
        doc,
        `Step ${i}`,
        [],
        (draft) => {
          draft.name = `Doc ${i}`;
        },
        [],
        undefined,
        i * 1000,
      ).doc;
    }

    expect(hm.getUndoCount()).toBe(250);
    expect(doc.name).toBe('Doc 275');

    // Undoing all 250 entries stops at Doc 25 (275 - 250 = 25)
    let current = doc;
    for (let i = 0; i < 250; i++) {
      current = hm.undo(current)!.doc;
    }
    expect(hm.canUndo()).toBe(false);
    expect(current.name).toBe('Doc 25');
  });

  it('tracks DocumentStore dirty flags and validates serializable recovery state', () => {
    const store = new DocumentStore();
    expect(store.consumeDirtyFlag('canvas2d')).toBe(true);
    expect(store.consumeDirtyFlag('canvas2d')).toBe(false);

    const extra = createSampleMotifNode('oval', 1024, 512);
    store.execute('Add Oval', [], (draft) => {
      draft.nodes[extra.id] = extra;
      draft.rootIds.push(extra.id);
    }, [extra.id]);

    expect(store.isDirty('canvas2d')).toBe(true);
    expect(store.isDirty('pbr')).toBe(true);
    expect(store.isDirty('persistence')).toBe(true);

    const jsonRoundTrip: unknown = JSON.parse(JSON.stringify(store.getDocument()));
    expect(isValidDocumentState(jsonRoundTrip)).toBe(true);
    expect(isValidDocumentState({ schemaVersion: 99 })).toBe(false);
    expect(isValidDocumentState(null)).toBe(false);
  });
});
