import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SeededPRNG } from './prng';
import { createDeterministicIdGen } from './prng';
import type { PeriodicNoiseField } from './periodicNoise';
import type {
  BudAnchor,
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { expandSpineToOrganicBezier } from './organicStroke';
import { normalizeArchetypeId } from './presets';
import { pointInPolygon } from './skeletonGen';

const GRID_CELL = 8;

class ToroidalCollisionGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;
  private readonly tileWidth: number;
  private readonly tileHeight: number;

  constructor(tileWidth: number, tileHeight: number) {
    this.tileWidth = tileWidth;
    this.tileHeight = tileHeight;
    this.cols = Math.max(1, Math.ceil(tileWidth / GRID_CELL));
    this.rows = Math.max(1, Math.ceil(tileHeight / GRID_CELL));
    this.cells = new Uint8Array(this.cols * this.rows);
  }

  private toCell(x: number, y: number): [number, number] | null {
    if (y < 0 || y >= this.tileHeight) return null;
    const wx = ((x % this.tileWidth) + this.tileWidth) % this.tileWidth;
    const cx = Math.min(this.cols - 1, Math.floor(wx / GRID_CELL));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / GRID_CELL)));
    return [cx, cy];
  }

  isOccupied(x: number, y: number, radiusPx = 4): boolean {
    const cellSpan = Math.max(0, Math.ceil(radiusPx / GRID_CELL));
    const base = this.toCell(x, y);
    if (!base) return true;
    const [bx, by] = base;
    for (let dy = -cellSpan; dy <= cellSpan; dy++) {
      const ny = by + dy;
      if (ny < 0 || ny >= this.rows) continue;
      for (let dx = -cellSpan; dx <= cellSpan; dx++) {
        const nx = ((bx + dx) % this.cols + this.cols) % this.cols;
        if (this.cells[ny * this.cols + nx] > 0) return true;
      }
    }
    return false;
  }

  markPoint(x: number, y: number, radiusPx = 5): void {
    const cellSpan = Math.max(0, Math.floor(radiusPx / GRID_CELL));
    const base = this.toCell(x, y);
    if (!base) return;
    const [bx, by] = base;
    for (let dy = -cellSpan; dy <= cellSpan; dy++) {
      const ny = by + dy;
      if (ny < 0 || ny >= this.rows) continue;
      for (let dx = -cellSpan; dx <= cellSpan; dx++) {
        const nx = ((bx + dx) % this.cols + this.cols) % this.cols;
        this.cells[ny * this.cols + nx] = 1;
      }
    }
  }

  markCircle(cx: number, cy: number, radiusPx: number): void {
    const steps = Math.max(8, Math.ceil((2 * Math.PI * radiusPx) / GRID_CELL));
    const rings = Math.max(1, Math.ceil(radiusPx / GRID_CELL));
    for (let r = 0; r <= rings; r++) {
      const rad = (r / rings) * radiusPx;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        this.markPoint(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 0);
      }
    }
  }
}

function sampleFrameBottomY(frame: SilhouetteFrame, x: number, tileWidth: number): number {
  const tbl = frame.edgeYTable;
  if (!tbl || tbl.length < 2) return frame.yBaseline + frame.archDepth;
  const n = tbl.length - 1;
  const wx = ((x % tileWidth) + tileWidth) % tileWidth;
  const f = (wx / tileWidth) * n;
  const i0 = Math.min(n - 1, Math.max(0, Math.floor(f)));
  return tbl[i0] * (1 - (f - i0)) + tbl[i0 + 1] * (f - i0);
}

function insideFrameFast(
  pt: Vec2,
  frame: SilhouetteFrame,
  tileWidth: number,
  marginPx: number,
): boolean {
  if (frame.edgeYTable && frame.edgeYTable.length >= 2) {
    if (pt.y < frame.yHeadingBottom + marginPx) return false;
    const bx = sampleFrameBottomY(frame, pt.x, tileWidth);
    const bl = sampleFrameBottomY(frame, pt.x - marginPx, tileWidth);
    const br = sampleFrameBottomY(frame, pt.x + marginPx, tileWidth);
    return pt.y <= Math.min(bx, bl, br) - (3 + marginPx);
  }
  return insideSilhouetteWithMargin(pt, frame.silhouettePoly, tileWidth, marginPx);
}

