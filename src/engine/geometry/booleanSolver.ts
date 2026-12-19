import {
  differenceD,
  EndType,
  FillRule,
  inflatePathsD,
  intersectD,
  JoinType,
  rectClipD,
  simplifyPathsD,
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
  resolveNodeSemantics,
  type BezierAnchor,
  type BooleanOp,
  type DocumentState,
  type FillPattern,
  type LayerRole,
  type PathNode,
  type SceneNode,
  type StrokeAlign,
  type SymbolDef,
  type Vec2,
} from '../document/schema';
import { flattenSubPathToPolyline, type SubPathData } from './bezierMath';
import { evaluateNodeGeometry, flattenEvaluatedSubPaths } from './procedural';
import { getSymmetryMatrices, getWrapOffsets } from './symmetry';
import {
  applyMatrixToPoint,
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  identityMatrix,
  multiplyMatrix,
  padBBox,
  rotateMatrix,
  scaleMatrix,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from './transform';

export interface IBooleanSolver {
  booleanOp(subject: PathsD, clip: PathsD, op: BooleanOp): PathsD;
  unionAll(paths: PathsD): PathsD;
  clipToRect(paths: PathsD, rect: BBox): PathsD;
}

const CLIPPER_PRECISION = 3;

export class Clipper2BooleanSolver implements IBooleanSolver {
  public unionAll(paths: PathsD): PathsD {
    if (paths.length === 0) return [];
    return unionD(paths, FillRule.EvenOdd, CLIPPER_PRECISION);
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

function unionPerInstanceBatches(batches: PathsD[], precision = CLIPPER_PRECISION): PathsD {
  const nonEmpty = batches.filter((b) => b.length > 0);
  if (nonEmpty.length === 0) return [];
  let acc = unionD(nonEmpty[0], FillRule.EvenOdd, precision);
  for (let i = 1; i < nonEmpty.length; i++) {
    acc = unionD(acc, unionD(nonEmpty[i], FillRule.EvenOdd, precision), FillRule.EvenOdd, precision);
  }
  return acc;
}

function subPathsToOpenClipperLines(
  subPaths: SubPathData[],
  worldMatrix: Mat2D,
  tolerance = 0.45,
): PathsD {
  const result: PathsD = [];
  for (const sp of subPaths) {
    if (sp.anchors.length < 2 || sp.closed) continue;
    const pts = flattenSubPathToPolyline(sp.anchors, false, tolerance);
    if (pts.length < 2) continue;
    result.push(pts.map((p) => applyMatrixToPoint(worldMatrix, p)));
  }
  return result;
}

function strokeSubPathsToPolys(
  subPaths: SubPathData[],
  worldMatrix: Mat2D,
  strokeWidth: number,
  strokeAlign: StrokeAlign,
  strokeCap: 'round' | 'butt' | 'square',
  strokeJoin: 'round' | 'miter' | 'bevel',
  doubleOutline: boolean,
  doubleOutlineGap: number,
  doubleOutlineWidth: number,
): PathsD {
  if (strokeWidth <= 0) return [];
  const closed = subPathsToClipperPaths(
    subPaths.filter((s) => s.closed),
    worldMatrix,
    0.45,
  );
  const open = subPathsToOpenClipperLines(subPaths, worldMatrix, 0.45);
  const joinType = strokeJoin === 'miter' ? JoinType.Miter : JoinType.Round;
  const endType = strokeCap === 'square' ? EndType.Square : EndType.Round;
  const out: PathsD = [];

  if (closed.length > 0) {
    const outerOff = strokeAlign === 'outside' ? strokeWidth : strokeAlign === 'center' ? strokeWidth * 0.5 : 0;
    const innerOff = strokeAlign === 'inside' ? -strokeWidth : strokeAlign === 'center' ? -strokeWidth * 0.5 : 0;
    const outerP =
      outerOff > 0.05
        ? inflatePathsD(closed, outerOff, joinType, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.4)
        : closed;
    const innerP =
      innerOff < -0.05
        ? inflatePathsD(closed, innerOff, joinType, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.4)
        : strokeAlign === 'outside'
          ? closed
          : [];
    out.push(
      ...(innerP.length > 0
        ? differenceD(outerP, innerP, FillRule.EvenOdd, CLIPPER_PRECISION)
        : outerP),
    );
  }
  if (open.length > 0) {
    out.push(...inflatePathsD(open, strokeWidth * 0.5, joinType, endType, 2.5, CLIPPER_PRECISION, 0.4));
  }
  if (doubleOutline && doubleOutlineWidth > 0) {
    const primaryOuter = strokeAlign === 'outside' ? strokeWidth : strokeAlign === 'inside' ? 0 : strokeWidth * 0.5;
    const innerR = primaryOuter + Math.max(0.5, doubleOutlineGap);
    const outerR = innerR + Math.max(0.5, doubleOutlineWidth);
    if (closed.length > 0) {
      const dOuter = inflatePathsD(closed, outerR, joinType, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.4);
      const dInner = inflatePathsD(closed, innerR, joinType, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.4);
      out.push(...differenceD(dOuter, dInner, FillRule.EvenOdd, CLIPPER_PRECISION));
    }
    if (open.length > 0) {
      const dOuter = inflatePathsD(open, outerR, joinType, endType, 2.5, CLIPPER_PRECISION, 0.4);
      const dInner = inflatePathsD(open, innerR, joinType, endType, 2.5, CLIPPER_PRECISION, 0.4);
      out.push(...differenceD(dOuter, dInner, FillRule.EvenOdd, CLIPPER_PRECISION));
    }
  }
  return out;
}

function buildHatchPatternPolys(
  closedPolys: PathsD,
  pattern: FillPattern,
  spacing: number,
  angleDeg: number,
): PathsD {
  if (closedPolys.length === 0 || pattern === 'solid') return closedPolys;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of closedPolys) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return [];
  const step = Math.max(2.5, spacing || 5);
  const halfThread = Math.max(0.58, Math.min(1.3, step * 0.17));
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const halfDiag = Math.hypot(maxX - minX, maxY - minY) * 0.5 + step * 2;
  const buildStrips = (deg: number): PathsD => {
    const rad = (deg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const strips: PathsD = [];
    for (let y = -halfDiag; y <= halfDiag; y += step) {
      const corners: PathD = [
        { x: -halfDiag, y: y - halfThread },
        { x: halfDiag, y: y - halfThread },
        { x: halfDiag, y: y + halfThread },
        { x: -halfDiag, y: y + halfThread },
      ].map((p) => ({
        x: cx + p.x * cosA - p.y * sinA,
        y: cy + p.x * sinA + p.y * cosA,
      }));
      strips.push(corners);
    }
    return strips;
  };

  const strips = buildStrips(angleDeg);
  if (pattern === 'fine-mesh') {
    strips.push(...buildStrips(angleDeg + 60));
  }
  if (strips.length === 0) return [];
  return intersectD(closedPolys, strips, FillRule.EvenOdd, CLIPPER_PRECISION);
}

export interface BakedVectorLayer {
  role: 'fond' | 'motif';
  color: string;
  opacity: number;
  elevation: number;
  paths: PathsD;
}

export interface TopDownKnockoutResult {
  layers: BakedVectorLayer[];
  combinedPaths: PathsD;
}

interface KnockoutWorkItem {
  role: LayerRole;
  knockoutBelow: boolean;
  punchThroughFond: boolean;
  color: string;
  opacity: number;
  elevation: number;
  visualPolys: PathsD;
  silhouettePolys: PathsD;
}

/**
 * Top-Down Cumulative Knockout using Clipper2 (`SPEC_V5.md` Section 1.3):
 * 1. Collect all `hole` interior polygons into `holeMotifUnion` and `holeFondUnion` (+ eyelet rings).
 * 2. Iterate `motif` items from top to bottom, cutting each by `motifOccluder`, then inflating &
 *    accumulating its outer knockout silhouette into `motifOccluder` and `fondOccluder`.
 * 3. Cut `fond` items by `fondOccluder`.
 * 4. Clip final vector layers to `[0, 0, tileWidth, tileHeight]` (when `clipToTile === true`).
 */
export function bakeTopDownKnockout(params: {
  nodes: SceneNode[];
  allNodes: Record<string, SceneNode>;
  symbolDefs?: Record<string, SymbolDef>;
  tileWidth: number;
  tileHeight: number;
  symmetryMode?: DocumentState['symmetry']['mode'];
  applySymmetryWrap?: boolean;
  clipToTile?: boolean;
  includeStrokes?: boolean;
  computeCombined?: boolean;
  solver?: IBooleanSolver;
}): TopDownKnockoutResult {
  const {
    nodes,
    allNodes,
    symbolDefs,
    tileWidth,
    tileHeight,
    symmetryMode = 'none',
    applySymmetryWrap = false,
    clipToTile = true,
    includeStrokes = true,
    computeCombined = true,
    solver = defaultBooleanSolver,
  } = params;
  const symMatrices = applySymmetryWrap
    ? getSymmetryMatrices(symmetryMode, tileWidth, tileHeight)
    : [identityMatrix()];
  const items: KnockoutWorkItem[] = [];
  const topEyeletRings: KnockoutWorkItem[] = [];

  const collect = (node: SceneNode, inheritedHole = false) => {
    if (!node.visible) return;
    const sem = resolveNodeSemantics(node);
    const nodeIsHole = inheritedHole || sem.layerRole === 'hole' || node.booleanOp === 'subtract';
    if (node.type === 'group') {
      for (const cid of node.childIds) {
        const child = allNodes[cid];
        if (child) collect(child, nodeIsHole);
      }
      return;
    }

    const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight, symbolDefs);
    const nodeWorld =
      node.type === 'procedural-stamp'
        ? identityMatrix()
        : getNodeWorldMatrix(node, allNodes);
    const allSp = flattenEvaluatedSubPaths(geo);
    if (allSp.length === 0) return;

    let localBox = emptyBBox();
    for (const sp of allSp) {
      for (const a of sp.anchors) {
        localBox = expandBBoxPoint(localBox, a.pos);
      }
    }
    const baseStrokeW = geo.overrideStrokeWidth ?? node.style.strokeWidth;
    localBox = padBBox(localBox, baseStrokeW + sem.knockoutGapPx + 12);

    const buildMatrices = (): Mat2D[] => {
      if (!applySymmetryWrap) return [nodeWorld];
      const mats: Mat2D[] = [];
      for (const symM of symMatrices) {
        const combined = multiplyMatrix(symM, nodeWorld);
        const symBox = transformBBox(localBox, combined);
        const wraps = getWrapOffsets(symBox, symmetryMode, tileWidth, tileHeight);
        for (const wOff of wraps) {
          mats.push(multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined));
        }
      }
      return mats;
    };

    const mats = buildMatrices();
    if (mats.length === 0) return;

    if (geo.layers && geo.layers.length > 0) {
      for (const subLayer of geo.layers) {
        const symDef =
          subLayer.sourceSymbolId && geo.symbolDefs
            ? geo.symbolDefs[subLayer.sourceSymbolId]
            : undefined;
        const isInstanced = Boolean(
          symDef && subLayer.symbolInstances && subLayer.symbolInstances.length > 0,
        );
        const effectiveSubPaths = isInstanced ? symDef!.subPaths : subLayer.subPaths;
        if (effectiveSubPaths.length === 0) continue;

        let layerMats: Mat2D[];
        if (isInstanced && subLayer.symbolInstances) {
          layerMats = [];
          for (const inst of subLayer.symbolInstances) {
            const instMat = multiplyMatrix(
              translateMatrix(inst.x, inst.y),
              multiplyMatrix(rotateMatrix(inst.rotation), scaleMatrix(inst.scaleX, inst.scaleY)),
            );
            for (const m of mats) {
              layerMats.push(multiplyMatrix(m, instMat));
            }
          }
        } else {
          layerMats = mats;
        }

        const role: LayerRole = nodeIsHole
          ? 'hole'
          : subLayer.semanticRole ??
            (subLayer.booleanOp === 'subtract'
              ? 'hole'
              : subLayer.role === 'mesh-picots' && subLayer.elevation < 0.35
                ? 'fond'
                : 'motif');
        const knockoutBelow = role === 'motif' ? subLayer.knockoutBelow === true : false;
        const gap =
          typeof subLayer.knockoutGapPx === 'number'
            ? subLayer.knockoutGapPx
            : sem.knockoutGapPx;
        const punchThroughFond =
          role === 'hole'
            ? (typeof subLayer.punchThroughFond === 'boolean'
                ? subLayer.punchThroughFond
                : sem.punchThroughFond)
            : false;

        const closedBatches: PathsD[] = [];
        const strokeBatches: PathsD[] = [];
        const eyeletRingBatches: PathsD[] = [];
        for (const m of layerMats) {
          if (subLayer.fillEnabled || role === 'hole') {
            closedBatches.push(
              subPathsToClipperPaths(
                effectiveSubPaths.filter((s) => s.closed),
                m,
                0.55,
              ),
            );
          }
          if (includeStrokes && subLayer.strokeEnabled && subLayer.strokeWidth > 0) {
            if (role === 'hole') {
              const closedHoleSp = effectiveSubPaths.filter((s) => s.closed);
              if (closedHoleSp.length > 0) {
                eyeletRingBatches.push(
                  strokeSubPathsToPolys(
                    closedHoleSp,
                    m,
                    subLayer.strokeWidth,
                    'outside',
                    'round',
                    'round',
                    false,
                    0,
                    0,
                  ),
                );
              }
            } else {
              strokeBatches.push(
                strokeSubPathsToPolys(
                  effectiveSubPaths,
                  m,
                  subLayer.strokeWidth,
                  subLayer.strokeAlign ?? 'center',
                  'round',
                  'round',
                  subLayer.doubleOutline ?? false,
                  subLayer.doubleOutlineGap ?? 6,
                  subLayer.doubleOutlineWidth ?? 2.5,
                ),
              );
            }
          }
        }
        const mergedClosed = unionPerInstanceBatches(closedBatches);
        const mergedStrokes = unionPerInstanceBatches(strokeBatches);
        const mergedEyeletRings = unionPerInstanceBatches(eyeletRingBatches);
        const fillPolys =
          subLayer.fillEnabled && role !== 'hole'
            ? buildHatchPatternPolys(
                mergedClosed,
                subLayer.fillPattern ?? 'solid',
                subLayer.fillHatchSpacing ?? 5,
                subLayer.fillHatchAngleDeg ?? 45,
              )
            : mergedClosed;
        const visualPolys = role === 'hole'
          ? mergedClosed
          : (fillPolys.length > 0 && mergedStrokes.length > 0
              ? unionD(fillPolys, mergedStrokes, FillRule.EvenOdd, CLIPPER_PRECISION)
              : fillPolys.length > 0 ? fillPolys : mergedStrokes);
        const rawSil = knockoutBelow
          ? (mergedClosed.length > 0 && mergedStrokes.length > 0
              ? unionD(mergedClosed, mergedStrokes, FillRule.EvenOdd, CLIPPER_PRECISION)
              : mergedClosed.length > 0 ? mergedClosed : mergedStrokes)
          : [];
        const silhouettePolys =
          knockoutBelow && rawSil.length > 0
            ? (gap > 0.05
                ? inflatePathsD(rawSil, gap, JoinType.Round, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.45)
                : rawSil)
            : [];

        items.push({
          role,
          knockoutBelow,
          punchThroughFond,
          color: subLayer.fillEnabled ? subLayer.fillColor : subLayer.strokeColor,
          opacity: node.style.opacity * subLayer.opacity,
          elevation: subLayer.elevation,
          visualPolys,
          silhouettePolys,
        });
        if (role === 'hole' && mergedEyeletRings.length > 0) {
          topEyeletRings.push({
            role: 'motif',
            knockoutBelow: false,
            punchThroughFond: false,
            color: subLayer.strokeColor,
            opacity: node.style.opacity * subLayer.opacity,
            elevation: subLayer.elevation,
            visualPolys: mergedEyeletRings,
            silhouettePolys: [],
          });
        }
      }
      return;
    }

    const role: LayerRole = nodeIsHole ? 'hole' : sem.layerRole;
    const gap = sem.knockoutGapPx;
    const closedBatches: PathsD[] = [];
    const fillBatches: PathsD[] = [];
    const strokeBatches: PathsD[] = [];

    for (const m of mats) {
      const mFill: PathsD = [];
      const mStroke: PathsD = [];
      const mClosed: PathsD = [];

      if (geo.fillSubPaths && geo.fillSubPaths.length > 0 && node.style.fillEnabled) {
        mFill.push(...subPathsToClipperPaths(geo.fillSubPaths, m, 0.4));
      }
      if (geo.variableWidthSubPaths && geo.variableWidthSubPaths.length > 0) {
        mStroke.push(...subPathsToClipperPaths(geo.variableWidthSubPaths, m, 0.4));
      }
      const closedSub = geo.subPaths.filter((s) => s.closed);
      if (closedSub.length > 0) {
        const cPolys = subPathsToClipperPaths(closedSub, m, 0.4);
        mClosed.push(...cPolys);
        if (role !== 'hole' && node.style.fillEnabled && !geo.strokeOnly) {
          mFill.push(
            ...buildHatchPatternPolys(
              cPolys,
              node.style.fillPattern ?? 'solid',
              node.style.fillHatchSpacing ?? 5,
              node.style.fillHatchAngleDeg ?? 45,
            ),
          );
        }
      }
      if (includeStrokes && node.style.strokeEnabled && baseStrokeW > 0) {
        if (role === 'hole') {
          const openSub = geo.subPaths.filter((s) => !s.closed);
          if (openSub.length > 0) {
            mClosed.push(
              ...strokeSubPathsToPolys(
                openSub,
                m,
                Math.max(1.5, baseStrokeW),
                'center',
                node.style.strokeCap,
                node.style.strokeJoin,
                false,
                0,
                0,
              ),
            );
          }
          if (closedSub.length > 0) {
            mStroke.push(
              ...strokeSubPathsToPolys(
                closedSub,
                m,
                baseStrokeW,
                'outside',
                node.style.strokeCap,
                node.style.strokeJoin,
                false,
                0,
                0,
              ),
            );
          }
        } else {
          mStroke.push(
            ...strokeSubPathsToPolys(
              geo.subPaths,
              m,
              baseStrokeW,
              node.style.strokeAlign ?? 'center',
              node.style.strokeCap,
              node.style.strokeJoin,
              node.style.doubleOutline ?? false,
              node.style.doubleOutlineGap ?? 6,
              node.style.doubleOutlineWidth ?? 2.5,
            ),
          );
        }
      }

      if (mClosed.length > 0) closedBatches.push(mClosed);
      if (mFill.length > 0) fillBatches.push(mFill);
      if (mStroke.length > 0) strokeBatches.push(mStroke);
    }

    const mergedFill = unionPerInstanceBatches(fillBatches);
    const mergedStroke = unionPerInstanceBatches(strokeBatches);
    const mergedClosed = unionPerInstanceBatches(closedBatches);

    const visualPolys =
      role === 'hole'
        ? mergedClosed
        : mergedFill.length > 0 && mergedStroke.length > 0
          ? unionD(mergedFill, mergedStroke, FillRule.EvenOdd, CLIPPER_PRECISION)
          : mergedFill.length > 0
            ? mergedFill
            : mergedStroke;
    let baseSil: PathsD;
    if (geo.knockoutSilhouettePolys && geo.knockoutSilhouettePolys.length > 0 && role === 'motif' && sem.knockoutBelow) {
      const silBatches: PathsD[] = mats.map((m) =>
        geo.knockoutSilhouettePolys!.map((poly) => poly.map((p) => applyMatrixToPoint(m, p))),
      );
      baseSil = unionPerInstanceBatches(silBatches);
    } else {
      baseSil =
        node.style.fillEnabled || mergedClosed.length === 0
          ? (mergedClosed.length > 0 && mergedStroke.length > 0
              ? unionD(mergedClosed, mergedStroke, FillRule.EvenOdd, CLIPPER_PRECISION)
              : mergedClosed.length > 0
                ? mergedClosed
                : mergedStroke)
          : mergedStroke;
    }
    const silhouettePolys =
      role === 'motif' && sem.knockoutBelow && baseSil.length > 0
        ? (gap > 0.05
            ? inflatePathsD(baseSil, gap, JoinType.Round, EndType.Polygon, 2.5, CLIPPER_PRECISION, 0.4)
            : baseSil)
        : [];

    if (role === 'hole' && mergedClosed.length > 0 && mergedStroke.length > 0) {
      // Push Hole punch item; collect its outside Eyelet Ring Border for Pass C (topmost Z-order parity with SemanticCompositor)
      items.push({
        role: 'hole',
        knockoutBelow: false,
        punchThroughFond: sem.punchThroughFond,
        color: node.style.strokeColor,
        opacity: node.style.opacity,
        elevation: node.style.elevation,
        visualPolys: mergedClosed,
        silhouettePolys: [],
      });
      topEyeletRings.push({
        role: 'motif',
        knockoutBelow: false,
        punchThroughFond: false,
        color: node.style.strokeColor,
        opacity: node.style.opacity,
        elevation: node.style.elevation,
        visualPolys: mergedStroke,
        silhouettePolys: [],
      });
      return;
    }

    items.push({
      role,
      knockoutBelow: role === 'motif' ? sem.knockoutBelow : false,
      punchThroughFond: role === 'hole' ? sem.punchThroughFond : false,
      color: node.style.fillEnabled ? node.style.fillColor : node.style.strokeColor,
      opacity: node.style.opacity,
      elevation: node.style.elevation,
      visualPolys,
      silhouettePolys,
    });
  };

  for (const n of nodes) {
    collect(n);
  }

  let holeMotifUnion: PathsD = [];
  let holeFondUnion: PathsD = [];
  for (const it of items) {
    if (it.role !== 'hole' || it.visualPolys.length === 0) continue;
    holeMotifUnion =
      holeMotifUnion.length === 0
        ? solver.unionAll(it.visualPolys)
        : unionD(holeMotifUnion, it.visualPolys, FillRule.EvenOdd, CLIPPER_PRECISION);
    if (it.punchThroughFond) {
      holeFondUnion =
        holeFondUnion.length === 0
          ? solver.unionAll(it.visualPolys)
          : unionD(holeFondUnion, it.visualPolys, FillRule.EvenOdd, CLIPPER_PRECISION);
    }
  }

  let motifOccluder: PathsD = holeMotifUnion;
  let fondOccluder: PathsD = holeFondUnion;

  const motifItems = items.filter((it) => it.role === 'motif');
  const fondItems = items.filter((it) => it.role === 'fond');
  const reversedMotifs: BakedVectorLayer[] = [];

  for (let i = motifItems.length - 1; i >= 0; i--) {
    const it = motifItems[i];
    if (it.visualPolys.length > 0) {
      const cut =
        motifOccluder.length > 0
          ? differenceD(it.visualPolys, motifOccluder, FillRule.EvenOdd, CLIPPER_PRECISION)
          : it.visualPolys;
      const cleaned = clipToTile
        ? solver.clipToRect(cut, { minX: 0, minY: 0, maxX: tileWidth, maxY: tileHeight })
        : cut;
      if (cleaned.length > 0) {
        reversedMotifs.push({
          role: 'motif',
          color: it.color,
          opacity: it.opacity,
          elevation: it.elevation,
          paths: simplifyPathsD(cleaned, 0.25, true),
        });
      }
    }
    if (it.knockoutBelow && it.silhouettePolys.length > 0) {
      motifOccluder =
        motifOccluder.length === 0
          ? solver.unionAll(it.silhouettePolys)
          : unionD(motifOccluder, it.silhouettePolys, FillRule.EvenOdd, CLIPPER_PRECISION);
      fondOccluder =
        fondOccluder.length === 0
          ? solver.unionAll(it.silhouettePolys)
          : unionD(fondOccluder, it.silhouettePolys, FillRule.EvenOdd, CLIPPER_PRECISION);
    }
  }

  const outLayers: BakedVectorLayer[] = [];
  for (const it of fondItems) {
    if (it.visualPolys.length === 0) continue;
    const cut =
      fondOccluder.length > 0
        ? differenceD(it.visualPolys, fondOccluder, FillRule.EvenOdd, CLIPPER_PRECISION)
        : it.visualPolys;
    const cleaned = clipToTile
      ? solver.clipToRect(cut, { minX: 0, minY: 0, maxX: tileWidth, maxY: tileHeight })
      : cut;
    if (cleaned.length > 0) {
      outLayers.push({
        role: 'fond',
        color: it.color,
        opacity: it.opacity,
        elevation: it.elevation,
        paths: simplifyPathsD(cleaned, 0.25, true),
      });
    }
  }

  reversedMotifs.reverse();
  outLayers.push(...reversedMotifs);

  // Pass C parity: Eyelet border rings ALWAYS render above all motifs (matching SemanticCompositor Pass C)
  for (const ring of topEyeletRings) {
    if (ring.visualPolys.length === 0) continue;
    const cleaned = clipToTile
      ? solver.clipToRect(ring.visualPolys, { minX: 0, minY: 0, maxX: tileWidth, maxY: tileHeight })
      : ring.visualPolys;
    if (cleaned.length > 0) {
      outLayers.push({
        role: 'motif',
        color: ring.color,
        opacity: ring.opacity,
        elevation: ring.elevation,
        paths: simplifyPathsD(cleaned, 0.25, true),
      });
    }
  }

  let combinedPaths: PathsD = [];
  if (computeCombined) {
    const allPolys: PathsD = [];
    for (const l of outLayers) {
      allPolys.push(...l.paths);
    }
    combinedPaths =
      allPolys.length > 0 ? unionD(allPolys, FillRule.EvenOdd, CLIPPER_PRECISION) : [];
  }

  return { layers: outLayers, combinedPaths };
}

/**
 * Evaluates and bakes an ordered list of SceneNodes (bottom-to-top) using either explicit
 * Clipper2 intersection/exclusion ops or Top-Down Cumulative Semantic Knockout (`add`/`subtract`).
 */
export function flattenBooleanNodes(
  nodes: SceneNode[],
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
  solver: IBooleanSolver = defaultBooleanSolver,
  symbolDefs?: Record<string, SymbolDef>,
): PathNode | null {
  if (nodes.length === 0) return null;

  const hasNonSemanticBoolOp = nodes.some(
    (n) => n.booleanOp === 'intersect' || n.booleanOp === 'exclude',
  );
  const firstStyle = nodes[0].style;

  if (!hasNonSemanticBoolOp) {
    const knockout = bakeTopDownKnockout({
      nodes,
      allNodes,
      tileWidth,
      tileHeight,
      applySymmetryWrap: false,
      clipToTile: false,
      includeStrokes: false,
      solver,
    });
    const bakedSubPaths = clipperPathsToSubPaths(knockout.combinedPaths);
    if (bakedSubPaths.length === 0) {
      return {
        id: createNodeId('path'),
        type: 'path',
        name: 'Baked Boolean',
        parentId: null,
        visible: true,
        locked: false,
        booleanOp: 'add',
        layerRole: 'motif',
        knockoutBelow: true,
        knockoutGapPx: 0,
        punchThroughFond: false,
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
      layerRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0,
      punchThroughFond: false,
      transform: createIdentityTransform(),
      style: createDefaultStyle({ ...firstStyle, strokeEnabled: false, fillEnabled: true }),
      closed: primary.closed,
      anchors: primary.anchors,
      subPaths: rest.length > 0 ? rest : undefined,
    };
  }

  let accum: PathsD = [];
  for (const node of nodes) {
    if (!node.visible || node.type === 'group') continue;
    const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight, symbolDefs);
    const worldMat =
      node.type === 'procedural-stamp'
        ? undefined
        : getNodeWorldMatrix(node, allNodes);

    if (geo.layers && geo.layers.length > 0) {
      let layerAccum: PathsD = [];
      for (const subLayer of geo.layers) {
        if (!subLayer.fillEnabled) continue;
        const symDef =
          subLayer.sourceSymbolId && geo.symbolDefs
            ? geo.symbolDefs[subLayer.sourceSymbolId]
            : undefined;
        const isInstanced = Boolean(
          symDef && subLayer.symbolInstances && subLayer.symbolInstances.length > 0,
        );
        const effSp = isInstanced ? symDef!.subPaths : subLayer.subPaths;
        if (effSp.length === 0) continue;
        const closedSp = effSp.filter((sp) => sp.closed);
        if (closedSp.length === 0) continue;

        let lp: PathsD = [];
        if (isInstanced && subLayer.symbolInstances) {
          const baseMat = worldMat ?? identityMatrix();
          for (const inst of subLayer.symbolInstances) {
            const instMat = multiplyMatrix(
              translateMatrix(inst.x, inst.y),
              multiplyMatrix(rotateMatrix(inst.rotation), scaleMatrix(inst.scaleX, inst.scaleY)),
            );
            lp.push(...subPathsToClipperPaths(closedSp, multiplyMatrix(baseMat, instMat), 0.35));
          }
        } else {
          lp = subPathsToClipperPaths(closedSp, worldMat, 0.35);
        }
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
      layerRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 0,
      punchThroughFond: false,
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
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(),
    style: createDefaultStyle({ ...firstStyle }),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
}
