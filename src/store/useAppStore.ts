import { create } from 'zustand';
import { DocumentStore, type DocumentStoreSnapshot } from '../engine/document/documentStore';
import {
  loadRecoveredDocument,
  PersistenceManager,
  type PersistenceStatus,
} from '../engine/document/persistence';
import {
  createDefaultDocument,
  createDefaultEphemeralState,
  createDefaultSymmetryConfig,
  createDefaultViewportState,
  createSampleMotifNode,
  type Camera2D,
  type DocumentState,
  type EphemeralState,
  type NodeId,
  type SampleMotifKind,
  type SymmetryConfig,
  type SymmetryMode,
  type Vec2,
  type ViewportState,
} from '../engine/document/schema';

export const documentStore = new DocumentStore();

interface AppStoreState extends DocumentStoreSnapshot {
  viewport: ViewportState;
  ephemeral: EphemeralState;
  persistenceStatus: PersistenceStatus;
  lastSavedAt: number | null;
  recoveredFromStorage: boolean;

  setCamera2D: (camera: Camera2D) => void;
  setSelectedIds: (ids: NodeId[]) => void;
  setCursorTilePos: (pos: Vec2 | null) => void;

  undo: () => void;
  redo: () => void;
  addSampleMotif: (kind: SampleMotifKind) => void;
  updateSymmetry: (partial: Partial<SymmetryConfig>) => void;
  setSymmetryMode: (mode: SymmetryMode) => void;
  setTileSize: (tileWidth: number, tileHeight: number) => void;
  resetDocument: () => void;
  deleteSelectedNodes: () => void;
  hydrateRecoveredDocument: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  ...documentStore.getSnapshot(),
  viewport: createDefaultViewportState(),
  ephemeral: createDefaultEphemeralState(),
  persistenceStatus: 'idle',
  lastSavedAt: null,
  recoveredFromStorage: false,

  setCamera2D: (camera) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        camera2D: camera,
      },
    }));
  },

  setSelectedIds: (ids) => {
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: ids,
      },
    }));
  },

  setCursorTilePos: (pos) => {
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        cursorTilePos: pos,
      },
    }));
  },

  undo: () => {
    const res = documentStore.undo();
    if (res) {
      set((state) => ({
        ephemeral: {
          ...state.ephemeral,
          selectedIds: res.selection,
        },
      }));
    }
  },

  redo: () => {
    const res = documentStore.redo();
    if (res) {
      set((state) => ({
        ephemeral: {
          ...state.ephemeral,
          selectedIds: res.selection,
        },
      }));
    }
  },

  addSampleMotif: (kind) => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const node = createSampleMotifNode(kind, doc.tileWidth, doc.tileHeight);
    const offsetCount = doc.rootIds.length;
    node.transform.x += ((offsetCount % 3) - 1) * 40;
    node.transform.y += (Math.floor(offsetCount / 3) % 2) * 30;

    documentStore.execute(
      `Add ${node.name}`,
      selBefore,
      (draft) => {
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
      },
      [node.id],
    );
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [node.id],
      },
    }));
  },

  updateSymmetry: (partial) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Update Symmetry Settings',
      sel,
      (draft) => {
        Object.assign(draft.symmetry, partial);
      },
      sel,
      'symmetry:settings',
    );
  },

  setSymmetryMode: (mode) => {
    const sel = get().ephemeral.selectedIds;
    const defaults = createDefaultSymmetryConfig(mode);
    documentStore.execute(
      `Symmetry: ${mode}`,
      sel,
      (draft) => {
        draft.symmetry.mode = mode;
        draft.symmetry.previewTilesX = defaults.previewTilesX;
        draft.symmetry.previewTilesY = defaults.previewTilesY;
        if (mode === 'wall-p4m' && draft.tileWidth !== draft.tileHeight) {
          const size = Math.min(draft.tileWidth, draft.tileHeight);
          draft.tileWidth = size;
          draft.tileHeight = size;
        }
      },
      sel,
    );
  },

  setTileSize: (tileWidth, tileHeight) => {
    const w = Math.max(64, Math.min(4096, Math.round(tileWidth)));
    const h = Math.max(64, Math.min(4096, Math.round(tileHeight)));
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      `Resize Tile ${w}×${h}`,
      sel,
      (draft) => {
        draft.tileWidth = w;
        draft.tileHeight = h;
      },
      sel,
      'tile:resize',
    );
  },

  resetDocument: () => {
    const fresh: DocumentState = createDefaultDocument();
    documentStore.replaceDocument(fresh, true);
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [],
      },
    }));
  },

  deleteSelectedNodes: () => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    const removeSet = new Set(sel);
    documentStore.execute(
      sel.length > 1 ? `Delete ${sel.length} Layers` : 'Delete Layer',
      sel,
      (draft) => {
        draft.rootIds = draft.rootIds.filter((id) => !removeSet.has(id));
        for (const id of sel) {
          delete draft.nodes[id];
        }
      },
      [],
    );
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [],
      },
    }));
  },

  hydrateRecoveredDocument: async () => {
    const recovered = await loadRecoveredDocument();
    if (recovered) {
      documentStore.replaceDocument(recovered, true);
      set((state) => ({
        recoveredFromStorage: true,
        ephemeral: {
          ...state.ephemeral,
          selectedIds: [],
        },
      }));
    }
  },
}));

documentStore.subscribe((snapshot) => {
  useAppStore.setState(snapshot);
});

export const persistenceManager = new PersistenceManager(
  documentStore,
  (status, lastSavedAt) => {
    useAppStore.setState({ persistenceStatus: status, lastSavedAt });
  },
);
