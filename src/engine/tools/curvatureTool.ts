import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type Camera2D,
  type PathNode,
  type Vec2,
} from '../document/schema';
import { computeCatmullRomAnchors, vecDist } from '../geometry/bezierMath';
import { constrainAngle45, type ModifierState } from './constraints';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

interface CurvePoint {
  pos: Vec2;
  isCorner: boolean;
}

function cloneCurvePoint(p: CurvePoint): CurvePoint {
  return { pos: { ...p.pos }, isCorner: p.isCorner };
}

export class CurvatureTool implements ITool {
  public readonly id = 'curvature' as const;
  private points: CurvePoint[] = [];
  private redoPoints: CurvePoint[] = [];
  private lastCtx: ToolContext | null = null;
  private rawHoverWorld: Vec2 | null = null;
  private hoverPos: Vec2 | null = null;

  public onActivate(ctx: ToolContext): void {
    this.lastCtx = ctx;
  }

  public onDeactivate(ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.reset();
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  private reset(): void {
    this.points = [];
    this.redoPoints = [];
    this.rawHoverWorld = null;
    this.hoverPos = null;
    this.lastCtx?.notifyDraftStateChange?.(false);
  }

  public isDrafting(): boolean {
    return this.points.length > 0;
  }

  public getDraftPointCount(): number {
    return this.points.length;
  }

  public onUndo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (this.points.length === 0) return false;
    const popped = this.points.pop();
    if (popped) {
      this.redoPoints.push(cloneCurvePoint(popped));
    }
    if (this.points.length === 0) {
      activeCtx?.setSnapGuides([]);
      activeCtx?.notifyDraftStateChange?.(false);
    } else {
      activeCtx?.notifyDraftStateChange?.(true);
    }
    activeCtx?.requestRender();
    return true;
  }

  public onRedo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (this.redoPoints.length === 0) return false;
    const restored = this.redoPoints.pop();
    if (!restored) return false;
    this.points.push(cloneCurvePoint(restored));
    activeCtx?.notifyDraftStateChange?.(true);
    activeCtx?.requestRender();
    return true;
  }

  private resolvePos(worldPos: Vec2, shift: boolean, ctx: ToolContext): Vec2 {
    if (shift && this.points.length > 0) {
      ctx.setSnapGuides([]);
      return constrainAngle45(this.points[this.points.length - 1].pos, worldPos).point;
    }
    const cam = ctx.getCamera();
    const snap = ctx.spatialIndex.findSnapTargets(
      worldPos,
      ctx.store.getDocument(),
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snap.guides);
    return snap.snappedPos;
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    this.lastCtx = ctx;
    const cam = ctx.getCamera();
    const mods = ctx.getModifiers();
    const shift = e.shiftKey || mods.shift;
    const alt = e.altKey || mods.alt;
    const pt = this.resolvePos(e.worldPos, shift, ctx);

    if (this.points.length >= 3 && vecDist(pt, this.points[0].pos) <= 10 / cam.zoom) {
      this.commitCurve(ctx, true);
      return;
    }

    // Alt+Click creates a sharp corner point
    this.points.push({ pos: pt, isCorner: alt });
    this.redoPoints = [];
    ctx.notifyDraftStateChange?.(true);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.rawHoverWorld = e.worldPos;
    const shift = e.shiftKey || ctx.getModifiers().shift;
    this.hoverPos = this.resolvePos(e.worldPos, shift, ctx);
    if (this.points.length > 0) {
      ctx.requestRender();
    }
  }

  public onModifiersChange(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    const world = lastWorldPos ?? this.rawHoverWorld;
    if (!world || this.points.length === 0) return;
    this.hoverPos = this.resolvePos(world, mods.shift, ctx);
    ctx.requestRender();
  }

  public onPointerUp(): void {
    // Click-only placement
  }

  public onDoubleClick(_e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.points.length >= 2) {
      this.commitCurve(ctx, false);
    }
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    this.lastCtx = ctx;
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (this.points.length >= 2) {
        this.commitCurve(ctx, false);
        return true;
      }
      if (this.points.length > 0) {
        this.reset();
        ctx.requestRender();
        return true;
      }
    }
    return false;
  }

  private buildAnchors(pts: CurvePoint[], closed: boolean) {
    const anchors = computeCatmullRomAnchors(
      pts.map((p) => p.pos),
      closed,
    );
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].isCorner && anchors[i]) {
        anchors[i].mode = 'corner';
        anchors[i].handleIn = { x: 0, y: 0 };
        anchors[i].handleOut = { x: 0, y: 0 };
        const prevIdx = i - 1;
        if (prevIdx >= 0 && anchors[prevIdx] && pts[prevIdx].isCorner) {
          anchors[prevIdx].handleOut = { x: 0, y: 0 };
        }
      }
    }
    return anchors;
  }

  private commitCurve(ctx: ToolContext, closed: boolean): void {
    if (this.points.length < 2) {
      this.reset();
      return;
    }
    const anchors = this.buildAnchors(this.points, closed);
    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: closed ? 'Curvature Shape' : 'Curvature Spline',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: closed,
        strokeEnabled: true,
        strokeWidth: 6,
      }),
      closed,
      anchors,
    };

    ctx.store.execute(
      `Draw ${node.name}`,
      selBefore,
      (draft) => {
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
      },
      [node.id],
    );
    ctx.setSelectedIds([node.id]);
    this.reset();
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (this.points.length === 0) return;
    const invZoom = 1 / camera.zoom;
    const previewPts = this.hoverPos
      ? [...this.points, { pos: this.hoverPos, isCorner: false }]
      : this.points;
    const anchors = this.buildAnchors(previewPts, false);

    renderCtx.save();
    renderCtx.strokeStyle = '#f472b6';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.beginPath();
    if (anchors.length > 0) {
      renderCtx.moveTo(anchors[0].pos.x, anchors[0].pos.y);
      for (let i = 1; i < anchors.length; i++) {
        const prev = anchors[i - 1];
        const curr = anchors[i];
        renderCtx.bezierCurveTo(
          prev.pos.x + prev.handleOut.x,
          prev.pos.y + prev.handleOut.y,
          curr.pos.x + curr.handleIn.x,
          curr.pos.y + curr.handleIn.y,
          curr.pos.x,
          curr.pos.y,
        );
      }
    }
    renderCtx.stroke();

    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      renderCtx.fillStyle = i === 0 ? '#f472b6' : '#ffffff';
      renderCtx.strokeStyle = '#0f172a';
      if (p.isCorner) {
        const s = 4 * invZoom;
        renderCtx.fillRect(p.pos.x - s, p.pos.y - s, s * 2, s * 2);
        renderCtx.strokeRect(p.pos.x - s, p.pos.y - s, s * 2, s * 2);
      } else {
        renderCtx.beginPath();
        renderCtx.arc(p.pos.x, p.pos.y, 4 * invZoom, 0, Math.PI * 2);
        renderCtx.fill();
        renderCtx.stroke();
      }
    }
    renderCtx.restore();
  }
}
