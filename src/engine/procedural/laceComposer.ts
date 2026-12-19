import {
  createDefaultStyle,
  createDefaultSymmetryConfig,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type DocumentState,
  type LayerRole,
  type NodeId,
  type PathNode,
  type SceneNode,
  type SymmetryMode,
  type Vec2,
} from '../document/schema';
import {
  clamp,
  computeCatmullRomAnchors,
  flattenSubPathToPolyline,
  type SubPathData,
} from '../geometry/bezierMath';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../geometry/pathSampler';
import { clipSegmentExactToPolygon } from '../geometry/procedural';
import { buildEllipseAnchors } from '../tools/constraints';
import { mulberry32, nextDeterministicSeed } from './shared/prng';

export type SilhouetteStyle =
  | 'single-scallop'
  | 'double-scallop'
  | 'gothic-arch'
  | 'ogee-baroque'
  | 'straight-allover';

export type TulleStyle =
  | 'hex-bobbinet'
  | 'diamond-lattice'
  | 'cross-hatch'
  | 'open-guipure';

export type HeroMotifStyle =
  | 'polar-rose'
  | 'baroque-scroll'
  | 'fleur-de-lis'
  | 'braided-ribbon';

export type EdgingStyle = 'picot-loops' | 'pearl-beads' | 'double-cordonnet';

export type ProceduralPresetId =
  | 'victorian-rose'
  | 'gothic-chantilly'
  | 'venetian-guipure'
  | 'royal-lolita'
  | 'broderie-eyelet'
  | 'baroque-brocade';

export type ProceduralLayerKey =
  | 'silhouette'
  | 'tulle'
  | 'heroMotif'
  | 'edging'
  | 'eyelets';

export interface ProceduralLaceRecipe {
  presetId: ProceduralPresetId;
  name: string;
  seed: number;
  symmetryMode: SymmetryMode;
  tileWidth: number;
  tileHeight: number;
  silhouette: SilhouetteStyle;
  tullePattern: TulleStyle;
  heroMotif: HeroMotifStyle;
  edging: EdgingStyle;
  /** 0..1 */
  complexity: number;
  /** 0..1 (higher = lighter/airier mesh + larger eyelets) */
  openness: number;
  /** 0..1 */
  archDensity: number;
  /** 0..1 */
  threadWeight: number;
  locks: Record<ProceduralLayerKey, boolean>;
}

export interface ProceduralPresetDefinition {
  id: ProceduralPresetId;
  label: string;
  subtitle: string;
  recipe: ProceduralLaceRecipe;
}

const DEFAULT_LOCKS: Record<ProceduralLayerKey, boolean> = {
  silhouette: false,
  tulle: false,
  heroMotif: false,
  edging: false,
  eyelets: false,
};

export const PROCEDURAL_PRESETS: ProceduralPresetDefinition[] = [
  {
    id: 'victorian-rose',
    label: 'Victorian Rose Scallop',
    subtitle: 'Double Scallop · Polar Rose · Picots',
    recipe: {
      presetId: 'victorian-rose',
      name: 'Victorian Rose Scallop',
      seed: 1847,
      symmetryMode: 'frieze-p1m1',
      tileWidth: 1024,
      tileHeight: 512,
      silhouette: 'double-scallop',
      tullePattern: 'hex-bobbinet',
      heroMotif: 'polar-rose',
      edging: 'picot-loops',
      complexity: 0.68,
      openness: 0.52,
      archDensity: 0.45,
      threadWeight: 0.52,
      locks: { ...DEFAULT_LOCKS },
    },
  },
  {
    id: 'gothic-chantilly',
    label: 'Gothic Chantilly Arch',
    subtitle: 'Pointed Arch · Fleur-de-lis · Lattice',
    recipe: {
      presetId: 'gothic-chantilly',
      name: 'Gothic Chantilly Arch',
      seed: 1392,
      symmetryMode: 'frieze-p1m1',
      tileWidth: 1024,
      tileHeight: 512,
      silhouette: 'gothic-arch',
      tullePattern: 'diamond-lattice',
      heroMotif: 'fleur-de-lis',
      edging: 'picot-loops',
      complexity: 0.72,
      openness: 0.58,
      archDensity: 0.5,
      threadWeight: 0.46,
      locks: { ...DEFAULT_LOCKS },
    },
  },
  {
    id: 'venetian-guipure',
    label: 'Venetian Guipure',
    subtitle: 'Ogee Arch · Baroque Vine · Cordonnet',
    recipe: {
      presetId: 'venetian-guipure',
      name: 'Venetian Guipure',
      seed: 1624,
      symmetryMode: 'frieze-p1m1',
      tileWidth: 1024,
      tileHeight: 512,
      silhouette: 'ogee-baroque',
      tullePattern: 'open-guipure',
      heroMotif: 'baroque-scroll',
      edging: 'double-cordonnet',
      complexity: 0.78,
      openness: 0.65,
      archDensity: 0.4,
      threadWeight: 0.66,
      locks: { ...DEFAULT_LOCKS },
    },
  },
  {
    id: 'royal-lolita',
    label: 'Royal Lolita Crown',
    subtitle: 'Single Scallop · Crown Crest · Pearls',
    recipe: {
      presetId: 'royal-lolita',
      name: 'Royal Lolita Crown',
      seed: 1775,
      symmetryMode: 'frieze-p1m1',
      tileWidth: 1024,
      tileHeight: 512,
      silhouette: 'single-scallop',
      tullePattern: 'hex-bobbinet',
      heroMotif: 'fleur-de-lis',
      edging: 'pearl-beads',
      complexity: 0.64,
      openness: 0.44,
      archDensity: 0.6,
      threadWeight: 0.58,
      locks: { ...DEFAULT_LOCKS },
    },
  },
  {
    id: 'broderie-eyelet',
    label: 'Broderie Eyelet Trim',
    subtitle: 'Double Scallop · Cross-Hatch · Eyelets',
    recipe: {
      presetId: 'broderie-eyelet',
      name: 'Broderie Eyelet Trim',
      seed: 1889,
      symmetryMode: 'frieze-p1m1',
      tileWidth: 1024,
      tileHeight: 512,
      silhouette: 'double-scallop',
      tullePattern: 'cross-hatch',
      heroMotif: 'polar-rose',
      edging: 'picot-loops',
      complexity: 0.82,
      openness: 0.72,
      archDensity: 0.55,
      threadWeight: 0.54,
      locks: { ...DEFAULT_LOCKS },
    },
  },
  {
    id: 'baroque-brocade',
    label: 'Baroque Brocade 2D',
    subtitle: '2D Wallpaper · Interlaced Braid · Scrolls',
    recipe: {
      presetId: 'baroque-brocade',
      name: 'Baroque Brocade 2D',
      seed: 1715,
      symmetryMode: 'wall-p2mm',
      tileWidth: 1024,
      tileHeight: 1024,
      silhouette: 'straight-allover',
      tullePattern: 'diamond-lattice',
      heroMotif: 'braided-ribbon',
      edging: 'double-cordonnet',
      complexity: 0.76,
      openness: 0.48,
      archDensity: 0.5,
      threadWeight: 0.62,
      locks: { ...DEFAULT_LOCKS },
    },
  },
];

