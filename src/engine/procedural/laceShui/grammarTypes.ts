import type {
  BezierAnchor,
  BooleanOp,
  FillPattern,
  LayerRole,
  StrokeAlign,
  Vec2,
} from '../../document/schema';

export type LaceShuiArchetypeId =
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
  stats: {
    generationMs: number;
    bridgeCount: number;
    scrollCount: number;
    botanicalCount: number;
    eyeletCount: number;
  };
}
