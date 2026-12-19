import type { GeneratedSubLayer, LaceShuiParams } from '../procedural/laceShui/grammarTypes';

export type NodeId = string;
export type HandleMode = 'corner' | 'mirrored' | 'asymmetric' | 'auto-smooth';
export type BooleanOp = 'add' | 'subtract' | 'intersect' | 'exclude';
export type SymmetryMode =
  | 'none'
  | 'frieze-p1' // 1D Horizontal repeat
  | 'frieze-p1m1' // 1D Horizontal repeat + vertical mirror center (Scallop default)
  | 'frieze-p11g' // 1D Horizontal glide reflection
  | 'wall-p1' // 2D Grid repeat
  | 'wall-p2mm' // 2D 4-quadrant mirror
  | 'wall-p4m' // 2D 8-way kaleidoscope square
  | 'wall-halfdrop'; // 2D Half-drop / brick offset

export interface Vec2 {
  x: number;
  y: number;
}

export interface BezierAnchor {
  id: string;
  pos: Vec2;
  /** Offset RELATIF terhadap pos (bukan koordinat absolut) */
  handleIn: Vec2;
  handleOut: Vec2;
  mode: HandleMode;
}

export interface Transform2D {
  x: number;
  y: number;
  rotation: number; // radian
  scaleX: number;
  scaleY: number;
}

export type StrokeAlign = 'center' | 'inside' | 'outside';
export type FillPattern = 'solid' | 'gauze-hatch' | 'fine-mesh';

export interface NodeStyle {
  fillEnabled: boolean;
  fillColor: string; // Hex, default '#F5F0E6' (ivory lace)
  fillPattern: FillPattern;
  fillHatchSpacing: number; // px Tile Space (default 5)
  fillHatchAngleDeg: number; // default 45
  fillOpacity: number; // 0..1 separate from strokeOpacity
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number; // Dalam satuan Tile Space
  strokeAlign: StrokeAlign;
  doubleOutline: boolean;
  doubleOutlineGap: number; // px Tile Space (default 6)
  doubleOutlineWidth: number; // px Tile Space (default 2.5)
  strokeCap: 'round' | 'butt' | 'square';
  strokeJoin: 'round' | 'miter' | 'bevel';
  opacity: number; // 0..1
  /** Ketinggian lapisan pada Height Map PBR (0.0 .. 1.0) */
  elevation: number;
  /** Profil penampang benang: 0 = datar, 1 = membulat penuh */
  threadRoundness: number;
}

export type LayerRole = 'fond' | 'motif' | 'hole';

export interface BaseSceneNode {
  id: NodeId;
  name: string;
  parentId: NodeId | null;
  visible: boolean;
  locked: boolean;
  booleanOp: BooleanOp;
  layerRole?: LayerRole;
  knockoutBelow?: boolean;
  knockoutGapPx?: number;
  punchThroughFond?: boolean;
  transform: Transform2D;
  style: NodeStyle;
}

export interface ResolvedNodeSemantics {
  layerRole: LayerRole;
  knockoutBelow: boolean;
  knockoutGapPx: number;
  punchThroughFond: boolean;
}

export function resolveNodeSemantics(
  node: Pick<BaseSceneNode, 'booleanOp' | 'layerRole' | 'knockoutBelow' | 'knockoutGapPx' | 'punchThroughFond'> & {
    type?: string;
  },
): ResolvedNodeSemantics {
  const inferredRole: LayerRole =
    node.layerRole ??
    (node.booleanOp === 'subtract'
      ? 'hole'
      : node.type === 'procedural-tulle'
        ? 'fond'
        : 'motif');
  const knockoutBelow =
    typeof node.knockoutBelow === 'boolean'
      ? node.knockoutBelow
      : inferredRole === 'motif';
  const knockoutGapPx =
    typeof node.knockoutGapPx === 'number' && Number.isFinite(node.knockoutGapPx)
      ? Math.max(0, Math.min(16, node.knockoutGapPx))
      : 0;
  const punchThroughFond =
    typeof node.punchThroughFond === 'boolean'
      ? node.punchThroughFond
      : inferredRole === 'hole';
  return {
    layerRole: inferredRole,
    knockoutBelow,
    knockoutGapPx,
    punchThroughFond,
  };
}

