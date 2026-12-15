import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type BooleanOp,
  type GroupNode,
  type LayerRole,
  type NodeId,
  type PathNode,
  type PatternDomain,
  type SceneNode,
  type SymmetryMode,
  type Vec2,
} from '../document/schema';
import type { SubPathData } from '../geometry/bezierMath';
import { buildArcLengthLUT, sampleUniformBySpacing } from '../geometry/pathSampler';
import {
  applyMatrixToPoint,
  identityMatrix,
  multiplyMatrix,
  rotateMatrix,
  scaleMatrix,
  translateMatrix,
  type Mat2D,
} from '../geometry/transform';
import type {
  BotanicalExtractResult,
  BorderRailStyle,
  GroundNetPattern,
  ImageToLaceParams,
} from './botanicalTypes';
import {
  computeToroidalDistanceGrid,
  getToroidal9CellOffsets,
  mulberry32,
  sampleToroidalPoissonDisk,
  toroidalDelta,
} from './torusPoisson';

export interface SynthesizedLaceScene {
  patternDomain: PatternDomain;
  symmetryMode: SymmetryMode;
  tileWidth: number;
  tileHeight: number;
  rootIds: NodeId[];
  nodes: Record<NodeId, SceneNode>;
  /** Periodic lower scallop profile (256 samples) when architecture === 'scalloped-trim' */
  scallopEnvelopeY?: Float32Array;
}

// ============================================================================
// Geometry & Path Helpers
// ============================================================================

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeAnchor(
  x: number,
  y: number,
  hxIn = 0,
  hyIn = 0,
  hxOut = 0,
  hyOut = 0,
  mode: BezierAnchor['mode'] = 'corner',
): BezierAnchor {
  return {
    id: createNodeId('anc'),
    pos: { x, y },
    handleIn: { x: hxIn, y: hyIn },
    handleOut: { x: hxOut, y: hyOut },
    mode,
  };
}

function makeLineSubPath(ax: number, ay: number, bx: number, by: number): SubPathData {
  return {
    closed: false,
    anchors: [makeAnchor(ax, ay), makeAnchor(bx, by)],
  };
}

function makeCircleSubPath(cx: number, cy: number, r: number): SubPathData {
  const k = 0.5522847498 * r;
  return {
    closed: true,
    anchors: [
      makeAnchor(cx, cy - r, -k, 0, k, 0, 'mirrored'),
      makeAnchor(cx + r, cy, 0, -k, 0, k, 'mirrored'),
      makeAnchor(cx, cy + r, k, 0, -k, 0, 'mirrored'),
      makeAnchor(cx - r, cy, 0, k, 0, -k, 'mirrored'),
    ],
  };
}

function transformSubPath(sp: SubPathData, mat: Mat2D): SubPathData {
  return {
    closed: sp.closed,
    anchors: sp.anchors.map((a) => {
      const p = applyMatrixToPoint(mat, a.pos);
      const pIn = applyMatrixToPoint(mat, {
        x: a.pos.x + a.handleIn.x,
        y: a.pos.y + a.handleIn.y,
      });
      const pOut = applyMatrixToPoint(mat, {
        x: a.pos.x + a.handleOut.x,
        y: a.pos.y + a.handleOut.y,
      });
      return {
        id: createNodeId('anc'),
        pos: p,
        handleIn: { x: pIn.x - p.x, y: pIn.y - p.y },
        handleOut: { x: pOut.x - p.x, y: pOut.y - p.y },
        mode: a.mode,
      };
    }),
  };
}