export function getPresetRecipe(presetId: ProceduralPresetId): ProceduralLaceRecipe {
  const found = PROCEDURAL_PRESETS.find((p) => p.id === presetId) ?? PROCEDURAL_PRESETS[0];
  return {
    ...found.recipe,
    locks: { ...found.recipe.locks },
  };
}

/** Deterministic Mulberry32 PRNG */
export function createMulberry32(seed: number): () => number {
  return mulberry32(seed);
}

function makeCorner(x: number, y: number): BezierAnchor {
  return {
    id: createNodeId('anc'),
    pos: { x, y },
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner',
  };
}

function makeLineSubPath(a: Vec2, b: Vec2): SubPathData {
  return {
    closed: false,
    anchors: [makeCorner(a.x, a.y), makeCorner(b.x, b.y)],
  };
}

function pointInPoly(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const hit =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function buildArchCurveAnchors(
  silhouette: SilhouetteStyle,
  archCount: number,
  tileWidth: number,
  yBaseline: number,
  archDepth: number,
): BezierAnchor[] {
  const count = Math.max(1, archCount);
  const archW = tileWidth / count;
  const anchors: BezierAnchor[] = [];

  for (let i = 0; i <= count; i++) {
    const x = i * archW;
    if (silhouette === 'gothic-arch') {
      anchors.push({
        id: createNodeId('anc'),
        pos: { x, y: yBaseline },
        handleIn: i === 0 ? { x: 0, y: 0 } : { x: -archW * 0.16, y: archDepth * 0.55 },
        handleOut: i === count ? { x: 0, y: 0 } : { x: archW * 0.16, y: archDepth * 0.55 },
        mode: 'corner',
      });
      if (i < count) {
        // Pointed Gothic cusp peak
        anchors.push({
          id: createNodeId('anc'),
          pos: { x: (i + 0.5) * archW, y: yBaseline + archDepth * 1.06 },
          handleIn: { x: -archW * 0.12, y: -archDepth * 0.16 },
          handleOut: { x: archW * 0.12, y: -archDepth * 0.16 },
          mode: 'corner',
        });
      }
    } else if (silhouette === 'ogee-baroque') {
      anchors.push({
        id: createNodeId('anc'),
        pos: { x, y: yBaseline },
        handleIn: i === 0 ? { x: 0, y: 0 } : { x: -archW * 0.24, y: 0 },
        handleOut: i === count ? { x: 0, y: 0 } : { x: archW * 0.24, y: 0 },
        mode: 'mirrored',
      });
      if (i < count) {
        const mx = (i + 0.5) * archW;
        // S-inflection ogee curve
        anchors.push({
          id: createNodeId('anc'),
          pos: { x: mx - archW * 0.2, y: yBaseline + archDepth * 0.58 },
          handleIn: { x: -archW * 0.08, y: -archDepth * 0.25 },
          handleOut: { x: archW * 0.08, y: archDepth * 0.25 },
          mode: 'mirrored',
        });
        anchors.push({
          id: createNodeId('anc'),
          pos: { x: mx, y: yBaseline + archDepth * 1.04 },
          handleIn: { x: -archW * 0.08, y: -archDepth * 0.08 },
          handleOut: { x: archW * 0.08, y: -archDepth * 0.08 },
          mode: 'corner',
        });
        anchors.push({
          id: createNodeId('anc'),
          pos: { x: mx + archW * 0.2, y: yBaseline + archDepth * 0.58 },
          handleIn: { x: -archW * 0.08, y: archDepth * 0.25 },
          handleOut: { x: archW * 0.08, y: -archDepth * 0.25 },
          mode: 'mirrored',
        });
      }
    } else {
      // single-scallop or double-scallop
      anchors.push({
        id: createNodeId('anc'),
        pos: { x, y: yBaseline },
        handleIn: i === 0 ? { x: 0, y: 0 } : { x: -archW * 0.08, y: archDepth * 0.72 },
        handleOut: i === count ? { x: 0, y: 0 } : { x: archW * 0.08, y: archDepth * 0.72 },
        mode: 'corner',
      });
      if (i < count) {
        anchors.push({
          id: createNodeId('anc'),
          pos: { x: (i + 0.5) * archW, y: yBaseline + archDepth },
          handleIn: { x: -archW * 0.24, y: 0 },
          handleOut: { x: archW * 0.24, y: 0 },
          mode: 'mirrored',
        });
      }
    }
  }

  return anchors;
}

function generateTulleSubPaths(
  pattern: TulleStyle,
  poly: Vec2[],
  tileWidth: number,
  tileHeight: number,
  cellSize: number,
): SubPathData[] {
  const subPaths: SubPathData[] = [];
  const minX = -cellSize;
  const maxX = tileWidth + cellSize;
  const minY = 0;
  const maxY = tileHeight + cellSize;

  const pushClipped = (a: Vec2, b: Vec2) => {
    const segs = clipSegmentExactToPolygon(a, b, poly);
    for (const [sa, sb] of segs) {
      subPaths.push(makeLineSubPath(sa, sb));
    }
  };

  if (pattern === 'cross-hatch') {
    const step = cellSize;
    for (let x = minX; x <= maxX; x += step) {
      pushClipped({ x, y: minY }, { x, y: maxY });
    }
    for (let y = minY; y <= maxY; y += step) {
      pushClipped({ x: minX, y }, { x: maxX, y });
    }
    return subPaths;
  }

  if (pattern === 'diamond-lattice' || pattern === 'open-guipure') {
    const stepX = pattern === 'open-guipure' ? cellSize * 1.45 : cellSize;
    const stepY = pattern === 'open-guipure' ? cellSize * 1.05 : cellSize * 0.72;
    const cols = Math.ceil((maxX - minX) / stepX) + 1;
    const rows = Math.ceil((maxY - minY) / stepY) + 1;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = minX + c * stepX;
        const y = minY + r * stepY;
        pushClipped({ x, y }, { x: x + stepX, y: y + stepY });
        pushClipped({ x: x + stepX, y }, { x, y: y + stepY });
      }
    }
    return subPaths;
  }

  // 'hex-bobbinet' honeycomb
  const r = cellSize * 0.5;
  const dx = 1.5 * r;
  const dy = Math.sqrt(3) * r;
  const cols = Math.ceil((maxX - minX) / dx) + 2;
  const rows = Math.ceil((maxY - minY) / dy) + 2;
  for (let col = -1; col <= cols; col++) {
    const cx = minX + col * dx;
    const yOff = (col & 1) !== 0 ? dy * 0.5 : 0;
    for (let row = -1; row <= rows; row++) {
      const cy = minY + row * dy + yOff;
      const v0 = { x: cx + r, y: cy };
      const v1 = { x: cx + r * 0.5, y: cy + dy * 0.5 };
      const v2 = { x: cx - r * 0.5, y: cy + dy * 0.5 };
      const v3 = { x: cx - r, y: cy };
      pushClipped(v0, v1);
      pushClipped(v1, v2);
      pushClipped(v2, v3);
    }
  }
  return subPaths;
}