export interface UserGuide {
  id: string;
  /** 'x' = vertical line at x = position; 'y' = horizontal line at y = position */
  axis: 'x' | 'y';
  position: number;
}

export interface WidthProfilePoint {
  t: number;
  width: number;
}

export type TaperPresetId = 'uniform' | 'leaf' | 'teardrop' | 'ribbon' | 'custom';

export interface SymbolDef {
  id: string;
  width: number;
  height: number;
  subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }>;
  silhouette?: Vec2[][];
}

export interface PathNode extends BaseSceneNode {
  type: 'path';
  closed: boolean;
  anchors: BezierAnchor[];
  /** Mendukung compound path (misal hasil import SVG atau Bake Boolean) */
  subPaths?: { closed: boolean; anchors: BezierAnchor[] }[];
  /** Opsional: referensi ke geometri kanonik di DocumentState.symbolDefs (instancing ringan) */
  sourceSymbolId?: string;
  /** Opsional: profil ketebalan variabel sepanjang kurva [0..1] */
  widthProfile?: WidthProfilePoint[];
  /** Opsional: preset taper aktif */
  taperPreset?: TaperPresetId;
  /** Opsional: corner radius untuk bentuk Rectangle */
  cornerRadius?: number;
}

export interface GroupNode extends BaseSceneNode {
  type: 'group';
  childIds: NodeId[];
  expanded: boolean;
}

export interface ScallopNode extends BaseSceneNode {
  type: 'procedural-scallop';
  params: {
    archCount: number; // 1..16 per tile width
    yBaseline: number; // Posisi vertikal di Tile Space (0..tileHeight)
    archDepth: number; // Kedalaman lengkungan
    cuspSharpness: number; // 0..1 (kelancipan lembah antar-busur)
    borderWidth: number; // Ketebalan bingkai luar
    doubleBorder: boolean;
    doubleBorderGap: number;
    fillBodyAbove: boolean; // Mengisi area kain di atas garis scallop
  };
}

export interface TulleNode extends BaseSceneNode {
  type: 'procedural-tulle';
  params: {
    pattern: 'hex' | 'diamond' | 'square';
    cellSize: number; // 8..128 px tile space
    threadWidth: number; // 0.5..8 px
    rotationDeg: number;
    /** ID PathNode opsional yang memotong area jaring tulle */
    clipPathId: NodeId | null;
  };
}

export interface PathStampNode extends BaseSceneNode {
  type: 'procedural-stamp';
  params: {
    targetPathId: NodeId;
    stampKind: 'picot' | 'pearl' | 'eyelet' | 'custom-svg';
    customStampPaths?: { closed: boolean; anchors: BezierAnchor[] }[];
    spacing: number; // Jarak antar stamp dalam satuan arc-length
    stampSize: number;
    normalOffset: number; // Geser keluar/masuk sepanjang vektor normal kurva
    alignToTangent: boolean;
    scaleTaperEnds: number; // 0..1 mengecil di kedua ujung kurva
    alternateFlip: boolean;
  };
}

export interface ProceduralLaceShuiNode extends BaseSceneNode {
  type: 'procedural-laceshui';
  params: LaceShuiParams;
}

export interface BotanicalExtractionParams {
  paperNormalize: boolean; // Default: true
  denoiseStrength: number; // 0..1 (default: 0.45)
  foxingRemoval: number; // 0..1 (default: 0.50)
  autoRemoveCaption: boolean; // Default: true
  extractionMode: 'engrave-bw' | 'lace-thread';
  inkThreshold: number; // 0..1 (default: 0.52)
  lineCrispness: number; // 0..1 (XDoG weight, default: 0.70)
  inkwashDepth: number; // 0.3..2.5 (gamma core, default: 1.15)
  threadPitchPx: number; // 3..12 px (untuk mode 'lace-thread', default: 5)
  cordonnetWidthPx: number; // 0..10 px (default: 3.5)
  transparentBg: boolean; // Default: true
}