function getSubPathsBBox(subPaths: SubPathData[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sp of subPaths) {
    for (const a of sp.anchors) {
      if (a.pos.x < minX) minX = a.pos.x;
      if (a.pos.y < minY) minY = a.pos.y;
      if (a.pos.x > maxX) maxX = a.pos.x;
      if (a.pos.y > maxY) maxY = a.pos.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  }
  return { minX, minY, maxX, maxY };
}

function createPathNode(
  name: string,
  parentId: NodeId | null,
  subPaths: SubPathData[],
  opts: {
    layerRole: LayerRole;
    booleanOp?: BooleanOp;
    knockoutBelow?: boolean;
    knockoutGapPx?: number;
    punchThroughFond?: boolean;
    fillEnabled: boolean;
    fillColor?: string;
    fillOpacity?: number;
    strokeEnabled: boolean;
    strokeColor?: string;
    strokeWidth?: number;
    elevation: number;
    threadRoundness?: number;
  },
): PathNode {
  const first = subPaths[0] ?? { closed: false, anchors: [] };
  const style = createDefaultStyle();
  style.fillEnabled = opts.fillEnabled;
  style.fillColor = opts.fillColor ?? '#F5F0E6';
  style.fillOpacity = opts.fillOpacity ?? 1;
  style.strokeEnabled = opts.strokeEnabled;
  style.strokeColor = opts.strokeColor ?? '#F5F0E6';
  style.strokeWidth = opts.strokeWidth ?? 1.5;
  style.elevation = opts.elevation;
  style.threadRoundness = opts.threadRoundness ?? 0.75;

  return {
    id: createNodeId('path'),
    type: 'path',
    name,
    parentId,
    visible: true,
    locked: false,
    booleanOp: opts.booleanOp ?? (opts.layerRole === 'hole' ? 'subtract' : 'add'),
    layerRole: opts.layerRole,
    knockoutBelow: opts.knockoutBelow ?? opts.layerRole === 'motif',
    knockoutGapPx: opts.knockoutGapPx ?? 0,
    punchThroughFond: opts.punchThroughFond ?? opts.layerRole === 'hole',
    transform: createIdentityTransform(),
    style,
    closed: first.closed,
    anchors: first.anchors,
    subPaths,
  };
}

function createGroupNode(
  name: string,
  layerRole: LayerRole,
  knockoutBelow: boolean,
  knockoutGapPx = 0,
): GroupNode {
  const style = createDefaultStyle();
  return {
    id: createNodeId('grp'),
    type: 'group',
    name,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: layerRole === 'hole' ? 'subtract' : 'add',
    layerRole,
    knockoutBelow,
    knockoutGapPx,
    punchThroughFond: layerRole === 'hole',
    transform: createIdentityTransform(),
    style,
    childIds: [],
    expanded: true,
  };
}

// ============================================================================
// Euler Clothoid Sprigs & 5-Petal Filler Blossoms
// ============================================================================

function buildClothoidSpiralSubPath(
  ox: number,
  oy: number,
  baseAngle: number,
  radius: number,
  turns = 1.15,
  dir = 1,
): SubPathData {
  const steps = 16;
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = t * Math.PI * 2 * turns;
    const r = radius * (1 - 0.72 * t);
    const x = ox + Math.cos(baseAngle + dir * s) * (r * t + radius * 0.15) - Math.cos(baseAngle) * radius * 0.15;
    const y = oy + Math.sin(baseAngle + dir * s) * (r * t + radius * 0.15) - Math.sin(baseAngle) * radius * 0.15;
    anchors.push(makeAnchor(x, y));
  }
  // Convert to smooth open curve
  for (let i = 1; i < anchors.length - 1; i++) {
    const p0 = anchors[i - 1].pos;
    const p2 = anchors[i + 1].pos;
    const dx = (p2.x - p0.x) * 0.22;
    const dy = (p2.y - p0.y) * 0.22;
    anchors[i].handleIn = { x: -dx, y: -dy };
    anchors[i].handleOut = { x: dx, y: dy };
    anchors[i].mode = 'mirrored';
  }
  return { closed: false, anchors };
}

function buildMiniBlossomSubPaths(
  cx: number,
  cy: number,
  radius: number,
  rotationOffset = 0,
): { petals: SubPathData[]; centerHole: SubPathData } {
  const petals: SubPathData[] = [];
  for (let i = 0; i < 5; i++) {
    const ang = rotationOffset + (i * Math.PI * 2) / 5;
    const tipX = cx + Math.cos(ang) * radius;
    const tipY = cy + Math.sin(ang) * radius;
    const perpX = -Math.sin(ang) * radius * 0.42;
    const perpY = Math.cos(ang) * radius * 0.42;
    const midX = cx + Math.cos(ang) * radius * 0.58;
    const midY = cy + Math.sin(ang) * radius * 0.58;

    petals.push({
      closed: true,
      anchors: [
        makeAnchor(cx, cy, 0, 0, midX - cx + perpX * 0.6, midY - cy + perpY * 0.6, 'corner'),
        makeAnchor(tipX, tipY, perpX * 0.45, perpY * 0.45, -perpX * 0.45, -perpY * 0.45, 'mirrored'),
        makeAnchor(cx, cy, midX - cx - perpX * 0.6, midY - cy - perpY * 0.6, 0, 0, 'corner'),
      ],
    });
  }
  const centerHole = makeCircleSubPath(cx, cy, Math.max(2.2, radius * 0.22));
  return { petals, centerHole };
}

// ============================================================================
// Periodic Ground Net Generator (Clipped cleanly to Y-Envelope)
// ============================================================================

