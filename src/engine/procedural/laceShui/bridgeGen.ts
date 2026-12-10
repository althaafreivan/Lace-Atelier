import type { BezierAnchor, Vec2 } from '../../document/schema';
import { createDeterministicIdGen } from './prng';
import type {
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import type { BotanicalComponentHull } from './botanicalGen';
import { normalizeArchetypeId } from './presets';
import { pointInPolygon } from './skeletonGen';

export interface BridgeEndpointSample {
  pos: Vec2;
  normal: Vec2;
  componentId: string;
}

export interface BridgeSegment {
  a: Vec2;
  b: Vec2;
  compA: string;
  compB: string;
  length: number;
}

export interface BridgeOutput {
  layer: GeneratedSubLayer;
  segments: BridgeSegment[];
}

function orient2D(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: Vec2, b: Vec2, p: Vec2): boolean {
  return (
    Math.min(a.x, b.x) - 1e-6 <= p.x &&
    p.x <= Math.max(a.x, b.x) + 1e-6 &&
    Math.min(a.y, b.y) - 1e-6 <= p.y &&
    p.y <= Math.max(a.y, b.y) + 1e-6
  );
}

/**
 * Exact 2D segment-segment intersection test.
 * Endpoints that nearly kiss (< endpointSlackPx) are allowed so shared node hubs don't false-trigger.
 */
export function segmentsIntersectStrict(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
  endpointSlackPx = 3.0,
): boolean {
  const endpointsClose =
    Math.hypot(a1.x - b1.x, a1.y - b1.y) < endpointSlackPx ||
    Math.hypot(a1.x - b2.x, a1.y - b2.y) < endpointSlackPx ||
    Math.hypot(a2.x - b1.x, a2.y - b1.y) < endpointSlackPx ||
    Math.hypot(a2.x - b2.x, a2.y - b2.y) < endpointSlackPx;
  if (endpointsClose) return false;

  const d1 = orient2D(b1, b2, a1);
  const d2 = orient2D(b1, b2, a2);
  const d3 = orient2D(a1, a2, b1);
  const d4 = orient2D(a1, a2, b2);

  if (((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
      ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))) {
    return true;
  }

  if (Math.abs(d1) <= 1e-6 && onSegment(b1, b2, a1)) return true;
  if (Math.abs(d2) <= 1e-6 && onSegment(b1, b2, a2)) return true;
  if (Math.abs(d3) <= 1e-6 && onSegment(a1, a2, b1)) return true;
  if (Math.abs(d4) <= 1e-6 && onSegment(a1, a2, b2)) return true;
  return false;
}

function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): { dist: number; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return { dist: Math.hypot(p.x - a.x, p.y - a.y), t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  const px = a.x + vx * t;
  const py = a.y + vy * t;
  return { dist: Math.hypot(p.x - px, p.y - py), t };
}

class UnionFind {
  private readonly parent = new Map<string, string>();

  find(id: string): string {
    let cur = this.parent.get(id);
    if (!cur) {
      this.parent.set(id, id);
      return id;
    }
    let parentId = this.parent.get(cur) ?? cur;
    while (cur !== parentId) {
      const grand = this.parent.get(parentId) ?? parentId;
      this.parent.set(cur, grand);
      cur = parentId;
      parentId = this.parent.get(cur) ?? cur;
    }
    return cur;
  }

  union(a: string, b: string): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent.set(rb, ra);
    return true;
  }
}

