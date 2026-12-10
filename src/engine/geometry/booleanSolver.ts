import {
  differenceD,
  FillRule,
  intersectD,
  rectClipD,
  unionD,
  xorD,
  type PathD,
  type PathsD,
  type RectD,
} from 'clipper2-ts';
import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type BooleanOp,
  type PathNode,
  type SceneNode,
  type Vec2,
} from '../document/schema';
import { flattenSubPathToPolyline, type SubPathData } from './bezierMath';
import { evaluateNodeGeometry } from './procedural';
import { applyMatrixToPoint, getNodeWorldMatrix, type BBox } from './transform';

export interface IBooleanSolver {
  booleanOp(subject: PathsD, clip: PathsD, op: BooleanOp): PathsD;
  unionAll(paths: PathsD): PathsD;
  clipToRect(paths: PathsD, rect: BBox): PathsD;
}

const CLIPPER_PRECISION = 3;

export class Clipper2BooleanSolver implements IBooleanSolver {
  public unionAll(paths: PathsD): PathsD {
    if (paths.length === 0) return [];
    let acc: PathsD = [];
    for (const p of paths) {
      acc = unionD(acc, [p], FillRule.EvenOdd, CLIPPER_PRECISION);
    }
    return acc;
  }

  public booleanOp(subject: PathsD, clip: PathsD, op: BooleanOp): PathsD {
    if (op === 'add') {
      if (subject.length === 0) return this.unionAll(clip);
      if (clip.length === 0) return this.unionAll(subject);
      return unionD(subject, this.unionAll(clip), FillRule.EvenOdd, CLIPPER_PRECISION);
    }
    if (op === 'subtract') {
      if (subject.length === 0) return [];
      if (clip.length === 0) return subject;
      return differenceD(subject, this.unionAll(clip), FillRule.EvenOdd, CLIPPER_PRECISION);
    }
    if (op === 'intersect') {
      if (subject.length === 0 || clip.length === 0) return [];
      return intersectD(subject, this.unionAll(clip), FillRule.EvenOdd, CLIPPER_PRECISION);
    }
    // 'exclude' -> XOR
    if (subject.length === 0) return this.unionAll(clip);
    if (clip.length === 0) return this.unionAll(subject);
    return xorD(subject, this.unionAll(clip), FillRule.EvenOdd, CLIPPER_PRECISION);
  }

  public clipToRect(paths: PathsD, rect: BBox): PathsD {
    if (paths.length === 0) return [];
    const r: RectD = {
      left: rect.minX,
      top: rect.minY,
      right: rect.maxX,
      bottom: rect.maxY,
    };
    return rectClipD(r, paths, CLIPPER_PRECISION);
  }
}

export const defaultBooleanSolver: IBooleanSolver = new Clipper2BooleanSolver();

export function subPathsToClipperPaths(
  subPaths: SubPathData[],
  worldMatrix?: readonly [number, number, number, number, number, number],
  tolerance = 0.4,
): PathsD {
  const result: PathsD = [];
  for (const sp of subPaths) {
    if (sp.anchors.length < 2) continue;
    const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, tolerance);
    if (pts.length < 3) continue;
    const mapped: PathD = worldMatrix
      ? pts.map((p) => applyMatrixToPoint(worldMatrix, p))
      : pts.map((p) => ({ x: p.x, y: p.y }));
    result.push(mapped);
  }
  return result;
}

export function polylineToCubicSubPath(pts: Vec2[], closed = true): SubPathData {
  const anchors: BezierAnchor[] = pts.map((p) => ({
    id: createNodeId('anc'),
    pos: { x: p.x, y: p.y },
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner',
  }));
  return { closed, anchors };
}

export function clipperPathsToSubPaths(paths: PathsD): SubPathData[] {
  return paths
    .filter((p) => p.length >= 3)
    .map((p) => polylineToCubicSubPath(p, true));
}

/**
 * Evaluates and bakes an ordered list of SceneNodes (bottom-to-top) using their
 * `booleanOp` into a single compound `PathNode` via Clipper2.
 */
export function flattenBooleanNodes(
  nodes: SceneNode[],
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
  solver: IBooleanSolver = defaultBooleanSolver,
): PathNode | null {
  if (nodes.length === 0) return null;

  let accum: PathsD = [];
  let firstStyle = nodes[0].style;

  for (const node of nodes) {
    if (!node.visible || node.type === 'group') continue;
    const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight);
    const worldMat =
      node.type === 'procedural-stamp'
        ? undefined
        : getNodeWorldMatrix(node, allNodes);

    if (geo.layers && geo.layers.length > 0) {
      let layerAccum: PathsD = [];
      for (const subLayer of geo.layers) {
        if (!subLayer.fillEnabled || subLayer.subPaths.length === 0) continue;
        const closedSp = subLayer.subPaths.filter((sp) => sp.closed);
        if (closedSp.length === 0) continue;
        const lp = subPathsToClipperPaths(closedSp, worldMat, 0.35);
        if (lp.length === 0) continue;
        if (layerAccum.length === 0) {
          if (subLayer.booleanOp === 'add' || subLayer.booleanOp === 'exclude') {
            layerAccum = solver.unionAll(lp);
          }
        } else {
          layerAccum = solver.booleanOp(layerAccum, lp, subLayer.booleanOp);
        }
      }
      if (layerAccum.length > 0) {
        if (accum.length === 0) {
          if (node.booleanOp === 'add' || node.booleanOp === 'exclude') {
            accum = solver.unionAll(layerAccum);
            firstStyle = node.style;
          }
        } else {
          accum = solver.booleanOp(accum, layerAccum, node.booleanOp);
        }
      }
      continue;
    }

    const subPaths = [
      ...(geo.fillSubPaths ?? []),
      ...(geo.variableWidthSubPaths ?? []),
      ...geo.subPaths,
    ];
    const paths = subPathsToClipperPaths(subPaths, worldMat, 0.35);
    if (paths.length === 0) continue;

    if (accum.length === 0) {
      if (node.booleanOp === 'add' || node.booleanOp === 'exclude') {
        accum = solver.unionAll(paths);
        firstStyle = node.style;
      }
    } else {
      accum = solver.booleanOp(accum, paths, node.booleanOp);
    }
  }

  const bakedSubPaths = clipperPathsToSubPaths(accum);
  if (bakedSubPaths.length === 0) {
    return {
      id: createNodeId('path'),
      type: 'path',
      name: 'Baked Boolean',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(),
      style: createDefaultStyle({ ...firstStyle }),
      closed: true,
      anchors: [],
    };
  }

  const [primary, ...rest] = bakedSubPaths;
  return {
    id: createNodeId('path'),
    type: 'path',
    name: 'Baked Boolean',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    transform: createIdentityTransform(),
    style: createDefaultStyle({ ...firstStyle }),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
}
