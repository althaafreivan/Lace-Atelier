import RBush from 'rbush';
import type {
  BezierAnchor,
  DocumentState,
  NodeId,
  PathNode,
  SceneNode,
  SnapConfig,
  SnapGuide,
  Vec2,
} from '../document/schema';
import {
  getSegmentControlPoints,
  getSegmentCount,
  nearestPointOnCubic,
  vecAdd,
  vecDist,
} from './bezierMath';
import { evaluateNodeGeometry, flattenEvaluatedSubPaths } from './procedural';
import {
  getPreviewTileOffsets,
  getSymmetryMatrices,
  getWrapAxes,
  getWrapOffsets,
} from './symmetry';
import { toroidalCoordinateMap } from './toroidal';
import { computeStyleStrokePad } from '../renderer/styledPathRenderer';
import {
  applyMatrixToPoint,
  bboxesIntersect,
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  invertMatrix,
  multiplyMatrix,
  padBBox,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from './transform';

export interface SpatialNodeItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  nodeId: NodeId;
  instanceMatrix: Mat2D;
}

export interface PathSegmentHit {
  nodeId: NodeId;
  subPathIndex: number;
  segmentIndex: number;
  t: number;
  worldPoint: Vec2;
  localPoint: Vec2;
  dist: number;
}

export interface AnchorHit {
  nodeId: NodeId;
  subPathIndex: number;
  anchorIndex: number;
  anchorId: string;
  part: 'anchor' | 'handleIn' | 'handleOut';
  worldPoint: Vec2;
}

export interface SnapResult {
  snappedPos: Vec2;
  guides: SnapGuide[];
}

function computeSubPathsLocalBBox(
  subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }>,
  strokePad: number,
): BBox {
  let box = emptyBBox();
  for (const sp of subPaths) {
    for (const a of sp.anchors) {
      box = expandBBoxPoint(box, a.pos);
      box = expandBBoxPoint(box, vecAdd(a.pos, a.handleIn));
      box = expandBBoxPoint(box, vecAdd(a.pos, a.handleOut));
    }
  }
  return padBBox(box, strokePad);
}

export class SpatialIndex {
  private readonly tree = new RBush<SpatialNodeItem>();
  private dirty = true;

  public markDirty(): void {
    this.dirty = true;
  }

  public ensureBuilt(doc: DocumentState): void {
    if (!this.dirty) return;
    this.rebuild(doc);
  }

  public rebuild(doc: DocumentState): void {
    this.tree.clear();
    const items: SpatialNodeItem[] = [];
    const symMatrices = getSymmetryMatrices(doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
    const previewTiles = getPreviewTileOffsets(doc.symmetry, doc.tileWidth, doc.tileHeight);

    const visit = (node: SceneNode) => {
      if (!node.visible) return;
      if (node.type === 'group') {
        for (const cid of node.childIds) {
          const child = doc.nodes[cid];
          if (child) visit(child);
        }
        return;
      }

      const geo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight, doc.symbolDefs);
      const allSp = flattenEvaluatedSubPaths(geo);
      if (allSp.length === 0) return;

      const strokeWidth = geo.overrideStrokeWidth ?? node.style.strokeWidth;
      const strokePad = computeStyleStrokePad(node.style, strokeWidth);
      const localBox = computeSubPathsLocalBBox(allSp, strokePad);
      const nodeWorld =
        node.type === 'procedural-stamp'
          ? ([1, 0, 0, 1, 0, 0] as Mat2D)
          : getNodeWorldMatrix(node, doc.nodes);

      for (const symM of symMatrices) {
        const combined = multiplyMatrix(symM, nodeWorld);
        const symBox = transformBBox(localBox, combined);
        const wraps = getWrapOffsets(symBox, doc.symmetry.mode, doc.tileWidth, doc.tileHeight);
        for (const wOff of wraps) {
          const wrappedMat = multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined);
          for (const tile of previewTiles) {
            const finalMat = multiplyMatrix(translateMatrix(tile.x, tile.y), wrappedMat);
            const worldBox = transformBBox(localBox, finalMat);
            items.push({
              ...worldBox,
              nodeId: node.id,
              instanceMatrix: finalMat,
            });
          }
        }
      }
    };

