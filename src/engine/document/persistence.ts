import { get, set } from 'idb-keyval';
import type { DocumentStore } from './documentStore';
import { normalizeArchetypeId } from '../procedural/laceShui/presets';
import { sanitizeFreeformRecipe } from '../procedural/freeform/genome';
import {
  createDefaultBotanicalExtractionParams,
  createDefaultPBRConfig,
  createDefaultStyle,
  createDefaultSymmetryConfig,
  resolveNodeSemantics,
  resolvePatternDomain,
  type BotanicalExtractionParams,
  type DocumentState,
  type SceneNode,
  type SymbolDef,
  type UserGuide,
} from './schema';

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

/**
 * Safely migrates legacy IndexedDB or .laceproj DocumentState objects (e.g. missing `guides`)
 * without mutating the input or discarding valid v1 fields. Returns null if corrupted/incompatible.
 */
export function migrateDocumentState(raw: unknown): DocumentState | null {
  if (!isValidDocumentState(raw)) return null;
  const candidate = raw as unknown as Record<string, unknown>;
  const symRaw = candidate.symmetry as Record<string, unknown>;
  const pbrRaw = candidate.pbr as Record<string, unknown>;
  const guidesRaw = Array.isArray(candidate.guides)
    ? candidate.guides.filter(
        (g): g is UserGuide =>
          typeof g === 'object' &&
          g !== null &&
          typeof (g as UserGuide).id === 'string' &&
          ((g as UserGuide).axis === 'x' || (g as UserGuide).axis === 'y') &&
          typeof (g as UserGuide).position === 'number' &&
          Number.isFinite((g as UserGuide).position),
      )
    : [];

  const upgradedNodes: Record<string, SceneNode> = {};
  for (const [id, rawNode] of Object.entries(raw.nodes)) {
    const sem = resolveNodeSemantics(rawNode);
    if (rawNode.type === 'procedural-laceshui') {
      const clampOpt = (v: unknown, lo: number, hi: number, fallback: number): number =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
      upgradedNodes[id] = {
        ...rawNode,
        ...sem,
        style: createDefaultStyle(rawNode.style),
        params: {
          ...rawNode.params,
          archetype: normalizeArchetypeId(rawNode.params.archetype),
          organicImperfection: clampOpt(rawNode.params.organicImperfection, 0, 1, 0.45),
          fondMeshScale: clampOpt(rawNode.params.fondMeshScale, 14, 48, 24),
          knockoutGapPx: clampOpt(rawNode.params.knockoutGapPx, 0, 6, 1.5),
          flowAlignedHatch:
            typeof rawNode.params.flowAlignedHatch === 'boolean'
              ? rawNode.params.flowAlignedHatch
              : true,
          openworkHoles:
            typeof rawNode.params.openworkHoles === 'boolean'
              ? rawNode.params.openworkHoles
              : true,
          freeformRecipe: rawNode.params.freeformRecipe
            ? sanitizeFreeformRecipe(rawNode.params.freeformRecipe)
            : undefined,
        },
      };
    } else if (rawNode.type === 'botanical-motif') {
      const defExt = createDefaultBotanicalExtractionParams();
      const rawExt = (rawNode.extraction ?? {}) as Partial<BotanicalExtractionParams>;
      const clampNum = (v: unknown, lo: number, hi: number, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
      upgradedNodes[id] = {
        ...rawNode,
        ...sem,
        style: createDefaultStyle(rawNode.style),
        sourceDataUrl: typeof rawNode.sourceDataUrl === 'string' ? rawNode.sourceDataUrl : '',
        width: clampNum(rawNode.width, 8, 4096, 256),
        height: clampNum(rawNode.height, 8, 4096, 256),
        extraction: {
          paperNormalize:
            typeof rawExt.paperNormalize === 'boolean'
              ? rawExt.paperNormalize
              : defExt.paperNormalize,
          denoiseStrength: clampNum(rawExt.denoiseStrength, 0, 1, defExt.denoiseStrength),
          foxingRemoval: clampNum(rawExt.foxingRemoval, 0, 1, defExt.foxingRemoval),
          autoRemoveCaption:
            typeof rawExt.autoRemoveCaption === 'boolean'
              ? rawExt.autoRemoveCaption
              : defExt.autoRemoveCaption,
          extractionMode:
            rawExt.extractionMode === 'lace-thread' ? 'lace-thread' : 'engrave-bw',
          inkThreshold: clampNum(rawExt.inkThreshold, 0, 1, defExt.inkThreshold),
          lineCrispness: clampNum(rawExt.lineCrispness, 0, 1, defExt.lineCrispness),
          inkwashDepth: clampNum(rawExt.inkwashDepth, 0.3, 2.5, defExt.inkwashDepth),
          threadPitchPx: clampNum(rawExt.threadPitchPx, 3, 12, defExt.threadPitchPx),
          cordonnetWidthPx: clampNum(rawExt.cordonnetWidthPx, 0, 10, defExt.cordonnetWidthPx),
          transparentBg:
            typeof rawExt.transparentBg === 'boolean'
              ? rawExt.transparentBg
              : defExt.transparentBg,
        },
      };
    } else {
      upgradedNodes[id] = {
        ...rawNode,
        ...sem,
        style: createDefaultStyle(rawNode.style),
      };
    }
  }

  const upgradedSymmetry = {
    ...createDefaultSymmetryConfig(),
    ...(symRaw as unknown as DocumentState['symmetry']),
  };

  const symbolDefs: Record<string, SymbolDef> = {};
  if (typeof candidate.symbolDefs === 'object' && candidate.symbolDefs !== null) {
    for (const [key, val] of Object.entries(candidate.symbolDefs as Record<string, unknown>)) {
      if (typeof val !== 'object' || val === null) continue;
      const entry = val as Partial<SymbolDef>;
      if (typeof entry.id === 'string' && Array.isArray(entry.subPaths)) {
        symbolDefs[key] = {
          id: entry.id,
          width: typeof entry.width === 'number' && Number.isFinite(entry.width) ? entry.width : 1,
          height: typeof entry.height === 'number' && Number.isFinite(entry.height) ? entry.height : 1,
          subPaths: entry.subPaths,
          silhouette: Array.isArray(entry.silhouette) ? entry.silhouette : undefined,
        };
      }
    }
  }

  const defaultPbr = createDefaultPBRConfig();
  const mergedPbr = {
    ...defaultPbr,
    ...(pbrRaw as unknown as DocumentState['pbr']),
  };
  const upgradedPbr: DocumentState['pbr'] = {
    ...mergedPbr,
    materialMode:
      mergedPbr.materialMode === 'opaque-brocade' ? 'opaque-brocade' : 'sheer-lace',
    brocadeBaseColor:
      typeof mergedPbr.brocadeBaseColor === 'string' &&
      mergedPbr.brocadeBaseColor.trim().length > 0
        ? mergedPbr.brocadeBaseColor
        : defaultPbr.brocadeBaseColor,
  };

  return {
    ...raw,
    patternDomain: resolvePatternDomain({
      patternDomain:
        candidate.patternDomain === 'trim-1d' || candidate.patternDomain === 'pattern-2d'
          ? candidate.patternDomain
          : undefined,
      symmetry: upgradedSymmetry,
    }),
    nodes: upgradedNodes,
    symbolDefs,
    symmetry: upgradedSymmetry,
    pbr: upgradedPbr,
    guides: guidesRaw,
  };
}

export async function loadRecoveredDocument(): Promise<DocumentState | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const raw = await get<unknown>(AUTOSAVE_STORAGE_KEY);
    return migrateDocumentState(raw);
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
