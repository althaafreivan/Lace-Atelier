import type { Draft } from 'immer';
import { create } from 'zustand';
import { DocumentStore, type DocumentStoreSnapshot } from '../engine/document/documentStore';
import {
  copySelectionToSystemClipboard,
  parseClipboardContent,
} from '../export/clipboardInterop';
import type { ArrangeDirection } from '../engine/input/shortcutManager';
import type { ContextMenuState } from '../ui/chrome/contextMenuBuilder';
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
  resolveNodeSemantics,
  resolvePatternDomain,
  type ActiveTool,
  type BooleanOp,
  type BotanicalExtractionParams,
  type BotanicalMotifNode,
  type Camera2D,
  type DocumentState,
  type EphemeralState,
  type GroupNode,
  type HandleMode,
  type LayerRole,
  type NodeId,
  type NodeStyle,
  type PathStampNode,
  type PatternDomain,
  type PBRConfig,
  type SampleMotifKind,
  type ScallopNode,
  type SceneNode,
  type SkirtDisplayMode,
  type SkirtParams,
  type SnapConfig,
  type SnapGuide,
  type StudioThemeId,
  type SymmetryConfig,
  type SymmetryMode,
  type TaperPresetId,
  type TulleNode,
  type UserGuide,
  type Vec2,
  type Viewport3DChannel,
  type ViewportState,
  type WorkspaceMode,
} from '../engine/document/schema';
import { healDeletedAnchor } from '../engine/geometry/bezierMath';
import { flattenBooleanNodes } from '../engine/geometry/booleanSolver';
import { buildRectAnchors } from '../engine/interaction/constraints';
import { createOffsetPathNode, expandOutlineToPath } from '../engine/geometry/offsetPath';
import {
  convertProceduralToPathNode,
  createDefaultPathStampNode,
  createDefaultScallopNode,
  createDefaultTulleNode,
} from '../engine/geometry/procedural';
import { getBBoxForNodes } from '../engine/geometry/spatialIndex';
import { importSvgString } from '../engine/geometry/svgImporter';
import { isEmptyBBox } from '../engine/geometry/transform';
import { getPresetWidthProfile } from '../engine/geometry/widthProfile';
import {
  bakeLaceShuiToGroup,
  createProceduralLaceShuiNode,
  generateLaceShuiLayers,
} from '../engine/procedural/laceShui/laceShuiEngine';
import type { GeneratedSubLayer, LaceShuiArchetypeId, LaceShuiParams } from '../engine/procedural/laceShui/grammarTypes';
import {
  createFreeformRecipe,
  decodeFreeformDNA,
  getFreeformSymmetryMode,
  rollSingleGene,
  rollUnlockedGenes,
  setMasterSeedPreservingLocks,
  toggleGeneLock,
  type FreeformRecipe,
  type GeneKey,
} from '../engine/procedural/freeform/genome';
import type { SynthesizedLaceScene } from '../engine/botanical/imageToLace';
import {
  createDefaultLaceShuiParams,
  getArchetypePreset,
  getPresetDomainMeta,
} from '../engine/procedural/laceShui/presets';
import {
  composeProceduralLace,
  getPresetRecipe,
  mutateRecipe,
  randomizeRecipe,
  type ProceduralLaceRecipe,
  type ProceduralLayerKey,
  type ProceduralPresetId,
} from '../engine/procedural/laceComposer';

const initialLaceShuiParams = createDefaultLaceShuiParams('trim-raschel-lotus', 4208);
const initialFreeformRecipe: FreeformRecipe = createFreeformRecipe(4208, 'trim-1d');

function buildStarterLaceShuiDocument(params: LaceShuiParams = initialLaceShuiParams) {
  const preset = getArchetypePreset(params.archetype);
  const doc = createDefaultDocument(preset.name);
  const lsNode = createProceduralLaceShuiNode(params, preset.name);
  const symDefaults = createDefaultSymmetryConfig('frieze-p1');
  doc.rootIds = [lsNode.id];
  doc.nodes = { [lsNode.id]: lsNode };
  doc.symmetry = {
    ...doc.symmetry,
    mode: 'frieze-p1',
    previewTilesX: symDefaults.previewTilesX,
    previewTilesY: symDefaults.previewTilesY,
  };
  return doc;
}

const initialRecipe = getPresetRecipe('victorian-rose');
export const documentStore = new DocumentStore(buildStarterLaceShuiDocument(initialLaceShuiParams));

function cloneSceneNodeFresh(orig: SceneNode): SceneNode {
  const cloned = JSON.parse(JSON.stringify(orig)) as SceneNode;
  cloned.id = createNodeId(orig.type === 'group' ? 'grp' : 'node');
  cloned.name = `${orig.name} Copy`;
  if (cloned.type === 'path') {
    cloned.anchors = cloned.anchors.map((a) => ({ ...a, id: createNodeId('anc') }));
    if (cloned.subPaths) {
      cloned.subPaths = cloned.subPaths.map((sp) => ({
        ...sp,
        anchors: sp.anchors.map((a) => ({ ...a, id: createNodeId('anc') })),
      }));
    }
  }
  return cloned;
}

interface AppStoreState extends DocumentStoreSnapshot {
  viewport: ViewportState;
  ephemeral: EphemeralState;
  proceduralRecipe: ProceduralLaceRecipe;
  laceShuiOpen: boolean;
  laceShuiParams: LaceShuiParams;
  botanicalOpen: boolean;
  fitRequestNonce: number;
  persistenceStatus: PersistenceStatus;
  lastSavedAt: number | null;
  recoveredFromStorage: boolean;

  // V8 Phase 2 UI Chrome ephemeral state (outside Undo stack)
  contextMenu: ContextMenuState | null;
  toast: { id: number; text: string; kind: 'info' | 'success' | 'warning' } | null;
  shortcutSheetOpen: boolean;
  activeGroupEditId: NodeId | null;
  inlineRenameNodeId: NodeId | null;
  internalClipboardJson: string | null;

  // V8 Phase 4/5 Canvas-First UI & Freeform Seed state (outside Undo stack)
  showRulers: boolean;
  handPanActive: boolean;
  laceStudioMode: 'curated' | 'freeform';
  freeformRecipe: FreeformRecipe;
  laceDnaLocks: Record<GeneKey, boolean>;

  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'warning') => void;
  clearToast: () => void;
  setShortcutSheetOpen: (open: boolean) => void;
  setActiveGroupEditId: (id: NodeId | null) => void;
  setInlineRenameNodeId: (id: NodeId | null) => void;
  setShowRulers: (show: boolean) => void;
  setHandPanActive: (active: boolean) => void;
  setLaceStudioMode: (mode: 'curated' | 'freeform') => void;
  toggleLaceDnaLock: (gene: GeneKey) => void;
  rollFreeformGene: (gene: GeneKey) => void;
  updateFreeformRecipe: (partial: Partial<Pick<FreeformRecipe, 'seed' | 'density' | 'organicImperfection' | 'complexity' | 'openworkRatio'>>) => void;
  applyFreeformDnaCode: (code: string) => boolean;

  // V8 Phase 2 Scoped interaction & clipboard actions
  selectAllVisibleUnlocked: () => NodeId[];
  deselectAll: () => void;
  copySelectionToInternalClipboard: () => boolean;
  cutSelection: () => boolean;
  pasteFromInternalClipboard: () => boolean;
  ungroupSelectedNodes: () => boolean;
  arrangeSelectedNodes: (dir: ArrangeDirection) => boolean;
  nudgeSelectedNodes: (dx: number, dy: number, now?: number) => boolean;
  renameNode: (id: NodeId, name: string) => void;
  soloNodeVisibility: (id: NodeId) => void;
  setAllGroupsExpanded: (expanded: boolean) => void;
  moveNodeToSemanticGroup: (id: NodeId, role: LayerRole) => void;
  makeSymbolInstanceFromSelection: () => boolean;
  addQuickPrimitive: (
    kind: 'ground-net-fond' | 'eyelet-hole' | 'blossom-motif' | 'rect' | 'ellipse',
    atPos?: Vec2,
  ) => NodeId;

  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setSeamOffset50: (enabled: boolean) => void;
  setShowHemLine: (enabled: boolean) => void;
  setLayerDrawerOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setLaceShuiOpen: (open: boolean) => void;
  setBotanicalOpen: (open: boolean) => void;
  insertBotanicalMotif: (payload: {
    name: string;
    sourceDataUrl: string;
    width: number;
    height: number;
    extraction: BotanicalExtractionParams;
    silhouettePolygons: Vec2[][];
    vectorLayers: GeneratedSubLayer[];
    cachedColorDataUrl?: string;
    cachedElevationDataUrl?: string;
  }) => NodeId;
  applySynthesizedBotanicalLace: (scene: SynthesizedLaceScene) => void;
  bakeSelectedBotanicalMotifNode: (nodeId: NodeId) => void;
  selectLaceShuiArchetype: (archetype: LaceShuiArchetypeId, mode?: 'replace' | 'add-layer') => void;
  updateLaceShuiParams: (partial: Partial<LaceShuiParams>) => void;
  rollLaceShuiSeed: () => void;
  commitLiveLaceShui: () => void;
  bakeLaceShuiToLayers: () => void;
  renameDocument: (name: string) => void;
  setCamera2D: (camera: Camera2D) => void;
  setActiveTool: (tool: ActiveTool) => void;
  updateSnapConfig: (partial: Partial<SnapConfig>) => void;
  setShowGrid: (show: boolean) => void;
  setSelectedIds: (ids: NodeId[]) => void;
  setSelectedAnchorIds: (ids: string[]) => void;
  setCursorTilePos: (pos: Vec2 | null) => void;
  setHoveredNodeId: (id: NodeId | null) => void;
  setMarqueeRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  setSnapGuides: (guides: SnapGuide[]) => void;
  setToolDrafting: (isDrafting: boolean) => void;

  // Procedural Studio actions
  selectProceduralPreset: (presetId: ProceduralPresetId) => void;
  updateProceduralRecipe: (partial: Partial<ProceduralLaceRecipe>) => void;
  randomizeProcedural: () => void;
  mutateProcedural: () => void;
  toggleProceduralLock: (key: ProceduralLayerKey) => void;
  bakeProceduralToVector: () => void;

  // Document & Vector editing actions
  undo: () => void;
  redo: () => void;
  beginHistoryScrub: (label: string) => void;
  commitHistoryScrub: () => void;
  cancelHistoryScrub: () => void;
  addSampleMotif: (kind: SampleMotifKind) => void;
  addBlankPathLayer: () => void;
  addScallopLayer: () => void;
  addTulleLayer: () => void;
  addStampLayer: () => void;
  importSvgText: (svgText: string, name?: string) => void;
  clearCanvasToEmpty: () => void;

  duplicateSelectedNodes: () => void;
  flipSelectedNodes: (axis: 'h' | 'v') => void;
  alignSelectedCenter: () => void;
  alignSelectedNodes: (
    mode: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom' | 'tile-center',
  ) => void;
  distributeSelectedNodes: (axis: 'h' | 'v') => void;
  toggleSelectedSubtract: () => void;
  setNodeLayerRole: (id: NodeId, role: LayerRole) => void;
  updateSelectedSemantics: (partial: {
    layerRole?: LayerRole;
    knockoutBelow?: boolean;
    knockoutGapPx?: number;
    punchThroughFond?: boolean;
    eyeletBorderRing?: boolean;
  }) => void;
  offsetSelectedPath: (delta: number, joinStyle?: 'round' | 'miter') => void;
  expandSelectedOutlineToPath: () => void;
  setSelectedTaperPreset: (preset: TaperPresetId) => void;
  setSelectedCornerRadius: (radius: number) => void;
  addUserGuide: (axis: 'x' | 'y', position: number) => void;
  removeUserGuide: (id: string) => void;

  updateSymmetry: (partial: Partial<SymmetryConfig>) => void;
  setSymmetryMode: (mode: SymmetryMode) => void;
  setPatternDomain: (domain: PatternDomain) => void;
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
  updateSelectedTransform: (partial: { x?: number; y?: number; scaleX?: number; scaleY?: number; rotation?: number }) => void;
  updateSelectedDimensions: (partial: { width?: number; height?: number }) => void;
  updateSelectedAnchorPos: (partial: { x?: number; y?: number }) => void;
  updateSelectedAnchorHandleMode: (mode: HandleMode) => void;
  healDeleteSelectedAnchors: () => void;
  updateScallopParams: (id: NodeId, partial: Partial<ScallopNode['params']>) => void;
  updateTulleParams: (id: NodeId, partial: Partial<TulleNode['params']>) => void;
  updateStampParams: (id: NodeId, partial: Partial<PathStampNode['params']>) => void;
  updatePBR: (partial: Partial<PBRConfig>) => void;
  updateSkirtParams: (partial: Partial<SkirtParams>) => void;
  setSkirtDisplayMode: (mode: SkirtDisplayMode) => void;
  setCamera3DPreset: (preset: 'front-full' | 'hem-closeup' | 'backlight-sheer') => void;
  setStudioTheme: (theme: StudioThemeId) => void;
  setViewport3DChannel: (channel: Viewport3DChannel) => void;
  hydrateRecoveredDocument: () => Promise<void>;
}