function buildPolarRoseSubPaths(
  cx: number,
  cy: number,
  radius: number,
  petals: number,
  rng: () => number,
): { outer: SubPathData; inner: SubPathData; holeRadius: number } {
  const sampleCount = petals * 4;
  const phase = rng() * Math.PI * 0.2;
  const outerPts: Vec2[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const theta = (i / sampleCount) * Math.PI * 2;
    const r = radius * (0.58 + 0.42 * Math.cos(petals * (theta + phase)));
    outerPts.push({
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
    });
  }
  const innerPts: Vec2[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const theta = (i / sampleCount) * Math.PI * 2;
    const r = radius * 0.42 * (0.72 + 0.28 * Math.cos(petals * theta));
    innerPts.push({
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
    });
  }
  return {
    outer: { closed: true, anchors: computeCatmullRomAnchors(outerPts, true) },
    inner: { closed: true, anchors: computeCatmullRomAnchors(innerPts, true) },
    holeRadius: radius * 0.16,
  };
}

function buildBaroqueScrollSubPaths(
  cx: number,
  cy: number,
  spanX: number,
  spanY: number,
  turns: number,
): SubPathData[] {
  const subPaths: SubPathData[] = [];
  for (const dir of [-1, 1]) {
    const pts: Vec2[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = t * Math.PI * (1.25 + turns * 0.6);
      const r = (1 - t * 0.72) * spanX * 0.45;
      pts.push({
        x: cx + dir * (t * spanX * 0.35 + Math.cos(ang) * r * 0.48),
        y: cy + Math.sin(ang) * spanY * 0.45 * (1 - t * 0.45),
      });
    }
    subPaths.push({ closed: false, anchors: computeCatmullRomAnchors(pts, false) });

    // Teardrop bud leaf above scroll
    const budPts: Vec2[] = [
      { x: cx + dir * spanX * 0.18, y: cy - spanY * 0.08 },
      { x: cx + dir * spanX * 0.32, y: cy - spanY * 0.34 },
      { x: cx + dir * spanX * 0.46, y: cy - spanY * 0.22 },
      { x: cx + dir * spanX * 0.3, y: cy - spanY * 0.04 },
    ];
    subPaths.push({ closed: true, anchors: computeCatmullRomAnchors(budPts, true) });
  }
  return subPaths;
}

