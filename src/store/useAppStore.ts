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
  createDefaultStyle,
  createDefaultSymmetryConfig,
  createDefaultViewportState,
  createIdentityTransform,
  createNodeId,
  createSampleMotifNode,
  type ActiveTool,
  type BooleanOp,
  type Camera2D,
  type DocumentState,
  type EphemeralState,
  type GroupNode,
  type HandleMode,
  type NodeId,
  type NodeStyle,
  type PathStampNode,
  type PBRConfig,
  type SampleMotifKind,
  type ScallopNode,
  type SkirtParams,
  type SnapConfig,
  type SnapGuide,
  type SymmetryConfig,
  type SymmetryMode,
  type TulleNode,
  type Vec2,
  type Viewport3DChannel,
  type ViewportState,
} from '../engine/document/schema';
import { flattenBooleanNodes } from '../engine/geometry/booleanSolver';
import {
  convertProceduralToPathNode,
  createDefaultPathStampNode,
  createDefaultScallopNode,
  createDefaultTulleNode,
} from '../engine/geometry/procedural';
import { importSvgString } from '../engine/geometry/svgImporter';

export const documentStore = new DocumentStore();

interface AppStoreState extends DocumentStoreSnapshot {
  viewport: ViewportState;
  ephemeral: EphemeralState;
  persistenceStatus: PersistenceStatus;
  lastSavedAt: number | null;
  recoveredFromStorage: boolean;

  setCamera2D: (camera: Camera2D) => void;
  setActiveTool: (tool: ActiveTool) => void;
  updateSnapConfig: (partial: Partial<SnapConfig>) => void;
  setShowGrid: (show: boolean) => void;
  setSelectedIds: (ids: NodeId[]) => void;
  setSelectedAnchorIds: (ids: string[]) => void;
  setCursorTilePos: (pos: Vec2 | null) => void;
  setMarqueeRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  setSnapGuides: (guides: SnapGuide[]) => void;

  undo: () => void;
  redo: () => void;
  addSampleMotif: (kind: SampleMotifKind) => void;
  addScallopLayer: () => void;
  addTulleLayer: () => void;
  addStampLayer: () => void;
  importSvgText: (svgText: string, name?: string) => void;

  updateSymmetry: (partial: Partial<SymmetryConfig>) => void;
  setSymmetryMode: (mode: SymmetryMode) => void;
  setTileSize: (tileWidth: number, tileHeight: number) => void;
  resetDocument: () => void;
  deleteSelectedNodes: () => void;
  toggleNodeVisibility: (id: NodeId) => void;
  toggleNodeLock: (id: NodeId) => void;
  setNodeBooleanOp: (id: NodeId, op: BooleanOp) => void;
  reorderRootNode: (fromIndex: number, toIndex: number) => void;
  groupSelectedNodes: () => void;
  flattenSelectedBoolean: () => void;
  convertSelectedProceduralToPath: () => void;
  updateSelectedStyle: (partial: Partial<NodeStyle>) => void;
  updateSelectedAnchorHandleMode: (mode: HandleMode) => void;
  updateScallopParams: (id: NodeId, partial: Partial<ScallopNode['params']>) => void;
  updateTulleParams: (id: NodeId, partial: Partial<TulleNode['params']>) => void;
  updateStampParams: (id: NodeId, partial: Partial<PathStampNode['params']>) => void;
  updatePBR: (partial: Partial<PBRConfig>) => void;
  updateSkirtParams: (partial: Partial<SkirtParams>) => void;
  setViewport3DChannel: (channel: Viewport3DChannel) => void;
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