function applyDocMutation(
  label: string,
  sel: NodeId[],
  mutator: (draft: Draft<DocumentState>) => void,
  coalesceKey?: string,
): void {
  if (documentStore.getHistoryManager().isTransactionActive()) {
    documentStore.updateDraft(mutator);
  } else {
    documentStore.execute(label, sel, mutator, sel, coalesceKey);
  }
}

function isPureProceduralPresetDoc(doc: DocumentState): boolean {
  if (doc.rootIds.length === 0) return false;
  if (doc.rootIds.length === 1 && doc.nodes[doc.rootIds[0]]?.type === 'procedural-laceshui') {
    return true;
  }
  const roots = doc.rootIds.map((id) => doc.nodes[id]).filter(Boolean);
  if (roots.length !== doc.rootIds.length) return false;

  const isBotanicalSynth = roots.every(
    (n) =>
      n.type === 'group' &&
      (n.name === '[Fond] Ground Net' ||
        n.name === '[Motif] Scallop & Rails' ||
        n.name === '[Motif] Botanical Clusters' ||
        n.name === '[Hole] Openwork'),
  );
  if (isBotanicalSynth) return true;

  const isComposerDoc = roots.every(
    (n) =>
      n.type === 'path' &&
      (n.name.startsWith('L1 ·') ||
        n.name.startsWith('L2 ·') ||
        n.name.startsWith('L3') ||
        n.name.startsWith('L4') ||
        n.name.startsWith('L5')),
  );
  return isComposerDoc;
}

function applyRecipeLive(recipe: ProceduralLaceRecipe, label: string, coalesceKey?: string) {
  const composed = composeProceduralLace(recipe);
  const defaults = createDefaultSymmetryConfig(composed.symmetryMode);
  const sel = useAppStore.getState().ephemeral.selectedIds;
  const domain: PatternDomain = composed.symmetryMode.startsWith('wall-') ? 'pattern-2d' : 'trim-1d';
  documentStore.execute(
    label,
    sel,
    (draft) => {
      draft.name = recipe.name;
      draft.patternDomain = domain;
      draft.tileWidth = composed.tileWidth;
      draft.tileHeight = composed.tileHeight;
      draft.rootIds = composed.rootIds;
      draft.nodes = composed.nodes;
      draft.symbolDefs = {};
      draft.symmetry.mode = composed.symmetryMode;
      draft.symmetry.previewTilesX = defaults.previewTilesX;
      draft.symmetry.previewTilesY = defaults.previewTilesY;
    },
    [],
    coalesceKey,
  );
  if (!coalesceKey) {
    useAppStore.setState((state) => ({
      fitRequestNonce: state.fitRequestNonce + 1,
    }));
  }
}

const defaultVp = createDefaultViewportState();
let toastSeq = 1;
let lastNudgeAt = 0;
let nudgeEpoch = 1;