function buildFleurDeLisSubPaths(
  cx: number,
  cy: number,
  scale: number,
): SubPathData[] {
  const centerPetal: Vec2[] = [
    { x: cx, y: cy - scale * 0.95 },
    { x: cx + scale * 0.24, y: cy - scale * 0.35 },
    { x: cx + scale * 0.14, y: cy + scale * 0.28 },
    { x: cx - scale * 0.14, y: cy + scale * 0.28 },
    { x: cx - scale * 0.24, y: cy - scale * 0.35 },
  ];
  const leftCurl: Vec2[] = [
    { x: cx - scale * 0.1, y: cy + scale * 0.15 },
    { x: cx - scale * 0.68, y: cy - scale * 0.26 },
    { x: cx - scale * 0.76, y: cy + scale * 0.14 },
    { x: cx - scale * 0.42, y: cy + scale * 0.32 },
  ];
  const rightCurl: Vec2[] = [
    { x: cx + scale * 0.1, y: cy + scale * 0.15 },
    { x: cx + scale * 0.68, y: cy - scale * 0.26 },
    { x: cx + scale * 0.76, y: cy + scale * 0.14 },
    { x: cx + scale * 0.42, y: cy + scale * 0.32 },
  ];
  const collar: Vec2[] = [
    { x: cx - scale * 0.38, y: cy + scale * 0.28 },
    { x: cx + scale * 0.38, y: cy + scale * 0.28 },
    { x: cx + scale * 0.34, y: cy + scale * 0.42 },
    { x: cx - scale * 0.34, y: cy + scale * 0.42 },
  ];
  return [
    { closed: true, anchors: computeCatmullRomAnchors(centerPetal, true) },
    { closed: true, anchors: computeCatmullRomAnchors(leftCurl, true) },
    { closed: true, anchors: computeCatmullRomAnchors(rightCurl, true) },
    { closed: true, anchors: computeCatmullRomAnchors(collar, true) },
  ];
}

function buildBraidedRibbonStrands(
  tileWidth: number,
  centerY: number,
  amp: number,
  waves: number,
): { overSubPaths: SubPathData[]; underSubPaths: SubPathData[] } {
  const overSubPaths: SubPathData[] = [];
  const underSubPaths: SubPathData[] = [];
  const halfWaves = Math.max(2, waves * 2);
  const segW = tileWidth / halfWaves;

  for (let i = 0; i < halfWaves; i++) {
    const x0 = i * segW;
    const x1 = (i + 1) * segW;
    const ptsA: Vec2[] = [];
    const ptsB: Vec2[] = [];
    for (let s = 0; s <= 6; s++) {
      const t = s / 6;
      const x = x0 + (x1 - x0) * t;
      const phase = ((i + t) / halfWaves) * waves * Math.PI * 2;
      ptsA.push({ x, y: centerY + Math.sin(phase) * amp });
      ptsB.push({ x, y: centerY - Math.sin(phase) * amp });
    }
    const spA: SubPathData = { closed: false, anchors: computeCatmullRomAnchors(ptsA, false) };
    const spB: SubPathData = { closed: false, anchors: computeCatmullRomAnchors(ptsB, false) };
    if (i % 2 === 0) {
      overSubPaths.push(spA);
      underSubPaths.push(spB);
    } else {
      overSubPaths.push(spB);
      underSubPaths.push(spA);
    }
  }
  return { overSubPaths, underSubPaths };
}

function buildEdgingStampSubPaths(
  archAnchors: BezierAnchor[],
  edging: EdgingStyle,
  spacing: number,
  size: number,
): SubPathData[] {
  if (edging === 'double-cordonnet') return [];
  const lut = buildArcLengthLUT(archAnchors, false, 32);
  const samples = sampleUniformBySpacing(lut, Math.max(10, spacing), true);
  const out: SubPathData[] = [];

  for (const s of samples) {
    const cx = s.pos.x + s.normal.x * (size * 0.25);
    const cy = s.pos.y + s.normal.y * (size * 0.25);

    if (edging === 'pearl-beads') {
      out.push({
        closed: true,
        anchors: buildEllipseAnchors(cx, cy, size * 0.42, size * 0.42),
      });
    } else {
      // 'picot-loops' oriented outward along normal
      const tx = s.tangent.x * size * 0.34;
      const ty = s.tangent.y * size * 0.34;
      const nx = s.normal.x * size * 0.9;
      const ny = s.normal.y * size * 0.9;
      const pts: Vec2[] = [
        { x: s.pos.x - tx, y: s.pos.y - ty },
        { x: s.pos.x - tx * 0.7 + nx * 0.65, y: s.pos.y - ty * 0.7 + ny * 0.65 },
        { x: s.pos.x + nx, y: s.pos.y + ny },
        { x: s.pos.x + tx * 0.7 + nx * 0.65, y: s.pos.y + ty * 0.7 + ny * 0.65 },
        { x: s.pos.x + tx, y: s.pos.y + ty },
      ];
      out.push({ closed: true, anchors: computeCatmullRomAnchors(pts, true) });
    }
  }
  return out;
}