function buildCordedBridgeSubPaths(
  a: Vec2,
  b: Vec2,
  halfWidth: number,
  addMidPicot: boolean,
  nextId: (prefix?: string) => string,
): Array<{ closed: boolean; anchors: BezierAnchor[] }> {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  const nx = -ty;
  const ny = tx;

  // Extend slightly by 2px into attachment components so zero pinhole gap appears in heightmap
  const ax = a.x - tx * 2;
  const ay = a.y - ty * 2;
  const bx = b.x + tx * 2;
  const by = b.y + ty * 2;
  const midX = (ax + bx) * 0.5;
  const midY = (ay + by) * 0.5;

  const poly: Vec2[] = [
    { x: ax + nx * (halfWidth * 0.9), y: ay + ny * (halfWidth * 0.9) },
    { x: midX + nx * (halfWidth * 0.72), y: midY + ny * (halfWidth * 0.72) },
    { x: bx + nx * (halfWidth * 0.9), y: by + ny * (halfWidth * 0.9) },
    { x: bx - nx * (halfWidth * 0.9), y: by - ny * (halfWidth * 0.9) },
    { x: midX - nx * (halfWidth * 0.72), y: midY - ny * (halfWidth * 0.72) },
    { x: ax - nx * (halfWidth * 0.9), y: ay - ny * (halfWidth * 0.9) },
  ];

  const directAnchors: BezierAnchor[] = poly.map((pt) => ({
    id: nextId('br'),
    pos: pt,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner' as const,
  }));

  const out: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [
    {
      closed: true,
      anchors: directAnchors,
    },
  ];

  if (addMidPicot) {
    const picotR = Math.max(2.2, halfWidth * 1.45);
    const k = 0.5522847498 * picotR;
    out.push({
      closed: true,
      anchors: [
        { id: nextId('bp'), pos: { x: midX, y: midY - picotR }, handleIn: { x: -k, y: 0 }, handleOut: { x: k, y: 0 }, mode: 'mirrored' },
        { id: nextId('bp'), pos: { x: midX + picotR, y: midY }, handleIn: { x: 0, y: -k }, handleOut: { x: 0, y: k }, mode: 'mirrored' },
        { id: nextId('bp'), pos: { x: midX, y: midY + picotR }, handleIn: { x: k, y: 0 }, handleOut: { x: -k, y: 0 }, mode: 'mirrored' },
        { id: nextId('bp'), pos: { x: midX - picotR, y: midY }, handleIn: { x: 0, y: k }, handleOut: { x: 0, y: -k }, mode: 'mirrored' },
      ],
    });
  }

  return out;
}

/**
 * L4: Structural Guipure Bar Bridges (elevation: 0.45)
 * Links skeleton, scrolls, and botanical islands strictly inside P_silhouette,
 * avoiding motif interiors, applying minimum-angle pruning, and zero bridge self-intersection.
 */
