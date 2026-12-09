import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type Camera2D,
  type PathNode,
  type Vec2,
} from '../document/schema';
import { vecAdd, vecDist, vecSub } from '../geometry/bezierMath';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

function snapAngle15(origin: Vec2, target: Vec2): Vec2 {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return target;
  const step = (15 * Math.PI) / 180;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return {
    x: origin.x + dist * Math.cos(angle),
    y: origin.y + dist * Math.sin(angle),
  };
}

export class PenTool implements ITool {
  public readonly id = 'pen' as const;
  private anchors: BezierAnchor[] = [];
  private isDraggingHandle = false;
  private activePointerId: number | null = null;
  private hoverPos: Vec2 | null = null;
  private lastAnchorDragPos: Vec2 | null = null;
  private spaceDown = false;

  public onDeactivate(ctx: ToolContext): void {
    this.anchors = [];
    this.isDraggingHandle = false;
    this.activePointerId = null;
    this.hoverPos = null;
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const snapRes = ctx.spatialIndex.findSnapTargets(
      e.worldPos,
      doc,
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snapRes.guides);
    let pos = snapRes.snappedPos;

    if (e.shiftKey && this.anchors.length > 0 && !this.isDraggingHandle) {
      pos = snapAngle15(this.anchors[this.anchors.length - 1].pos, pos);
    }

    // Close path if clicking near first anchor
    if (this.anchors.length >= 3) {
      const first = this.anchors[0];
      if (vecDist(pos, first.pos) <= 10 / cam.zoom) {
        this.commitPath(ctx, true);
        return;
      }
    }

    const newAnchor: BezierAnchor = {
      id: createNodeId('anc'),
      pos,
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    };
    this.anchors.push(newAnchor);
    this.isDraggingHandle = true;
    this.activePointerId = e.pointerId;
    this.lastAnchorDragPos = pos;
    ctx.capturePointer(e.pointerId);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const snapRes = ctx.spatialIndex.findSnapTargets(
      e.worldPos,
      doc,
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snapRes.guides);
    this.hoverPos = snapRes.snappedPos;

    if (this.isDraggingHandle && e.pointerId === this.activePointerId && this.anchors.length > 0) {
      const cur = this.anchors[this.anchors.length - 1];
      if (this.spaceDown && this.lastAnchorDragPos) {
        const delta = vecSub(snapRes.snappedPos, this.lastAnchorDragPos);
        cur.pos = vecAdd(cur.pos, delta);
        this.lastAnchorDragPos = snapRes.snappedPos;
      } else {
        let target = e.worldPos;
        if (e.shiftKey) {
          target = snapAngle15(cur.pos, target);
        }
        const handleOut = vecSub(target, cur.pos);
        cur.handleOut = handleOut;
        if (e.altKey) {
          cur.mode = 'corner';
        } else {
          cur.mode = 'mirrored';
          cur.handleIn = { x: -handleOut.x, y: -handleOut.y };
        }
        this.lastAnchorDragPos = e.worldPos;
      }
    }
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.isDraggingHandle && e.pointerId === this.activePointerId) {
      ctx.releasePointer(e.pointerId);
      this.isDraggingHandle = false;
      this.activePointerId = null;
      this.lastAnchorDragPos = null;
      ctx.requestRender();
    }
  }

  public onDoubleClick(_e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.anchors.length >= 2) {
      this.commitPath(ctx, false);
    }
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code === 'Space') {
      this.spaceDown = true;
      return false;
    }
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (this.anchors.length >= 2) {
        this.commitPath(ctx, false);
        return true;
      }
      if (this.anchors.length > 0) {
        this.anchors = [];
        ctx.requestRender();
        return true;
      }
    }
    return false;
  }

  public onKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space') {
      this.spaceDown = false;
    }
  }

  private commitPath(ctx: ToolContext, closed: boolean): void {
    if (this.anchors.length < 2) {
      this.anchors = [];
      return;
    }
    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: closed ? 'Pen Shape' : 'Pen Curve',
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
      anchors: this.anchors.map((a) => ({
        ...a,
        pos: { ...a.pos },
        handleIn: { ...a.handleIn },
        handleOut: { ...a.handleOut },
      })),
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
    this.anchors = [];
    this.isDraggingHandle = false;
    this.activePointerId = null;
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (this.anchors.length === 0) return;
    const invZoom = 1 / camera.zoom;

    renderCtx.save();
    renderCtx.strokeStyle = '#38bdf8';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.beginPath();
    renderCtx.moveTo(this.anchors[0].pos.x, this.anchors[0].pos.y);

    for (let i = 1; i < this.anchors.length; i++) {
      const prev = this.anchors[i - 1];
      const curr = this.anchors[i];
      renderCtx.bezierCurveTo(
        prev.pos.x + prev.handleOut.x,
        prev.pos.y + prev.handleOut.y,
        curr.pos.x + curr.handleIn.x,
        curr.pos.y + curr.handleIn.y,
        curr.pos.x,
        curr.pos.y,
      );
    }

    // Rubber-band preview to cursor
    if (this.hoverPos && !this.isDraggingHandle) {
      const last = this.anchors[this.anchors.length - 1];
      renderCtx.bezierCurveTo(
        last.pos.x + last.handleOut.x,
        last.pos.y + last.handleOut.y,
        this.hoverPos.x,
        this.hoverPos.y,
        this.hoverPos.x,
        this.hoverPos.y,
      );
    }
    renderCtx.stroke();

    // Draw anchors & active handles
    for (let i = 0; i < this.anchors.length; i++) {
      const a = this.anchors[i];
      const hOut = vecAdd(a.pos, a.handleOut);
      const hIn = vecAdd(a.pos, a.handleIn);
      renderCtx.strokeStyle = 'rgba(196, 181, 253, 0.8)';
      renderCtx.lineWidth = 1 * invZoom;
      if (Math.hypot(a.handleOut.x, a.handleOut.y) > 0.5) {
        renderCtx.beginPath();
        renderCtx.moveTo(a.pos.x, a.pos.y);
        renderCtx.lineTo(hOut.x, hOut.y);
        renderCtx.stroke();
      }
      if (Math.hypot(a.handleIn.x, a.handleIn.y) > 0.5) {
        renderCtx.beginPath();
        renderCtx.moveTo(a.pos.x, a.pos.y);
        renderCtx.lineTo(hIn.x, hIn.y);
        renderCtx.stroke();
      }

      renderCtx.fillStyle = i === 0 ? '#a78bfa' : '#ffffff';
      renderCtx.strokeStyle = '#0f172a';
      const s = 4 * invZoom;
      renderCtx.fillRect(a.pos.x - s, a.pos.y - s, s * 2, s * 2);
      renderCtx.strokeRect(a.pos.x - s, a.pos.y - s, s * 2, s * 2);
    }

    renderCtx.restore();
  }
}