function generateGroundNetSubPaths(
  tileWidth: number,
  yTopAt: (x: number) => number,
  yBotAt: (x: number) => number,
  scale: number,
  pattern: GroundNetPattern,
  includeDots: boolean,
): { lines: SubPathData[]; dots: SubPathData[] } {
  const s = clamp(scale, 14, 48);
  const lines: SubPathData[] = [];
  const dots: SubPathData[] = [];

  const clipSegment = (ax: number, ay: number, bx: number, by: number) => {
    const steps = 3;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const x0 = ax + (bx - ax) * t0;
      const y0 = ay + (by - ay) * t0;
      const x1 = ax + (bx - ax) * t1;
      const y1 = ay + (by - ay) * t1;
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      if (my >= yTopAt(mx) + 1 && my <= yBotAt(mx) - 1) {
        lines.push(makeLineSubPath(x0, y0, x1, y1));
      }
    }
  };

  if (pattern === 'diamond-bobbinet') {
    const dx = Math.max(12, tileWidth / Math.max(8, Math.round(tileWidth / s)));
    const dy = dx * 0.72;
    const cols = Math.round(tileWidth / dx);
    const maxH = 1024;
    const rows = Math.ceil(maxH / dy) + 1;

    for (let r = 0; r < rows; r++) {
      const y0 = r * dy;
      const y1 = (r + 1) * dy;
      if (y0 > maxH) break;
      for (let c = 0; c < cols; c++) {
        const x0 = c * dx;
        const xm = x0 + dx * 0.5;
        const x1 = (c + 1) * dx;
        const ym = (y0 + y1) * 0.5;
        clipSegment(xm, y0, x1, ym);
        clipSegment(x1, ym, xm, y1);
        clipSegment(xm, y1, x0, ym);
        clipSegment(x0, ym, xm, y0);
        if (includeDots && ym >= yTopAt(xm) + 2 && ym <= yBotAt(xm) - 2) {
          dots.push(makeCircleSubPath(xm, y0, 1.4));
        }
      }
    }
    return { lines, dots };
  }

  // Hexagonal Tulle / Spiderweb
  const hexW = Math.max(14, tileWidth / Math.max(6, Math.round(tileWidth / s)));
  const hexH = hexW * 0.866;
  const cols = Math.round(tileWidth / hexW);
  const rows = Math.ceil(1024 / hexH) + 1;

  for (let r = 0; r < rows; r++) {
    const cy = r * hexH;
    const xShift = r % 2 === 1 ? hexW * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const cx = c * hexW + xShift;
      const hw = hexW * 0.5;
      const hh = hexH * 0.5;
      const pTop: Vec2 = { x: cx, y: cy - hh * 0.65 };
      const pBot: Vec2 = { x: cx, y: cy + hh * 0.65 };
      const pTR: Vec2 = { x: cx + hw, y: cy - hh * 0.32 };
      const pBR: Vec2 = { x: cx + hw, y: cy + hh * 0.32 };

      clipSegment(pTop.x, pTop.y, pTR.x, pTR.y);
      clipSegment(pTR.x, pTR.y, pBR.x, pBR.y);
      clipSegment(pBR.x, pBR.y, pBot.x, pBot.y);

      if (pattern === 'spiderweb') {
        clipSegment(cx - hw, cy - hh * 0.32, cx + hw, cy + hh * 0.32);
      }

      if (includeDots && cy >= yTopAt(cx) + 2 && cy <= yBotAt(cx) - 2) {
        dots.push(makeCircleSubPath(cx, pTop.y, 1.25));
      }
    }
  }

  return { lines, dots };
}

// ============================================================================
// Periodic Lower Scallop Envelope Smoothing (|y(0) - y(W)| < 1e-9)
// ============================================================================

function buildPeriodicScallopEnvelope(
  placedSilhouettePolys: Vec2[][],
  tileWidth: number,
  tileHeight: number,
  repeatCount: number,
  marginPx: number,
): Float32Array {
  const n = 256;
  const raw = new Float32Array(n);
  const minBaseY = tileHeight * 0.56;
  const maxY = tileHeight - 24;

  // Initialize with gentle sinusoidal scallop baseline
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const wave = 0.5 - 0.5 * Math.cos(u * Math.PI * 2 * repeatCount);
    raw[i] = minBaseY + wave * (tileHeight * 0.16);
  }

  // Raise envelope downward to hug lowest contour of every placed botanical silhouette
  for (const poly of placedSilhouettePolys) {
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      const samples = Math.max(2, Math.ceil(Math.abs(b.x - a.x) / (tileWidth / n)));
      for (let s = 0; s <= samples; s++) {
        const t = s / samples;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t + marginPx;
        const wx = ((px % tileWidth) + tileWidth) % tileWidth;
        const col = Math.floor((wx / tileWidth) * n) % n;
        if (py > raw[col]) {
          raw[col] = py;
        }
      }
    }
  }

  // Periodic circular Gaussian smooth (wrapping modulo n -> guaranteed C^1 & y(0) === y(W))
  let curr = raw;
  const sigmaCols = 6;
  const kRadius = 14;
  const kWeights = new Float32Array(kRadius * 2 + 1);
  let kSum = 0;
  for (let d = -kRadius; d <= kRadius; d++) {
    const w = Math.exp(-(d * d) / (2 * sigmaCols * sigmaCols));
    kWeights[d + kRadius] = w;
    kSum += w;
  }
  for (let i = 0; i < kWeights.length; i++) kWeights[i] /= kSum;

  const smoothed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let d = -kRadius; d <= kRadius; d++) {
      const idx = ((i + d) % n + n) % n;
      acc += curr[idx] * kWeights[d + kRadius];
    }
    smoothed[i] = clamp(acc, tileHeight * 0.48, maxY);
  }
  curr = smoothed;
  return curr;
}

function envelopeToBezierSubPath(
  env: Float32Array,
  tileWidth: number,
  yOffset = 0,
): SubPathData {
  const n = env.length;
  const stepCols = 8; // 32 smooth control points across tileWidth
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i += stepCols) {
    const idx = i % n;
    const x = (i / n) * tileWidth;
    pts.push({ x, y: env[idx] + yOffset });
  }

  const m = pts.length;
  const anchors: BezierAnchor[] = [];
  for (let i = 0; i < m; i++) {
    const prev = i === 0 ? { x: pts[0].x - (pts[m - 1].x - pts[m - 2].x), y: pts[m - 2].y } : pts[i - 1];
    const curr = pts[i];
    const next = i === m - 1 ? { x: pts[m - 1].x + (pts[1].x - pts[0].x), y: pts[1].y } : pts[i + 1];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const segLen = (tileWidth / (m - 1)) * 0.34;
    anchors.push(
      makeAnchor(
        curr.x,
        curr.y,
        -(dx / len) * segLen,
        -(dy / len) * segLen,
        (dx / len) * segLen,
        (dy / len) * segLen,
        'mirrored',
      ),
    );
  }
  return { closed: false, anchors };
}