  setActiveTool: (tool) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        activeTool: tool,
      },
      ephemeral: {
        ...state.ephemeral,
        selectedAnchorIds: tool === 'node-edit' ? state.ephemeral.selectedAnchorIds : [],
        snapGuides: [],
        marqueeRect: null,
      },
    }));
  },

  updateSnapConfig: (partial) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        snapConfig: {
          ...state.viewport.snapConfig,
          ...partial,
        },
      },
    }));
  },

  setShowGrid: (show) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        showGrid: show,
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

  setSelectedAnchorIds: (ids) => {
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedAnchorIds: ids,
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

  setMarqueeRect: (rect) => {
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        marqueeRect: rect,
      },
    }));
  },

  setSnapGuides: (guides) => {
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        snapGuides: guides,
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
          selectedAnchorIds: [],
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
          selectedAnchorIds: [],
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

  addScallopLayer: () => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const scallop = createDefaultScallopNode(doc.tileWidth, doc.tileHeight);
    documentStore.execute(
      'Add Scallop Arch',
      selBefore,
      (draft) => {
        draft.nodes[scallop.id] = scallop;
        draft.rootIds.push(scallop.id);
      },
      [scallop.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [scallop.id] },
    }));
  },

  addTulleLayer: () => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const firstSelected = selBefore[0];
    const clipId =
      firstSelected && doc.nodes[firstSelected]?.type === 'path' ? firstSelected : null;
    const tulle = createDefaultTulleNode(clipId);
    documentStore.execute(
      'Add Tulle Netting',
      selBefore,
      (draft) => {
        draft.nodes[tulle.id] = tulle;
        draft.rootIds.unshift(tulle.id);
      },
      [tulle.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [tulle.id] },
    }));
  },

  addStampLayer: () => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const candidateTarget =
      selBefore.find((id) => {
        const n = doc.nodes[id];
        return n && (n.type === 'path' || n.type === 'procedural-scallop');
      }) ??
      doc.rootIds.find((id) => {
        const n = doc.nodes[id];
        return n && (n.type === 'path' || n.type === 'procedural-scallop');
      });

    if (!candidateTarget) return;
    const stamp = createDefaultPathStampNode(candidateTarget);
    documentStore.execute(
      'Add Picot Stamp',
      selBefore,
      (draft) => {
        draft.nodes[stamp.id] = stamp;
        draft.rootIds.push(stamp.id);
      },
      [stamp.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [stamp.id] },
    }));
  },

  importSvgText: (svgText, name = 'Imported SVG') => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const { group, children } = importSvgString(svgText, doc.tileWidth, doc.tileHeight, name);
    if (children.length === 0) return;

    documentStore.execute(
      `Import ${name}`,
      selBefore,
      (draft) => {
        for (const child of children) {
          draft.nodes[child.id] = child;
        }
        draft.nodes[group.id] = group;
        draft.rootIds.push(group.id);
      },
      [group.id],
    );
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [group.id],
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
        selectedAnchorIds: [],
      },
    }));
  },

  deleteSelectedNodes: () => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    const doc = documentStore.getDocument();

    const toDelete = new Set<NodeId>();
    const collect = (id: NodeId) => {
      toDelete.add(id);
      const n = doc.nodes[id];
      if (n && n.type === 'group') {
        for (const cid of n.childIds) collect(cid);
      }
    };
    for (const id of sel) collect(id);

    documentStore.execute(
      sel.length > 1 ? `Delete ${sel.length} Layers` : 'Delete Layer',
      sel,
      (draft) => {
        draft.rootIds = draft.rootIds.filter((id) => !toDelete.has(id));
        for (const node of Object.values(draft.nodes)) {
          if (node.type === 'group') {
            node.childIds = node.childIds.filter((cid) => !toDelete.has(cid));
          }
        }
        for (const id of toDelete) {
          delete draft.nodes[id];
        }
      },
      [],
    );
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [],
        selectedAnchorIds: [],
      },
    }));
  },

  toggleNodeVisibility: (id) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Toggle Visibility',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n) n.visible = !n.visible;
      },
      sel,
    );
  },

  toggleNodeLock: (id) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Toggle Lock',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n) n.locked = !n.locked;
      },
      sel,
    );
  },

  setNodeBooleanOp: (id, op) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      `Boolean ${op}`,
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n) n.booleanOp = op;
      },
      sel,
    );
  },

  reorderRootNode: (fromIndex, toIndex) => {
    const doc = documentStore.getDocument();
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= doc.rootIds.length ||
      toIndex >= doc.rootIds.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Reorder Layer',
      sel,
      (draft) => {
        const [moved] = draft.rootIds.splice(fromIndex, 1);
        draft.rootIds.splice(toIndex, 0, moved);
      },
      sel,
    );
  },

  groupSelectedNodes: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds.filter((id) => doc.rootIds.includes(id));
    if (sel.length < 2) return;
    const selSet = new Set(sel);
    const ordered = doc.rootIds.filter((id) => selSet.has(id));
    const insertIdx = doc.rootIds.findIndex((id) => selSet.has(id));

    const group: GroupNode = {
      id: createNodeId('grp'),
      type: 'group',
      name: `Group (${ordered.length})`,
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle(),
      childIds: ordered,
      expanded: true,
    };

    documentStore.execute(
      'Group Layers',
      sel,
      (draft) => {
        draft.nodes[group.id] = group;
        for (const cid of ordered) {
          if (draft.nodes[cid]) {
            draft.nodes[cid].parentId = group.id;
          }
        }
        draft.rootIds = draft.rootIds.filter((id) => !selSet.has(id));
        draft.rootIds.splice(Math.max(0, insertIdx), 0, group.id);
      },
      [group.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [group.id] },
    }));
  },

  flattenSelectedBoolean: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length < 2) return;
    const selSet = new Set(sel);
    const orderedNodes = doc.rootIds
      .filter((id) => selSet.has(id))
      .map((id) => doc.nodes[id])
      .filter((n): n is NonNullable<typeof n> => Boolean(n));

    if (orderedNodes.length < 2) return;
    const baked = flattenBooleanNodes(
      orderedNodes,
      doc.nodes,
      doc.tileWidth,
      doc.tileHeight,
    );
    if (!baked) return;
    const insertIdx = doc.rootIds.findIndex((id) => selSet.has(id));

    documentStore.execute(
      'Flatten Boolean (Clipper2)',
      sel,
      (draft) => {
        draft.rootIds = draft.rootIds.filter((id) => !selSet.has(id));
        for (const id of sel) {
          delete draft.nodes[id];
        }
        draft.nodes[baked.id] = baked;
        draft.rootIds.splice(Math.max(0, insertIdx), 0, baked.id);
      },
      [baked.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [baked.id] },
    }));
  },

  convertSelectedProceduralToPath: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length !== 1) return;
    const node = doc.nodes[sel[0]];
    if (
      !node ||
      (node.type !== 'procedural-scallop' &&
        node.type !== 'procedural-tulle' &&
        node.type !== 'procedural-stamp')
    ) {
      return;
    }

    const baked = convertProceduralToPathNode(node, doc);
    documentStore.execute(
      'Convert Procedural to Path',
      sel,
      (draft) => {
        const idx = draft.rootIds.indexOf(node.id);
        delete draft.nodes[node.id];
        draft.nodes[baked.id] = baked;
        if (idx >= 0) {
          draft.rootIds.splice(idx, 1, baked.id);
        } else {
          draft.rootIds.push(baked.id);
        }
      },
      [baked.id],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [baked.id] },
    }));
  },

  updateSelectedStyle: (partial) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    documentStore.execute(
      'Update Style',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (n) Object.assign(n.style, partial);
        }
      },
      sel,
      `style:${sel.join(',')}`,
    );
  },

  updateSelectedAnchorHandleMode: (mode) => {
    const sel = get().ephemeral.selectedIds;
    const ancIds = new Set(get().ephemeral.selectedAnchorIds);
    if (sel.length === 0 || ancIds.size === 0) return;
    documentStore.execute(
      `Handle Mode: ${mode}`,
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.type !== 'path') continue;
          for (const a of n.anchors) {
            if (ancIds.has(a.id)) {
              a.mode = mode;
              if (mode === 'mirrored') {
                a.handleIn = { x: -a.handleOut.x, y: -a.handleOut.y };
              }
            }
          }
        }
      },
      sel,
    );
  },

  updateScallopParams: (id, partial) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Update Scallop Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-scallop') {
          Object.assign(n.params, partial);
        }
      },
      sel,
      `scallop:${id}`,
    );
  },

  updateTulleParams: (id, partial) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Update Tulle Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-tulle') {
          Object.assign(n.params, partial);
        }
      },
      sel,
      `tulle:${id}`,
    );
  },

  updateStampParams: (id, partial) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Update Stamp Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-stamp') {
          Object.assign(n.params, partial);
        }
      },
      sel,
      `stamp:${id}`,
    );
  },

  updatePBR: (partial) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Update PBR Settings',
      sel,
      (draft) => {
        Object.assign(draft.pbr, partial);
      },
      sel,
      'pbr:settings',
    );
  },

  updateSkirtParams: (partial) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        skirtParams: {
          ...state.viewport.skirtParams,
          ...partial,
        },
      },
    }));
  },

  setViewport3DChannel: (channel) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        viewport3DChannel: channel,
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
          selectedAnchorIds: [],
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
