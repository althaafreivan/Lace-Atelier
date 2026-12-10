import type {
  DocumentState,
  NodeId,
  SnapConfig,
  SnapGuide,
  Vec2,
} from '../document/schema';
import { getBBoxForNodes, type SpatialIndex } from '../geometry/spatialIndex';
import { getSymmetryAxes } from '../geometry/symmetry';
import { applyMatrixToPoint, getNodeWorldMatrix, isEmptyBBox } from '../geometry/transform';

export interface SmartSnapOptions {
  doc: DocumentState;
  spatialIndex: SpatialIndex;
  snapConfig: SnapConfig;
  zoom: number;
  bypassSnap?: boolean;
  excludeNodeIds?: Set<NodeId>;
  activePathStart?: Vec2 | null;
  prevSegment?: { from: Vec2; to: Vec2 } | null;
}

export interface SmartSnapResult {
  snappedPos: Vec2;
  guides: SnapGuide[];
  closing: boolean;
}

interface AxisCandidate {
  value: number;
  dist: number;
  priority: number;
  kind: SnapGuide['kind'];
  snapPoint?: Vec2;
  p1?: Vec2;
  p2?: Vec2;
}

/**
 * Smart Guides & Geometric Inference (SPEC_V2_OVERHAUL.md §A.1.3).
 * Priority order (highest to lowest):
 * 1. Active close path & other path anchors
 * 2. Symmetry axes & Master Tile bounds
 * 3. User draggable ruler guides
 * 4. Alignment inference to other objects' bounding boxes & anchors
 * 5. Tangent & perpendicular (90 deg) inference to previous segment
 */