function sampleEnvelopeY(env: Float32Array, tileWidth: number, x: number): number {
  const n = env.length;
  const wx = ((x % tileWidth) + tileWidth) % tileWidth;
  const f = (wx / tileWidth) * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const t = f - Math.floor(f);
  return env[i0] * (1 - t) + env[i1] * t;
}

// ============================================================================
// Symmetric Top/Bottom Rail Builder (Insertion / Galloon Band)
// ============================================================================

function buildBorderRailSubPaths(
  tileWidth: number,
  yEdge: number,
  inwardDir: 1 | -1,
  style: BorderRailStyle,
): { cordonnet: SubPathData[]; inner: SubPathData[]; holes: SubPathData[] } {
  const cordonnet: SubPathData[] = [];
  const inner: SubPathData[] = [];
  const holes: SubPathData[] = [];

  const yBand1 = yEdge;
  const yBand2 = yEdge + inwardDir * 34;
  cordonnet.push(makeLineSubPath(0, yBand1, tileWidth, yBand1));
  cordonnet.push(makeLineSubPath(0, yBand2, tileWidth, yBand2));

  if (style === 'fan-shell') {
    const count = 16;
    const step = tileWidth / count;
    for (let i = 0; i < count; i++) {
      const cx = (i + 0.5) * step;
      const xL = i * step;
      const xR = (i + 1) * step;
      const yPeak = yBand1 + inwardDir * 24;
      cordonnet.push({
        closed: false,
        anchors: [
          makeAnchor(xL, yBand1, 0, 0, step * 0.16, inwardDir * 18, 'corner'),
          makeAnchor(cx, yPeak, -step * 0.24, 0, step * 0.24, 0, 'mirrored'),
          makeAnchor(xR, yBand1, -step * 0.16, inwardDir * 18, 0, 0, 'corner'),
        ],
      });
      // Radiating shell ribs
      for (let r = -2; r <= 2; r++) {
        const rx = cx + r * (step * 0.14);
        inner.push(makeLineSubPath(cx, yBand2, rx, yBand1 + inwardDir * 6));
      }
      // Outer picot bead
      cordonnet.push(makeCircleSubPath(cx, yBand1 - inwardDir * 4.5, 2.4));
    }
  } else if (style === 'diamond-chevron') {
    const count = 24;
    const step = tileWidth / count;
    for (let i = 0; i < count; i++) {
      const x0 = i * step;
      const xm = x0 + step * 0.5;
      const x1 = (i + 1) * step;
      inner.push(makeLineSubPath(x0, yBand1, xm, yBand2));
      inner.push(makeLineSubPath(xm, yBand2, x1, yBand1));
      holes.push(makeCircleSubPath(xm, (yBand1 + yBand2) * 0.5, 3.2));
      cordonnet.push(makeCircleSubPath(x0, yBand1 - inwardDir * 4, 2.2));
    }
  } else {
    // scalloped-picot
    const count = 20;
    const step = tileWidth / count;
    for (let i = 0; i < count; i++) {
      const x0 = i * step;
      const xm = x0 + step * 0.5;
      const x1 = (i + 1) * step;
      cordonnet.push({
        closed: false,
        anchors: [
          makeAnchor(x0, yBand1, 0, 0, step * 0.18, -inwardDir * 10, 'corner'),
          makeAnchor(xm, yBand1 - inwardDir * 10, -step * 0.22, 0, step * 0.22, 0, 'mirrored'),
          makeAnchor(x1, yBand1, -step * 0.18, -inwardDir * 10, 0, 0, 'corner'),
        ],
      });
      inner.push(makeCircleSubPath(xm, (yBand1 + yBand2) * 0.5, 5.5));
      holes.push(makeCircleSubPath(xm, (yBand1 + yBand2) * 0.5, 2.8));
    }
  }

  return { cordonnet, inner, holes };
}

// ============================================================================
// Main Image-to-Lace Synthesizer
// ============================================================================

