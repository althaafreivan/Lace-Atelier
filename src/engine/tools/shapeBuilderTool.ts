import {
  areaPathsD,
  booleanOpDWithPolyTree,
  ClipType,
  differenceD,
  EndType,
  FillRule,
  inflatePathsD,
  intersectD,
  JoinType,
  PointInPolygonResult,
  pointInPolygonD,
  PolyTreeD,
  unionD,
  type PathsD,
} from 'clipper2-ts';
import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type Camera2D,
  type NodeId,
  type PathNode,
  type SceneNode,
  type Vec2,
} from '../document/schema';
import { flattenSubPathToPolyline } from '../geometry/bezierMath';
import { clipperPathsToSubPaths, subPathsToClipperPaths } from '../geometry/booleanSolver';
import { evaluateNodeGeometry } from '../geometry/procedural';
import { applyMatrixToPoint, getNodeWorldMatrix } from '../geometry/transform';
import type { ModifierState } from '../interaction/constraints';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

export interface PlanarFace {
  id: string;
  paths: PathsD;
  sourceNodeIds: NodeId[];
}

function extractConnectedRegions(paths: PathsD): PathsD[] {
  if (paths.length === 0) return [];
  const tree = new PolyTreeD();
  booleanOpDWithPolyTree(ClipType.Union, paths, null, tree, FillRule.EvenOdd, 3);
  const regions: PathsD[] = [];

  for (let i = 0; i < tree.count; i++) {
    const outer = tree.child(i);
    const outerPoly = outer.poly;
    if (!outerPoly || outerPoly.length < 3) continue;
    const region: PathsD = [outerPoly];
    for (let j = 0; j < outer.count; j++) {
      const hole = outer.child(j);
      if (hole.poly && hole.poly.length >= 3) {
        region.push(hole.poly);
      }
      // Nested islands inside a hole become separate selectable faces
      for (let k = 0; k < hole.count; k++) {
        const island = hole.child(k);
        if (island.poly && island.poly.length >= 3) {
          regions.push([island.poly]);
        }
      }
    }
    if (Math.abs(areaPathsD(region)) >= 4) {
      regions.push(region);
    }
  }
  return regions;
}

export function isPointInsidePathsD(pt: Vec2, paths: PathsD): boolean {
  let odd = false;
  for (const poly of paths) {
    if (poly.length < 3) continue;
    const res = pointInPolygonD({ x: pt.x, y: pt.y }, poly, 3);
    if (res !== PointInPolygonResult.IsOutside) {
      odd = !odd;
    }
  }
  return odd;
}

function nodeToClosedClipperPaths(
  node: SceneNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
): PathsD {
  if (!node.visible || node.type === 'group') return [];
  const geo = evaluateNodeGeometry(node, allNodes, tileWidth, tileHeight);
  const worldMat =
    node.type === 'procedural-stamp' ? undefined : getNodeWorldMatrix(node, allNodes);

  const filled = subPathsToClipperPaths(
    [...(geo.fillSubPaths ?? []), ...(geo.variableWidthSubPaths ?? [])],
    worldMat,
    0.45,
  );
  const closedSubPaths: PathsD = [];
  const openStrokePaths: PathsD = [];
  const sw = Math.max(2, geo.overrideStrokeWidth ?? node.style.strokeWidth);

  for (const sp of geo.subPaths) {
    if (sp.anchors.length < 2) continue;
    if (sp.closed && node.style.fillEnabled && !geo.strokeOnly) {
      closedSubPaths.push(...subPathsToClipperPaths([sp], worldMat, 0.45));
    } else if (node.style.strokeEnabled) {
      const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.45);
      if (pts.length >= 2) {
        const mapped = worldMat ? pts.map((p) => applyMatrixToPoint(worldMat, p)) : pts;
        const inflated = inflatePathsD(
          [mapped],
          sw * 0.5,
          JoinType.Round,
          sp.closed ? EndType.Joined : EndType.Round,
          2,
          3,
          0.45,
        );
        openStrokePaths.push(...inflated);
      }
    }
  }

  return unionD([...filled, ...closedSubPaths, ...openStrokePaths], FillRule.EvenOdd, 3);
}