export function computeSmartSnap(
  worldPos: Vec2,
  options: SmartSnapOptions,
): SmartSnapResult {
  const {
    doc,
    snapConfig,
    zoom,
    bypassSnap = false,
    excludeNodeIds = new Set(),
    activePathStart = null,
    prevSegment = null,
  } = options;

  if (bypassSnap || !snapConfig.enabled) {
    return { snappedPos: { ...worldPos }, guides: [], closing: false };
  }

  const thresh = 8 / Math.max(0.1, zoom);

  // Priority 1a: Close path point snap
  if (activePathStart) {
    const closeDist = Math.hypot(worldPos.x - activePathStart.x, worldPos.y - activePathStart.y);
    if (closeDist <= 11 / Math.max(0.1, zoom)) {
      return {
        snappedPos: { ...activePathStart },
        guides: [
          {
            axis: 'x',
            value: activePathStart.x,
            kind: 'close',
            snapPoint: { ...activePathStart },
          },
        ],
        closing: true,
      };
    }
  }

  let bestX: AxisCandidate | null = null;
  let bestY: AxisCandidate | null = null;

  const considerX = (cand: AxisCandidate) => {
    if (cand.dist > thresh) return;
    if (
      !bestX ||
      cand.priority < bestX.priority ||
      (cand.priority === bestX.priority && cand.dist < bestX.dist)
    ) {
      bestX = cand;
    }
  };

  const considerY = (cand: AxisCandidate) => {
    if (cand.dist > thresh) return;
    if (
      !bestY ||
      cand.priority < bestY.priority ||
      (cand.priority === bestY.priority && cand.dist < bestY.dist)
    ) {
      bestY = cand;
    }
  };

  // Priority 1b: Other path anchors (Euclidean point snap checked first)
  if (snapConfig.snapToAnchors) {
    let closestAnchor: { pos: Vec2; dist: number } | null = null;
    for (const node of Object.values(doc.nodes)) {
      if (!node.visible || node.type !== 'path' || excludeNodeIds.has(node.id)) continue;
      const m = getNodeWorldMatrix(node, doc.nodes);
      for (const a of node.anchors) {
        const wp = applyMatrixToPoint(m, a.pos);
        const d = Math.hypot(worldPos.x - wp.x, worldPos.y - wp.y);
        if (d <= thresh && (!closestAnchor || d < closestAnchor.dist)) {
          closestAnchor = { pos: wp, dist: d };
        }
        // Priority 4a: Horizontal / Vertical alignment inference with other anchors
        considerX({
          value: wp.x,
          dist: Math.abs(worldPos.x - wp.x),
          priority: 4,
          kind: 'align',
          snapPoint: wp,
          p1: { x: wp.x, y: wp.y },
          p2: { x: wp.x, y: worldPos.y },
        });
        considerY({
          value: wp.y,
          dist: Math.abs(worldPos.y - wp.y),
          priority: 4,
          kind: 'align',
          snapPoint: wp,
          p1: { x: wp.x, y: wp.y },
          p2: { x: worldPos.x, y: wp.y },
        });
      }
    }
    if (closestAnchor) {
      considerX({
        value: closestAnchor.pos.x,
        dist: Math.abs(worldPos.x - closestAnchor.pos.x),
        priority: 1,
        kind: 'anchor',
        snapPoint: closestAnchor.pos,
      });
      considerY({
        value: closestAnchor.pos.y,
        dist: Math.abs(worldPos.y - closestAnchor.pos.y),
        priority: 1,
        kind: 'anchor',
        snapPoint: closestAnchor.pos,
      });
    }
  }

  // Priority 2: Symmetry axes & Master Tile bounds
  if (snapConfig.snapToAxes) {
    const axes = getSymmetryAxes(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    for (const ax of axes) {
      if (Math.abs(ax.x1 - ax.x2) < 1e-3) {
        considerX({
          value: ax.x1,
          dist: Math.abs(worldPos.x - ax.x1),
          priority: 2,
          kind: 'axis',
          snapPoint: { x: ax.x1, y: worldPos.y },
        });
      } else if (Math.abs(ax.y1 - ax.y2) < 1e-3) {
        considerY({
          value: ax.y1,
          dist: Math.abs(worldPos.y - ax.y1),
          priority: 2,
          kind: 'axis',
          snapPoint: { x: worldPos.x, y: ax.y1 },
        });
      }
    }
    // Always allow center axis inference when snapToAxes is on
    considerX({
      value: doc.tileWidth * 0.5,
      dist: Math.abs(worldPos.x - doc.tileWidth * 0.5),
      priority: 2,
      kind: 'axis',
      snapPoint: { x: doc.tileWidth * 0.5, y: worldPos.y },
    });
    considerY({
      value: doc.tileHeight * 0.5,
      dist: Math.abs(worldPos.y - doc.tileHeight * 0.5),
      priority: 2,
      kind: 'axis',
      snapPoint: { x: worldPos.x, y: doc.tileHeight * 0.5 },
    });
  }

  if (snapConfig.snapToTileBounds) {
    for (const tx of [0, doc.tileWidth]) {
      considerX({
        value: tx,
        dist: Math.abs(worldPos.x - tx),
        priority: 2,
        kind: 'tile',
        snapPoint: { x: tx, y: worldPos.y },
      });
    }
    for (const ty of [0, doc.tileHeight]) {
      considerY({
        value: ty,
        dist: Math.abs(worldPos.y - ty),
        priority: 2,
        kind: 'tile',
        snapPoint: { x: worldPos.x, y: ty },
      });
    }
  }

  // Priority 3: User draggable guides
  for (const g of doc.guides ?? []) {
    if (g.axis === 'x') {
      considerX({
        value: g.position,
        dist: Math.abs(worldPos.x - g.position),
        priority: 3,
        kind: 'user-guide',
        snapPoint: { x: g.position, y: worldPos.y },
      });
    } else {
      considerY({
        value: g.position,
        dist: Math.abs(worldPos.y - g.position),
        priority: 3,
        kind: 'user-guide',
        snapPoint: { x: worldPos.x, y: g.position },
      });
    }
  }

  // Priority 4b: Bounding-box edge & center alignment against visible non-excluded nodes
  for (const rootId of doc.rootIds) {
    const node = doc.nodes[rootId];
    if (!node || !node.visible || excludeNodeIds.has(node.id)) continue;
    const box = getBBoxForNodes(doc, [node.id]);
    if (isEmptyBBox(box)) continue;
    const cx = (box.minX + box.maxX) * 0.5;
    const cy = (box.minY + box.maxY) * 0.5;
    for (const bx of [box.minX, cx, box.maxX]) {
      considerX({
        value: bx,
        dist: Math.abs(worldPos.x - bx),
        priority: 4,
        kind: 'align',
        snapPoint: { x: bx, y: cy },
        p1: { x: bx, y: cy },
        p2: { x: bx, y: worldPos.y },
      });
    }
    for (const by of [box.minY, cy, box.maxY]) {
      considerY({
        value: by,
        dist: Math.abs(worldPos.y - by),
        priority: 4,
        kind: 'align',
        snapPoint: { x: cx, y: by },
        p1: { x: cx, y: by },
        p2: { x: worldPos.x, y: by },
      });
    }
  }

  // Optional grid snap (priority 4.5 -> lower than explicit align)
  if (snapConfig.snapToGrid && snapConfig.gridSize > 1) {
    const step = snapConfig.gridSize;
    const gx = Math.round(worldPos.x / step) * step;
    const gy = Math.round(worldPos.y / step) * step;
    considerX({
      value: gx,
      dist: Math.abs(worldPos.x - gx),
      priority: 4.5,
      kind: 'grid',
      snapPoint: { x: gx, y: worldPos.y },
    });
    considerY({
      value: gy,
      dist: Math.abs(worldPos.y - gy),
      priority: 4.5,
      kind: 'grid',
      snapPoint: { x: worldPos.x, y: gy },
    });
  }

  let outX = (bestX as AxisCandidate | null)?.value ?? worldPos.x;
  let outY = (bestY as AxisCandidate | null)?.value ?? worldPos.y;
  const guides: SnapGuide[] = [];

  if (bestX) {
    const bx = bestX as AxisCandidate;
    guides.push({
      axis: 'x',
      value: bx.value,
      kind: bx.kind,
      p1: bx.p1,
      p2: bx.p2,
      snapPoint: { x: bx.value, y: outY },
    });
  }
  if (bestY) {
    const by = bestY as AxisCandidate;
    guides.push({
      axis: 'y',
      value: by.value,
      kind: by.kind,
      p1: by.p1,
      p2: by.p2,
      snapPoint: { x: outX, y: by.value },
    });
  }

  // Priority 5: Tangent & Perpendicular inference relative to previous segment (when neither axis locked by higher priority)
  if (!bestX && !bestY && prevSegment) {
    const sdx = prevSegment.to.x - prevSegment.from.x;
    const sdy = prevSegment.to.y - prevSegment.from.y;
    const slen = Math.hypot(sdx, sdy);
    if (slen > 1e-4) {
      const tx = sdx / slen;
      const ty = sdy / slen;
      const vx = worldPos.x - prevSegment.to.x;
      const vy = worldPos.y - prevSegment.to.y;

      // Tangent direction distance
      const projT = vx * tx + vy * ty;
      const tanPt = { x: prevSegment.to.x + projT * tx, y: prevSegment.to.y + projT * ty };
      const tanDist = Math.hypot(worldPos.x - tanPt.x, worldPos.y - tanPt.y);

      // Perpendicular direction (-ty, tx) distance
      const nx = -ty;
      const ny = tx;
      const projN = vx * nx + vy * ny;
      const perpPt = { x: prevSegment.to.x + projN * nx, y: prevSegment.to.y + projN * ny };
      const perpDist = Math.hypot(worldPos.x - perpPt.x, worldPos.y - perpPt.y);

      if (tanDist <= thresh && tanDist <= perpDist) {
        outX = tanPt.x;
        outY = tanPt.y;
        guides.push({
          axis: 'x',
          value: tanPt.x,
          kind: 'tangent',
          p1: { ...prevSegment.to },
          p2: tanPt,
          snapPoint: tanPt,
        });
      } else if (perpDist <= thresh) {
        outX = perpPt.x;
        outY = perpPt.y;
        guides.push({
          axis: 'y',
          value: perpPt.y,
          kind: 'perpendicular',
          p1: { ...prevSegment.to },
          p2: perpPt,
          snapPoint: perpPt,
        });
      }
    }
  }

  return {
    snappedPos: { x: outX, y: outY },
    guides,
    closing: false,
  };
}