export function generateBridgeLayer(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  samples: BridgeEndpointSample[],
  hulls: BotanicalComponentHull[],
  tileWidth: number,
): BridgeOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l4');
  const archetype = normalizeArchetypeId(params.archetype);
  const guipureBias = 1 - Math.max(0, Math.min(1, params.bridgeTulleMix));

  const layer: GeneratedSubLayer = {
    id: nextId('layer'),
    name: 'L4: Guipure Bridges',
    role: 'bridges',
    booleanOp: 'add',
    elevation: 0.45,
    threadRoundness: 0.85,
    fillEnabled: true,
    fillColor: '#F5F0E6',
    strokeEnabled: false,
    strokeColor: '#FFFFFF',
    strokeWidth: 0,
    opacity: 1,
    subPaths: [],
  };

  if (samples.length < 2) {
    return { layer, segments: [] };
  }

  const dMin = 12;
  const dMax = archetype === 'venise-guipure-relief' ? 125 : 92;
  const minAngleCos = Math.cos((26 * Math.PI) / 180);

  interface CandidateEdge {
    a: Vec2;
    b: Vec2;
    compA: string;
    compB: string;
    dist: number;
    score: number;
  }

  const candidates: CandidateEdge[] = [];

  for (let i = 0; i < samples.length; i++) {
    const sA = samples[i];
    for (let j = i + 1; j < samples.length; j++) {
      const sB = samples[j];
      if (sA.componentId === sB.componentId) continue;

      // Fast Y-distance rejection before toroidal X offsets & hypot
      const dy = sB.pos.y - sA.pos.y;
      if (Math.abs(dy) > dMax) continue;

      // Test primary and toroidal horizontal wrap offsets [-W, 0, +W]
      for (const shiftX of [0, -tileWidth, tileWidth]) {
        const bx = sB.pos.x + shiftX;
        const by = sB.pos.y;
        const dx = bx - sA.pos.x;
        if (Math.abs(dx) > dMax) continue;
        const distSq = dx * dx + dy * dy;
        if (distSq < dMin * dMin || distSq > dMax * dMax) continue;
        const dist = Math.sqrt(distSq);

        // Avoid edges strictly straddling far outside the tile
        const midX = (sA.pos.x + bx) * 0.5;
        if (midX < -40 || midX > tileWidth + 40) continue;

        // Verify interior points stay strictly inside P_silhouette (O(1) table lookup when available)
        const wrapPt = (x: number, y: number): Vec2 => ({
          x: ((x % tileWidth) + tileWidth) % tileWidth,
          y,
        });
        const insideFast = (pt: Vec2): boolean => {
          const tbl = frame.edgeYTable;
          if (tbl && tbl.length >= 2) {
            if (pt.y < frame.yHeadingBottom || pt.y > tileWidth) return false;
            const n = tbl.length - 1;
            const f = (pt.x / tileWidth) * n;
            const i0 = Math.min(n - 1, Math.max(0, Math.floor(f)));
            const envY = tbl[i0] * (1 - (f - i0)) + tbl[i0 + 1] * (f - i0);
            return pt.y <= envY - 3;
          }
          return pointInPolygon(pt, frame.silhouettePoly);
        };
        const p25 = wrapPt(sA.pos.x + dx * 0.25, sA.pos.y + dy * 0.25);
        const p50 = wrapPt(sA.pos.x + dx * 0.50, sA.pos.y + dy * 0.50);
        const p75 = wrapPt(sA.pos.x + dx * 0.75, sA.pos.y + dy * 0.75);
        if (!insideFast(p25) || !insideFast(p50) || !insideFast(p75)) {
          continue;
        }

        // Prevent bridges from slashing through the middle of unrelated botanical motifs
        let cutsMotifInterior = false;
        const bPos = { x: bx, y: by };
        for (const hull of hulls) {
          if (hull.componentId === sA.componentId || hull.componentId === sB.componentId) {
            continue;
          }
          const testCenter = { x: hull.center.x + (shiftX === tileWidth ? tileWidth : 0), y: hull.center.y };
          const { dist: hDist, t } = pointToSegmentDist(testCenter, sA.pos, bPos);
          if (t > 0.08 && t < 0.92 && hDist < hull.radius * 0.72) {
            cutsMotifInterior = true;
            break;
          }
          if (shiftX === 0) {
            const { dist: d0, t: t0 } = pointToSegmentDist(hull.center, sA.pos, bPos);
            if (t0 > 0.08 && t0 < 0.92 && d0 < hull.radius * 0.72) {
              cutsMotifInterior = true;
              break;
            }
          }
        }
        if (cutsMotifInterior) continue;

        const dirX = dx / dist;
        const dirY = dy / dist;
        const alignA = Math.abs(dirX * sA.normal.x + dirY * sA.normal.y);
        const alignB = Math.abs(dirX * sB.normal.x + dirY * sB.normal.y);
        const alignScore = (alignA + alignB) * 0.5;
        const score = dist - alignScore * 16;

        candidates.push({
          a: sA.pos,
          b: bPos,
          compA: sA.componentId,
          compB: sB.componentId,
          dist,
          score,
        });
      }
    }
  }

  candidates.sort((c1, c2) => c1.score - c2.score);

  const uf = new UnionFind();
  // Unify top heading rail & scallop border as primary structural anchor skeleton
  uf.union('skeleton-scallop', 'skeleton-heading');

  const accepted: BridgeSegment[] = [];

  const collidesExisting = (a: Vec2, b: Vec2): boolean => {
    for (const seg of accepted) {
      if (segmentsIntersectStrict(a, b, seg.a, seg.b, 3.0)) return true;
      // Check toroidal wrap equivalence so cross-seam brides never collide visually either
      if (Math.abs(a.x - b.x) > 0 && Math.abs(seg.a.x - seg.b.x) > 0) {
        if (segmentsIntersectStrict(
          a,
          b,
          { x: seg.a.x + tileWidth, y: seg.a.y },
          { x: seg.b.x + tileWidth, y: seg.b.y },
          3.0,
        )) return true;
        if (segmentsIntersectStrict(
          a,
          b,
          { x: seg.a.x - tileWidth, y: seg.a.y },
          { x: seg.b.x - tileWidth, y: seg.b.y },
          3.0,
        )) return true;
      }
    }
    return false;
  };

  const violatesMinAngle = (a: Vec2, b: Vec2): boolean => {
    const abLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / abLen;
    const uy = (b.y - a.y) / abLen;

    for (const seg of accepted) {
      const slen = seg.length || 1;
      const sx = (seg.b.x - seg.a.x) / slen;
      const sy = (seg.b.y - seg.a.y) / slen;

      if (Math.hypot(a.x - seg.a.x, a.y - seg.a.y) < 16) {
        if (ux * sx + uy * sy > minAngleCos) return true;
      }
      if (Math.hypot(a.x - seg.b.x, a.y - seg.b.y) < 16) {
        if (ux * -sx + uy * -sy > minAngleCos) return true;
      }
      if (Math.hypot(b.x - seg.a.x, b.y - seg.a.y) < 16) {
        if (-ux * sx + -uy * sy > minAngleCos) return true;
      }
      if (Math.hypot(b.x - seg.b.x, b.y - seg.b.y) < 16) {
        if (ux * sx + uy * sy > minAngleCos) return true;
      }
    }
    return false;
  };

  // Pass 1: Spanning connectivity for disconnected motif/scroll islands (always required!)
  for (const cand of candidates) {
    if (uf.find(cand.compA) === uf.find(cand.compB)) continue;
    if (collidesExisting(cand.a, cand.b)) continue;
    uf.union(cand.compA, cand.compB);
    accepted.push({
      a: cand.a,
      b: cand.b,
      compA: cand.compA,
      compB: cand.compB,
      length: cand.dist,
    });
  }

  // Pass 2: Extra Venise/Guipure structural bar web based on guipureBias
  const targetMaxBridges = Math.round(
    frame.medallionCenters.length * (archetype === 'venise-guipure-relief' ? 18 : 3 + guipureBias * 12),
  );
  if (guipureBias > 0.15) {
    for (const cand of candidates) {
      if (accepted.length >= targetMaxBridges) break;
      if (collidesExisting(cand.a, cand.b)) continue;
      if (violatesMinAngle(cand.a, cand.b)) continue;

      // Avoid duplicate connection between exact same pair of components unless long-separated
      const duplicateClose = accepted.some(
        (s) =>
          ((s.compA === cand.compA && s.compB === cand.compB) ||
            (s.compA === cand.compB && s.compB === cand.compA)) &&
          Math.hypot(s.a.x - cand.a.x, s.a.y - cand.a.y) < 30,
      );
      if (duplicateClose) continue;

      accepted.push({
        a: cand.a,
        b: cand.b,
        compA: cand.compA,
        compB: cand.compB,
        length: cand.dist,
      });
    }
  }

  const halfBridgeW = Math.max(1.25, (archetype === 'venise-guipure-relief' ? 2.1 : 1.55) * params.threadWeight);
  for (const seg of accepted) {
    const addMidPicot = seg.length >= 34 && (archetype === 'venise-guipure-relief' || guipureBias > 0.45);
    layer.subPaths.push(...buildCordedBridgeSubPaths(seg.a, seg.b, halfBridgeW, addMidPicot, nextId));
  }

  return {
    layer,
    segments: accepted,
  };
}
