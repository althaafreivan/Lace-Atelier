import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type Camera2D,
  type PathNode,
  type Vec2,
} from '../document/schema';
import { computeCatmullRomAnchors, vecDist } from '../geometry/bezierMath';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

export class CurvatureTool implements ITool {
  public readonly id = 'curvature' as const;
  private points: Vec2[] = [];
  private hoverPos: Vec2 | null = null;

  public onDeactivate(ctx: ToolContext): void {
    this.points = [];
    this.hoverPos = null;
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const snap = ctx.spatialIndex.findSnapTargets(
      e.worldPos,
      doc,
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snap.guides);
    const pt = snap.snappedPos;

    if (this.points.length >= 3 && vecDist(pt, this.points[0]) <= 10 / cam.zoom) {
      this.commitCurve(ctx, true);
      return;
    }

    this.points.push(pt);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const snap = ctx.spatialIndex.findSnapTargets(
      e.worldPos,
      doc,
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snap.guides);
    this.hoverPos = snap.snappedPos;
    if (this.points.length > 0) {
      ctx.requestRender();
    }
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
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (this.points.length >= 2) {
        this.commitCurve(ctx, false);
        return true;
      }
      if (this.points.length > 0) {
        this.points = [];
        ctx.requestRender();
        return true;
      }
    }
    return false;
  }

  private commitCurve(ctx: ToolContext, closed: boolean): void {
    if (this.points.length < 2) {
      this.points = [];
      return;
    }
    const anchors = computeCatmullRomAnchors(this.points, closed);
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
    this.points = [];
    this.hoverPos = null;
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (this.points.length === 0) return;
    const invZoom = 1 / camera.zoom;
    const previewPts = this.hoverPos ? [...this.points, this.hoverPos] : this.points;
    const anchors = computeCatmullRomAnchors(previewPts, false);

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
      renderCtx.beginPath();
      renderCtx.arc(p.x, p.y, 4 * invZoom, 0, Math.PI * 2);
      renderCtx.fill();
      renderCtx.stroke();
    }
    renderCtx.restore();
  }
}