function insideSilhouetteWithMargin(
  pt: Vec2,
  poly: Vec2[],
  tileWidth: number,
  marginPx: number,
): boolean {
  const wx = ((pt.x % tileWidth) + tileWidth) % tileWidth;
  if (!pointInPolygon({ x: wx, y: pt.y }, poly)) return false;
  if (marginPx <= 0) return true;
  return (
    pointInPolygon({ x: ((wx + marginPx) % tileWidth + tileWidth) % tileWidth, y: pt.y }, poly) &&
    pointInPolygon({ x: ((wx - marginPx) % tileWidth + tileWidth) % tileWidth, y: pt.y }, poly) &&
    pointInPolygon({ x: wx, y: pt.y + marginPx }, poly) &&
    pointInPolygon({ x: wx, y: pt.y - marginPx }, poly)
  );
}

interface ClothoidSpec {
  start: Vec2;
  theta0: number;
  curvature0: number; // b in kappa(s) = a*s + b
  curvatureSlope: number; // a in kappa(s) = a*s + b
  maxLength: number;
  stepSize: number;
  minWidth: number;
  maxWidth: number;
}

/**
 * Integrate an Euler Spiral (Clothoid) bounded strictly inside P_silhouette
 * and validated against the 8px Toroidal Collision Grid.
 */
function traceClothoidSpiral(
  spec: ClothoidSpec,
  frame: SilhouetteFrame,
  grid: ToroidalCollisionGrid,
  tileWidth: number,
): { spine: Vec2[]; tangents: Vec2[] } {
  const spine: Vec2[] = [];
  const tangents: Vec2[] = [];

  let x = spec.start.x;
  let y = spec.start.y;
  let theta = spec.theta0;
  let s = 0;
  const ds = spec.stepSize;
  const b = spec.curvature0;
  let a = spec.curvatureSlope;

  if (!insideFrameFast({ x, y }, frame, tileWidth, 6)) {
    return { spine, tangents };
  }

  spine.push({ x, y });
  tangents.push({ x: Math.cos(theta), y: Math.sin(theta) });

  const recentPoints: Vec2[] = [{ x, y }];
  const maxSteps = Math.max(8, Math.floor(spec.maxLength / ds));

  for (let step = 0; step < maxSteps; step++) {
    const kappa = a * s + b;
    theta += kappa * ds + 0.5 * a * ds * ds;
    const tx = Math.cos(theta);
    const ty = Math.sin(theta);
    const nx = x + tx * ds;
    const ny = y + ty * ds;

    // Look slightly ahead to gracefully curl inward or stop before exiting P_silhouette
    const look = { x: nx + tx * 7, y: ny + ty * 7 };
    if (!insideFrameFast({ x: nx, y: ny }, frame, tileWidth, 7)) {
      break;
    }
    if (!insideFrameFast(look, frame, tileWidth, 8)) {
      // Tighten curl smoothly away from boundary
      a *= 1.35;
    }

    // Check collision against previously drawn scrolls (ignoring our immediate tail of 7 steps)
    const hitGrid = step > 7 && grid.isOccupied(nx, ny, 4);
    if (hitGrid) {
      break;
    }

    // Check self-distance inside current curl (allow spiral tip cleanly without collapsing)
    let selfHit = false;
    for (let r = 0; r < recentPoints.length - 7; r++) {
      const dx = nx - recentPoints[r].x;
      const dy = ny - recentPoints[r].y;
      if (dx * dx + dy * dy < 64) {
        selfHit = true;
        break;
      }
    }
    if (selfHit) break;

    x = nx;
    y = ny;
    s += ds;
    spine.push({ x, y });
    tangents.push({ x: tx, y: ty });
    recentPoints.push({ x, y });
  }

  // Commit final spine points to collision grid
  for (let i = 0; i < spine.length; i++) {
    grid.markPoint(spine[i].x, spine[i].y, 5);
  }

  return { spine, tangents };
}

export interface ScrollOutput {
  layer: GeneratedSubLayer;
  budAnchors: BudAnchor[];
  scrollSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }>;
  scrollSpines: Vec2[][];
}

/**
 * L2: Primary Scrolls & Vines (elevation: 0.70)
 * Symmetric Clothoid S-scrolls & C-scrolls with collision avoidance and bud anchor emission.
 */