    for (const rootId of doc.rootIds) {
      const node = doc.nodes[rootId];
      if (node) visit(node);
    }

    this.tree.load(items);
    this.dirty = false;
  }

  public queryRect(doc: DocumentState, rect: BBox): NodeId[] {
    this.ensureBuilt(doc);
    const hits = this.tree.search(rect);
    const seen = new Set<NodeId>();
    const ordered: NodeId[] = [];
    for (const item of hits) {
      if (!seen.has(item.nodeId)) {
        seen.add(item.nodeId);
        ordered.push(item.nodeId);
      }
    }
    return ordered;
  }

  public hitTestPath(
    doc: DocumentState,
    worldPos: Vec2,
    toleranceWorld: number,
  ): NodeId | null {
    this.ensureBuilt(doc);
    const searchAt = (pt: Vec2): SpatialNodeItem[] =>
      this.tree.search({
        minX: pt.x - toleranceWorld,
        minY: pt.y - toleranceWorld,
        maxX: pt.x + toleranceWorld,
        maxY: pt.y + toleranceWorld,
      });

    let queryPos = worldPos;
    let candidates = searchAt(queryPos);
    if (candidates.length === 0) {
      const { wrapX, wrapY } = getWrapAxes(doc.symmetry.mode);
      if (wrapX || wrapY) {
        const mapped = toroidalCoordinateMap(
          worldPos,
          doc.symmetry.mode,
          doc.tileWidth,
          doc.tileHeight,
        );
        queryPos = mapped.tilePos;
        candidates = searchAt(queryPos);
      }
    }
    if (candidates.length === 0) return null;

    const orderMap = new Map<NodeId, number>();
    let orderIdx = 0;
    const collectOrder = (id: NodeId) => {
      const n = doc.nodes[id];
      if (!n) return;
      if (n.type === 'group') {
        for (const cid of n.childIds) collectOrder(cid);
      } else {
        orderMap.set(id, orderIdx++);
      }
    };
    for (const id of doc.rootIds) collectOrder(id);

    candidates.sort(
      (a, b) => (orderMap.get(b.nodeId) ?? 0) - (orderMap.get(a.nodeId) ?? 0),
    );

    for (const item of candidates) {
      const node = doc.nodes[item.nodeId];
      if (!node || !node.visible) continue;
      const inv = invertMatrix(item.instanceMatrix);
      if (!inv) continue;
      const localQuery = applyMatrixToPoint(inv, queryPos);
      const geo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight, doc.symbolDefs);
      const allSp = flattenEvaluatedSubPaths(geo);
      const strokeHalf = node.style.strokeEnabled
        ? (geo.overrideStrokeWidth ?? node.style.strokeWidth) * 0.5
        : 0;
      const effTol = toleranceWorld + strokeHalf;
      const effTolSq = effTol * effTol;

      for (const sp of allSp) {
        const segCount = getSegmentCount(sp.anchors.length, sp.closed);
        for (let s = 0; s < segCount; s++) {
          const [p0, p1, p2, p3] = getSegmentControlPoints(sp.anchors, s, sp.closed);
          const res = nearestPointOnCubic(p0, p1, p2, p3, localQuery, 16);
          if (res.distSq <= effTolSq) {
            return node.id;
          }
        }
        if (sp.closed && ((node.style.fillEnabled && !geo.strokeOnly) || (geo.layers && geo.layers.length > 0))) {
          if (pointInsideAnchorsApprox(localQuery, sp.anchors)) {
            return node.id;
          }
        }
      }
    }

    return null;
  }

  public hitTestSegment(
    doc: DocumentState,
    node: PathNode,
    worldPos: Vec2,
    toleranceWorld: number,
  ): PathSegmentHit | null {
    const worldMat = getNodeWorldMatrix(node, doc.nodes);
    const inv = invertMatrix(worldMat);
    if (!inv) return null;
    const localQuery = applyMatrixToPoint(inv, worldPos);
    const subPaths = [
      { closed: node.closed, anchors: node.anchors },
      ...(node.subPaths ?? []),
    ];

    let best: PathSegmentHit | null = null;
    for (let spIdx = 0; spIdx < subPaths.length; spIdx++) {
      const sp = subPaths[spIdx];
      const segCount = getSegmentCount(sp.anchors.length, sp.closed);
      for (let s = 0; s < segCount; s++) {
        const [p0, p1, p2, p3] = getSegmentControlPoints(sp.anchors, s, sp.closed);
        const res = nearestPointOnCubic(p0, p1, p2, p3, localQuery, 20);
        const worldPt = applyMatrixToPoint(worldMat, res.point);
        const dist = vecDist(worldPos, worldPt);
        if (dist <= toleranceWorld && (!best || dist < best.dist)) {
          best = {
            nodeId: node.id,
            subPathIndex: spIdx,
            segmentIndex: s,
            t: res.t,
            worldPoint: worldPt,
            localPoint: res.point,
            dist,
          };
        }
      }
    }
    return best;
  }

  public hitTestAnchorOrHandle(
    doc: DocumentState,
    selectedIds: NodeId[],
    worldPos: Vec2,
    radiusWorld: number,
  ): AnchorHit | null {
    for (const nodeId of selectedIds) {
      const node = doc.nodes[nodeId];
      if (!node || node.type !== 'path') continue;
      const worldMat = getNodeWorldMatrix(node, doc.nodes);
      const subPaths = [
        { closed: node.closed, anchors: node.anchors },
        ...(node.subPaths ?? []),
      ];

      // Priority 1: Direct click right on an anchor always beats overlapping short handles
      for (let spIdx = 0; spIdx < subPaths.length; spIdx++) {
        const sp = subPaths[spIdx];
        for (let aIdx = 0; aIdx < sp.anchors.length; aIdx++) {
          const a = sp.anchors[aIdx];
          const pWorld = applyMatrixToPoint(worldMat, a.pos);
          if (vecDist(worldPos, pWorld) <= radiusWorld * 0.55) {
            return {
              nodeId,
              subPathIndex: spIdx,
              anchorIndex: aIdx,
              anchorId: a.id,
              part: 'anchor',
              worldPoint: pWorld,
            };
          }
        }
      }

      // Priority 2: handles, Priority 3: broader anchor hit radius
      for (let spIdx = 0; spIdx < subPaths.length; spIdx++) {
        const sp = subPaths[spIdx];
        for (let aIdx = 0; aIdx < sp.anchors.length; aIdx++) {
          const a = sp.anchors[aIdx];
          if (Math.hypot(a.handleIn.x, a.handleIn.y) > 0.5) {
            const hInWorld = applyMatrixToPoint(worldMat, vecAdd(a.pos, a.handleIn));
            if (vecDist(worldPos, hInWorld) <= radiusWorld) {
              return {
                nodeId,
                subPathIndex: spIdx,
                anchorIndex: aIdx,
                anchorId: a.id,
                part: 'handleIn',
                worldPoint: hInWorld,
              };
            }
          }
          if (Math.hypot(a.handleOut.x, a.handleOut.y) > 0.5) {
            const hOutWorld = applyMatrixToPoint(worldMat, vecAdd(a.pos, a.handleOut));
            if (vecDist(worldPos, hOutWorld) <= radiusWorld) {
              return {
                nodeId,
                subPathIndex: spIdx,
                anchorIndex: aIdx,
                anchorId: a.id,
                part: 'handleOut',
                worldPoint: hOutWorld,
              };
            }
          }
        }
      }

      for (let spIdx = 0; spIdx < subPaths.length; spIdx++) {
        const sp = subPaths[spIdx];
        for (let aIdx = 0; aIdx < sp.anchors.length; aIdx++) {
          const a = sp.anchors[aIdx];
          const pWorld = applyMatrixToPoint(worldMat, a.pos);
          if (vecDist(worldPos, pWorld) <= radiusWorld) {
            return {
              nodeId,
              subPathIndex: spIdx,
              anchorIndex: aIdx,
              anchorId: a.id,
              part: 'anchor',
              worldPoint: pWorld,
            };
          }
        }
      }
    }
    return null;
  }

  public findSnapTargets(
    worldPos: Vec2,
    doc: DocumentState,
    snapConfig: SnapConfig,
    thresholdWorld: number,
    excludeNodeIds: Set<NodeId> = new Set(),
  ): SnapResult {
    if (!snapConfig.enabled) {
      return { snappedPos: { ...worldPos }, guides: [] };
    }

    const xTargets: Array<{ value: number; kind: SnapGuide['kind'] }> = [];
    const yTargets: Array<{ value: number; kind: SnapGuide['kind'] }> = [];

    if (snapConfig.snapToAxes) {
      xTargets.push({ value: doc.tileWidth * 0.5, kind: 'axis' });
      yTargets.push({ value: doc.tileHeight * 0.5, kind: 'axis' });
    }

    if (snapConfig.snapToTileBounds) {
      xTargets.push({ value: 0, kind: 'tile' }, { value: doc.tileWidth, kind: 'tile' });
      yTargets.push({ value: 0, kind: 'tile' }, { value: doc.tileHeight, kind: 'tile' });
    }

    if (snapConfig.snapToAnchors) {
      for (const node of Object.values(doc.nodes)) {
        if (!node.visible || node.type !== 'path' || excludeNodeIds.has(node.id)) continue;
        const m = getNodeWorldMatrix(node, doc.nodes);
        for (const a of node.anchors) {
          const wp = applyMatrixToPoint(m, a.pos);
          xTargets.push({ value: wp.x, kind: 'anchor' });
          yTargets.push({ value: wp.y, kind: 'anchor' });
        }
      }
    }

    if (snapConfig.snapToGrid && snapConfig.gridSize > 1) {
      const g = snapConfig.gridSize;
      xTargets.push({ value: Math.round(worldPos.x / g) * g, kind: 'grid' });
      yTargets.push({ value: Math.round(worldPos.y / g) * g, kind: 'grid' });
    }

    let bestX = worldPos.x;
    let bestDx = thresholdWorld;
    let guideX: SnapGuide | null = null;
    for (const t of xTargets) {
      const dx = Math.abs(worldPos.x - t.value);
      if (dx <= bestDx) {
        bestDx = dx;
        bestX = t.value;
        guideX = { axis: 'x', value: t.value, kind: t.kind };
      }
    }

    let bestY = worldPos.y;
    let bestDy = thresholdWorld;
    let guideY: SnapGuide | null = null;
    for (const t of yTargets) {
      const dy = Math.abs(worldPos.y - t.value);
      if (dy <= bestDy) {
        bestDy = dy;
        bestY = t.value;
        guideY = { axis: 'y', value: t.value, kind: t.kind };
      }
    }

    const guides: SnapGuide[] = [];
    if (guideX) guides.push(guideX);
    if (guideY) guides.push(guideY);

    return {
      snappedPos: { x: bestX, y: bestY },
      guides,
    };
  }
}