function makePathNode(
  name: string,
  subPaths: SubPathData[],
  styleOverrides: Parameters<typeof createDefaultStyle>[0],
  booleanOp: PathNode['booleanOp'] = 'add',
  semantics?: {
    layerRole?: LayerRole;
    knockoutBelow?: boolean;
    knockoutGapPx?: number;
    punchThroughFond?: boolean;
  },
): PathNode {
  const primary = subPaths[0] ?? { closed: false, anchors: [] };
  const layerRole: LayerRole =
    semantics?.layerRole ?? (booleanOp === 'subtract' ? 'hole' : 'motif');
  return {
    id: createNodeId('path'),
    type: 'path',
    name,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp,
    layerRole,
    knockoutBelow: semantics?.knockoutBelow ?? layerRole === 'motif',
    knockoutGapPx: semantics?.knockoutGapPx ?? 0,
    punchThroughFond: semantics?.punchThroughFond ?? layerRole === 'hole',
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle(styleOverrides),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: subPaths.length > 1 ? subPaths.slice(1) : undefined,
  };
}

export interface ComposedProceduralLace {
  nodes: Record<NodeId, SceneNode>;
  rootIds: NodeId[];
  symmetryMode: SymmetryMode;
  tileWidth: number;
  tileHeight: number;
}

/**
 * Deterministic 5-layer procedural lace composer powered by Mulberry32 PRNG.
 * Produces canonical PathNodes compatible with 2D renderer, WebGL2 PBR, 3D Skirt, Bake & Export.
 */