export function generateScrollsLayer(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  tileWidth: number,
  tileHeight: number,
  rng: SeededPRNG,
  noise: PeriodicNoiseField,
): ScrollOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l2');
  const grid = new ToroidalCollisionGrid(tileWidth, tileHeight);

  // Reserve protective halo around medallions so vines frame roses without crossing them
  const haloRadius = Math.min(frame.archWidth * 0.24, frame.archDepth * 0.32) * (0.4 + params.floralDensity * 0.75);
  for (const mc of frame.medallionCenters) {
    grid.markCircle(mc.x, mc.y, haloRadius);
  }

  const subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const budAnchors: BudAnchor[] = [];
  const scrollSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }> = [];
  const scrollSpines: Vec2[][] = [];

  const complexity = Math.max(0, Math.min(1, params.vineComplexity));
  const wScale = params.threadWeight;

  if (complexity < 0.05) {
    return {
      layer: {
        id: nextId('layer'),
        name: 'L2: Clothoid Scrolls',
        role: 'scrolls',
        booleanOp: 'add',
        elevation: 0.70,
        threadRoundness: 0.88,
        fillEnabled: true,
        fillColor: '#F5F0E6',
        strokeEnabled: false,
        strokeColor: '#FFFFFF',
        strokeWidth: 0,
        opacity: 1,
        subPaths,
      },
      budAnchors,
      scrollSamples,
      scrollSpines,
    };
  }

  const k = frame.medallionCenters.length;
  const archetype = normalizeArchetypeId(params.archetype);
  const maxWidth = (archetype === 'chantilly-sheer-blossom' ? 6.2 : 5.2) * wScale;
  const minWidth = Math.max(1.5, 2.0 * wScale);

  const commitHalfScroll = (
    rawSpine: Vec2[],
    tangents: Vec2[],
    archIdx: number,
    compIndex: number,
    emitBuds: boolean,
  ) => {
    if (rawSpine.length < 6) return;
    const anchors = expandSpineToOrganicBezier(rawSpine, {
      minWidth,
      maxWidth,
      taperGamma: 0.72,
      noiseAmp: 0.16,
      noiseField: noise,
      noiseSeedOffset: compIndex * 0.17,
      fitTolerancePx: 1.5,
    });
    if (anchors.length >= 3) {
      subPaths.push({
        closed: true,
        anchors: anchors.map((a) => ({ ...a, id: nextId('sc') })),
      });
      scrollSpines.push(rawSpine);
    }

    const compId = `scroll-${archIdx}-${compIndex}`;
    for (let i = 3; i < rawSpine.length - 1; i += Math.max(3, Math.floor(rawSpine.length / 5))) {
      const t = tangents[i];
      scrollSamples.push({
        pos: { x: rawSpine[i].x, y: rawSpine[i].y },
        normal: { x: -t.y, y: t.x },
        componentId: compId,
      });
    }

    if (emitBuds && rawSpine.length >= 8) {
      const tipIdx = rawSpine.length - 1;
      const midIdx = Math.floor(rawSpine.length * 0.56);
      const tTip = tangents[tipIdx];
      budAnchors.push({
        pos: { x: rawSpine[tipIdx].x, y: rawSpine[tipIdx].y },
        tangent: tTip,
        normal: { x: -tTip.y, y: tTip.x },
        weight: 0.85,
        archIndex: archIdx,
      });
      if (complexity > 0.45) {
        const tMid = tangents[midIdx];
        budAnchors.push({
          pos: { x: rawSpine[midIdx].x, y: rawSpine[midIdx].y },
          tangent: tMid,
          normal: { x: -tMid.y, y: tMid.x },
          weight: 0.55,
          archIndex: archIdx,
        });
      }
    }
  };

  let scrollCounter = 0;

  for (let i = 0; i < k; i++) {
    const mc = frame.medallionCenters[i];
    const span = frame.archWidth;
    const leftCuspX = i * span;

    // Seed organic angle/curvature jitter per arch smoothly modulated
    const thetaJitter = rng.range(-0.14, 0.14);
    const curlFactor = rng.range(0.0008, 0.00145) * (0.75 + complexity * 0.5);
    const sweepLen = Math.min(span * 0.48, frame.archDepth * 1.45) * (0.65 + complexity * 0.45);

    // 1. Symmetrical Primary Shoulder C-Scrolls flanking each Medallion
    const shoulderOffset = Math.max(18, haloRadius * 0.82);
    const shoulderY = mc.y - frame.archDepth * 0.16;

    const rightResult = traceClothoidSpiral(
      {
        start: { x: mc.x + shoulderOffset * 0.7, y: shoulderY },
        theta0: -0.42 + thetaJitter,
        curvature0: 0.012,
        curvatureSlope: curlFactor,
        maxLength: sweepLen,
        stepSize: 6.5,
        minWidth,
        maxWidth,
      },
      frame,
      grid,
      tileWidth,
    );

    if (rightResult.spine.length >= 6) {
      commitHalfScroll(rightResult.spine, rightResult.tangents, i, ++scrollCounter, true);

      // Exact bilateral mirror across arch center mc.x for crisp couture balance
      const mirroredSpine = rightResult.spine.map((p) => ({ x: 2 * mc.x - p.x, y: p.y }));
      const mirroredTan = rightResult.tangents.map((t) => ({ x: -t.x, y: t.y }));
      for (const mp of mirroredSpine) grid.markPoint(mp.x, mp.y, 5);
      commitHalfScroll(mirroredSpine, mirroredTan, i, ++scrollCounter, true);
    }

    // 2. Lower Spandrel Counter-Scrolls (curling upward toward medallion base)
    if (complexity >= 0.35) {
      const lowerY = mc.y + frame.archDepth * 0.24;
      const lowerRes = traceClothoidSpiral(
        {
          start: { x: mc.x + shoulderOffset * 0.55, y: lowerY },
          theta0: 0.58 - thetaJitter * 0.7,
          curvature0: -0.015,
          curvatureSlope: -curlFactor * 1.2,
          maxLength: sweepLen * 0.78,
          stepSize: 6.5,
          minWidth: minWidth * 0.9,
          maxWidth: maxWidth * 0.85,
        },
        frame,
        grid,
        tileWidth,
      );

      if (lowerRes.spine.length >= 6) {
        commitHalfScroll(lowerRes.spine, lowerRes.tangents, i, ++scrollCounter, complexity > 0.6);
        const mirroredSpine = lowerRes.spine.map((p) => ({ x: 2 * mc.x - p.x, y: p.y }));
        const mirroredTan = lowerRes.tangents.map((t) => ({ x: -t.x, y: t.y }));
        for (const mp of mirroredSpine) grid.markPoint(mp.x, mp.y, 5);
        commitHalfScroll(mirroredSpine, mirroredTan, i, ++scrollCounter, complexity > 0.6);
      }
    }

    // 3. Cross-Seam Cusp S-Scroll Volutes straddling arch valleys (including x=0 / x=tileWidth!)
    if (complexity >= 0.5 || archetype === 'chantilly-sheer-blossom') {
      const cuspY = frame.yHeadingBottom + (frame.yBaseline - frame.yHeadingBottom) * 0.54;
      const cuspRes = traceClothoidSpiral(
        {
          start: { x: leftCuspX, y: cuspY },
          theta0: 0.92 + thetaJitter * 0.5,
          curvature0: -0.018,
          curvatureSlope: -curlFactor * 1.35,
          maxLength: sweepLen * 0.62,
          stepSize: 6.5,
          minWidth: minWidth * 0.85,
          maxWidth: maxWidth * 0.8,
        },
        frame,
        grid,
        tileWidth,
      );

      if (cuspRes.spine.length >= 6) {
        commitHalfScroll(cuspRes.spine, cuspRes.tangents, i, ++scrollCounter, false);
        const mirroredSpine = cuspRes.spine.map((p) => ({ x: 2 * leftCuspX - p.x, y: p.y }));
        const mirroredTan = cuspRes.tangents.map((t) => ({ x: -t.x, y: t.y }));
        for (const mp of mirroredSpine) grid.markPoint(mp.x, mp.y, 5);
        commitHalfScroll(mirroredSpine, mirroredTan, i, ++scrollCounter, false);
      }
    }
  }

  return {
    layer: {
      id: nextId('layer'),
      name: 'L2: Clothoid Scrolls',
      role: 'scrolls',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 1.5,
      elevation: 0.70,
      threadRoundness: 0.90,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths,
    },
    budAnchors,
    scrollSamples,
    scrollSpines,
  };
}