/**
 * Decomposes participating shapes into disjoint planar Clipper2 faces ready for
 * interactive Union merging and Alt-Punch hole removal.
 */
export function decomposePlanarFaces(
  participatingNodes: SceneNode[],
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
): PlanarFace[] {
  let cells: Array<{ paths: PathsD; sources: Set<NodeId> }> = [];
  let accumAll: PathsD = [];

  for (const node of participatingNodes) {
    const poly = nodeToClosedClipperPaths(node, allNodes, tileWidth, tileHeight);
    if (poly.length === 0) continue;

    const nextCells: Array<{ paths: PathsD; sources: Set<NodeId> }> = [];
    for (const cell of cells) {
      const inter = intersectD(cell.paths, poly, FillRule.EvenOdd, 3);
      if (Math.abs(areaPathsD(inter)) >= 4) {
        for (const reg of extractConnectedRegions(inter)) {
          const srcs = new Set(cell.sources);
          srcs.add(node.id);
          nextCells.push({ paths: reg, sources: srcs });
        }
      }
      const diff = differenceD(cell.paths, poly, FillRule.EvenOdd, 3);
      if (Math.abs(areaPathsD(diff)) >= 4) {
        for (const reg of extractConnectedRegions(diff)) {
          nextCells.push({ paths: reg, sources: new Set(cell.sources) });
        }
      }
    }

    const uncovered =
      accumAll.length === 0 ? poly : differenceD(poly, accumAll, FillRule.EvenOdd, 3);
    if (Math.abs(areaPathsD(uncovered)) >= 4) {
      for (const reg of extractConnectedRegions(uncovered)) {
        nextCells.push({ paths: reg, sources: new Set([node.id]) });
      }
    }

    accumAll = accumAll.length === 0 ? poly : unionD(accumAll, poly, FillRule.EvenOdd, 3);
    cells = nextCells;
  }

  return cells.map((c, idx) => ({
    id: `face_${idx}`,
    paths: c.paths,
    sourceNodeIds: [...c.sources],
  }));
}

export function applyShapeBuilderAction(
  allFaces: PlanarFace[],
  visitedFaceIds: Set<string>,
  mode: 'union' | 'subtract',
  templateStyle: PathNode['style'],
): { mergedNode: PathNode | null; survivingFaces: PlanarFace[] } {
  const visitedPaths: PathsD = [];
  const untouched: PlanarFace[] = [];

  for (const face of allFaces) {
    if (visitedFaceIds.has(face.id)) {
      visitedPaths.push(...face.paths);
    } else {
      untouched.push(face);
    }
  }

  if (mode === 'subtract') {
    return { mergedNode: null, survivingFaces: untouched };
  }

  if (visitedPaths.length === 0) {
    return { mergedNode: null, survivingFaces: untouched };
  }

  const unioned = unionD(visitedPaths, FillRule.EvenOdd, 3);
  const subPaths = clipperPathsToSubPaths(unioned);
  if (subPaths.length === 0) {
    return { mergedNode: null, survivingFaces: untouched };
  }
  const [primary, ...rest] = subPaths;
  const mergedNode: PathNode = {
    id: createNodeId('path'),
    type: 'path',
    name: 'Shape Builder Union',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      ...templateStyle,
      fillEnabled: true,
    }),
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: rest.length > 0 ? rest : undefined,
  };
  return { mergedNode, survivingFaces: untouched };
}

export class ShapeBuilderTool implements ITool {
  public readonly id = 'shape-builder' as const;
  private cachedFaces: PlanarFace[] = [];
  private participatingIds: NodeId[] = [];
  private hoveredFaceId: string | null = null;
  private visitedFaceIds = new Set<string>();
  private visitOrder: string[] = [];
  private redoFaceIds: string[] = [];
  private dragging = false;
  private pointerId: number | null = null;
  private altMode = false;
  private lastScreenPos: Vec2 = { x: 0, y: 0 };
  private lastCtx: ToolContext | null = null;

  public isDrafting(): boolean {
    return this.dragging && this.visitOrder.length > 0;
  }