export const useAppStore = create<AppStoreState>((set, get) => ({
  ...documentStore.getSnapshot(),
  viewport: {
    ...defaultVp,
    layerDrawerOpen: false,
    studioTheme: 'bright',
    skirtParams: {
      ...defaultVp.skirtParams,
      displayMode: 'ruffle-petticoat',
    },
  },
  ephemeral: createDefaultEphemeralState(),
  proceduralRecipe: initialRecipe,
  laceShuiOpen: false,
  laceShuiParams: initialLaceShuiParams,
  botanicalOpen: false,
  fitRequestNonce: 0,
  persistenceStatus: 'idle',
  lastSavedAt: null,
  recoveredFromStorage: false,

  contextMenu: null,
  toast: null,
  shortcutSheetOpen: false,
  activeGroupEditId: null,
  inlineRenameNodeId: null,
  internalClipboardJson: null,

  showRulers: false,
  handPanActive: false,
  laceStudioMode: 'freeform',
  freeformRecipe: initialFreeformRecipe,
  laceDnaLocks: {
    symmetry: false,
    structure: false,
    motifSpecies: false,
    rhythm: false,
    groundNet: false,
    edge: false,
    artisan: false,
  },

  openContextMenu: (contextMenu) => set({ contextMenu }),
  closeContextMenu: () => {
    if (get().contextMenu === null) return;
    set({ contextMenu: null });
  },
  showToast: (text, kind = 'info') => {
    toastSeq += 1;
    set({ toast: { id: toastSeq, text, kind } });
  },
  clearToast: () => {
    if (get().toast === null) return;
    set({ toast: null });
  },
  setShortcutSheetOpen: (shortcutSheetOpen) => set({ shortcutSheetOpen }),
  setActiveGroupEditId: (activeGroupEditId) => set({ activeGroupEditId }),
  setInlineRenameNodeId: (inlineRenameNodeId) => set({ inlineRenameNodeId }),
  setShowRulers: (showRulers) => set({ showRulers }),
  setHandPanActive: (handPanActive) => set({ handPanActive }),
  setLaceStudioMode: (laceStudioMode) => {
    set({ laceStudioMode });
    if (!get().laceShuiOpen) return;
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const curDomain = resolvePatternDomain(doc);
    if (laceStudioMode === 'freeform') {
      const curRecipe = get().freeformRecipe;
      const nextRecipe: FreeformRecipe =
        curRecipe.domain === curDomain
          ? curRecipe
          : createFreeformRecipe(curRecipe.seed, curDomain, {
              lockedGenes: curRecipe.lockedGenes,
              geneSeeds: curRecipe.geneSeeds,
              density: curRecipe.density,
              organicImperfection: curRecipe.organicImperfection,
              complexity: curRecipe.complexity,
              openworkRatio: curRecipe.openworkRatio,
            });
      const archetype: LaceShuiArchetypeId =
        curDomain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
      const base = createDefaultLaceShuiParams(archetype, nextRecipe.seed);
      const nextParams: LaceShuiParams = {
        ...base,
        floralDensity: nextRecipe.density,
        organicImperfection: nextRecipe.organicImperfection,
        vineComplexity: nextRecipe.complexity,
        freeformRecipe: nextRecipe,
      };
      const symMode = getFreeformSymmetryMode(nextRecipe);
      const symDefaults = createDefaultSymmetryConfig(symMode);
      const targetId = createNodeId('laceshui');
      set({ freeformRecipe: nextRecipe, laceShuiParams: nextParams });
      documentStore.execute(
        'Switch to Freeform Seed Mode',
        sel,
        (draft) => {
          draft.name = curDomain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim';
          draft.patternDomain = curDomain;
          draft.tileWidth = 1024;
          draft.tileHeight = curDomain === 'pattern-2d' ? 1024 : 512;
          draft.symmetry.mode = symMode;
          draft.symmetry.previewTilesX = symDefaults.previewTilesX;
          draft.symmetry.previewTilesY = symDefaults.previewTilesY;
          const freshNode = createProceduralLaceShuiNode(nextParams, curDomain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim');
          freshNode.id = targetId;
          draft.nodes = { [targetId]: freshNode };
          draft.rootIds = [targetId];
          draft.symbolDefs = {};
        },
        [targetId],
      );
      set((state) => ({
        fitRequestNonce: state.fitRequestNonce + 1,
        ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
      }));
    } else {
      const presetId: LaceShuiArchetypeId =
        curDomain === 'pattern-2d' ? 'pat2d-baroque-damask' : 'trim-raschel-lotus';
      get().selectLaceShuiArchetype(presetId, 'replace');
    }
  },
  toggleLaceDnaLock: (gene) =>
    set((state) => {
      const nextRecipe = toggleGeneLock(state.freeformRecipe, gene);
      const nextLocks = {
        symmetry: Boolean(nextRecipe.lockedGenes.symmetry),
        structure: Boolean(nextRecipe.lockedGenes.structure),
        motifSpecies: Boolean(nextRecipe.lockedGenes.motifSpecies),
        rhythm: Boolean(nextRecipe.lockedGenes.rhythm),
        groundNet: Boolean(nextRecipe.lockedGenes.groundNet),
        edge: Boolean(nextRecipe.lockedGenes.edge),
        artisan: Boolean(nextRecipe.lockedGenes.artisan),
      };
      const nextParams =
        state.laceShuiParams.archetype === 'freeform-trim-1d' ||
        state.laceShuiParams.archetype === 'freeform-pattern-2d'
          ? { ...state.laceShuiParams, freeformRecipe: nextRecipe }
          : state.laceShuiParams;
      return { freeformRecipe: nextRecipe, laceDnaLocks: nextLocks, laceShuiParams: nextParams };
    }),
  rollFreeformGene: (gene) => {
    const curRecipe = get().freeformRecipe;
    const nextRecipe = rollSingleGene(curRecipe, gene);
    const archetype: LaceShuiArchetypeId =
      nextRecipe.domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
    const base =
      get().laceShuiParams.archetype === archetype
        ? get().laceShuiParams
        : createDefaultLaceShuiParams(archetype, nextRecipe.seed);
    const nextParams: LaceShuiParams = {
      ...base,
      archetype,
      seed: nextRecipe.seed,
      floralDensity: nextRecipe.density,
      organicImperfection: nextRecipe.organicImperfection,
      vineComplexity: nextRecipe.complexity,
      freeformRecipe: nextRecipe,
    };
    const symMode = getFreeformSymmetryMode(nextRecipe);
    const symDefaults = createDefaultSymmetryConfig(symMode);
    set({ laceStudioMode: 'freeform', freeformRecipe: nextRecipe, laceShuiParams: nextParams });

    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const existingLs = Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
    const targetId = existingLs?.id ?? createNodeId('laceshui');
    documentStore.execute(
      `Roll DNA Gene: ${gene}`,
      sel,
      (draft) => {
        draft.patternDomain = nextRecipe.domain;
        draft.tileWidth = 1024;
        draft.tileHeight = nextRecipe.domain === 'pattern-2d' ? 1024 : 512;
        draft.symmetry.mode = symMode;
        draft.symmetry.previewTilesX = symDefaults.previewTilesX;
        draft.symmetry.previewTilesY = symDefaults.previewTilesY;
        const cur = draft.nodes[targetId];
        if (cur && cur.type === 'procedural-laceshui') {
          cur.params = { ...nextParams };
        } else {
          const freshNode = createProceduralLaceShuiNode(nextParams, nextRecipe.domain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim');
          freshNode.id = targetId;
          draft.nodes[targetId] = freshNode;
          draft.rootIds.push(targetId);
        }
      },
      [targetId],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
    }));
  },
  updateFreeformRecipe: (partial) => {
    const curRecipe = get().freeformRecipe;
    const nextRecipeBase =
      typeof partial.seed === 'number' && Number.isFinite(partial.seed)
        ? setMasterSeedPreservingLocks(curRecipe, partial.seed)
        : curRecipe;
    const clamp01 = (v: number | undefined, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb;
    const nextRecipe: FreeformRecipe = {
      ...nextRecipeBase,
      density: clamp01(partial.density, nextRecipeBase.density),
      organicImperfection: clamp01(partial.organicImperfection, nextRecipeBase.organicImperfection),
      complexity: clamp01(partial.complexity, nextRecipeBase.complexity),
      openworkRatio: clamp01(partial.openworkRatio, nextRecipeBase.openworkRatio),
    };
    const archetype: LaceShuiArchetypeId =
      nextRecipe.domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
    const base =
      get().laceShuiParams.archetype === archetype
        ? get().laceShuiParams
        : createDefaultLaceShuiParams(archetype, nextRecipe.seed);
    const nextParams: LaceShuiParams = {
      ...base,
      archetype,
      seed: nextRecipe.seed,
      floralDensity: nextRecipe.density,
      organicImperfection: nextRecipe.organicImperfection,
      vineComplexity: nextRecipe.complexity,
      freeformRecipe: nextRecipe,
    };
    const symMode = getFreeformSymmetryMode(nextRecipe);
    const symDefaults = createDefaultSymmetryConfig(symMode);
    set({ laceStudioMode: 'freeform', freeformRecipe: nextRecipe, laceShuiParams: nextParams });

    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const existingLs = Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
    const targetId = existingLs?.id ?? createNodeId('laceshui');
    const mutate = (draft: Draft<DocumentState>) => {
      draft.patternDomain = nextRecipe.domain;
      draft.symmetry.mode = symMode;
      draft.symmetry.previewTilesX = symDefaults.previewTilesX;
      draft.symmetry.previewTilesY = symDefaults.previewTilesY;
      const cur = draft.nodes[targetId];
      if (cur && cur.type === 'procedural-laceshui') {
        cur.params = { ...nextParams };
      } else {
        const freshNode = createProceduralLaceShuiNode(nextParams, nextRecipe.domain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim');
        freshNode.id = targetId;
        draft.nodes[targetId] = freshNode;
        draft.rootIds.push(targetId);
      }
    };
    if (documentStore.getHistoryManager().isTransactionActive()) {
      documentStore.updateDraft(mutate);
    } else {
      documentStore.execute('Update Freeform Recipe', sel, mutate, [targetId], 'laceshui:freeform');
    }
  },
  applyFreeformDnaCode: (code) => {
    const decoded = decodeFreeformDNA(code);
    if (!decoded) return false;
    const archetype: LaceShuiArchetypeId =
      decoded.domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
    const base = createDefaultLaceShuiParams(archetype, decoded.seed);
    const nextParams: LaceShuiParams = {
      ...base,
      floralDensity: decoded.density,
      organicImperfection: decoded.organicImperfection,
      vineComplexity: decoded.complexity,
      freeformRecipe: decoded,
    };
    const nextLocks = {
      symmetry: Boolean(decoded.lockedGenes.symmetry),
      structure: Boolean(decoded.lockedGenes.structure),
      motifSpecies: Boolean(decoded.lockedGenes.motifSpecies),
      rhythm: Boolean(decoded.lockedGenes.rhythm),
      groundNet: Boolean(decoded.lockedGenes.groundNet),
      edge: Boolean(decoded.lockedGenes.edge),
      artisan: Boolean(decoded.lockedGenes.artisan),
    };
    const symMode = getFreeformSymmetryMode(decoded);
    const symDefaults = createDefaultSymmetryConfig(symMode);
    const targetId = createNodeId('laceshui');
    const sel = get().ephemeral.selectedIds;
    set({
      laceStudioMode: 'freeform',
      freeformRecipe: decoded,
      laceDnaLocks: nextLocks,
      laceShuiParams: nextParams,
    });
    documentStore.execute(
      `Apply Seed DNA #${decoded.seed}`,
      sel,
      (draft) => {
        draft.patternDomain = decoded.domain;
        draft.tileWidth = 1024;
        draft.tileHeight = decoded.domain === 'pattern-2d' ? 1024 : 512;
        draft.symmetry.mode = symMode;
        draft.symmetry.previewTilesX = symDefaults.previewTilesX;
        draft.symmetry.previewTilesY = symDefaults.previewTilesY;
        const freshNode = createProceduralLaceShuiNode(
          nextParams,
          decoded.domain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim',
        );
        freshNode.id = targetId;
        draft.nodes = { [targetId]: freshNode };
        draft.rootIds = [targetId];
        draft.symbolDefs = {};
      },
      [targetId],
    );
    set((state) => ({
      fitRequestNonce: state.fitRequestNonce + 1,
      ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
    }));
    return true;
  },

  selectAllVisibleUnlocked: () => {
    const doc = documentStore.getDocument();
    const activeGrpId = get().activeGroupEditId;
    const activeGrp = activeGrpId ? doc.nodes[activeGrpId] : null;
    const candidateIds =
      activeGrp && activeGrp.type === 'group' ? activeGrp.childIds : doc.rootIds;
    const next = candidateIds.filter((id) => {
      const n = doc.nodes[id];
      return Boolean(n && n.visible && !n.locked);
    });
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: next,
        selectedAnchorIds: [],
      },
    }));
    return next;
  },

  deselectAll: () => {
    const cur = get().ephemeral;
    if (cur.selectedIds.length === 0 && cur.selectedAnchorIds.length === 0) return;
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [],
        selectedAnchorIds: [],
      },
    }));
  },

  copySelectionToInternalClipboard: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds.filter((id) => Boolean(doc.nodes[id]));
    if (sel.length === 0) return false;
    const collect = (id: NodeId, out: SceneNode[]) => {
      const node = doc.nodes[id];
      if (!node) return;
      out.push(node);
      if (node.type === 'group') {
        for (const cid of node.childIds) collect(cid, out);
      }
    };
    const nodes: SceneNode[] = [];
    for (const id of sel) collect(id, nodes);
    const payload = JSON.stringify({
      version: 1,
      rootIds: sel,
      nodes,
    });
    set({ internalClipboardJson: payload });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void copySelectionToSystemClipboard(doc, sel);
    }
    return true;
  },

  cutSelection: () => {
    const ok = get().copySelectionToInternalClipboard();
    if (!ok) return false;
    get().deleteSelectedNodes();
    return true;
  },

  pasteFromInternalClipboard: () => {
    const raw = get().internalClipboardJson;
    if (!raw) return false;
    const doc = documentStore.getDocument();
    const parsed = parseClipboardContent(
      { laceJson: raw },
      doc.tileWidth,
      doc.tileHeight,
    );
    if (!parsed || parsed.rootIds.length === 0) return false;

    const selBefore = get().ephemeral.selectedIds;
    const idMap = new Map<NodeId, NodeId>();
    for (const n of parsed.nodes) {
      idMap.set(n.id, createNodeId(n.type === 'group' ? 'grp' : 'node'));
    }
    const newRootIds = parsed.rootIds
      .map((id) => idMap.get(id))
      .filter((id): id is NodeId => Boolean(id));
    const offset = 16;

    documentStore.execute(
      'Paste Selection',
      selBefore,
      (draft) => {
        for (const orig of parsed.nodes) {
          const newId = idMap.get(orig.id);
          if (!newId) continue;
          const clone = JSON.parse(JSON.stringify(orig)) as SceneNode;
          clone.id = newId;
          clone.parentId = orig.parentId ? (idMap.get(orig.parentId) ?? null) : null;
          if (clone.type === 'group') {
            clone.childIds = clone.childIds
              .map((cid) => idMap.get(cid))
              .filter((cid): cid is NodeId => Boolean(cid));
          } else if (clone.type === 'path') {
            clone.anchors = clone.anchors.map((a) => ({ ...a, id: createNodeId('anc') }));
            if (clone.subPaths) {
              clone.subPaths = clone.subPaths.map((sp) => ({
                ...sp,
                anchors: sp.anchors.map((a) => ({ ...a, id: createNodeId('anc') })),
              }));
            }
          }
          if (!clone.parentId) {
            clone.transform.x = (clone.transform.x + offset) % Math.max(1, draft.tileWidth);
            clone.transform.y = (clone.transform.y + offset) % Math.max(1, draft.tileHeight);
          }
          draft.nodes[newId] = clone;
        }
        draft.rootIds.push(...newRootIds);
      },
      newRootIds,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: newRootIds, selectedAnchorIds: [] },
    }));
    return true;
  },

  ungroupSelectedNodes: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const groupIds = sel.filter((id) => doc.nodes[id]?.type === 'group');
    if (groupIds.length === 0) return false;

    const releasedIds: NodeId[] = [];
    documentStore.execute(
      'Ungroup Selection',
      sel,
      (draft) => {
        for (const gid of groupIds) {
          const grp = draft.nodes[gid];
          if (!grp || grp.type !== 'group') continue;
          const parentArr =
            grp.parentId && draft.nodes[grp.parentId]?.type === 'group'
              ? (draft.nodes[grp.parentId] as GroupNode).childIds
              : draft.rootIds;
          const idx = parentArr.indexOf(gid);
          const validChildren: NodeId[] = [];
          for (const cid of grp.childIds) {
            const child = draft.nodes[cid];
            if (!child) continue;
            child.parentId = grp.parentId;
            child.transform.x += grp.transform.x;
            child.transform.y += grp.transform.y;
            validChildren.push(cid);
            releasedIds.push(cid);
          }
          if (idx >= 0) {
            parentArr.splice(idx, 1, ...validChildren);
          } else {
            parentArr.push(...validChildren);
          }
          delete draft.nodes[gid];
        }
      },
      releasedIds,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: releasedIds, selectedAnchorIds: [] },
    }));
    return true;
  },

  arrangeSelectedNodes: (dir) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds.filter((id) => Boolean(doc.nodes[id]));
    if (sel.length === 0) return false;

    let changed = false;
    documentStore.execute(
      `Arrange ${dir}`,
      sel,
      (draft) => {
        const reorderArray = (arr: NodeId[]) => {
          const selectedSet = new Set(sel.filter((id) => arr.includes(id)));
          if (selectedSet.size === 0) return;
          const before = arr.join('|');
          if (dir === 'front') {
            const rest = arr.filter((id) => !selectedSet.has(id));
            const picked = arr.filter((id) => selectedSet.has(id));
            arr.splice(0, arr.length, ...rest, ...picked);
          } else if (dir === 'back') {
            const rest = arr.filter((id) => !selectedSet.has(id));
            const picked = arr.filter((id) => selectedSet.has(id));
            arr.splice(0, arr.length, ...picked, ...rest);
          } else if (dir === 'forward') {
            for (let i = arr.length - 2; i >= 0; i--) {
              if (selectedSet.has(arr[i]) && !selectedSet.has(arr[i + 1])) {
                const tmp = arr[i];
                arr[i] = arr[i + 1];
                arr[i + 1] = tmp;
              }
            }
          } else if (dir === 'backward') {
            for (let i = 1; i < arr.length; i++) {
              if (selectedSet.has(arr[i]) && !selectedSet.has(arr[i - 1])) {
                const tmp = arr[i];
                arr[i] = arr[i - 1];
                arr[i - 1] = tmp;
              }
            }
          }
          if (arr.join('|') !== before) changed = true;
        };

        reorderArray(draft.rootIds);
        for (const node of Object.values(draft.nodes)) {
          if (node.type === 'group') {
            reorderArray(node.childIds);
          }
        }
      },
      sel,
    );
    return changed;
  },

  nudgeSelectedNodes: (dx, dy, now = Date.now()) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds.filter((id) => {
      const n = doc.nodes[id];
      return Boolean(n && !n.locked);
    });
    if (sel.length === 0 || (dx === 0 && dy === 0)) return false;

    if (now - lastNudgeAt > 300) {
      nudgeEpoch += 1;
    }
    lastNudgeAt = now;
    const key = `nudge-${nudgeEpoch}`;

    documentStore.execute(
      'Nudge Selection',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (n && !n.locked) {
            n.transform.x += dx;
            n.transform.y += dy;
          }
        }
      },
      sel,
      key,
      now,
    );
    return true;
  },

  renameNode: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const doc = documentStore.getDocument();
    if (!doc.nodes[id] || doc.nodes[id].name === trimmed) return;
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Rename Layer',
      sel,
      (draft) => {
        if (draft.nodes[id]) {
          draft.nodes[id].name = trimmed;
        }
      },
      sel,
    );
  },

  soloNodeVisibility: (id) => {
    const doc = documentStore.getDocument();
    if (!doc.nodes[id]) return;
    const sel = get().ephemeral.selectedIds;
    const isAlreadySolo = doc.rootIds.every((rid) =>
      rid === id ? Boolean(doc.nodes[rid]?.visible) : !doc.nodes[rid]?.visible,
    );
    documentStore.execute(
      isAlreadySolo ? 'Restore Layer Visibility' : 'Solo Layer',
      sel,
      (draft) => {
        for (const rid of draft.rootIds) {
          const n = draft.nodes[rid];
          if (n) {
            n.visible = isAlreadySolo ? true : rid === id;
          }
        }
      },
      sel,
    );
  },

  setAllGroupsExpanded: (expanded) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      expanded ? 'Expand All Groups' : 'Collapse All Groups',
      sel,
      (draft) => {
        for (const n of Object.values(draft.nodes)) {
          if (n.type === 'group') {
            n.expanded = expanded;
          }
        }
      },
      sel,
    );
  },

  moveNodeToSemanticGroup: (id, role) => {
    const doc = documentStore.getDocument();
    if (!doc.nodes[id]) return;
    const labelMap: Record<LayerRole, string> = {
      fond: '[Fond] Ground Net',
      motif: '[Motif] Primary',
      hole: '[Hole] Openwork',
    };
    const targetName = labelMap[role];
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      `Move to ${targetName}`,
      sel,
      (draft) => {
        const node = draft.nodes[id];
        if (!node) return;
        node.layerRole = role;
        node.booleanOp = role === 'hole' ? 'subtract' : 'add';
        node.knockoutBelow = role === 'motif';
        node.punchThroughFond = role === 'hole';

        let grp = Object.values(draft.nodes).find(
          (n): n is GroupNode => n.type === 'group' && n.name === targetName,
        );
        if (!grp) {
          const gid = createNodeId('grp');
          grp = {
            id: gid,
            type: 'group',
            name: targetName,
            parentId: null,
            visible: true,
            locked: false,
            booleanOp: 'add',
            layerRole: role,
            knockoutBelow: role === 'motif',
            punchThroughFond: role === 'hole',
            transform: createIdentityTransform(),
            style: createDefaultStyle(),
            childIds: [],
            expanded: true,
          };
          draft.nodes[gid] = grp;
          if (role === 'fond') {
            draft.rootIds.unshift(gid);
          } else {
            draft.rootIds.push(gid);
          }
        }
        if (grp.id === id) return;
        // Remove from previous parent
        if (node.parentId && draft.nodes[node.parentId]?.type === 'group') {
          const prevGrp = draft.nodes[node.parentId] as GroupNode;
          prevGrp.childIds = prevGrp.childIds.filter((cid) => cid !== id);
        } else {
          draft.rootIds = draft.rootIds.filter((rid) => rid !== id);
        }
        node.parentId = grp.id;
        if (!grp.childIds.includes(id)) {
          grp.childIds.push(id);
        }
      },
      [id],
    );
  },

  makeSymbolInstanceFromSelection: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length !== 1) return false;
    const node = doc.nodes[sel[0]];
    if (!node || node.type !== 'path' || node.sourceSymbolId) return false;
    const subPaths = [
      { closed: node.closed, anchors: node.anchors },
      ...(node.subPaths ?? []),
    ];
    if (subPaths.every((sp) => sp.anchors.length === 0)) return false;

    const bbox = getBBoxForNodes(doc, [node.id]);
    const w = isEmptyBBox(bbox) ? 100 : Math.max(1, bbox.maxX - bbox.minX);
    const h = isEmptyBBox(bbox) ? 100 : Math.max(1, bbox.maxY - bbox.minY);
    const symId = createNodeId('sym');

    documentStore.execute(
      'Make Symbol Instance',
      sel,
      (draft) => {
        if (!draft.symbolDefs) draft.symbolDefs = {};
        draft.symbolDefs[symId] = {
          id: symId,
          width: w,
          height: h,
          subPaths: JSON.parse(JSON.stringify(subPaths)),
        };
        const target = draft.nodes[node.id];
        if (target && target.type === 'path') {
          target.sourceSymbolId = symId;
        }
      },
      sel,
    );
    return true;
  },

  addQuickPrimitive: (kind, atPos) => {
    const doc = documentStore.getDocument();
    const cx = atPos ? atPos.x : doc.tileWidth * 0.5;
    const cy = atPos ? atPos.y : doc.tileHeight * 0.5;
    let createdId = '';

    if (kind === 'ground-net-fond') {
      const tulle = createDefaultTulleNode(null);
      tulle.layerRole = 'fond';
      tulle.knockoutBelow = false;
      createdId = tulle.id;
      documentStore.execute('Add Ground Net Fond', [createdId], (draft) => {
        draft.nodes[createdId] = tulle;
        draft.rootIds.unshift(createdId);
      });
    } else if (kind === 'eyelet-hole') {
      const hole = createSampleMotifNode('eyelet', cx, cy);
      hole.name = 'Eyelet Hole';
      hole.layerRole = 'hole';
      hole.booleanOp = 'subtract';
      hole.punchThroughFond = true;
      createdId = hole.id;
      documentStore.execute('Add Eyelet Hole', [createdId], (draft) => {
        draft.nodes[createdId] = hole;
        draft.rootIds.push(createdId);
      });
    } else if (kind === 'blossom-motif') {
      const motif = createSampleMotifNode('petal', cx, cy);
      motif.name = 'Blossom Motif';
      motif.layerRole = 'motif';
      motif.knockoutBelow = true;
      createdId = motif.id;
      documentStore.execute('Add Blossom Motif', [createdId], (draft) => {
        draft.nodes[createdId] = motif;
        draft.rootIds.push(createdId);
      });
    } else if (kind === 'rect') {
      const id = createNodeId('rect');
      createdId = id;
      const anchors = buildRectAnchors(cx - 60, cy - 40, 120, 80, 0);
      documentStore.execute('Add Rectangle', [id], (draft) => {
        draft.nodes[id] = {
          id,
          type: 'path',
          name: 'Rectangle',
          parentId: null,
          visible: true,
          locked: false,
          booleanOp: 'add',
          layerRole: 'motif',
          knockoutBelow: true,
          transform: createIdentityTransform(),
          style: createDefaultStyle({ fillEnabled: true, strokeEnabled: true, strokeWidth: 2 }),
          closed: true,
          anchors,
        };
        draft.rootIds.push(id);
      });
    } else {
      const id = createNodeId('ellipse');
      createdId = id;
      const r = 48;
      const k = r * 0.55228475;
      documentStore.execute('Add Ellipse', [id], (draft) => {
        draft.nodes[id] = {
          id,
          type: 'path',
          name: 'Ellipse',
          parentId: null,
          visible: true,
          locked: false,
          booleanOp: 'add',
          layerRole: 'motif',
          knockoutBelow: true,
          transform: createIdentityTransform(),
          style: createDefaultStyle({ fillEnabled: true, strokeEnabled: true, strokeWidth: 2 }),
          closed: true,
          anchors: [
            { id: createNodeId('anc'), pos: { x: cx, y: cy - r }, handleIn: { x: -k, y: 0 }, handleOut: { x: k, y: 0 }, mode: 'mirrored' },
            { id: createNodeId('anc'), pos: { x: cx + r, y: cy }, handleIn: { x: 0, y: -k }, handleOut: { x: 0, y: k }, mode: 'mirrored' },
            { id: createNodeId('anc'), pos: { x: cx, y: cy + r }, handleIn: { x: k, y: 0 }, handleOut: { x: -k, y: 0 }, mode: 'mirrored' },
            { id: createNodeId('anc'), pos: { x: cx - r, y: cy }, handleIn: { x: 0, y: k }, handleOut: { x: 0, y: -k }, mode: 'mirrored' },
          ],
        };
        draft.rootIds.push(id);
      });
    }

    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [createdId], selectedAnchorIds: [] },
    }));
    return createdId;
  },

  setWorkspaceMode: (mode) => {
    set((state) => ({
      laceShuiOpen: mode === '3d-lookdev' ? false : state.laceShuiOpen,
      botanicalOpen: mode === '3d-lookdev' ? false : state.botanicalOpen,
      viewport: {
        ...state.viewport,
        workspaceMode: mode,
      },
      ephemeral: {
        ...state.ephemeral,
        snapGuides: [],
        marqueeRect: null,
      },
    }));
  },

  setSeamOffset50: (enabled) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        seamOffset50: enabled,
      },
    }));
  },

  setShowHemLine: (enabled) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        showHemLine: enabled,
      },
    }));
  },

  setLayerDrawerOpen: (open) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        layerDrawerOpen: open,
      },
    }));
  },

  setInspectorOpen: (open) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        inspectorOpen: open,
      },
    }));
  },

  setLaceShuiOpen: (open) => {
    const doc = documentStore.getDocument();
    const existingLs = Object.values(doc.nodes).find(
      (n) => n.type === 'procedural-laceshui',
    );
    const shouldSyncFreeform =
      open &&
      get().laceStudioMode === 'freeform' &&
      doc.rootIds.length === 1 &&
      existingLs?.type === 'procedural-laceshui' &&
      existingLs.params.archetype !== 'freeform-trim-1d' &&
      existingLs.params.archetype !== 'freeform-pattern-2d';

    set((state) => ({
      laceShuiOpen: open,
      botanicalOpen: open ? false : state.botanicalOpen,
      viewport: open
        ? {
            ...state.viewport,
            workspaceMode:
              state.viewport.workspaceMode === '3d-lookdev'
                ? '2d-design'
                : state.viewport.workspaceMode,
            inspectorOpen: true,
          }
        : state.viewport,
      laceShuiParams:
        open && existingLs && existingLs.type === 'procedural-laceshui'
          ? { ...existingLs.params }
          : state.laceShuiParams,
    }));

    if (shouldSyncFreeform) {
      get().setLaceStudioMode('freeform');
    }
  },

  setBotanicalOpen: (open) => {
    set((state) => ({
      botanicalOpen: open,
      laceShuiOpen: open ? false : state.laceShuiOpen,
      viewport: open
        ? {
            ...state.viewport,
            workspaceMode:
              state.viewport.workspaceMode === '3d-lookdev'
                ? '2d-design'
                : state.viewport.workspaceMode,
            inspectorOpen: true,
          }
        : state.viewport,
    }));
  },

  insertBotanicalMotif: (payload) => {
    const id = createNodeId('botanical');
    const doc = documentStore.getDocument();
    const targetH = Math.min(doc.tileHeight * 0.72, doc.tileWidth * 0.55);
    const scale = targetH / Math.max(1, payload.height);
    const scaledW = payload.width * scale;
    const scaledH = payload.height * scale;
    const tx = (doc.tileWidth - scaledW) * 0.5;
    const ty = (doc.tileHeight - scaledH) * 0.5;

    const node: BotanicalMotifNode = {
      id,
      type: 'botanical-motif',
      name: payload.name,
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      layerRole: 'motif',
      knockoutBelow:
        payload.extraction.extractionMode === 'lace-thread' || !payload.extraction.transparentBg,
      knockoutGapPx: 2,
      punchThroughFond: false,
      transform: {
        x: tx,
        y: ty,
        rotation: 0,
        scaleX: scale,
        scaleY: scale,
      },
      style: createDefaultStyle({
        fillEnabled: true,
        fillColor:
          payload.extraction.extractionMode === 'engrave-bw' && !payload.extraction.transparentBg
            ? '#141414'
            : (doc.pbr.baseColorHex || '#F5F0E6'),
        strokeEnabled: false,
        elevation: 0.85,
      }),
      sourceDataUrl: payload.sourceDataUrl,
      extraction: { ...payload.extraction },
      cachedColorDataUrl: payload.cachedColorDataUrl,
      cachedElevationDataUrl: payload.cachedElevationDataUrl,
      cachedSilhouettePolygon: payload.silhouettePolygons,
      cachedVectorLayers: payload.vectorLayers,
      width: payload.width,
      height: payload.height,
    };

    documentStore.execute(`Insert ${payload.name}`, [id], (draft) => {
      draft.nodes[id] = node;
      draft.rootIds.push(id);
    });
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [id],
        selectedAnchorIds: [],
      },
    }));
    return id;
  },

  applySynthesizedBotanicalLace: (scene) => {
    documentStore.execute(
      'Synthesize Botanical Lace',
      scene.rootIds.slice(-1),
      (draft) => {
      draft.patternDomain = scene.patternDomain;
      draft.tileWidth = scene.tileWidth;
      draft.tileHeight = scene.tileHeight;
      draft.symmetry.mode = scene.symmetryMode;
      draft.symmetry.previewTilesX = scene.patternDomain === 'pattern-2d' ? 3 : 5;
      draft.symmetry.previewTilesY = scene.patternDomain === 'pattern-2d' ? 3 : 1;
      draft.rootIds = [...scene.rootIds];
      draft.nodes = { ...scene.nodes };
      draft.symbolDefs = scene.symbolDefs ? { ...scene.symbolDefs } : {};
    });
    set((state) => ({
      fitRequestNonce: state.fitRequestNonce + 1,
      ephemeral: {
        ...state.ephemeral,
        selectedIds: scene.rootIds.slice(-1),
        selectedAnchorIds: [],
      },
    }));
  },

  bakeSelectedBotanicalMotifNode: (nodeId) => {
    const doc = documentStore.getDocument();
    const target = doc.nodes[nodeId];
    if (!target || target.type !== 'botanical-motif') return;
    const layers = target.cachedVectorLayers ?? [];
    if (layers.length === 0) return;

    documentStore.execute(`Bake ${target.name} to Layers`, [nodeId], (draft) => {
      const grpId = createNodeId('grp');
      const childIds: NodeId[] = [];
      for (const layer of layers) {
        if (layer.subPaths.length === 0) continue;
        const pid = createNodeId('path');
        const first = layer.subPaths[0];
        const role: LayerRole =
          layer.semanticRole ?? (layer.booleanOp === 'subtract' ? 'hole' : 'motif');
        draft.nodes[pid] = {
          id: pid,
          type: 'path',
          name: layer.name,
          parentId: grpId,
          visible: true,
          locked: false,
          booleanOp: role === 'hole' ? 'subtract' : 'add',
          layerRole: role,
          knockoutBelow: role === 'motif' ? layer.knockoutBelow === true : false,
          knockoutGapPx: layer.knockoutGapPx ?? 0,
          punchThroughFond: layer.punchThroughFond ?? role === 'hole',
          transform: createIdentityTransform(),
          style: createDefaultStyle({
            fillEnabled: layer.fillEnabled,
            fillColor: layer.fillColor,
            fillOpacity: layer.fillOpacity ?? 1,
            strokeEnabled: layer.strokeEnabled,
            strokeColor: layer.strokeColor,
            strokeWidth: layer.strokeWidth,
            elevation: layer.elevation,
            threadRoundness: layer.threadRoundness,
          }),
          closed: first.closed,
          anchors: first.anchors,
          subPaths: layer.subPaths.length > 1 ? layer.subPaths.slice(1) : undefined,
        };
        childIds.push(pid);
      }

      const grp: GroupNode = {
        id: grpId,
        type: 'group',
        name: `${target.name} (Baked)`,
        parentId: target.parentId,
        visible: target.visible,
        locked: target.locked,
        booleanOp: target.booleanOp,
        layerRole: target.layerRole ?? 'motif',
        knockoutBelow: target.knockoutBelow ?? true,
        knockoutGapPx: target.knockoutGapPx ?? 0,
        punchThroughFond: target.punchThroughFond ?? false,
        transform: { ...target.transform },
        style: { ...target.style },
        childIds,
        expanded: true,
      };
      draft.nodes[grpId] = grp;

      const rIdx = draft.rootIds.indexOf(nodeId);
      if (rIdx >= 0) {
        draft.rootIds.splice(rIdx, 1, grpId);
      } else {
        draft.rootIds.push(grpId);
      }
      delete draft.nodes[nodeId];
    });
  },

  selectLaceShuiArchetype: (archetype, mode = 'replace') => {
    const prev = get().laceShuiParams;
    const next = createDefaultLaceShuiParams(archetype, prev.seed);
    const meta = getPresetDomainMeta(archetype);
    set({ laceShuiParams: next });

    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const existingLs = Object.values(doc.nodes).find(
      (n) => n.type === 'procedural-laceshui',
    );
    const targetId =
      mode === 'replace'
        ? createNodeId('laceshui')
        : createNodeId('laceshui');
    const symDefaults = createDefaultSymmetryConfig(meta.defaultSymmetryMode);

    documentStore.execute(
      `Lace-Shui Preset: ${meta.name}`,
      sel,
      (draft) => {
        if (mode === 'replace') {
          draft.name = meta.name;
          draft.patternDomain = meta.domain;
          draft.tileWidth = meta.tileWidth;
          draft.tileHeight = meta.tileHeight;
          draft.symmetry.mode = meta.defaultSymmetryMode;
          draft.symmetry.previewTilesX = symDefaults.previewTilesX;
          draft.symmetry.previewTilesY = symDefaults.previewTilesY;
          const freshNode = createProceduralLaceShuiNode(next, meta.name);
          freshNode.id = targetId;
          draft.nodes = { [targetId]: freshNode };
          draft.rootIds = [targetId];
          draft.symbolDefs = {};
        } else {
          // Add as Layer: keep existing layers intact, append a fresh procedural layer
          void existingLs;
          const freshNode = createProceduralLaceShuiNode(next, meta.name);
          freshNode.id = targetId;
          draft.nodes[targetId] = freshNode;
          draft.rootIds.push(targetId);
        }
      },
      [targetId],
    );
    set((state) => {
      const curDisplay = state.viewport.skirtParams.displayMode ?? 'ruffle-petticoat';
      const nextDisplay: SkirtDisplayMode =
        mode === 'add-layer'
          ? curDisplay
          : meta.domain === 'pattern-2d'
            ? curDisplay === 'draped-fabric'
              ? 'draped-fabric'
              : 'full-skirt'
            : curDisplay === 'full-skirt' || curDisplay === 'draped-fabric'
              ? 'ruffle-petticoat'
              : curDisplay;
      return {
        fitRequestNonce: mode === 'replace' ? state.fitRequestNonce + 1 : state.fitRequestNonce,
        viewport: {
          ...state.viewport,
          showHemLine: mode === 'replace' ? meta.domain === 'trim-1d' : state.viewport.showHemLine,
          skirtParams: {
            ...state.viewport.skirtParams,
            displayMode: nextDisplay,
          },
        },
        ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
      };
    });
  },

  updateLaceShuiParams: (partial) => {
    const next: LaceShuiParams = { ...get().laceShuiParams, ...partial };
    const meta = getPresetDomainMeta(next.archetype);
    set({ laceShuiParams: next });

    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const selectedLs = sel
      .map((id) => doc.nodes[id])
      .find((n) => n && n.type === 'procedural-laceshui');
    const existingLs =
      selectedLs ??
      Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
    const targetId = existingLs?.id ?? createNodeId('laceshui');
    const keepSymMode =
      meta.domain === 'pattern-2d'
        ? doc.symmetry.mode.startsWith('wall-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode
        : doc.symmetry.mode.startsWith('frieze-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode;
    const symDefaults = createDefaultSymmetryConfig(keepSymMode);

    const mutate = (draft: Draft<DocumentState>) => {
      draft.patternDomain = meta.domain;
      draft.symmetry.mode = keepSymMode;
      draft.symmetry.previewTilesX = symDefaults.previewTilesX;
      draft.symmetry.previewTilesY = symDefaults.previewTilesY;
      const cur = draft.nodes[targetId];
      if (cur && cur.type === 'procedural-laceshui') {
        cur.params = { ...next };
      } else {
        const freshNode = createProceduralLaceShuiNode(next, meta.name);
        freshNode.id = targetId;
        draft.nodes[targetId] = freshNode;
        draft.rootIds.push(targetId);
      }
    };

    if (documentStore.getHistoryManager().isTransactionActive()) {
      documentStore.updateDraft(mutate);
    } else {
      documentStore.execute(
        'Update Lace-Shui Parameters',
        sel,
        mutate,
        [targetId],
        'laceshui:params',
      );
    }
  },

  rollLaceShuiSeed: () => {
    const mode = get().laceStudioMode;
    if (mode === 'freeform') {
      const nextRecipe = rollUnlockedGenes(get().freeformRecipe);
      const archetype: LaceShuiArchetypeId =
        nextRecipe.domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
      const base =
        get().laceShuiParams.archetype === archetype
          ? get().laceShuiParams
          : createDefaultLaceShuiParams(archetype, nextRecipe.seed);
      const nextParams: LaceShuiParams = {
        ...base,
        archetype,
        seed: nextRecipe.seed,
        floralDensity: nextRecipe.density,
        organicImperfection: nextRecipe.organicImperfection,
        vineComplexity: nextRecipe.complexity,
        freeformRecipe: nextRecipe,
      };
      const symMode = getFreeformSymmetryMode(nextRecipe);
      const symDefaults = createDefaultSymmetryConfig(symMode);
      set({ freeformRecipe: nextRecipe, laceShuiParams: nextParams });

      const doc = documentStore.getDocument();
      const sel = get().ephemeral.selectedIds;
      const existingLs = Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
      const targetId = existingLs?.id ?? createNodeId('laceshui');
      documentStore.execute(
        `Roll Freeform Seed #${nextRecipe.seed}`,
        sel,
        (draft) => {
          draft.patternDomain = nextRecipe.domain;
          draft.tileWidth = 1024;
          draft.tileHeight = nextRecipe.domain === 'pattern-2d' ? 1024 : 512;
          draft.symmetry.mode = symMode;
          draft.symmetry.previewTilesX = symDefaults.previewTilesX;
          draft.symmetry.previewTilesY = symDefaults.previewTilesY;
          const cur = draft.nodes[targetId];
          if (cur && cur.type === 'procedural-laceshui') {
            cur.params = { ...nextParams };
          } else {
            const freshNode = createProceduralLaceShuiNode(
              nextParams,
              nextRecipe.domain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim',
            );
            freshNode.id = targetId;
            draft.nodes[targetId] = freshNode;
            draft.rootIds.push(targetId);
          }
        },
        [targetId],
      );
      set((state) => ({
        ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
      }));
      return;
    }

    const curParams = get().laceShuiParams;
    const nextSeed = ((curParams.seed * 1664525 + 1013904223) >>> 0) % 990000 + 1000;
    const next: LaceShuiParams = { ...curParams, seed: nextSeed };
    const meta = getPresetDomainMeta(next.archetype);
    set({ laceShuiParams: next });

    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const selectedLs = sel
      .map((id) => doc.nodes[id])
      .find((n) => n && n.type === 'procedural-laceshui');
    const existingLs =
      selectedLs ??
      Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
    const targetId = existingLs?.id ?? createNodeId('laceshui');
    const keepSymMode =
      meta.domain === 'pattern-2d'
        ? doc.symmetry.mode.startsWith('wall-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode
        : doc.symmetry.mode.startsWith('frieze-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode;
    const symDefaults = createDefaultSymmetryConfig(keepSymMode);

    documentStore.execute(
      `Roll Lace-Shui Seed #${nextSeed}`,
      sel,
      (draft) => {
        draft.patternDomain = meta.domain;
        draft.symmetry.mode = keepSymMode;
        draft.symmetry.previewTilesX = symDefaults.previewTilesX;
        draft.symmetry.previewTilesY = symDefaults.previewTilesY;
        const cur = draft.nodes[targetId];
        if (cur && cur.type === 'procedural-laceshui') {
          cur.params = { ...next };
        } else {
          const freshNode = createProceduralLaceShuiNode(next, meta.name);
          freshNode.id = targetId;
          draft.nodes[targetId] = freshNode;
          draft.rootIds.push(targetId);
        }
      },
      [targetId],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
    }));
  },

  commitLiveLaceShui: () => {
    const params = get().laceShuiParams;
    const meta = getPresetDomainMeta(params.archetype);
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const selectedLs = sel
      .map((id) => doc.nodes[id])
      .find((n) => n && n.type === 'procedural-laceshui');
    const existingLs =
      selectedLs ??
      Object.values(doc.nodes).find((n) => n.type === 'procedural-laceshui');
    const targetId = existingLs?.id ?? createNodeId('laceshui');
    const keepSymMode =
      meta.domain === 'pattern-2d'
        ? doc.symmetry.mode.startsWith('wall-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode
        : doc.symmetry.mode.startsWith('frieze-')
          ? doc.symmetry.mode
          : meta.defaultSymmetryMode;
    const symDefaults = createDefaultSymmetryConfig(keepSymMode);

    documentStore.execute(
      `Keep Live Lace-Shui: ${meta.name}`,
      sel,
      (draft) => {
        draft.name = meta.name;
        draft.patternDomain = meta.domain;
        draft.symmetry.mode = keepSymMode;
        draft.symmetry.previewTilesX = symDefaults.previewTilesX;
        draft.symmetry.previewTilesY = symDefaults.previewTilesY;
        const cur = draft.nodes[targetId];
        if (cur && cur.type === 'procedural-laceshui') {
          cur.name = meta.name;
          cur.params = { ...params };
        } else {
          const freshNode = createProceduralLaceShuiNode(params, meta.name);
          freshNode.id = targetId;
          draft.nodes[targetId] = freshNode;
          draft.rootIds.push(targetId);
        }
      },
      [targetId],
    );
    set((state) => ({
      laceShuiOpen: false,
      ephemeral: { ...state.ephemeral, selectedIds: [targetId], selectedAnchorIds: [] },
    }));
  },

  bakeLaceShuiToLayers: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const selectedLs = sel
      .map((id) => doc.nodes[id])
      .find((n) => n && n.type === 'procedural-laceshui');
    const fallbackLs = Object.values(doc.nodes).find(
      (n) => n.type === 'procedural-laceshui',
    );
    const existingLs =
      selectedLs?.type === 'procedural-laceshui'
        ? selectedLs
        : fallbackLs?.type === 'procedural-laceshui'
          ? fallbackLs
          : null;

    const params = existingLs ? existingLs.params : get().laceShuiParams;
    const layerSet = generateLaceShuiLayers(params, doc.tileWidth, doc.tileHeight);
    const { group, semanticGroups, children, symbolDefs } = bakeLaceShuiToGroup(
      layerSet,
      existingLs ? existingLs.transform : undefined,
      existingLs ? `${existingLs.name} (Baked)` : undefined,
    );

    documentStore.execute(
      'Bake Lace-Shui to Editable Layers',
      sel,
      (draft) => {
        if (Object.keys(symbolDefs).length > 0) {
          draft.symbolDefs = { ...(draft.symbolDefs ?? {}), ...symbolDefs };
        }
        if (existingLs) {
          const idx = draft.rootIds.indexOf(existingLs.id);
          delete draft.nodes[existingLs.id];
          draft.nodes[group.id] = group;
          if (idx >= 0) {
            draft.rootIds.splice(idx, 1, group.id);
          } else {
            draft.rootIds.push(group.id);
          }
        } else {
          draft.nodes[group.id] = group;
          draft.rootIds.push(group.id);
        }
        for (const sg of semanticGroups) {
          draft.nodes[sg.id] = sg;
        }
        for (const child of children) {
          draft.nodes[child.id] = child;
        }
      },
      [group.id],
    );

    set((state) => ({
      laceShuiOpen: false,
      viewport: {
        ...state.viewport,
        activeTool: 'select',
        layerDrawerOpen: true,
      },
      ephemeral: {
        ...state.ephemeral,
        selectedIds: [group.id],
        selectedAnchorIds: [],
      },
    }));
  },

  renameDocument: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Rename Project',
      sel,
      (draft) => {
        draft.name = trimmed;
      },
      sel,
    );
  },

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
      handPanActive: false,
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
    const prev = get().ephemeral.cursorTilePos;
    if (prev === null && pos === null) return;
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        cursorTilePos: pos,
      },
    }));
  },

  setHoveredNodeId: (id) => {
    if (get().ephemeral.hoveredNodeId === id) return;
    set((state) => ({
      ephemeral: {
        ...state.ephemeral,
        hoveredNodeId: id,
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

  setToolDrafting: (isToolDrafting) => {
    set((state) => {
      if (state.ephemeral.isToolDrafting === isToolDrafting) return state;
      return {
        ephemeral: {
          ...state.ephemeral,
          isToolDrafting,
        },
      };
    });
  },

  selectProceduralPreset: (presetId) => {
    const next = getPresetRecipe(presetId);
    set({ proceduralRecipe: next });
    applyRecipeLive(next, `Preset: ${next.name}`);
  },

  updateProceduralRecipe: (partial) => {
    const next = { ...get().proceduralRecipe, ...partial };
    set({ proceduralRecipe: next });
    applyRecipeLive(next, 'Update Procedural Lace', 'procedural:sliders');
  },

  randomizeProcedural: () => {
    const next = randomizeRecipe(get().proceduralRecipe);
    set({ proceduralRecipe: next });
    applyRecipeLive(next, `Randomize Lace #${next.seed}`);
  },

  mutateProcedural: () => {
    const next = mutateRecipe(get().proceduralRecipe, 0.2);
    set({ proceduralRecipe: next });
    applyRecipeLive(next, `Mutate Lace #${next.seed}`);
  },

  toggleProceduralLock: (key) => {
    const prev = get().proceduralRecipe;
    set({
      proceduralRecipe: {
        ...prev,
        locks: {
          ...prev.locks,
          [key]: !prev.locks[key],
        },
      },
    });
  },

  bakeProceduralToVector: () => {
    const recipe = get().proceduralRecipe;
    const composed = composeProceduralLace(recipe);
    const defaults = createDefaultSymmetryConfig(composed.symmetryMode);
    const selBefore = get().ephemeral.selectedIds;

    documentStore.execute(
      'Bake Procedural Lace to Vector',
      selBefore,
      (draft) => {
        draft.name = `${recipe.name} (Baked)`;
        draft.tileWidth = composed.tileWidth;
        draft.tileHeight = composed.tileHeight;
        draft.rootIds = composed.rootIds;
        draft.nodes = composed.nodes;
        draft.symmetry.mode = composed.symmetryMode;
        draft.symmetry.previewTilesX = defaults.previewTilesX;
        draft.symmetry.previewTilesY = defaults.previewTilesY;
      },
      composed.rootIds.slice(0, 1),
    );

    set((state) => ({
      viewport: {
        ...state.viewport,
        activeTool: 'select',
      },
      ephemeral: {
        ...state.ephemeral,
        selectedIds: composed.rootIds.slice(0, 1),
        selectedAnchorIds: [],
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

  beginHistoryScrub: (label) => {
    if (!documentStore.getHistoryManager().isTransactionActive()) {
      documentStore.beginTransaction(label, get().ephemeral.selectedIds);
    }
  },

  commitHistoryScrub: () => {
    if (documentStore.getHistoryManager().isTransactionActive()) {
      documentStore.commitTransaction(get().ephemeral.selectedIds);
    }
  },

  cancelHistoryScrub: () => {
    if (documentStore.getHistoryManager().isTransactionActive()) {
      documentStore.abortTransaction();
    }
  },

  addBlankPathLayer: () => {
    const doc = documentStore.getDocument();
    const selBefore = get().ephemeral.selectedIds;
    const node = createSampleMotifNode('petal', doc.tileWidth, doc.tileHeight);
    node.name = `Path Layer ${doc.rootIds.length + 1}`;
    documentStore.execute(
      'Add Path Layer',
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
        selectedAnchorIds: [],
      },
    }));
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

  clearCanvasToEmpty: () => {
    const selBefore = get().ephemeral.selectedIds;
    documentStore.execute(
      'Clear Canvas',
      selBefore,
      (draft) => {
        draft.rootIds = [];
        draft.nodes = {};
      },
      [],
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: [], selectedAnchorIds: [] },
    }));
  },

  duplicateSelectedNodes: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;

    const clones: SceneNode[] = [];
    const newIds: NodeId[] = [];
    for (const id of sel) {
      const n = doc.nodes[id];
      if (!n || n.type === 'group') continue;
      const cloned = cloneSceneNodeFresh(n);
      cloned.transform.x += 24;
      cloned.transform.y += 24;
      clones.push(cloned);
      newIds.push(cloned.id);
    }
    if (clones.length === 0) return;

    documentStore.execute(
      `Duplicate ${clones.length} Layer(s)`,
      sel,
      (draft) => {
        for (const c of clones) {
          draft.nodes[c.id] = c;
          draft.rootIds.push(c.id);
        }
      },
      newIds,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: newIds },
    }));
  },

  flipSelectedNodes: (axis) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    documentStore.execute(
      axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.locked) continue;
          if (axis === 'h') n.transform.scaleX *= -1;
          else n.transform.scaleY *= -1;
        }
      },
      sel,
    );
  },

  alignSelectedCenter: () => {
    get().alignSelectedNodes('tile-center');
  },

  alignSelectedNodes: (mode) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const unlockedIds = sel.filter((id) => {
      const n = doc.nodes[id];
      return Boolean(n && !n.locked);
    });
    if (unlockedIds.length === 0) return;

    const groupBox = getBBoxForNodes(doc, unlockedIds);
    if (isEmptyBBox(groupBox)) return;

    const deltas = new Map<NodeId, { dx: number; dy: number }>();
    if (mode === 'tile-center') {
      const dx = doc.tileWidth * 0.5 - (groupBox.minX + groupBox.maxX) * 0.5;
      const dy = doc.tileHeight * 0.5 - (groupBox.minY + groupBox.maxY) * 0.5;
      for (const id of unlockedIds) deltas.set(id, { dx, dy });
    } else {
      const refBox =
        unlockedIds.length === 1
          ? { minX: 0, minY: 0, maxX: doc.tileWidth, maxY: doc.tileHeight }
          : groupBox;
      const refCx = (refBox.minX + refBox.maxX) * 0.5;
      const refCy = (refBox.minY + refBox.maxY) * 0.5;

      for (const id of unlockedIds) {
        const b = getBBoxForNodes(doc, [id]);
        if (isEmptyBBox(b)) continue;
        const cx = (b.minX + b.maxX) * 0.5;
        const cy = (b.minY + b.maxY) * 0.5;
        let dx = 0;
        let dy = 0;
        if (mode === 'left') dx = refBox.minX - b.minX;
        else if (mode === 'center-x') dx = refCx - cx;
        else if (mode === 'right') dx = refBox.maxX - b.maxX;
        else if (mode === 'top') dy = refBox.minY - b.minY;
        else if (mode === 'center-y') dy = refCy - cy;
        else if (mode === 'bottom') dy = refBox.maxY - b.maxY;
        deltas.set(id, { dx, dy });
      }
    }

    if (deltas.size === 0) return;
    documentStore.execute(
      `Align (${mode})`,
      sel,
      (draft) => {
        for (const [id, d] of deltas.entries()) {
          const n = draft.nodes[id];
          if (n && !n.locked) {
            n.transform.x += d.dx;
            n.transform.y += d.dy;
          }
        }
      },
      sel,
    );
  },

  distributeSelectedNodes: (axis) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const entries: Array<{ id: NodeId; center: number }> = [];
    for (const id of sel) {
      const n = doc.nodes[id];
      if (!n || n.locked) continue;
      const b = getBBoxForNodes(doc, [id]);
      if (isEmptyBBox(b)) continue;
      const center =
        axis === 'h' ? (b.minX + b.maxX) * 0.5 : (b.minY + b.maxY) * 0.5;
      entries.push({ id, center });
    }
    if (entries.length < 2) return;

    entries.sort((a, b) => a.center - b.center);
    const deltas = new Map<NodeId, number>();
    if (entries.length === 2) {
      const span = axis === 'h' ? doc.tileWidth : doc.tileHeight;
      deltas.set(entries[0].id, span / 3 - entries[0].center);
      deltas.set(entries[1].id, (span * 2) / 3 - entries[1].center);
    } else {
      const first = entries[0].center;
      const last = entries[entries.length - 1].center;
      const step = (last - first) / (entries.length - 1);
      for (let i = 1; i < entries.length - 1; i++) {
        deltas.set(entries[i].id, first + step * i - entries[i].center);
      }
    }

    documentStore.execute(
      `Distribute (${axis === 'h' ? 'Horizontal' : 'Vertical'})`,
      sel,
      (draft) => {
        for (const [id, delta] of deltas.entries()) {
          const n = draft.nodes[id];
          if (n && !n.locked) {
            if (axis === 'h') n.transform.x += delta;
            else n.transform.y += delta;
          }
        }
      },
      sel,
    );
  },

  toggleSelectedSubtract: () => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    documentStore.execute(
      'Toggle Subtract Hole',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (n) {
            const nextSub = n.booleanOp !== 'subtract';
            n.booleanOp = nextSub ? 'subtract' : 'add';
            n.layerRole = nextSub
              ? 'hole'
              : n.type === 'procedural-tulle'
                ? 'fond'
                : 'motif';
            n.knockoutBelow = n.layerRole === 'motif';
            n.punchThroughFond = n.layerRole === 'hole';
          }
        }
      },
      sel,
    );
  },

  setNodeLayerRole: (id, role) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      `Layer Role: ${role}`,
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (!n) return;
        const wasHole = n.layerRole === 'hole';
        n.layerRole = role;
        if (role === 'hole') {
          n.booleanOp = 'subtract';
          n.knockoutBelow = false;
          n.punchThroughFond = wasHole ? (n.punchThroughFond ?? true) : true;
        } else if (role === 'fond') {
          n.booleanOp = 'add';
          n.knockoutBelow = false;
          n.punchThroughFond = false;
        } else {
          n.booleanOp = 'add';
          n.knockoutBelow = true;
          n.punchThroughFond = false;
        }
      },
      sel,
    );
  },

  updateSelectedSemantics: (partial) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    applyDocMutation(
      'Update Layer Semantics',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n) continue;
          const prev = resolveNodeSemantics(n);
          const nextRole = partial.layerRole ?? prev.layerRole;
          n.layerRole = nextRole;
          if (partial.layerRole !== undefined) {
            if (nextRole === 'hole') {
              n.booleanOp = 'subtract';
              n.knockoutBelow = false;
              n.punchThroughFond =
                partial.punchThroughFond ??
                (prev.layerRole === 'hole' ? prev.punchThroughFond : true);
            } else if (nextRole === 'fond') {
              n.booleanOp = 'add';
              n.knockoutBelow = false;
              n.punchThroughFond = false;
            } else {
              n.booleanOp = 'add';
              n.knockoutBelow = partial.knockoutBelow ?? true;
              n.punchThroughFond = false;
            }
          }
          if (partial.knockoutBelow !== undefined) {
            n.knockoutBelow = partial.knockoutBelow;
          }
          if (partial.knockoutGapPx !== undefined && Number.isFinite(partial.knockoutGapPx)) {
            n.knockoutGapPx = Math.max(0, Math.min(16, partial.knockoutGapPx));
          }
          if (partial.punchThroughFond !== undefined) {
            n.punchThroughFond = partial.punchThroughFond;
          }
          if (partial.eyeletBorderRing !== undefined) {
            if (partial.eyeletBorderRing) {
              n.style.strokeEnabled = true;
              n.style.strokeAlign = 'outside';
              if (n.style.strokeWidth <= 0) n.style.strokeWidth = 4;
            } else {
              n.style.strokeEnabled = false;
            }
          }
        }
      },
      `semantics:${sel.join(',')}`,
    );
  },

  updateSymmetry: (partial) => {
    const sel = get().ephemeral.selectedIds;
    applyDocMutation(
      'Update Symmetry Settings',
      sel,
      (draft) => {
        Object.assign(draft.symmetry, partial);
      },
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
        if (mode.startsWith('wall-')) {
          draft.patternDomain = 'pattern-2d';
        } else if (mode.startsWith('frieze-')) {
          draft.patternDomain = 'trim-1d';
        }
        if (mode === 'wall-p4m' && draft.tileWidth !== draft.tileHeight) {
          const size = Math.min(draft.tileWidth, draft.tileHeight);
          draft.tileWidth = size;
          draft.tileHeight = size;
        }
      },
      sel,
    );
  },

  setPatternDomain: (domain) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    const curDomain = resolvePatternDomain(doc);
    const shouldSwapPreset = isPureProceduralPresetDoc(doc) && curDomain !== domain;
    const hasOnlyLaceShui =
      doc.rootIds.length === 1 && doc.nodes[doc.rootIds[0]]?.type === 'procedural-laceshui';
    const nextSymMode: SymmetryMode =
      domain === 'pattern-2d'
        ? shouldSwapPreset
          ? 'wall-p2mm'
          : doc.symmetry.mode.startsWith('wall-')
            ? doc.symmetry.mode
            : 'wall-p2mm'
        : shouldSwapPreset
          ? 'frieze-p1'
          : doc.symmetry.mode.startsWith('frieze-')
            ? doc.symmetry.mode
            : hasOnlyLaceShui
              ? 'frieze-p1'
              : 'frieze-p1m1';
    const defaults = createDefaultSymmetryConfig(nextSymMode);
    const lsParams = get().laceShuiParams;
    const isFreeformActive = get().laceStudioMode === 'freeform';
    let swappedParams: LaceShuiParams | null = null;
    let swappedRecipe: FreeformRecipe | null = null;

    documentStore.execute(
      domain === 'pattern-2d' ? 'Switch Domain: 2D All-Over Pattern' : 'Switch Domain: 1D Edge Trim',
      sel,
      (draft) => {
        draft.patternDomain = domain;
        draft.symmetry.mode = nextSymMode;
        draft.symmetry.previewTilesX = defaults.previewTilesX;
        draft.symmetry.previewTilesY = defaults.previewTilesY;
        if (shouldSwapPreset) {
          if (isFreeformActive && get().laceShuiOpen) {
            const curR = get().freeformRecipe;
            const nextR = createFreeformRecipe(curR.seed, domain, {
              lockedGenes: curR.lockedGenes,
              geneSeeds: curR.geneSeeds,
              density: curR.density,
              organicImperfection: curR.organicImperfection,
              complexity: curR.complexity,
              openworkRatio: curR.openworkRatio,
            });
            const arch: LaceShuiArchetypeId =
              domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
            const ffParams: LaceShuiParams = {
              ...createDefaultLaceShuiParams(arch, nextR.seed),
              floralDensity: nextR.density,
              organicImperfection: nextR.organicImperfection,
              vineComplexity: nextR.complexity,
              freeformRecipe: nextR,
            };
            const ffSym = getFreeformSymmetryMode(nextR);
            const ffSymDef = createDefaultSymmetryConfig(ffSym);
            const freshNode = createProceduralLaceShuiNode(
              ffParams,
              domain === 'pattern-2d' ? 'Freeform 2D All-Over' : 'Freeform 1D Trim',
            );
            swappedParams = ffParams;
            swappedRecipe = nextR;
            draft.name = freshNode.name;
            draft.tileWidth = 1024;
            draft.tileHeight = domain === 'pattern-2d' ? 1024 : 512;
            draft.symmetry.mode = ffSym;
            draft.symmetry.previewTilesX = ffSymDef.previewTilesX;
            draft.symmetry.previewTilesY = ffSymDef.previewTilesY;
            draft.nodes = { [freshNode.id]: freshNode };
            draft.rootIds = [freshNode.id];
            draft.symbolDefs = {};
            return;
          }
          if (domain === 'pattern-2d') {
            const p2d = createDefaultLaceShuiParams('pat2d-baroque-damask', lsParams.seed);
            const meta2d = getPresetDomainMeta(p2d.archetype);
            const freshNode = createProceduralLaceShuiNode(p2d, meta2d.name);
            swappedParams = p2d;
            draft.name = meta2d.name;
            draft.tileWidth = meta2d.tileWidth;
            draft.tileHeight = meta2d.tileHeight;
            draft.nodes = { [freshNode.id]: freshNode };
            draft.rootIds = [freshNode.id];
            draft.symbolDefs = {};
          } else {
            const metaCur = getPresetDomainMeta(lsParams.archetype);
            const p1d =
              metaCur.domain === 'trim-1d'
                ? lsParams
                : createDefaultLaceShuiParams('trim-raschel-lotus', lsParams.seed);
            const preset = getArchetypePreset(p1d.archetype);
            const freshNode = createProceduralLaceShuiNode(p1d, preset.name);
            swappedParams = p1d;
            draft.name = preset.name;
            draft.tileWidth = 1024;
            draft.tileHeight = 512;
            draft.nodes = { [freshNode.id]: freshNode };
            draft.rootIds = [freshNode.id];
            draft.symbolDefs = {};
          }
          return;
        }
        if (domain === 'pattern-2d') {
          draft.tileWidth = 1024;
          draft.tileHeight = 1024;
        } else {
          if (draft.tileWidth === draft.tileHeight) {
            draft.tileWidth = 1024;
            draft.tileHeight = 512;
          }
        }
      },
      sel,
    );

    set((state) => {
      const curDisplay = state.viewport.skirtParams.displayMode ?? 'ruffle-petticoat';
      const nextDisplay: SkirtDisplayMode =
        domain === 'pattern-2d'
          ? curDisplay === 'draped-fabric'
            ? 'draped-fabric'
            : 'full-skirt'
          : curDisplay === 'full-skirt' || curDisplay === 'draped-fabric'
            ? 'ruffle-petticoat'
            : curDisplay;
      return {
        laceShuiParams: swappedParams ?? state.laceShuiParams,
        freeformRecipe: swappedRecipe ?? state.freeformRecipe,
        fitRequestNonce: state.fitRequestNonce + 1,
        viewport: {
          ...state.viewport,
          showHemLine: domain === 'trim-1d',
          skirtParams: {
            ...state.viewport.skirtParams,
            displayMode: nextDisplay,
          },
        },
      };
    });
  },

  setTileSize: (tileWidth, tileHeight) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.setTileSize(tileWidth, tileHeight, sel, 'tile:resize');
  },

  resetDocument: () => {
    const freshParams = createDefaultLaceShuiParams('trim-raschel-lotus', 4208);
    const fresh = buildStarterLaceShuiDocument(freshParams);
    documentStore.replaceDocument(fresh, true);
    set((state) => ({
      laceShuiParams: freshParams,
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
        if (!n) return;
        n.booleanOp = op;
        if (op === 'subtract') {
          const wasHole = n.layerRole === 'hole';
          n.layerRole = 'hole';
          n.knockoutBelow = false;
          n.punchThroughFond = wasHole ? (n.punchThroughFond ?? true) : true;
        } else if (n.layerRole === 'hole' || !n.layerRole) {
          n.layerRole = n.type === 'procedural-tulle' ? 'fond' : 'motif';
          n.knockoutBelow = n.layerRole === 'motif';
          n.punchThroughFond = false;
        }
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
    if (!node) return;
    if (node.type === 'procedural-laceshui') {
      get().bakeLaceShuiToLayers();
      return;
    }
    if (
      node.type !== 'procedural-scallop' &&
      node.type !== 'procedural-tulle' &&
      node.type !== 'procedural-stamp'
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
    applyDocMutation(
      'Update Style',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (n) Object.assign(n.style, partial);
        }
      },
      `style:${sel.join(',')}`,
    );
  },

  updateSelectedTransform: (partial) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    applyDocMutation(
      'Transform Selection',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.locked) continue;
          if (partial.x !== undefined) n.transform.x = partial.x;
          if (partial.y !== undefined) n.transform.y = partial.y;
          if (partial.scaleX !== undefined) n.transform.scaleX = partial.scaleX;
          if (partial.scaleY !== undefined) n.transform.scaleY = partial.scaleY;
          if (partial.rotation !== undefined) n.transform.rotation = partial.rotation;
        }
      },
      `xform:${sel.join(',')}`,
    );
  },

  updateSelectedDimensions: (partial) => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    const bbox = getBBoxForNodes(doc, sel);
    if (isEmptyBBox(bbox)) return;
    const curW = Math.max(1, bbox.maxX - bbox.minX);
    const curH = Math.max(1, bbox.maxY - bbox.minY);
    const sx = partial.width !== undefined ? Math.max(0.05, partial.width / curW) : 1;
    const sy = partial.height !== undefined ? Math.max(0.05, partial.height / curH) : 1;
    applyDocMutation(
      'Resize Selection',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.locked) continue;
          if (partial.width !== undefined) n.transform.scaleX *= sx;
          if (partial.height !== undefined) n.transform.scaleY *= sy;
        }
      },
      `dim:${sel.join(',')}`,
    );
  },

  updateSelectedAnchorPos: (partial) => {
    const sel = get().ephemeral.selectedIds;
    const ancIds = new Set(get().ephemeral.selectedAnchorIds);
    if (sel.length === 0 || ancIds.size === 0) return;
    applyDocMutation(
      'Move Anchor Coordinates',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.type !== 'path') continue;
          for (const a of n.anchors) {
            if (ancIds.has(a.id)) {
              if (partial.x !== undefined) a.pos.x = partial.x;
              if (partial.y !== undefined) a.pos.y = partial.y;
            }
          }
        }
      },
      `ancpos:${sel.join(',')}`,
    );
  },

  healDeleteSelectedAnchors: () => {
    const sel = get().ephemeral.selectedIds;
    const ancIds = new Set(get().ephemeral.selectedAnchorIds);
    if (sel.length === 0 || ancIds.size === 0) return;
    documentStore.execute(
      'Heal & Delete Anchor',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.type !== 'path') continue;
          const indices: number[] = [];
          n.anchors.forEach((a, idx) => {
            if (ancIds.has(a.id)) indices.push(idx);
          });
          for (let k = indices.length - 1; k >= 0; k--) {
            n.anchors = healDeletedAnchor(n.anchors, n.closed, indices[k]);
          }
        }
      },
      sel,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedAnchorIds: [] },
    }));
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
    applyDocMutation(
      'Update Scallop Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-scallop') {
          Object.assign(n.params, partial);
        }
      },
      `scallop:${id}`,
    );
  },

  updateTulleParams: (id, partial) => {
    const sel = get().ephemeral.selectedIds;
    applyDocMutation(
      'Update Tulle Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-tulle') {
          Object.assign(n.params, partial);
        }
      },
      `tulle:${id}`,
    );
  },

  updateStampParams: (id, partial) => {
    const sel = get().ephemeral.selectedIds;
    applyDocMutation(
      'Update Stamp Params',
      sel,
      (draft) => {
        const n = draft.nodes[id];
        if (n && n.type === 'procedural-stamp') {
          Object.assign(n.params, partial);
        }
      },
      `stamp:${id}`,
    );
  },

  updatePBR: (partial) => {
    const sel = get().ephemeral.selectedIds;
    applyDocMutation(
      'Update PBR Settings',
      sel,
      (draft) => {
        Object.assign(draft.pbr, partial);
      },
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

  setSkirtDisplayMode: (displayMode) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        skirtParams: {
          ...state.viewport.skirtParams,
          displayMode,
        },
      },
    }));
  },

  setCamera3DPreset: (camera3DPreset) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        camera3DPreset,
      },
    }));
  },

  setStudioTheme: (studioTheme) => {
    set((state) => ({
      viewport: {
        ...state.viewport,
        studioTheme,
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

  offsetSelectedPath: (delta, joinStyle = 'round') => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    const created: NonNullable<ReturnType<typeof createOffsetPathNode>>[] = [];
    for (const id of sel) {
      const node = doc.nodes[id];
      if (!node || (node.type !== 'path' && node.type !== 'procedural-scallop')) continue;
      const offsetNode = createOffsetPathNode(
        node,
        doc.nodes,
        doc.tileWidth,
        doc.tileHeight,
        delta,
        joinStyle,
      );
      if (offsetNode) created.push(offsetNode);
    }
    if (created.length === 0) return;
    const newIds = created.map((c) => c.id);
    documentStore.execute(
      `Offset Path (${delta > 0 ? '+' : ''}${delta}px)`,
      sel,
      (draft) => {
        for (const c of created) {
          draft.nodes[c.id] = c;
          draft.rootIds.push(c.id);
        }
      },
      newIds,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: newIds },
    }));
  },

  expandSelectedOutlineToPath: () => {
    const doc = documentStore.getDocument();
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;

    const ops: Array<{ sourceId: NodeId; keepFill: boolean; expanded: NonNullable<ReturnType<typeof expandOutlineToPath>> }> = [];
    for (const id of sel) {
      const node = doc.nodes[id];
      if (!node || node.type === 'group') continue;
      const expanded = expandOutlineToPath(node, doc.nodes, doc.tileWidth, doc.tileHeight);
      if (!expanded) continue;
      ops.push({
        sourceId: id,
        keepFill: node.style.fillEnabled,
        expanded,
      });
    }
    if (ops.length === 0) return;

    const newIds = ops.map((op) => op.expanded.id);
    documentStore.execute(
      'Expand Outline to Path',
      sel,
      (draft) => {
        for (const op of ops) {
          const src = draft.nodes[op.sourceId];
          draft.nodes[op.expanded.id] = op.expanded;
          if (!src) {
            draft.rootIds.push(op.expanded.id);
            continue;
          }
          if (op.keepFill) {
            src.style.strokeEnabled = false;
            src.style.doubleOutline = false;
            const idx = draft.rootIds.indexOf(op.sourceId);
            if (idx >= 0) {
              draft.rootIds.splice(idx + 1, 0, op.expanded.id);
            } else {
              draft.rootIds.push(op.expanded.id);
            }
          } else {
            const idx = draft.rootIds.indexOf(op.sourceId);
            delete draft.nodes[op.sourceId];
            if (idx >= 0) {
              draft.rootIds.splice(idx, 1, op.expanded.id);
            } else {
              draft.rootIds.push(op.expanded.id);
            }
          }
        }
      },
      newIds,
    );
    set((state) => ({
      ephemeral: { ...state.ephemeral, selectedIds: newIds, selectedAnchorIds: [] },
    }));
  },

  setSelectedTaperPreset: (preset) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    documentStore.execute(
      `Taper Preset (${preset})`,
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.type !== 'path') continue;
          n.taperPreset = preset;
          n.widthProfile =
            preset === 'uniform'
              ? undefined
              : getPresetWidthProfile(preset, n.style.strokeWidth);
        }
      },
      sel,
    );
  },

  setSelectedCornerRadius: (radius) => {
    const sel = get().ephemeral.selectedIds;
    if (sel.length === 0) return;
    const clampedR = Math.max(0, radius);
    applyDocMutation(
      'Rectangle Corner Radius',
      sel,
      (draft) => {
        for (const id of sel) {
          const n = draft.nodes[id];
          if (!n || n.type !== 'path' || n.cornerRadius === undefined || n.anchors.length < 4) {
            continue;
          }
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const a of n.anchors) {
            if (a.pos.x < minX) minX = a.pos.x;
            if (a.pos.y < minY) minY = a.pos.y;
            if (a.pos.x > maxX) maxX = a.pos.x;
            if (a.pos.y > maxY) maxY = a.pos.y;
          }
          const w = Math.max(2, maxX - minX);
          const h = Math.max(2, maxY - minY);
          n.cornerRadius = Math.min(clampedR, w * 0.5, h * 0.5);
          n.anchors = buildRectAnchors(minX, minY, w, h, n.cornerRadius);
        }
      },
      `rect-radius:${sel.join(',')}`,
    );
  },

  addUserGuide: (axis, position) => {
    const sel = get().ephemeral.selectedIds;
    const guide: UserGuide = {
      id: createNodeId('guide'),
      axis,
      position,
    };
    documentStore.execute(
      'Add Ruler Guide',
      sel,
      (draft) => {
        draft.guides = [...(draft.guides ?? []), guide];
      },
      sel,
    );
  },

  removeUserGuide: (id) => {
    const sel = get().ephemeral.selectedIds;
    documentStore.execute(
      'Remove Ruler Guide',
      sel,
      (draft) => {
        draft.guides = (draft.guides ?? []).filter((g) => g.id !== id);
      },
      sel,
    );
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

if (typeof window !== 'undefined') {
  window.__LACE_ATELIER__ = {
    getDoc: () => documentStore.getDocument(),
    getCamera: () => useAppStore.getState().viewport.camera2D,
    getViewport: () => useAppStore.getState().viewport,
    getSelectedIds: () => useAppStore.getState().ephemeral.selectedIds,
    getRecipe: () => useAppStore.getState().proceduralRecipe,
    getPhantomCursors: () => [],
  };
}