export function composeProceduralLace(recipe: ProceduralLaceRecipe): ComposedProceduralLace {
  const rng = createMulberry32(recipe.seed);
  const W = recipe.tileWidth;
  const H = recipe.tileHeight;
  const complexity = clamp(recipe.complexity, 0, 1);
  const openness = clamp(recipe.openness, 0, 1);
  const archDensity = clamp(recipe.archDensity, 0, 1);
  const threadWeight = clamp(recipe.threadWeight, 0, 1);
  const strokeBase = 2.5 + threadWeight * 9;

  const isStraightAllOver = recipe.silhouette === 'straight-allover';
  const archCount = isStraightAllOver
    ? 2
    : Math.max(1, Math.min(4, Math.round(1 + archDensity * 3)));
  const yBaseline = isStraightAllOver ? H * 0.92 : H * (0.56 + (1 - complexity) * 0.06);
  const archDepth = isStraightAllOver ? 0 : H * (0.2 + (1 - archDensity * 0.35) * 0.1);

  // Layer 1: Silhouette & Scallop Base (elevation: 0.45)
  const archAnchors = isStraightAllOver
    ? [makeCorner(0, H), makeCorner(W, H)]
    : buildArchCurveAnchors(recipe.silhouette, archCount, W, yBaseline, archDepth);

  const silhouettePoly: Vec2[] = isStraightAllOver
    ? [
        { x: -16, y: -16 },
        { x: W + 16, y: -16 },
        { x: W + 16, y: H + 16 },
        { x: -16, y: H + 16 },
      ]
    : [
        { x: -12, y: 14 },
        { x: W + 12, y: 14 },
        ...flattenSubPathToPolyline(archAnchors, false, 1.5).reverse(),
      ];

  const layerNodes: PathNode[] = [];

  if (!isStraightAllOver) {
    const bandNode = makePathNode(
      'L1 · Heading & Silhouette',
      [
        {
          closed: true,
          anchors: [
            makeCorner(-12, 10),
            makeCorner(W + 12, 10),
            makeCorner(W + 12, 26 + threadWeight * 10),
            makeCorner(-12, 26 + threadWeight * 10),
          ],
        },
      ],
      {
        fillEnabled: true,
        fillColor: '#F5F0E6',
        strokeEnabled: false,
        elevation: 0.45,
        threadRoundness: 0.72,
      },
      'add',
      { layerRole: 'motif', knockoutBelow: true, knockoutGapPx: 1.0 },
    );
    layerNodes.push(bandNode);
  }

  // Layer 2: Clipped Tulle Netting (elevation: 0.22)
  const tulleCellSize = 20 + openness * 30;
  const tulleStroke = Math.max(1.1, 1.2 + threadWeight * 2.1);
  const tulleSubPaths = generateTulleSubPaths(
    recipe.tullePattern,
    silhouettePoly,
    W,
    H,
    tulleCellSize,
  );
  if (tulleSubPaths.length > 0) {
    layerNodes.push(
      makePathNode(
        'L2 · Clipped Tulle Netting',
        tulleSubPaths,
        {
          fillEnabled: false,
          strokeEnabled: true,
          strokeColor: '#EFE9DC',
          strokeWidth: tulleStroke,
          opacity: 0.92,
          elevation: 0.22,
          threadRoundness: 0.9,
        },
        'add',
        { layerRole: 'fond', knockoutBelow: false, punchThroughFond: false },
      ),
    );
  }

  // Layer 3: Hero Ornate Motifs (elevation: 0.85..1.0 + subtract center holes)
  const motifCentersX =
    recipe.symmetryMode === 'frieze-p1m1' || recipe.symmetryMode === 'wall-p2mm'
      ? Array.from({ length: Math.max(1, Math.ceil(archCount / 2)) }, (_, idx) => {
          const halfW = W * 0.5;
          const span = halfW / Math.max(1, Math.ceil(archCount / 2));
          return (idx + 0.5) * span;
        })
      : Array.from({ length: archCount }, (_, idx) => ((idx + 0.5) * W) / archCount);

  const motifY = isStraightAllOver ? H * 0.25 : H * 0.36;
  const heroPrimarySubPaths: SubPathData[] = [];
  const heroOverlaySubPaths: SubPathData[] = [];
  const heroHoleSubPaths: SubPathData[] = [];

  if (recipe.heroMotif === 'braided-ribbon') {
    const { overSubPaths, underSubPaths } = buildBraidedRibbonStrands(
      W,
      isStraightAllOver ? H * 0.28 : H * 0.34,
      24 + complexity * 26,
      Math.max(2, Math.round(2 + complexity * 3)),
    );
    layerNodes.push(
      makePathNode('L3a · Interlaced Braid Under', underSubPaths, {
        fillEnabled: false,
        strokeEnabled: true,
        strokeColor: '#EBE4D5',
        strokeWidth: strokeBase * 1.15,
        elevation: 0.6,
        threadRoundness: 0.95,
      }),
    );
    layerNodes.push(
      makePathNode('L3b · Interlaced Braid Over', overSubPaths, {
        fillEnabled: false,
        strokeEnabled: true,
        strokeColor: '#FAF6ED',
        strokeWidth: strokeBase * 1.25,
        elevation: 0.95,
        threadRoundness: 0.98,
      }),
    );
  } else {
    const motifScale = Math.min(W / Math.max(1, archCount), H) * (0.24 + complexity * 0.08);
    const petalCount = 5 + Math.floor(rng() * 3) + (complexity > 0.7 ? 1 : 0);
    const turns = 1 + rng() * 1.2;

    for (const mx of motifCentersX) {
      if (recipe.heroMotif === 'polar-rose') {
        const rose = buildPolarRoseSubPaths(mx, motifY, motifScale, petalCount, rng);
        heroPrimarySubPaths.push(rose.outer);
        heroOverlaySubPaths.push(rose.inner);
        heroHoleSubPaths.push({
          closed: true,
          anchors: buildEllipseAnchors(mx, motifY, rose.holeRadius, rose.holeRadius),
        });
      } else if (recipe.heroMotif === 'baroque-scroll') {
        heroPrimarySubPaths.push(
          ...buildBaroqueScrollSubPaths(mx, motifY, motifScale * 2.1, motifScale * 1.5, turns),
        );
      } else {
        // 'fleur-de-lis'
        heroPrimarySubPaths.push(...buildFleurDeLisSubPaths(mx, motifY, motifScale * 1.05));
      }
    }

    if (heroPrimarySubPaths.length > 0) {
      const isStrokeMotif = recipe.heroMotif === 'baroque-scroll';
      layerNodes.push(
        makePathNode(
          'L3 · Hero Ornate Motif',
          heroPrimarySubPaths,
          {
            fillEnabled: !isStrokeMotif,
            fillColor: '#F5F0E6',
            strokeEnabled: true,
            strokeColor: '#FFFFFF',
            strokeWidth: isStrokeMotif ? strokeBase * 1.2 : Math.max(2, strokeBase * 0.6),
            elevation: 0.9,
            threadRoundness: 0.92,
          },
          'add',
          { layerRole: 'motif', knockoutBelow: true, knockoutGapPx: 1.5 },
        ),
      );
    }
    if (heroOverlaySubPaths.length > 0) {
      layerNodes.push(
        makePathNode(
          'L3b · Raised Pistil Ring',
          heroOverlaySubPaths,
          {
            fillEnabled: true,
            fillColor: '#FAF7F0',
            strokeEnabled: true,
            strokeColor: '#FFFFFF',
            strokeWidth: 2,
            elevation: 0.98,
            threadRoundness: 0.96,
          },
          'add',
          { layerRole: 'motif', knockoutBelow: false },
        ),
      );
    }
    if (heroHoleSubPaths.length > 0) {
      layerNodes.push(
        makePathNode(
          'L3c · Motif Center Eyelet',
          heroHoleSubPaths,
          { fillEnabled: true, strokeEnabled: false, elevation: 0.95 },
          'subtract',
          { layerRole: 'hole', knockoutBelow: false, punchThroughFond: true },
        ),
      );
    }
  }

  // Layer 4: Decorative Edging (elevation: 0.75)
  if (!isStraightAllOver) {
    const edgingCurves: SubPathData[] = [{ closed: false, anchors: archAnchors }];
    if (recipe.silhouette === 'double-scallop' || recipe.edging === 'double-cordonnet') {
      const gap = 16 + threadWeight * 10;
      edgingCurves.push({
        closed: false,
        anchors: buildArchCurveAnchors(
          recipe.silhouette,
          archCount,
          W,
          yBaseline - gap * 0.75,
          Math.max(12, archDepth - gap),
        ),
      });
    }
    layerNodes.push(
      makePathNode('L4 · Scallop Cordonnet', edgingCurves, {
        fillEnabled: false,
        strokeEnabled: true,
        strokeColor: '#F6F1E7',
        strokeWidth: strokeBase * 1.45,
        elevation: 0.78,
        threadRoundness: 0.95,
      }),
    );

    const stampSubPaths = buildEdgingStampSubPaths(
      archAnchors,
      recipe.edging,
      24 + (1 - complexity) * 18,
      10 + threadWeight * 7,
    );
    if (stampSubPaths.length > 0) {
      layerNodes.push(
        makePathNode('L4b · Edging Picots/Pearls', stampSubPaths, {
          fillEnabled: true,
          fillColor: '#F5F0E6',
          strokeEnabled: true,
          strokeColor: '#FFFFFF',
          strokeWidth: 1.5,
          elevation: 0.75,
          threadRoundness: 0.94,
        }),
      );
    }
  }

  // Layer 5: Broderie Micro Eyelets (raised embroidery ring + subtract cutout)
  const eyeletCount = Math.max(1, Math.round(1 + openness * 3));
  const eyeletRadius = 9 + openness * 11;
  const eyeletRingSubPaths: SubPathData[] = [];
  const eyeletHoleSubPaths: SubPathData[] = [];

  const isHorizMirror =
    recipe.symmetryMode === 'frieze-p1m1' ||
    recipe.symmetryMode === 'wall-p2mm' ||
    recipe.symmetryMode === 'wall-p4m';
  const eyeletSpanX = isHorizMirror ? 0.36 : 0.8;

  for (let i = 0; i < eyeletCount; i++) {
    const cx = W * (0.1 + eyeletSpanX * ((i + 0.5) / eyeletCount)) + (rng() - 0.5) * 18;
    const cy = isStraightAllOver
      ? H * (0.14 + 0.25 * rng())
      : H * (0.14 + 0.14 * ((i % 2) + rng() * 0.4));

    const probePts = [
      { x: cx, y: cy },
      { x: cx + eyeletRadius + 10, y: cy },
      { x: cx - eyeletRadius - 10, y: cy },
      { x: cx, y: cy + eyeletRadius + 10 },
      { x: cx, y: cy - eyeletRadius - 10 },
    ];
    if (probePts.every((pt) => pointInPoly(pt, silhouettePoly))) {
      eyeletRingSubPaths.push({
        closed: true,
        anchors: buildEllipseAnchors(cx, cy, eyeletRadius + 4, eyeletRadius + 4),
      });
      eyeletHoleSubPaths.push({
        closed: true,
        anchors: buildEllipseAnchors(cx, cy, eyeletRadius, eyeletRadius),
      });
    }
  }

  if (eyeletRingSubPaths.length > 0) {
    layerNodes.push(
      makePathNode(
        'L5a · Eyelet Embroidery Rim',
        eyeletRingSubPaths,
        {
          fillEnabled: false,
          strokeEnabled: true,
          strokeColor: '#FAF7F0',
          strokeWidth: 5 + threadWeight * 3,
          elevation: 0.88,
          threadRoundness: 0.95,
        },
        'add',
        { layerRole: 'motif', knockoutBelow: false },
      ),
    );
    layerNodes.push(
      makePathNode(
        'L5b · Micro Eyelets (Subtract)',
        eyeletHoleSubPaths,
        { fillEnabled: true, strokeEnabled: false, elevation: 0.9 },
        'subtract',
        { layerRole: 'hole', knockoutBelow: false, punchThroughFond: true },
      ),
    );
  }

  const nodes: Record<NodeId, SceneNode> = {};
  const rootIds: NodeId[] = [];
  for (const n of layerNodes) {
    nodes[n.id] = n;
    rootIds.push(n.id);
  }

  return {
    nodes,
    rootIds,
    symmetryMode: recipe.symmetryMode,
    tileWidth: W,
    tileHeight: H,
  };
}

