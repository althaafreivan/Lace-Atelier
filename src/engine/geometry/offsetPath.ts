import {
  differenceD,
  EndType,
  FillRule,
  inflatePathsD,
  JoinType,
  simplifyPathsD,
  unionD,
  type PathD,
  type PathsD,
} from 'clipper2-ts';
import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type PathNode,
  type ScallopNode,
  type SceneNode,
} from '../document/schema';
import { flattenSubPathToPolyline } from './bezierMath';
import { clipperPathsToSubPaths } from './booleanSolver';
import { evaluateNodeGeometry } from './procedural';
import { applyMatrixToPoint, getNodeWorldMatrix, identityMatrix } from './transform';

/**
 * Offsets (inflates or deflates) a PathNode or ScallopNode outward (+delta) or
 * inward (-delta) via Clipper2 `inflatePathsD`, returning a new editable closed PathNode.
 */
export function createOffsetPathNode(
  node: PathNode | ScallopNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
  delta: number,
  joinStyle: 'round' | 'miter' = 'round',
): PathNode | null {
  if (Math.abs(delta) < 0.1) return null;

  const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight);
  const worldMat = getNodeWorldMatrix(node, allNodes);
  const allSp = [...(geo.fillSubPaths ?? []), ...geo.subPaths];
  if (allSp.length === 0) return null;

  const joinType = joinStyle === 'miter' ? JoinType.Miter : JoinType.Round;
  const closedPaths: PathsD = [];
  const openPaths: PathsD = [];

  for (const sp of allSp) {
    if (sp.anchors.length < 2) continue;
    const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.35);
    if (pts.length < 2) continue;
    const mapped: PathD = pts.map((p) => applyMatrixToPoint(worldMat, p));
    if (sp.closed && mapped.length >= 3) {
      closedPaths.push(mapped);
    } else {
      openPaths.push(mapped);
    }
  }

  const outPaths: PathsD = [];
  if (closedPaths.length > 0) {
    const res = inflatePathsD(closedPaths, delta, joinType, EndType.Polygon, 2.5, 3, 0.35);
    outPaths.push(...res);
  }
  if (openPaths.length > 0) {
    const effDelta = delta > 0 ? delta : Math.abs(delta) + (node.style.strokeWidth || 4) * 0.5;
    const res = inflatePathsD(openPaths, effDelta, joinType, EndType.Round, 2.5, 3, 0.35);
    outPaths.push(...res);
  }

  if (outPaths.length === 0) return null;
  const simplified = simplifyPathsD(outPaths, 0.3, true);
  const bakedSubPaths = clipperPathsToSubPaths(simplified);
  if (bakedSubPaths.length === 0) return null;

  const [primary, ...rest] = bakedSubPaths;
  return {
    id: createNodeId('path'),
    type: 'path',
    name: `${node.name} (Offset ${delta > 0 ? '+' : ''}${Math.round(delta)})`,
    parentId: node.parentId,
    visible: true,
    locked: false,
    booleanOp: node.booleanOp,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      ...node.style,
      fillEnabled: delta < 0 ? node.style.fillEnabled : false,
      strokeEnabled: true,
      strokeWidth: Math.max(2, node.style.strokeWidth || 4),
    }),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
}

/**
 * Expands the node's stroke outline (respecting `strokeAlign` and `doubleOutline`)
 * into a closed, editable `PathNode` via Clipper2 geometry operations.
 */
