import {
  EndType,
  inflatePathsD,
  JoinType,
  simplifyPathsD,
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
import { applyMatrixToPoint, getNodeWorldMatrix } from './transform';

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