export function applyRecipeToDocument(
  doc: DocumentState,
  recipe: ProceduralLaceRecipe,
): DocumentState {
  const composed = composeProceduralLace(recipe);
  const symDefaults = createDefaultSymmetryConfig(composed.symmetryMode);
  return {
    ...doc,
    name: recipe.name,
    patternDomain: composed.symmetryMode.startsWith('wall-') ? 'pattern-2d' : 'trim-1d',
    tileWidth: composed.tileWidth,
    tileHeight: composed.tileHeight,
    rootIds: composed.rootIds,
    nodes: composed.nodes,
    symbolDefs: {},
    symmetry: {
      ...doc.symmetry,
      mode: composed.symmetryMode,
      previewTilesX: symDefaults.previewTilesX,
      previewTilesY: symDefaults.previewTilesY,
    },
    guides: doc.guides ?? [],
  };
}

const SILHOUETTES: SilhouetteStyle[] = [
  'single-scallop',
  'double-scallop',
  'gothic-arch',
  'ogee-baroque',
  'straight-allover',
];
const TULLES: TulleStyle[] = [
  'hex-bobbinet',
  'diamond-lattice',
  'cross-hatch',
  'open-guipure',
];
const MOTIFS: HeroMotifStyle[] = [
  'polar-rose',
  'baroque-scroll',
  'fleur-de-lis',
  'braided-ribbon',
];
const EDGINGS: EdgingStyle[] = ['picot-loops', 'pearl-beads', 'double-cordonnet'];