export function expandOutlineToPath(
  node: SceneNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
): PathNode | null {
  if (node.type === 'group') return null;
  if (!node.style.strokeEnabled || node.style.strokeWidth <= 0) return null;

  const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight);
  const sw = geo.overrideStrokeWidth ?? node.style.strokeWidth;
  if (sw <= 0) return null;

  const worldMat =
    node.type === 'procedural-stamp'
      ? identityMatrix()
      : getNodeWorldMatrix(node, allNodes);
  const allSp = [...geo.subPaths, ...(geo.fillSubPaths ?? [])];
  if (allSp.length === 0) return null;

  const closedPaths: PathsD = [];
  const openPaths: PathsD = [];
  for (const sp of allSp) {
    if (sp.anchors.length < 2) continue;
    const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.35);
    const mapped: PathD = pts.map((p) => applyMatrixToPoint(worldMat, p));
    if (sp.closed && mapped.length >= 3) {
      closedPaths.push(mapped);
    } else if (mapped.length >= 2) {
      openPaths.push(mapped);
    }
  }
  if (closedPaths.length === 0 && openPaths.length === 0) return null;

  const joinType = node.style.strokeJoin === 'miter' ? JoinType.Miter : JoinType.Round;
  const align = node.style.strokeAlign ?? 'center';
  const rings: PathsD = [];

  if (closedPaths.length > 0) {
    const outerOffset = align === 'outside' ? sw : align === 'center' ? sw * 0.5 : 0;
    const innerOffset = align === 'inside' ? -sw : align === 'center' ? -sw * 0.5 : 0;

    const outerPoly =
      outerOffset > 0.05
        ? inflatePathsD(closedPaths, outerOffset, joinType, EndType.Polygon, 2.5, 3, 0.35)
        : closedPaths;
    const innerPoly =
      innerOffset < -0.05
        ? inflatePathsD(closedPaths, innerOffset, joinType, EndType.Polygon, 2.5, 3, 0.35)
        : align === 'outside'
          ? closedPaths
          : [];

    const ring =
      innerPoly.length > 0
        ? differenceD(outerPoly, innerPoly, FillRule.EvenOdd, 3)
        : outerPoly;
    rings.push(...ring);
  }

  if (openPaths.length > 0) {
    const endType = node.style.strokeCap === 'square' ? EndType.Square : EndType.Round;
    const openRing = inflatePathsD(openPaths, sw * 0.5, joinType, endType, 2.5, 3, 0.35);
    rings.push(...openRing);
  }

  if (node.style.doubleOutline && (node.style.doubleOutlineWidth ?? 2.5) > 0) {
    const gap = Math.max(0.5, node.style.doubleOutlineGap ?? 6);
    const w2 = Math.max(0.5, node.style.doubleOutlineWidth ?? 2.5);
    const primaryOuterExtent =
      align === 'outside' ? sw : align === 'inside' ? 0 : sw * 0.5;
    const innerR = primaryOuterExtent + gap;
    const outerR = innerR + w2;

    if (closedPaths.length > 0) {
      const dOuter = inflatePathsD(closedPaths, outerR, joinType, EndType.Polygon, 2.5, 3, 0.35);
      const dInner = inflatePathsD(closedPaths, innerR, joinType, EndType.Polygon, 2.5, 3, 0.35);
      rings.push(...differenceD(dOuter, dInner, FillRule.EvenOdd, 3));
    }
    if (openPaths.length > 0) {
      const endType = node.style.strokeCap === 'square' ? EndType.Square : EndType.Round;
      const dOuter = inflatePathsD(openPaths, outerR, joinType, endType, 2.5, 3, 0.35);
      const dInner = inflatePathsD(openPaths, innerR, joinType, endType, 2.5, 3, 0.35);
      rings.push(...differenceD(dOuter, dInner, FillRule.EvenOdd, 3));
    }
  }

  if (rings.length === 0) return null;
  const merged = simplifyPathsD(unionD(rings, FillRule.EvenOdd, 3), 0.3, true);
  const subPaths = clipperPathsToSubPaths(merged);
  if (subPaths.length === 0) return null;

  const [primary, ...rest] = subPaths;
  return {
    id: createNodeId('path'),
    type: 'path',
    name: `${node.name} (Outline)`,
    parentId: node.parentId,
    visible: true,
    locked: false,
    booleanOp: node.booleanOp,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      fillColor: node.style.strokeColor,
      fillPattern: 'solid',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeAlign: 'center',
      doubleOutline: false,
      opacity: node.style.opacity,
      elevation: node.style.elevation,
      threadRoundness: node.style.threadRoundness,
    }),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
}