export function createDefaultBotanicalExtractionParams(
  overrides: Partial<BotanicalExtractionParams> = {},
): BotanicalExtractionParams {
  return {
    paperNormalize: true,
    denoiseStrength: 0.45,
    foxingRemoval: 0.5,
    autoRemoveCaption: true,
    extractionMode: 'engrave-bw',
    inkThreshold: 0.52,
    lineCrispness: 0.7,
    inkwashDepth: 1.15,
    threadPitchPx: 5,
    cordonnetWidthPx: 3.5,
    transparentBg: true,
    ...overrides,
  };
}

export interface BotanicalMotifNode extends BaseSceneNode {
  type: 'botanical-motif';
  sourceDataUrl: string;
  extraction: BotanicalExtractionParams;
  cachedColorDataUrl?: string;
  cachedElevationDataUrl?: string;
  cachedSilhouettePolygon?: Vec2[][];
  cachedVectorLayers?: GeneratedSubLayer[];
  width: number;
  height: number;
}

export type SceneNode =
  | PathNode
  | GroupNode
  | ScallopNode
  | TulleNode
  | PathStampNode
  | ProceduralLaceShuiNode
  | BotanicalMotifNode;

export interface SymmetryConfig {
  mode: SymmetryMode;
  showAxes: boolean;
  previewTilesX: number; // Default 5 untuk Frieze, 3 untuk Wallpaper
  previewTilesY: number; // Default 1 untuk Frieze, 3 untuk Wallpaper
  ghostOpacity: number; // Default 0.65 agar Master Tile mudah dibedakan
}

export type PBRMaterialMode = 'sheer-lace' | 'opaque-brocade';

export interface PBRConfig {
  previewResolution: 512 | 1024;
  bevelRadiusPx: number; // Radius SDF untuk ketebalan benang (default 12)
  weaveScale: number; // Frekuensi micro-weave noise
  weaveIntensity: number; // 0..1
  normalStrength: number; // 0.1..10.0
  normalFormat: 'opengl' | 'directx';
  aoStrength: number; // 0..1
  aoRadiusPx: number; // 2..32
  dilationPx: number; // 0..24 (bleed padding anti-mipmap halo)
  baseColorHex: string; // Warna tint akhir benang renda
  roughnessBase: number; // 0.2..1.0
  sheenIntensity: number; // 0..1
  materialMode: PBRMaterialMode;
  brocadeBaseColor: string;
}

export type PatternDomain = 'trim-1d' | 'pattern-2d';

export interface DocumentState {
  schemaVersion: 1;
  id: string;
  name: string;
  patternDomain?: PatternDomain;
  tileWidth: number; // Default 1024 (Tile Space kanonik)
  tileHeight: number; // Default 512 (untuk trim 2:1) atau 1024 (1:1)
  rootIds: NodeId[]; // Urutan render bottom-to-top
  nodes: Record<NodeId, SceneNode>;
  symbolDefs?: Record<string, SymbolDef>;
  symmetry: SymmetryConfig;
  pbr: PBRConfig;
  guides?: UserGuide[];
}

export function resolvePatternDomain(
  doc: Pick<DocumentState, 'patternDomain' | 'symmetry'>,
): PatternDomain {
  if (doc.patternDomain === 'trim-1d' || doc.patternDomain === 'pattern-2d') {
    return doc.patternDomain;
  }
  return doc.symmetry.mode.startsWith('wall-') ? 'pattern-2d' : 'trim-1d';
}

// ============================================================================
// State Zones Outside Undo Stack (Section 2.1)
// ============================================================================

export interface Camera2D {
  panX: number;
  panY: number;
  zoom: number;
}

