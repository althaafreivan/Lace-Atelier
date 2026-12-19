import type {
  BezierAnchor,
  BooleanOp,
  FillPattern,
  LayerRole,
  StrokeAlign,
  SymbolDef,
  Vec2,
} from '../../document/schema';
import type { FreeformRecipe } from '../freeform/genome';

export type LaceShuiArchetypeId =
  // V8 Freeform Seed-Driven Engine
  | 'freeform-trim-1d'
  | 'freeform-pattern-2d'
  // V7 Dual-Domain 1D Trim Presets (trim1d/)
  | 'trim-spoked-wheel'
  | 'trim-scalloped-shell'
  | 'trim-double-rail-vine'
  | 'trim-venetian-scroll'
  | 'trim-raschel-lotus'
  // V7 Dual-Domain 2D Pattern Presets (pattern2d/)
  | 'pat2d-chantilly-ogee'
  | 'pat2d-guipure-lotus'
  | 'pat2d-baroque-damask'
  | 'pat2d-swiss-eyelet'
  // Legacy V4 Presets
  | 'raschel-floral-lotus'
  | 'chantilly-sheer-blossom'
  | 'venise-guipure-relief'
  | 'gothic-rose-tracery'
  | 'broderie-anglaise-eyelet'
  // Backward-compatible aliases (normalized automatically via normalizeArchetypeId)
  | 'victorian-floral'
  | 'gothic-cathedral'
  | 'venise-guipure'
  | 'baroque-rinceaux'
  | 'delicate-eyelet';

export interface LaceShuiParams {
  archetype: LaceShuiArchetypeId;
  seed: number;
  /** Number of arches across Master Tile width (1..8) */
  archCount: number;
  /** Arch silhouette exponent alpha (0.45 Gothic pointed .. 1.55 wide Rococo) */
  archPointiness: number;
  /** Botanical density / size balance (0.15 .. 1.0) */
  floralDensity: number;
  /** Euler Clothoid scroll complexity (0.0 .. 1.0) */
  vineComplexity: number;
  /** Balance: 0 = dense Guipure bridges (no tulle), 1 = airy Hex Tulle */
  bridgeTulleMix: number;
  /** Base thread weight multiplier (0.5 .. 1.8) */
  threadWeight: number;
  /** V7 artisan perturbation strength (0..1, default 0.45) */
  organicImperfection?: number;
  /** V7 canonical ground net cell scale in px (14..48, default 24) */
  fondMeshScale?: number;
  /** V7 auto-knockout clearance gap in px (0..6, default 1.5) */
  knockoutGapPx?: number;
  /** V7 toggle flow-aligned curvilinear hatching (default true) */
  flowAlignedHatch?: boolean;
  /** V7 toggle openwork eyelet/vein hole cutouts (default true) */
  openworkHoles?: boolean;
  /** V8 Freeform Seed-Driven DNA recipe (used when archetype is freeform-*) */
  freeformRecipe?: FreeformRecipe;
}

export interface ArchetypePreset {
  id: LaceShuiArchetypeId;
  name: string;
  subtitle: string;
  defaults: Omit<LaceShuiParams, 'seed'>;
}

export interface BudAnchor {
  pos: Vec2;
  tangent: Vec2;
  normal: Vec2;
  /** 0..1 importance weight for rosette vs leaf placement */
  weight: number;
  /** Arch index to group mirror pairs cleanly */
  archIndex: number;
}

export type LaceShuiLayerRole =
  | 'skeleton'
  | 'scrolls'
  | 'botanical'
  | 'bridges'
  | 'mesh-picots';

export interface GeneratedSubLayer {
  id: string;
  name: string;
  role: LaceShuiLayerRole;
  booleanOp: BooleanOp;
  semanticRole?: LayerRole;
  knockoutBelow?: boolean;
  knockoutGapPx?: number;
  punchThroughFond?: boolean;
  elevation: number;
  threadRoundness: number;
  fillEnabled: boolean;
  fillColor: string;
  fillPattern?: FillPattern;
  fillHatchSpacing?: number;
  fillHatchAngleDeg?: number;
  fillOpacity?: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  strokeAlign?: StrokeAlign;
  doubleOutline?: boolean;
  doubleOutlineGap?: number;
  doubleOutlineWidth?: number;
  opacity: number;
  subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }>;
  /** V8 optional symbol instancing reference resolved against GeneratedLayerSet.symbolDefs */
  sourceSymbolId?: string;
  symbolInstances?: Array<{
    x: number;
    y: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
  }>;
}

export interface FanPetalSpec {
  origin: Vec2;
  angleRad: number;
  length: number;
  width: number;
  /** 'lotus' rounded fluted obovate petal, 'leaf' pointed openwork leaf, 'rose' broad rose petal */
  kind: 'lotus' | 'leaf' | 'rose';
  isSecondary?: boolean;
  hasEyelet?: boolean;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  poly: Vec2[];
}

export interface FanGroupSpec {
  center: Vec2;
  kind: 'primary-lotus' | 'secondary-valley' | 'upper-rosette';
  archIndex: number;
  petals: FanPetalSpec[];
}

export interface SilhouetteFrame {
  /** Closed polygon containing the interior lace field [top heading .. bottom scallop] */
  silhouettePoly: Vec2[];
  /** Polyline along the bottom scallop edge from x=0 to x=tileWidth */
  edgePolyline: Vec2[];
  /** Uniformly sampled bottom envelope Y lookup across [0..tileWidth] for O(1) fast mesh clipping */
  edgeYTable?: Float64Array;
  /** Vertical positions of arch peaks/valleys for motif placement */
  yHeadingTop: number;
  yHeadingBottom: number;
  yBaseline: number;
  archDepth: number;
  archWidth: number;
  medallionCenters: Vec2[];
  /** Contour-driven floral fan clusters & closed petal polygons */
  fanGroups?: FanGroupSpec[];
  fanPetalPolys?: Array<{
    bbox: { minX: number; minY: number; maxX: number; maxY: number };
    poly: Vec2[];
  }>;
}

export interface GeneratedLayerSet {
  params: LaceShuiParams;
  tileWidth: number;
  tileHeight: number;
  frame: SilhouetteFrame;
  layers: GeneratedSubLayer[];
  symbolDefs?: Record<string, SymbolDef>;
  freeformMeta?: {
    speciesTag: string;
    structureKind: string;
    symmetryMode: string;
    tasteScore: number;
    coverage: number;
    anchorCount: number;
    attemptCount: number;
  };
  stats: {
    generationMs: number;
    bridgeCount: number;
    scrollCount: number;
    botanicalCount: number;
    eyeletCount: number;
  };
}
