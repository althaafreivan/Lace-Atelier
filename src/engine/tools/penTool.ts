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
import { constrainAngle45, type ModifierState } from './constraints';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

const DRAG_DEADZONE_PX = 4;

export class PenTool implements ITool {
  public readonly id = 'pen' as const;
  private anchors: BezierAnchor[] = [];
  private isDraggingHandle = false;
  private hasExceededDeadzone = false;
  private activePointerId: number | null = null;
  private downScreenPos: Vec2 = { x: 0, y: 0 };
  private rawHoverWorld: Vec2 | null = null;
  private hoverPos: Vec2 | null = null;
  private angleGuideDeg: number | null = null;
  private closeHover = false;
  private lastAnchorDragWorld: Vec2 | null = null;

  public onDeactivate(ctx: ToolContext): void {
    this.resetState();
    ctx.setSnapGuides([]);
    ctx.requestRender();
  }

  private resetState(): void {
    this.anchors = [];
    this.isDraggingHandle = false;
    this.hasExceededDeadzone = false;
    this.activePointerId = null;
    this.rawHoverWorld = null;
    this.hoverPos = null;
    this.angleGuideDeg = null;
    this.closeHover = false;
    this.lastAnchorDragWorld = null;
  }

  private resolveTargetPos(
    worldPos: Vec2,
    shiftKey: boolean,
    ctx: ToolContext,
  ): { pos: Vec2; angleDeg: number | null; closing: boolean } {
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();

    // Close-path snap takes top priority when 3+ anchors exist
    if (this.anchors.length >= 3) {
      const first = this.anchors[0];
      if (vecDist(worldPos, first.pos) <= 11 / cam.zoom) {
        ctx.setSnapGuides([]);
        return { pos: { ...first.pos }, angleDeg: null, closing: true };
      }
    }

    if (shiftKey && this.anchors.length > 0) {
      const last = this.anchors[this.anchors.length - 1];
      const constrained = constrainAngle45(last.pos, worldPos);
      ctx.setSnapGuides([]);
      return { pos: constrained.point, angleDeg: constrained.angleDeg, closing: false };
    }

    const snapRes = ctx.spatialIndex.findSnapTargets(
      worldPos,
      doc,
      ctx.getSnapConfig(),
      8 / cam.zoom,
    );
    ctx.setSnapGuides(snapRes.guides);
    return { pos: snapRes.snappedPos, angleDeg: null, closing: false };
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();

    // Standard Illustrator/Figma: clicking active last anchor converts curve-to-straight
    if (this.anchors.length > 0) {
      const last = this.anchors[this.anchors.length - 1];
      if (vecDist(e.worldPos, last.pos) <= 8 / cam.zoom) {
        last.handleOut = { x: 0, y: 0 };
        last.mode = 'corner';
        this.isDraggingHandle = true;
        this.hasExceededDeadzone = false;
        this.activePointerId = e.pointerId;
        this.downScreenPos = e.screenPos;
        this.lastAnchorDragWorld = e.worldPos;
        ctx.capturePointer(e.pointerId);
        ctx.requestRender();
        return;
      }
    }

    const resolved = this.resolveTargetPos(e.worldPos, e.shiftKey, ctx);
    if (resolved.closing) {
      this.commitPath(ctx, true);
      return;
    }

    const newAnchor: BezierAnchor = {
      id: createNodeId('anc'),
      pos: resolved.pos,
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    };
    this.anchors.push(newAnchor);
    this.isDraggingHandle = true;
    this.hasExceededDeadzone = false;
    this.activePointerId = e.pointerId;
    this.downScreenPos = e.screenPos;
    this.lastAnchorDragWorld = e.worldPos;
    this.hoverPos = resolved.pos;
    this.angleGuideDeg = resolved.angleDeg;
    ctx.capturePointer(e.pointerId);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.rawHoverWorld = e.worldPos;
    const mods = ctx.getModifiers();
    const shift = e.shiftKey || mods.shift;
    const alt = e.altKey || mods.alt;

    if (this.isDraggingHandle && e.pointerId === this.activePointerId && this.anchors.length > 0) {
      const screenMove = Math.hypot(
        e.screenPos.x - this.downScreenPos.x,
        e.screenPos.y - this.downScreenPos.y,
      );
      if (!this.hasExceededDeadzone && screenMove < DRAG_DEADZONE_PX) {
        return;
      }
      this.hasExceededDeadzone = true;

      const cur = this.anchors[this.anchors.length - 1];
      if (mods.space && this.lastAnchorDragWorld) {
        const delta = vecSub(e.worldPos, this.lastAnchorDragWorld);
        cur.pos = vecAdd(cur.pos, delta);
        this.lastAnchorDragWorld = e.worldPos;
      } else {
        let target = e.worldPos;
        if (shift) {
          const c = constrainAngle45(cur.pos, target);
          target = c.point;
          this.angleGuideDeg = c.angleDeg;
        } else {
          this.angleGuideDeg = null;
        }
        const handleOut = vecSub(target, cur.pos);
        cur.handleOut = handleOut;
        if (alt) {
          cur.mode = 'corner';
        } else {
          cur.mode = 'mirrored';
          cur.handleIn = { x: -handleOut.x, y: -handleOut.y };
        }
        this.lastAnchorDragWorld = e.worldPos;
      }
      ctx.requestRender();
      return;
    }

    const resolved = this.resolveTargetPos(e.worldPos, shift, ctx);
    this.hoverPos = resolved.pos;
    this.angleGuideDeg = resolved.angleDeg;
    this.closeHover = resolved.closing;
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.isDraggingHandle && e.pointerId === this.activePointerId) {
      ctx.releasePointer(e.pointerId);
      this.isDraggingHandle = false;
      this.hasExceededDeadzone = false;
      this.activePointerId = null;
      this.lastAnchorDragWorld = null;
      this.angleGuideDeg = null;
      ctx.requestRender();
    }
  }

  public onModifiersChange(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    const world = lastWorldPos ?? this.rawHoverWorld;
    if (!world || this.anchors.length === 0) return;
    this.rawHoverWorld = world;

    if (this.isDraggingHandle && this.hasExceededDeadzone) {
      const cur = this.anchors[this.anchors.length - 1];
      let target = world;
      if (mods.shift) {
        const c = constrainAngle45(cur.pos, target);
        target = c.point;
        this.angleGuideDeg = c.angleDeg;
      } else {
        this.angleGuideDeg = null;
      }
      const handleOut = vecSub(target, cur.pos);
      cur.handleOut = handleOut;
      if (mods.alt) {
        cur.mode = 'corner';
      } else {
        cur.mode = 'mirrored';
        cur.handleIn = { x: -handleOut.x, y: -handleOut.y };
      }
    } else if (!this.isDraggingHandle) {
      const resolved = this.resolveTargetPos(world, mods.shift, ctx);
      this.hoverPos = resolved.pos;
      this.angleGuideDeg = resolved.angleDeg;
      this.closeHover = resolved.closing;
    }
    ctx.requestRender();
  }

  public onDoubleClick(_e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.anchors.length >= 2) {
      this.commitPath(ctx, false);
    }
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (this.anchors.length >= 2) {
        this.commitPath(ctx, false);
        return true;
      }
      if (this.anchors.length > 0) {
        this.resetState();
        ctx.setSnapGuides([]);
        ctx.requestRender();
        return true;
      }
    }
    return false;
  }

  private commitPath(ctx: ToolContext, closed: boolean): void {
    if (this.anchors.length < 2) {
      this.resetState();
      return;
    }
    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: closed ? 'Pen Shape' : 'Pen Path',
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
    this.resetState();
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
    renderCtx.stroke();

    // Rubber-band preview from active last anchor to cursor
    if (this.hoverPos && !this.isDraggingHandle) {
      const last = this.anchors[this.anchors.length - 1];
      renderCtx.save();
      renderCtx.strokeStyle = this.angleGuideDeg !== null ? '#22d3ee' : 'rgba(56, 189, 248, 0.78)';
      renderCtx.setLineDash(this.angleGuideDeg !== null ? [] : [5 * invZoom, 4 * invZoom]);
      renderCtx.lineWidth = 1.5 * invZoom;
      renderCtx.beginPath();
      renderCtx.moveTo(last.pos.x, last.pos.y);
      renderCtx.bezierCurveTo(
        last.pos.x + last.handleOut.x,
        last.pos.y + last.handleOut.y,
        this.hoverPos.x,
        this.hoverPos.y,
        this.hoverPos.x,
        this.hoverPos.y,
      );
      renderCtx.stroke();

      if (this.angleGuideDeg !== null) {
        renderCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        renderCtx.strokeStyle = '#22d3ee';
        renderCtx.lineWidth = 1 * invZoom;
        const badgeW = 34 * invZoom;
        const badgeH = 16 * invZoom;
        const bx = this.hoverPos.x + 10 * invZoom;
        const by = this.hoverPos.y - 22 * invZoom;
        renderCtx.fillRect(bx, by, badgeW, badgeH);
        renderCtx.strokeRect(bx, by, badgeW, badgeH);
        renderCtx.fillStyle = '#67e8f9';
        renderCtx.font = `600 ${10 * invZoom}px Inter, sans-serif`;
        renderCtx.textBaseline = 'middle';
        renderCtx.fillText(`${this.angleGuideDeg}°`, bx + 5 * invZoom, by + badgeH * 0.5);
      }
      renderCtx.restore();
    }

    // Draw anchors & active handles
    for (let i = 0; i < this.anchors.length; i++) {
      const a = this.anchors[i];
      const hOut = vecAdd(a.pos, a.handleOut);
      const hIn = vecAdd(a.pos, a.handleIn);
      renderCtx.strokeStyle = 'rgba(196, 181, 253, 0.85)';
      renderCtx.lineWidth = 1 * invZoom;
      if (Math.hypot(a.handleOut.x, a.handleOut.y) > 0.5) {
        renderCtx.beginPath();
        renderCtx.moveTo(a.pos.x, a.pos.y);
        renderCtx.lineTo(hOut.x, hOut.y);
        renderCtx.stroke();
        renderCtx.fillStyle = '#c4b5fd';
        renderCtx.beginPath();
        renderCtx.arc(hOut.x, hOut.y, 3.2 * invZoom, 0, Math.PI * 2);
        renderCtx.fill();
      }
      if (Math.hypot(a.handleIn.x, a.handleIn.y) > 0.5) {
        renderCtx.beginPath();
        renderCtx.moveTo(a.pos.x, a.pos.y);
        renderCtx.lineTo(hIn.x, hIn.y);
        renderCtx.stroke();
        renderCtx.fillStyle = '#c4b5fd';
        renderCtx.beginPath();
        renderCtx.arc(hIn.x, hIn.y, 3.2 * invZoom, 0, Math.PI * 2);
        renderCtx.fill();
      }

      if (i === 0 && this.closeHover) {
        renderCtx.strokeStyle = '#34d399';
        renderCtx.lineWidth = 2 * invZoom;
        renderCtx.beginPath();
        renderCtx.arc(a.pos.x, a.pos.y, 8 * invZoom, 0, Math.PI * 2);
        renderCtx.stroke();
      }

      renderCtx.fillStyle = i === 0 ? '#a78bfa' : '#ffffff';
      renderCtx.strokeStyle = '#0f172a';
      renderCtx.lineWidth = 1.2 * invZoom;
      const s = 4 * invZoom;
      renderCtx.fillRect(a.pos.x - s, a.pos.y - s, s * 2, s * 2);
      renderCtx.strokeRect(a.pos.x - s, a.pos.y - s, s * 2, s * 2);
    }

    renderCtx.restore();
  }
}