export type WorkspaceMode = '2d-design' | 'split' | '3d-lookdev';

export type ActiveTool =
  | 'select'
  | 'node-edit'
  | 'pen'
  | 'curvature'
  | 'line'
  | 'ellipse'
  | 'rect'
  | 'petal'
  | 'brush'
  | 'shape-builder'
  | 'width'
  | 'stamp';

export interface SnapConfig {
  enabled: boolean;
  snapToAxes: boolean;
  snapToTileBounds: boolean;
  snapToAnchors: boolean;
  snapToGrid: boolean;
  gridSize: number;
}

export type Viewport3DChannel =
  | 'final'
  | 'alpha'
  | 'normal'
  | 'height'
  | 'ao'
  | 'roughness'
  | 'wireframe';

export type SkirtPresetId = 'aristocrat-porcelain' | 'twilight-velvet' | 'blush-rococo';

export type SkirtDisplayMode =
  | 'ruffle-petticoat'
  | 'single-strip'
  | 'hem-trim'
  | 'full-skirt'
  | 'draped-fabric';

export type StudioThemeId = 'dark' | 'bright';

export type Camera3DPresetId = 'front-full' | 'hem-closeup' | 'backlight-sheer';

export interface SkirtParams {
  presetId: SkirtPresetId;
  displayMode?: SkirtDisplayMode;
  showFabricLining?: boolean;
  pleatCount: number;
  pleatAmplitude: number;
  repeatCount: number;
  trimHeight: number;
  overhangHeight: number;
}

export interface ViewportState {
  workspaceMode: WorkspaceMode;
  seamOffset50: boolean;
  showHemLine: boolean;
  layerDrawerOpen: boolean;
  inspectorOpen: boolean;
  camera2D: Camera2D;
  camera3DPreset?: Camera3DPresetId;
  studioTheme?: StudioThemeId;
  activeTool: ActiveTool;
  snapConfig: SnapConfig;
  showGrid: boolean;
  viewport3DChannel: Viewport3DChannel;
  skirtParams: SkirtParams;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  value: number;
  kind:
    | 'axis'
    | 'tile'
    | 'anchor'
    | 'grid'
    | 'user-guide'
    | 'align'
    | 'tangent'
    | 'perpendicular'
    | 'close';
  p1?: Vec2;
  p2?: Vec2;
  snapPoint?: Vec2;
}

export interface EphemeralState {
  selectedIds: NodeId[];
  selectedAnchorIds: string[];
  hoveredNodeId: NodeId | null;
  cursorTilePos: Vec2 | null;
  marqueeRect: { x: number; y: number; width: number; height: number } | null;
  snapGuides: SnapGuide[];
  isToolDrafting?: boolean;
}

// ============================================================================
// Deterministic Factories
// ============================================================================

let idSequence = 0;