export function randomizeRecipe(current: ProceduralLaceRecipe): ProceduralLaceRecipe {
  const nextSeed = nextDeterministicSeed(current.seed);
  const rng = createMulberry32(nextSeed);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  return {
    ...current,
    seed: nextSeed,
    silhouette: current.locks.silhouette ? current.silhouette : pick(SILHOUETTES.slice(0, 4)),
    tullePattern: current.locks.tulle ? current.tullePattern : pick(TULLES),
    heroMotif: current.locks.heroMotif ? current.heroMotif : pick(MOTIFS),
    edging: current.locks.edging ? current.edging : pick(EDGINGS),
    complexity: current.locks.heroMotif ? current.complexity : Number((0.35 + rng() * 0.6).toFixed(2)),
    openness: current.locks.tulle ? current.openness : Number((0.25 + rng() * 0.65).toFixed(2)),
    archDensity: current.locks.silhouette ? current.archDensity : Number((0.2 + rng() * 0.7).toFixed(2)),
    threadWeight: current.locks.edging ? current.threadWeight : Number((0.3 + rng() * 0.55).toFixed(2)),
  };
}

export function mutateRecipe(
  current: ProceduralLaceRecipe,
  amount = 0.2,
): ProceduralLaceRecipe {
  const nextSeed = (current.seed * 1664525 + 1013904223) >>> 0;
  const rng = createMulberry32(nextSeed);
  const jitter = (v: number) =>
    Number(clamp(v + (rng() * 2 - 1) * amount, 0.05, 0.95).toFixed(2));

  return {
    ...current,
    seed: nextSeed % 1000000,
    complexity: current.locks.heroMotif ? current.complexity : jitter(current.complexity),
    openness: current.locks.tulle ? current.openness : jitter(current.openness),
    archDensity: current.locks.silhouette ? current.archDensity : jitter(current.archDensity),
    threadWeight: current.locks.edging ? current.threadWeight : jitter(current.threadWeight),
  };
}

function anchorsToSvgD(anchors: BezierAnchor[], closed: boolean): string {
  if (anchors.length === 0) return '';
  const parts = [`M ${anchors[0].pos.x.toFixed(1)} ${anchors[0].pos.y.toFixed(1)}`];
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    parts.push(
      `C ${(prev.pos.x + prev.handleOut.x).toFixed(1)} ${(prev.pos.y + prev.handleOut.y).toFixed(1)} ${(curr.pos.x + curr.handleIn.x).toFixed(1)} ${(curr.pos.y + curr.handleIn.y).toFixed(1)} ${curr.pos.x.toFixed(1)} ${curr.pos.y.toFixed(1)}`,
    );
  }
  if (closed && anchors.length > 1) {
    const last = anchors[anchors.length - 1];
    const first = anchors[0];
    parts.push(
      `C ${(last.pos.x + last.handleOut.x).toFixed(1)} ${(last.pos.y + last.handleOut.y).toFixed(1)} ${(first.pos.x + first.handleIn.x).toFixed(1)} ${(first.pos.y + first.handleIn.y).toFixed(1)} ${first.pos.x.toFixed(1)} ${first.pos.y.toFixed(1)} Z`,
    );
  }
  return parts.join(' ');
}

/** Generates a lightweight vector thumbnail SVG directly from a ProceduralLaceRecipe */
export function generatePresetThumbnailSvg(recipe: ProceduralLaceRecipe): string {
  const composed = composeProceduralLace(recipe);
  const W = composed.tileWidth;
  const H = composed.tileHeight;
  const paths: string[] = [];

  for (const id of composed.rootIds) {
    const node = composed.nodes[id];
    if (!node || node.type !== 'path') continue;
    const allSp: SubPathData[] = [
      { closed: node.closed, anchors: node.anchors },
      ...(node.subPaths ?? []),
    ];
    const d = allSp.map((sp) => anchorsToSvgD(sp.anchors, sp.closed)).join(' ');
    if (!d) continue;
    const isSub = node.booleanOp === 'subtract';
    const fill = isSub
      ? '#12131a'
      : node.style.fillEnabled
        ? '#EDE6D6'
        : 'none';
    const stroke = isSub
      ? 'none'
      : node.style.strokeEnabled
        ? '#F5F0E6'
        : 'none';
    const sw = Math.max(2, node.style.strokeWidth);
    paths.push(`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" />`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${paths.join('')}</svg>`;
}