  public onUndo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (!this.dragging || this.visitOrder.length === 0) return false;
    const popped = this.visitOrder.pop();
    if (popped) {
      this.visitedFaceIds.delete(popped);
      this.redoFaceIds.push(popped);
    }
    if (this.visitOrder.length === 0) {
      this.dragging = false;
      this.pointerId = null;
      activeCtx?.setTelemetry(null);
      activeCtx?.notifyDraftStateChange?.(false);
    } else {
      activeCtx?.notifyDraftStateChange?.(true);
    }
    activeCtx?.requestRender();
    return true;
  }

  public onRedo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (this.redoFaceIds.length === 0) return false;
    const restored = this.redoFaceIds.pop();
    if (!restored) return false;
    this.visitOrder.push(restored);
    this.visitedFaceIds.add(restored);
    activeCtx?.notifyDraftStateChange?.(true);
    activeCtx?.requestRender();
    return true;
  }

  private rebuildFaces(ctx: ToolContext): void {
    const doc = ctx.store.getDocument();
    const sel = ctx.getSelectedIds();
    const candidateIds =
      sel.length > 0
        ? sel
        : doc.rootIds.filter((id) => {
            const n = doc.nodes[id];
            return n && n.visible && !n.locked && n.type !== 'group';
          });
    const nodes = candidateIds
      .map((id) => doc.nodes[id])
      .filter((n): n is SceneNode => Boolean(n && !n.locked && n.visible));
    this.participatingIds = nodes.map((n) => n.id);
    this.cachedFaces = decomposePlanarFaces(nodes, doc.nodes, doc.tileWidth, doc.tileHeight);
  }

  public onActivate(ctx: ToolContext): void {
    this.rebuildFaces(ctx);
    ctx.requestRender();
  }

  public onDeactivate(ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.dragging = false;
    this.pointerId = null;
    this.visitedFaceIds.clear();
    this.visitOrder = [];
    this.redoFaceIds = [];
    this.hoveredFaceId = null;
    ctx.notifyDraftStateChange?.(false);
    ctx.setTelemetry(null);
    ctx.requestRender();
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    this.lastCtx = ctx;
    this.rebuildFaces(ctx);
    this.dragging = true;
    this.pointerId = e.pointerId;
    this.altMode = e.altKey || ctx.getModifiers().alt;
    this.lastScreenPos = e.screenPos;
    this.visitedFaceIds.clear();
    this.visitOrder = [];
    this.redoFaceIds = [];
    const hit = this.cachedFaces.find((f) => isPointInsidePathsD(e.worldPos, f.paths));
    if (hit) {
      this.visitedFaceIds.add(hit.id);
      this.visitOrder.push(hit.id);
      this.hoveredFaceId = hit.id;
      ctx.notifyDraftStateChange?.(true);
    }
    ctx.capturePointer(e.pointerId);
    ctx.setTelemetry(this.altMode ? 'Punch / Subtract' : 'Merge / Union', e.screenPos);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.altMode = e.altKey || ctx.getModifiers().alt;
    this.lastScreenPos = e.screenPos;
    if (!this.dragging) {
      this.rebuildFaces(ctx);
    }
    const hit = this.cachedFaces.find((f) => isPointInsidePathsD(e.worldPos, f.paths));
    this.hoveredFaceId = hit?.id ?? null;
    if (this.dragging && e.pointerId === this.pointerId && hit) {
      if (!this.visitedFaceIds.has(hit.id)) {
        this.visitedFaceIds.add(hit.id);
        this.visitOrder.push(hit.id);
        this.redoFaceIds = [];
        ctx.notifyDraftStateChange?.(true);
      }
      ctx.setTelemetry(
        `${this.altMode ? 'Punch' : 'Merge'}: ${this.visitedFaceIds.size} region(s)`,
        e.screenPos,
      );
    }
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    this.lastCtx = ctx;
    ctx.releasePointer(e.pointerId);
    this.dragging = false;
    this.pointerId = null;
    this.visitOrder = [];
    this.redoFaceIds = [];
    ctx.notifyDraftStateChange?.(false);
    ctx.setTelemetry(null);

    if (this.visitedFaceIds.size === 0 || this.participatingIds.length === 0) {
      ctx.requestRender();
      return;
    }

    const doc = ctx.store.getDocument();
    const firstNode = doc.nodes[this.participatingIds[0]];
    const templateStyle = firstNode?.style ?? createDefaultStyle();
    const mode = e.altKey || ctx.getModifiers().alt ? 'subtract' : 'union';
    const { mergedNode, survivingFaces } = applyShapeBuilderAction(
      this.cachedFaces,
      this.visitedFaceIds,
      mode,
      templateStyle,
    );

    const newIds: NodeId[] = [];
    const oldSet = new Set(this.participatingIds);

    ctx.store.execute(
      mode === 'subtract' ? 'Shape Builder Punch' : 'Shape Builder Merge',
      ctx.getSelectedIds(),
      (draft) => {
        // Group untouched faces by primary source node so shapes stay cleanly editable
        const bySource = new Map<NodeId, PathsD>();
        for (const f of survivingFaces) {
          const owner = f.sourceNodeIds[0] ?? this.participatingIds[0];
          const existing = bySource.get(owner) ?? [];
          existing.push(...f.paths);
          bySource.set(owner, existing);
        }

        const insertIdx = draft.rootIds.findIndex((id) => oldSet.has(id));
        const anchorIndex = insertIdx >= 0 ? insertIdx : draft.rootIds.length;
        draft.rootIds = draft.rootIds.filter((id) => !oldSet.has(id));
        for (const oldId of oldSet) {
          delete draft.nodes[oldId];
        }

        const created: NodeId[] = [];
        for (const [srcId, paths] of bySource.entries()) {
          const srcTemplate = doc.nodes[srcId] ?? firstNode;
          const spList = clipperPathsToSubPaths(unionD(paths, FillRule.EvenOdd, 3));
          if (spList.length === 0) continue;
          const [p0, ...rest] = spList;
          const fragId = createNodeId('path');
          draft.nodes[fragId] = {
            id: fragId,
            type: 'path',
            name: srcTemplate?.name ?? 'Built Shape',
            parentId: null,
            visible: true,
            locked: false,
            booleanOp: srcTemplate?.booleanOp ?? 'add',
            transform: createIdentityTransform(0, 0),
            style: createDefaultStyle(srcTemplate?.style ?? templateStyle),
            closed: p0.closed,
            anchors: p0.anchors,
            subPaths: rest.length > 0 ? rest : undefined,
          };
          created.push(fragId);
        }

        if (mergedNode) {
          draft.nodes[mergedNode.id] = mergedNode;
          created.push(mergedNode.id);
          newIds.push(mergedNode.id);
        } else {
          newIds.push(...created);
        }

        draft.rootIds.splice(anchorIndex, 0, ...created);
      },
      newIds,
    );

    ctx.setSelectedIds(newIds);
    this.visitedFaceIds.clear();
    this.rebuildFaces(ctx);
    ctx.requestRender();
  }

  public onModifiersChange(
    mods: ModifierState,
    _lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    this.altMode = mods.alt;
    if (this.dragging) {
      ctx.setTelemetry(
        `${this.altMode ? 'Punch' : 'Merge'}: ${this.visitedFaceIds.size} region(s)`,
        this.lastScreenPos,
      );
    }
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    const invZoom = 1 / camera.zoom;
    renderCtx.save();

    for (const face of this.cachedFaces) {
      const isVisited = this.visitedFaceIds.has(face.id);
      const isHovered = this.hoveredFaceId === face.id;
      if (!isVisited && !isHovered) continue;

      renderCtx.beginPath();
      for (const poly of face.paths) {
        if (poly.length < 3) continue;
        renderCtx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) {
          renderCtx.lineTo(poly[i].x, poly[i].y);
        }
        renderCtx.closePath();
      }

      if (this.altMode) {
        renderCtx.fillStyle = isVisited
          ? 'rgba(244, 63, 94, 0.35)'
          : 'rgba(244, 63, 94, 0.22)';
        renderCtx.strokeStyle = '#fb7185';
      } else {
        renderCtx.fillStyle = isVisited
          ? 'rgba(34, 211, 238, 0.32)'
          : 'rgba(34, 211, 238, 0.18)';
        renderCtx.strokeStyle = '#22d3ee';
      }
      renderCtx.fill('evenodd');
      renderCtx.lineWidth = 1.75 * invZoom;
      renderCtx.stroke();
    }

    renderCtx.restore();
  }
}