export function createNodeId(prefix = 'node'): string {
  idSequence += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${idSequence.toString(36)}`;
}

export function createIdentityTransform(x = 0, y = 0): Transform2D {
  return {
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
  };
}

export function createDefaultStyle(overrides: Partial<NodeStyle> = {}): NodeStyle {
  return {
    fillEnabled: true,
    fillColor: '#F5F0E6',
    fillPattern: 'solid',
    fillHatchSpacing: 5,
    fillHatchAngleDeg: 45,
    fillOpacity: 1.0,
    strokeEnabled: true,
    strokeColor: '#FFFFFF',
    strokeWidth: 3,
    strokeAlign: 'center',
    doubleOutline: false,
    doubleOutlineGap: 6,
    doubleOutlineWidth: 2.5,
    strokeCap: 'round',
    strokeJoin: 'round',
    opacity: 1,
    elevation: 0.7,
    threadRoundness: 0.85,
    ...overrides,
  };
}

export function createDefaultSymmetryConfig(
  mode: SymmetryMode = 'frieze-p1m1',
): SymmetryConfig {
  const isFrieze = mode === 'none' || mode.startsWith('frieze-');
  return {
    mode,
    showAxes: true,
    previewTilesX: isFrieze ? 5 : 3,
    previewTilesY: isFrieze ? 1 : 3,
    ghostOpacity: 0.65,
  };
}

export function createDefaultPBRConfig(): PBRConfig {
  return {
    previewResolution: 512,
    bevelRadiusPx: 12,
    weaveScale: 48,
    weaveIntensity: 0.18,
    normalStrength: 3.2,
    normalFormat: 'opengl',
    aoStrength: 0.55,
    aoRadiusPx: 14,
    dilationPx: 12,
    baseColorHex: '#F4EFE6',
    roughnessBase: 0.72,
    sheenIntensity: 0.85,
    materialMode: 'sheer-lace',
    brocadeBaseColor: '#23202A',
  };
}

export type SampleMotifKind = 'petal' | 'arch' | 'oval' | 'eyelet';

export function createSampleMotifNode(
  kind: SampleMotifKind,
  tileWidth: number,
  tileHeight: number,
): PathNode {
  const cx = tileWidth * 0.25;
  const cy = tileHeight * 0.5;

  if (kind === 'arch') {
    const w = Math.min(tileWidth * 0.45, 380);
    const h = Math.min(tileHeight * 0.35, 160);
    const anchors: BezierAnchor[] = [
      {
        id: createNodeId('anc'),
        pos: { x: -w * 0.5, y: 0 },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: w * 0.16, y: h * 0.9 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: { x: 0, y: h },
        handleIn: { x: -w * 0.22, y: 0 },
        handleOut: { x: w * 0.22, y: 0 },
        mode: 'mirrored',
      },
      {
        id: createNodeId('anc'),
        pos: { x: w * 0.5, y: 0 },
        handleIn: { x: -w * 0.16, y: h * 0.9 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    ];
    return {
      id: createNodeId('path'),
      type: 'path',
      name: 'Scallop Sample Arch',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      layerRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0,
      punchThroughFond: false,
      transform: createIdentityTransform(tileWidth * 0.5, tileHeight * 0.56),
      style: createDefaultStyle({
        fillEnabled: false,
        strokeEnabled: true,
        strokeWidth: 16,
        elevation: 0.85,
      }),
      closed: false,
      anchors,
    };
  }

  if (kind === 'oval' || kind === 'eyelet') {
    const rx = kind === 'eyelet' ? 42 : 78;
    const ry = kind === 'eyelet' ? 42 : 52;
    const k = 0.5522847498;
    const anchors: BezierAnchor[] = [
      {
        id: createNodeId('anc'),
        pos: { x: 0, y: -ry },
        handleIn: { x: -rx * k, y: 0 },
        handleOut: { x: rx * k, y: 0 },
        mode: 'mirrored',
      },
      {
        id: createNodeId('anc'),
        pos: { x: rx, y: 0 },
        handleIn: { x: 0, y: -ry * k },
        handleOut: { x: 0, y: ry * k },
        mode: 'mirrored',
      },
      {
        id: createNodeId('anc'),
        pos: { x: 0, y: ry },
        handleIn: { x: rx * k, y: 0 },
        handleOut: { x: -rx * k, y: 0 },
        mode: 'mirrored',
      },
      {
        id: createNodeId('anc'),
        pos: { x: -rx, y: 0 },
        handleIn: { x: 0, y: ry * k },
        handleOut: { x: 0, y: -ry * k },
        mode: 'mirrored',
      },
    ];
    return {
      id: createNodeId('path'),
      type: 'path',
      name: kind === 'eyelet' ? 'Cutout Eyelet' : 'Lace Medallion',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: kind === 'eyelet' ? 'subtract' : 'add',
      layerRole: kind === 'eyelet' ? 'hole' : 'motif',
      knockoutBelow: kind !== 'eyelet',
      knockoutGapPx: 0,
      punchThroughFond: kind === 'eyelet',
      transform: createIdentityTransform(
        kind === 'eyelet' ? tileWidth * 0.5 : cx,
        kind === 'eyelet' ? tileHeight * 0.5 : cy,
      ),
      style: createDefaultStyle({
        fillEnabled: true,
        strokeEnabled: kind !== 'eyelet',
        strokeWidth: 6,
        elevation: kind === 'eyelet' ? 0.9 : 0.65,
      }),
      closed: true,
      anchors,
    };
  }

  // Default 'petal'
  const anchors: BezierAnchor[] = [
    {
      id: createNodeId('anc'),
      pos: { x: 0, y: -92 },
      handleIn: { x: -46, y: 12 },
      handleOut: { x: 46, y: 12 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: 64, y: 8 },
      handleIn: { x: 18, y: -44 },
      handleOut: { x: -12, y: 42 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: 0, y: 82 },
      handleIn: { x: 24, y: 0 },
      handleOut: { x: -24, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: -64, y: 8 },
      handleIn: { x: 12, y: 42 },
      handleOut: { x: -18, y: -44 },
      mode: 'mirrored',
    },
  ];
  return {
    id: createNodeId('path'),
    type: 'path',
    name: 'Floral Petal Motif',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(cx, cy),
    style: createDefaultStyle({
      fillEnabled: true,
      strokeEnabled: true,
      strokeWidth: 8,
      elevation: 0.78,
    }),
    closed: true,
    anchors,
  };
}

export function createDefaultDocument(name = 'Untitled Lace Trim'): DocumentState {
  const tileWidth = 1024;
  const tileHeight = 512;

  // 1. Upper lace canopy clip shape (invisible helper for Hex Tulle Netting above scalloped hem)
  const canopyClip: PathNode = {
    id: createNodeId('path'),
    type: 'path',
    name: 'Tulle Canopy Clip',
    parentId: null,
    visible: false,
    locked: true,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({ fillEnabled: false, strokeEnabled: false }),
    closed: true,
    anchors: [
      { id: createNodeId('anc'), pos: { x: -32, y: 12 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth + 32, y: 12 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth + 32, y: 295 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth * 0.75, y: 408 }, handleIn: { x: 90, y: 0 }, handleOut: { x: -90, y: 0 }, mode: 'mirrored' },
      { id: createNodeId('anc'), pos: { x: tileWidth * 0.5, y: 295 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth * 0.25, y: 408 }, handleIn: { x: 90, y: 0 }, handleOut: { x: -90, y: 0 }, mode: 'mirrored' },
      { id: createNodeId('anc'), pos: { x: -32, y: 295 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ],
  };

  // 2. Delicate Hex Tulle Netting across the upper lace band
  const tulle: TulleNode = {
    id: createNodeId('tulle'),
    type: 'procedural-tulle',
    name: 'Hex Tulle Netting',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'fond',
    knockoutBelow: false,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: false,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 2.2,
      opacity: 0.9,
      elevation: 0.35,
      threadRoundness: 0.9,
    }),
    params: {
      pattern: 'hex',
      cellSize: 32,
      threadWidth: 2.2,
      rotationDeg: 0,
      clipPathId: canopyClip.id,
    },
  };

  // 3. Top satin/corded heading border ribbon (y = 20..36)
  const topRibbon: PathNode = {
    id: createNodeId('path'),
    type: 'path',
    name: 'Top Heading Band',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      fillColor: '#F5F0E6',
      strokeEnabled: false,
      elevation: 0.72,
      threadRoundness: 0.7,
    }),
    closed: true,
    anchors: [
      { id: createNodeId('anc'), pos: { x: -16, y: 10 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth + 16, y: 10 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: tileWidth + 16, y: 34 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: createNodeId('anc'), pos: { x: -16, y: 34 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ],
  };

  // 4. Primary Symmetrical Floral Medallion (mirrored across x = W/2 by frieze-p1m1)
  const petal = createSampleMotifNode('petal', tileWidth, tileHeight);
  petal.name = 'Floral Lace Medallion';
  petal.transform.x = 256;
  petal.transform.y = 186;
  petal.transform.scaleX = 0.92;
  petal.transform.scaleY = 0.92;
  petal.style.elevation = 0.92;
  petal.style.strokeWidth = 6;

  // 5. Cutout Eyelet inside the medallion (demonstrates live Subtract right away)
  const eyelet = createSampleMotifNode('eyelet', tileWidth, tileHeight);
  eyelet.name = 'Medallion Eyelet Cutout';
  eyelet.transform.x = 256;
  eyelet.transform.y = 192;
  eyelet.transform.scaleX = 0.58;
  eyelet.transform.scaleY = 0.58;
  eyelet.booleanOp = 'subtract';
  eyelet.layerRole = 'hole';
  eyelet.knockoutBelow = false;
  eyelet.punchThroughFond = true;

  // 6. Double-border Scallop Trim Arch
  const scallop: ScallopNode = {
    id: createNodeId('scallop'),
    type: 'procedural-scallop',
    name: 'Scallop Trim Arch',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: false,
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: 11,
      elevation: 0.9,
      threadRoundness: 0.95,
    }),
    params: {
      archCount: 2,
      yBaseline: 292,
      archDepth: 118,
      cuspSharpness: 0.7,
      borderWidth: 11,
      doubleBorder: true,
      doubleBorderGap: 20,
      fillBodyAbove: false,
    },
  };

  // 7. Delicate Picot loops along the Scallop Arch
  const picot: PathStampNode = {
    id: createNodeId('stamp'),
    type: 'procedural-stamp',
    name: 'Picot Edge Trim',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 2,
      elevation: 0.85,
      threadRoundness: 0.9,
    }),
    params: {
      targetPathId: scallop.id,
      stampKind: 'picot',
      spacing: 30,
      stampSize: 15,
      normalOffset: 4,
      alignToTangent: true,
      scaleTaperEnds: 0,
      alternateFlip: false,
    },
  };

  return {
    schemaVersion: 1,
    id: createNodeId('doc'),
    name,
    patternDomain: 'trim-1d',
    tileWidth,
    tileHeight,
    rootIds: [
      canopyClip.id,
      tulle.id,
      topRibbon.id,
      petal.id,
      eyelet.id,
      scallop.id,
      picot.id,
    ],
    nodes: {
      [canopyClip.id]: canopyClip,
      [tulle.id]: tulle,
      [topRibbon.id]: topRibbon,
      [petal.id]: petal,
      [eyelet.id]: eyelet,
      [scallop.id]: scallop,
      [picot.id]: picot,
    },
    symmetry: createDefaultSymmetryConfig('frieze-p1m1'),
    pbr: createDefaultPBRConfig(),
    symbolDefs: {},
    guides: [],
  };
}

export function createDefaultViewportState(): ViewportState {
  return {
    workspaceMode: '2d-design',
    seamOffset50: false,
    showHemLine: true,
    layerDrawerOpen: true,
    inspectorOpen: true,
    camera2D: { panX: 64, panY: 64, zoom: 0.65 },
    activeTool: 'select',
    snapConfig: {
      enabled: true,
      snapToAxes: true,
      snapToTileBounds: true,
      snapToAnchors: true,
      snapToGrid: false,
      gridSize: 32,
    },
    showGrid: true,
    camera3DPreset: 'front-full',
    viewport3DChannel: 'final',
    skirtParams: {
      presetId: 'aristocrat-porcelain',
      displayMode: 'hem-trim',
      showFabricLining: true,
      pleatCount: 14,
      pleatAmplitude: 0.16,
      repeatCount: 16,
      trimHeight: 0.22,
      overhangHeight: 0.14,
    },
  };
}

export function createDefaultEphemeralState(): EphemeralState {
  return {
    selectedIds: [],
    selectedAnchorIds: [],
    hoveredNodeId: null,
    cursorTilePos: null,
    marqueeRect: null,
    snapGuides: [],
    isToolDrafting: false,
  };
}