export function synthesizeBotanicalLaceScene(
  extracted: BotanicalExtractResult,
  params: ImageToLaceParams,
): SynthesizedLaceScene {
  const arch = params.architecture === 'none' ? 'scalloped-trim' : params.architecture;
  const tileWidth = 1024;
  const tileHeight = arch === 'allover-2d' ? 1024 : 512;
  const patternDomain: PatternDomain = arch === 'allover-2d' ? 'pattern-2d' : 'trim-1d';
  const symmetryMode: SymmetryMode = arch === 'allover-2d' ? 'wall-p1' : 'frieze-p1';
  const rand = mulberry32(params.seed);

  // Extract motif layers and bounding box
  const motifLayers = extracted.vectorLayers.filter(
    (l) => l.semanticRole !== 'hole' && l.booleanOp !== 'subtract',
  );
  const holeLayers = extracted.vectorLayers.filter(
    (l) => l.semanticRole === 'hole' || l.booleanOp === 'subtract',
  );

  const allMotifSubPaths = motifLayers.flatMap((l) => l.subPaths);
  const srcBBox = getSubPathsBBox(
    allMotifSubPaths.length > 0 ? allMotifSubPaths : [{ closed: true, anchors: [makeAnchor(0, 0), makeAnchor(extracted.width, extracted.height)] }],
  );
  const srcW = Math.max(12, srcBBox.maxX - srcBBox.minX);
  const srcH = Math.max(12, srcBBox.maxY - srcBBox.minY);
  const srcCx = (srcBBox.minX + srcBBox.maxX) * 0.5;
  const srcCy = (srcBBox.minY + srcBBox.maxY) * 0.5;

  const nodes: Record<NodeId, SceneNode> = {};
  const fondGroup = createGroupNode('[Fond] Ground Net', 'fond', false, 0);
  const railGroup = createGroupNode('[Motif] Scallop & Rails', 'motif', false, 0);
  const clusterGroup = createGroupNode(
    '[Motif] Botanical Clusters',
    'motif',
    true,
    params.knockoutGapPx,
  );
  const holeGroup = createGroupNode('[Hole] Openwork', 'hole', false, 0);

  const pushToGroup = (group: GroupNode, child: PathNode) => {
    child.parentId = group.id;
    nodes[child.id] = child;
    group.childIds.push(child.id);
  };

  const placedSilhouettes: Vec2[][] = [];

  const stampMotifAt = (
    targetX: number,
    targetY: number,
    targetHeightPx: number,
    angleRad: number,
    mirrorX: boolean,
    wrapMode: 'horizontal' | 'toroidal',
  ) => {
    const scale = targetHeightPx / srcH;
    const offsets =
      wrapMode === 'toroidal'
        ? getToroidal9CellOffsets(tileWidth, tileHeight)
        : [
            { x: -tileWidth, y: 0 },
            { x: 0, y: 0 },
            { x: tileWidth, y: 0 },
          ];

    for (const off of offsets) {
      const cx = targetX + off.x;
      const cy = targetY + off.y;
      const halfSpan = Math.max(srcW, srcH) * scale * 0.75;
      if (
        cx + halfSpan < -16 ||
        cx - halfSpan > tileWidth + 16 ||
        cy + halfSpan < -16 ||
        cy - halfSpan > tileHeight + 16
      ) {
        continue;
      }

      const mat = multiplyMatrix(
        translateMatrix(cx, cy),
        multiplyMatrix(
          rotateMatrix(angleRad),
          multiplyMatrix(
            scaleMatrix(mirrorX ? -scale : scale, scale),
            translateMatrix(-srcCx, -srcCy),
          ),
        ),
      );

      for (const poly of extracted.silhouettePolygons) {
        placedSilhouettes.push(poly.map((p) => applyMatrixToPoint(mat, p)));
      }

      for (const layer of motifLayers) {
        const transformed = layer.subPaths.map((sp) => transformSubPath(sp, mat));
        if (transformed.length === 0) continue;
        pushToGroup(
          clusterGroup,
          createPathNode(layer.name, clusterGroup.id, transformed, {
            layerRole: 'motif',
            knockoutBelow: layer.knockoutBelow === true,
            knockoutGapPx: layer.knockoutBelow ? params.knockoutGapPx : 0,
            fillEnabled: layer.fillEnabled,
            fillColor: layer.fillColor,
            fillOpacity: layer.fillOpacity ?? 1,
            strokeEnabled: layer.strokeEnabled,
            strokeColor: layer.strokeColor,
            strokeWidth: Math.max(0.8, layer.strokeWidth * Math.min(1.25, Math.max(0.65, scale))),
            elevation: layer.elevation,
            threadRoundness: layer.threadRoundness,
          }),
        );
      }

      for (const hLayer of holeLayers) {
        const transformed = hLayer.subPaths.map((sp) => transformSubPath(sp, mat));
        if (transformed.length === 0) continue;
        pushToGroup(
          holeGroup,
          createPathNode(hLayer.name, holeGroup.id, transformed, {
            layerRole: 'hole',
            booleanOp: 'subtract',
            punchThroughFond: true,
            fillEnabled: true,
            fillColor: '#000000',
            strokeEnabled: false,
            elevation: 0,
          }),
        );
      }
    }
  };

  let scallopEnvelopeY: Float32Array | undefined;

  if (arch === 'scalloped-trim') {
    const k = clamp(Math.round(params.repeatCount), 1, 4);
    const period = tileWidth / k;
    const targetMotifH = Math.min(tileHeight * 0.62, Math.max(150, period * 0.85));
    const centerY = tileHeight * 0.46;

    for (let i = 0; i < k; i++) {
      const mx = (i + 0.5) * period;
      const mirror = params.symmetryStyle === 'p1m1' && i % 2 === 1;
      const tiltRad = ((mirror ? -1 : 1) * params.stemTiltDeg * Math.PI) / 180;
      stampMotifAt(mx, centerY, targetMotifH, tiltRad, mirror, 'horizontal');

      // Upper clothoid sprig + bud between modules
      const gapX = (i + 1) * period;
      const sprig = buildClothoidSpiralSubPath(gapX, 118, Math.PI * 0.65, 26, 1.1, i % 2 === 0 ? 1 : -1);
      const bud = buildMiniBlossomSubPaths(gapX, 98, 12, rand() * Math.PI);
      for (const offX of [0, -tileWidth, tileWidth]) {
        if (gapX + offX < -40 || gapX + offX > tileWidth + 40) continue;
        const m = translateMatrix(offX, 0);
        pushToGroup(
          clusterGroup,
          createPathNode('Upper Clothoid Sprig', clusterGroup.id, [transformSubPath(sprig, m)], {
            layerRole: 'motif',
            knockoutBelow: true,
            knockoutGapPx: params.knockoutGapPx,
            fillEnabled: false,
            strokeEnabled: true,
            strokeWidth: 2.6,
            elevation: 0.72,
          }),
        );
        pushToGroup(
          clusterGroup,
          createPathNode(
            'Upper Sprig Bud',
            clusterGroup.id,
            bud.petals.map((p) => transformSubPath(p, m)),
            {
              layerRole: 'motif',
              knockoutBelow: true,
              knockoutGapPx: params.knockoutGapPx,
              fillEnabled: true,
              fillOpacity: 0.85,
              strokeEnabled: true,
              strokeWidth: 1.4,
              elevation: 0.85,
            },
          ),
        );
      }
    }

    // Contour-hugging periodic lower scallop
    scallopEnvelopeY = buildPeriodicScallopEnvelope(
      placedSilhouettes,
      tileWidth,
      tileHeight,
      k,
      params.scallopMarginPx,
    );
    const outerScallop = envelopeToBezierSubPath(scallopEnvelopeY, tileWidth, 0);
    const innerLadder = envelopeToBezierSubPath(scallopEnvelopeY, tileWidth, -12);

    // 1. Outer Cordonnet Scallop
    pushToGroup(
      railGroup,
      createPathNode('Outer Cordonnet Scallop', railGroup.id, [outerScallop], {
        layerRole: 'motif',
        knockoutBelow: false,
        fillEnabled: false,
        strokeEnabled: true,
        strokeWidth: 4.5,
        elevation: 1.0,
        threadRoundness: 0.95,
      }),
    );

    // 2. Inner Ladder / Eyelet Lace Band
    const ladderRungs: SubPathData[] = [innerLadder];
    const ladderHoles: SubPathData[] = [];
    const rungStep = 16;
    for (let x = 8; x < tileWidth; x += rungStep) {
      const yOut = sampleEnvelopeY(scallopEnvelopeY, tileWidth, x);
      ladderRungs.push(makeLineSubPath(x, yOut - 12, x, yOut));
      if (x % 32 === 8) {
        ladderHoles.push(makeCircleSubPath(x + 8, yOut - 6, 2.6));
      }
    }
    pushToGroup(
      railGroup,
      createPathNode('Inner Ladder Band', railGroup.id, ladderRungs, {
        layerRole: 'motif',
        knockoutBelow: false,
        fillEnabled: false,
        strokeEnabled: true,
        strokeWidth: 1.8,
        elevation: 0.78,
      }),
    );
    if (ladderHoles.length > 0) {
      pushToGroup(
        holeGroup,
        createPathNode('Scallop Band Eyelets', holeGroup.id, ladderHoles, {
          layerRole: 'hole',
          booleanOp: 'subtract',
          punchThroughFond: true,
          fillEnabled: true,
          fillColor: '#000000',
          strokeEnabled: false,
          elevation: 0,
        }),
      );
    }

    // 3. Arc-Length Uniform Micro-Picots along outer scallop
    const lut = buildArcLengthLUT(outerScallop.anchors, outerScallop.closed);
    const samples = sampleUniformBySpacing(lut, 14);
    const picots: SubPathData[] = samples.map((s) =>
      makeCircleSubPath(
        s.pos.x + s.normal.x * 3.5,
        s.pos.y + s.normal.y * 3.5,
        2.3,
      ),
    );
    if (picots.length > 0) {
      pushToGroup(
        railGroup,
        createPathNode('Uniform Scallop Picots', railGroup.id, picots, {
          layerRole: 'motif',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 1.6,
          elevation: 0.9,
        }),
      );
    }

    // Upper Geometric Heading Rail
    const topY1 = 28;
    const topY2 = 54;
    const topRailLines: SubPathData[] = [
      makeLineSubPath(0, topY1, tileWidth, topY1),
      makeLineSubPath(0, topY2, tileWidth, topY2),
    ];
    const zCount = 32;
    const zStep = tileWidth / zCount;
    for (let i = 0; i < zCount; i++) {
      const x0 = i * zStep;
      const xm = x0 + zStep * 0.5;
      const x1 = (i + 1) * zStep;
      topRailLines.push(makeLineSubPath(x0, topY1, xm, topY2));
      topRailLines.push(makeLineSubPath(xm, topY2, x1, topY1));
      topRailLines.push(makeCircleSubPath(x0, topY1 - 4, 2.0));
    }
    pushToGroup(
      railGroup,
      createPathNode('Upper Heading Rail', railGroup.id, topRailLines, {
        layerRole: 'motif',
        knockoutBelow: false,
        fillEnabled: false,
        strokeEnabled: true,
        strokeWidth: 2.2,
        elevation: 0.9,
      }),
    );

    // Clipped Ground Net strictly inside [topY2, y_env(x) - 2]
    const net = generateGroundNetSubPaths(
      tileWidth,
      () => topY2,
      (x) => sampleEnvelopeY(scallopEnvelopeY!, tileWidth, x) - 2,
      params.groundNetScale,
      params.groundNetPattern,
      true,
    );
    if (net.lines.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('Clipped Tulle Ground Net', fondGroup.id, net.lines, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 1.15,
          elevation: 0.22,
          threadRoundness: 0.45,
        }),
      );
    }
    if (net.dots.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('Tulle Mesh Knots', fondGroup.id, net.dots, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: true,
          strokeEnabled: false,
          elevation: 0.28,
        }),
      );
    }
  } else if (arch === 'insertion-band') {
    const k = clamp(Math.round(params.repeatCount), 1, 4);
    const period = tileWidth / k;
    const yTopEdge = 36;
    const yBotEdge = tileHeight - 36;
    const yTopInner = yTopEdge + 34;
    const yBotInner = yBotEdge - 34;

    // Symmetric Top & Bottom Architectural Borders
    const topRail = buildBorderRailSubPaths(tileWidth, yTopEdge, 1, params.borderRailStyle);
    const botRail = buildBorderRailSubPaths(tileWidth, yBotEdge, -1, params.borderRailStyle);

    pushToGroup(
      railGroup,
      createPathNode(
        'Symmetric Top & Bottom Cordonnet Rails',
        railGroup.id,
        [...topRail.cordonnet, ...botRail.cordonnet],
        {
          layerRole: 'motif',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 3.4,
          elevation: 1.0,
        },
      ),
    );
    if (topRail.inner.length + botRail.inner.length > 0) {
      pushToGroup(
        railGroup,
        createPathNode(
          'Rail Filigree Ribs',
          railGroup.id,
          [...topRail.inner, ...botRail.inner],
          {
            layerRole: 'motif',
            knockoutBelow: false,
            fillEnabled: false,
            strokeEnabled: true,
            strokeWidth: 1.5,
            elevation: 0.72,
          },
        ),
      );
    }
    if (topRail.holes.length + botRail.holes.length > 0) {
      pushToGroup(
        holeGroup,
        createPathNode(
          'Border Rail Eyelets',
          holeGroup.id,
          [...topRail.holes, ...botRail.holes],
          {
            layerRole: 'hole',
            booleanOp: 'subtract',
            punchThroughFond: true,
            fillEnabled: true,
            fillColor: '#000000',
            strokeEnabled: false,
            elevation: 0,
          },
        ),
      );
    }

    // Rhythmic Central Floral Repetition
    const targetMotifH = Math.min(260, (yBotInner - yTopInner) * 0.78);
    for (let i = 0; i < k; i++) {
      const mx = (i + 0.5) * period;
      const mirror = params.symmetryStyle === 'p1m1' && i % 2 === 1;
      const tiltRad = ((mirror ? -1 : 1) * params.stemTiltDeg * Math.PI) / 180;
      stampMotifAt(mx, tileHeight * 0.5, targetMotifH, tiltRad, mirror, 'horizontal');
    }

    // Toroidal Distance Transform -> Gap-Filling Clothoid Tendrils & 5-Petal Blossoms
    if (params.fillerTendrils > 0.05) {
      const grid = computeToroidalDistanceGrid(tileWidth, tileHeight, placedSilhouettes, 12, false);
      const rGap = 54 - 22 * clamp(params.fillerTendrils, 0, 1);
      const placedFillers: Vec2[] = [];

      for (let gy = 0; gy < grid.rows; gy++) {
        const py = (gy + 0.5) * grid.step;
        if (py < yTopInner + 28 || py > yBotInner - 28) continue;
        for (let gx = 0; gx < grid.cols; gx++) {
          const d = grid.dist[gy * grid.cols + gx];
          if (d < rGap) continue;
          const px = (gx + 0.5) * grid.step;

          // Check distance from already-placed filler blossoms (toroidal X)
          let tooClose = false;
          for (const f of placedFillers) {
            if (Math.hypot(toroidalDelta(px, f.x, tileWidth), py - f.y) < rGap * 1.45) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;
          placedFillers.push({ x: px, y: py });

          const blossomR = 14 + rand() * 8;
          const blossom = buildMiniBlossomSubPaths(px, py, blossomR, rand() * Math.PI * 2);
          const tendril = buildClothoidSpiralSubPath(
            px,
            py,
            rand() * Math.PI * 2,
            24,
            1.1,
            rand() > 0.5 ? 1 : -1,
          );

          for (const offX of [0, -tileWidth, tileWidth]) {
            if (px + offX < -30 || px + offX > tileWidth + 30) continue;
            const m = translateMatrix(offX, 0);
            pushToGroup(
              clusterGroup,
              createPathNode(
                'Filler 5-Petal Blossom',
                clusterGroup.id,
                blossom.petals.map((p) => transformSubPath(p, m)),
                {
                  layerRole: 'motif',
                  knockoutBelow: true,
                  knockoutGapPx: params.knockoutGapPx,
                  fillEnabled: true,
                  fillOpacity: 0.9,
                  strokeEnabled: true,
                  strokeWidth: 1.5,
                  elevation: 0.85,
                },
              ),
            );
            pushToGroup(
              clusterGroup,
              createPathNode(
                'Filler Clothoid Tendril',
                clusterGroup.id,
                [transformSubPath(tendril, m)],
                {
                  layerRole: 'motif',
                  knockoutBelow: false,
                  fillEnabled: false,
                  strokeEnabled: true,
                  strokeWidth: 2.0,
                  elevation: 0.7,
                },
              ),
            );
            pushToGroup(
              holeGroup,
              createPathNode(
                'Filler Blossom Eyelet',
                holeGroup.id,
                [transformSubPath(blossom.centerHole, m)],
                {
                  layerRole: 'hole',
                  booleanOp: 'subtract',
                  punchThroughFond: true,
                  fillEnabled: true,
                  fillColor: '#000000',
                  strokeEnabled: false,
                  elevation: 0,
                },
              ),
            );
          }
        }
      }
    }

    // Full-band Diamond / Hexagonal Bobbinet Net
    const netPattern: GroundNetPattern =
      params.groundNetPattern === 'spiderweb' ? 'hex-tulle' : 'diamond-bobbinet';
    const net = generateGroundNetSubPaths(
      tileWidth,
      () => yTopInner,
      () => yBotInner,
      params.groundNetScale,
      netPattern,
      true,
    );
    if (net.lines.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('Full-Band Bobbinet Net', fondGroup.id, net.lines, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 1.2,
          elevation: 0.22,
          threadRoundness: 0.45,
        }),
      );
    }
    if (net.dots.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('Bobbinet Knot Dots', fondGroup.id, net.dots, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: true,
          strokeEnabled: false,
          elevation: 0.3,
        }),
      );
    }
  } else {
    // Mode 3: 2D All-Over Botanical Lace (1024x1024 Toroidal Poisson-Disk)
    const k = clamp(Math.round(params.repeatCount), 1, 4);
    const minDist = clamp(420 - k * 55, 195, 360);
    const centers = sampleToroidalPoissonDisk(tileWidth, tileHeight, minDist, params.seed);
    const targetMotifH = clamp(minDist * 0.72, 160, 290);

    for (let i = 0; i < centers.length; i++) {
      const c = centers[i];
      const tiltRad = (((i % 2 === 0 ? 1 : -1) * params.stemTiltDeg + (rand() - 0.5) * 32) * Math.PI) / 180;
      const mirror = params.symmetryStyle === 'p1m1' && i % 2 === 1;
      stampMotifAt(c.x, c.y, targetMotifH, tiltRad, mirror, 'toroidal');
    }

    // Connecting Ogee Vines across Toroidal Nearest Neighbors
    const vinePaths: SubPathData[] = [];
    for (let i = 0; i < centers.length; i++) {
      const a = centers[i];
      let bestJ = -1;
      let bestDist = Infinity;
      for (let j = i + 1; j < centers.length; j++) {
        const b = centers[j];
        const dx = toroidalDelta(b.x, a.x, tileWidth);
        const dy = toroidalDelta(b.y, a.y, tileHeight);
        const d = Math.hypot(dx, dy);
        if (d < bestDist && d < minDist * 1.95) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ !== -1) {
        const b = centers[bestJ];
        const dx = toroidalDelta(b.x, a.x, tileWidth);
        const dy = toroidalDelta(b.y, a.y, tileHeight);
        const ogee: SubPathData = {
          closed: false,
          anchors: [
            makeAnchor(a.x, a.y, 0, 0, dx * 0.4, dy * 0.1, 'corner'),
            makeAnchor(a.x + dx, a.y + dy, -dx * 0.4, -dy * 0.1, 0, 0, 'corner'),
          ],
        };
        for (const off of getToroidal9CellOffsets(tileWidth, tileHeight)) {
          const sx = a.x + off.x;
          const sy = a.y + off.y;
          const ex = sx + dx;
          const ey = sy + dy;
          if (
            Math.max(sx, ex) < -32 ||
            Math.min(sx, ex) > tileWidth + 32 ||
            Math.max(sy, ey) < -32 ||
            Math.min(sy, ey) > tileHeight + 32
          ) {
            continue;
          }
          vinePaths.push(transformSubPath(ogee, translateMatrix(off.x, off.y)));
        }
      }
    }

    if (vinePaths.length > 0) {
      pushToGroup(
        clusterGroup,
        createPathNode('Ogee Connecting Vines', clusterGroup.id, vinePaths, {
          layerRole: 'motif',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 2.6,
          elevation: 0.72,
        }),
      );
    }

    // Continuous 2D Chantilly / Guipure Fond
    const net = generateGroundNetSubPaths(
      tileWidth,
      () => -2,
      () => tileHeight + 2,
      params.groundNetScale,
      params.groundNetPattern,
      true,
    );
    if (net.lines.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('2D Chantilly Ground Net', fondGroup.id, net.lines, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: false,
          strokeEnabled: true,
          strokeWidth: 1.15,
          elevation: 0.22,
          threadRoundness: 0.45,
        }),
      );
    }
    if (net.dots.length > 0) {
      pushToGroup(
        fondGroup,
        createPathNode('2D Tulle Mesh Knots', fondGroup.id, net.dots, {
          layerRole: 'fond',
          knockoutBelow: false,
          fillEnabled: true,
          strokeEnabled: false,
          elevation: 0.28,
        }),
      );
    }
  }

  // Register non-empty semantic groups bottom-to-top
  const rootIds: NodeId[] = [];
  for (const grp of [fondGroup, railGroup, clusterGroup, holeGroup]) {
    if (grp.childIds.length > 0) {
      nodes[grp.id] = grp;
      rootIds.push(grp.id);
    }
  }

  // Fallback identity matrix usage check
  void identityMatrix;

  return {
    patternDomain,
    symmetryMode,
    tileWidth,
    tileHeight,
    rootIds,
    nodes,
    scallopEnvelopeY,
  };
}