function pointInsideAnchorsApprox(pt: Vec2, anchors: BezierAnchor[]): boolean {
  if (anchors.length < 3) return false;
  let inside = false;
  for (let i = 0, j = anchors.length - 1; i < anchors.length; j = i++) {
    const xi = anchors[i].pos.x;
    const yi = anchors[i].pos.y;
    const xj = anchors[j].pos.x;
    const yj = anchors[j].pos.y;
    const hit =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function getBBoxForNodes(
  doc: DocumentState,
  nodeIds: NodeId[],
): BBox {
  let out = emptyBBox();
  const visit = (id: NodeId) => {
    const node = doc.nodes[id];
    if (!node) return;
    if (node.type === 'group') {
      for (const cid of node.childIds) visit(cid);
      return;
    }
    const geo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight, doc.symbolDefs);
    const allSp = flattenEvaluatedSubPaths(geo);
    const worldMat =
      node.type === 'procedural-stamp'
        ? ([1, 0, 0, 1, 0, 0] as Mat2D)
        : getNodeWorldMatrix(node, doc.nodes);
    const localBox = computeSubPathsLocalBBox(allSp, 0);
    const worldBox = transformBBox(localBox, worldMat);
    if (bboxesIntersect(worldBox, worldBox)) {
      out = expandBBoxPoint(out, { x: worldBox.minX, y: worldBox.minY });
      out = expandBBoxPoint(out, { x: worldBox.maxX, y: worldBox.maxY });
    }
  };
  for (const id of nodeIds) {
    visit(id);
  }
  return out;
}
