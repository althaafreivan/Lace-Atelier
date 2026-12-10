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
import {
  applySymmetryTangentLock,
  constrainAngle45,
  type ModifierState,
} from '../interaction/constraints';
import { computeSmartSnap } from '../interaction/smartGuides';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

const DRAG_DEADZONE_PX = 4;

function cloneAnchor(a: BezierAnchor): BezierAnchor {
  return {
    ...a,
    pos: { ...a.pos },
    handleIn: { ...a.handleIn },
    handleOut: { ...a.handleOut },
  };
}

export class PenTool implements ITool {
  public readonly id = 'pen' as const;
  private anchors: BezierAnchor[] = [];
  private redoAnchors: BezierAnchor[] = [];
  private lastCtx: ToolContext | null = null;
  private isDraggingHandle = false;
  private hasExceededDeadzone = false;
  private activePointerId: number | null = null;
  private downScreenPos: Vec2 = { x: 0, y: 0 };
  private lastScreenPos: Vec2 = { x: 0, y: 0 };
  private rawHoverWorld: Vec2 | null = null;
  private hoverPos: Vec2 | null = null;
  private angleGuideDeg: number | null = null;
  private closeHover = false;
  private tangentLockBadgePos: Vec2 | null = null;
  private lastAnchorDragWorld: Vec2 | null = null;

  public onActivate(ctx: ToolContext): void {
    this.lastCtx = ctx;
  }

  public onDeactivate(ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.resetState();
    ctx.setSnapGuides([]);
    ctx.setTelemetry(null);
    ctx.notifyDraftStateChange?.(false);
    ctx.requestRender();
  }

  public isDrafting(): boolean {
    return this.anchors.length > 0;
  }

  public getDraftAnchorCount(): number {
    return this.anchors.length;
  }

  public onUndo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (this.anchors.length === 0) return false;
    this.isDraggingHandle = false;
    this.hasExceededDeadzone = false;
    this.activePointerId = null;
    this.lastAnchorDragWorld = null;
    this.tangentLockBadgePos = null;
    this.angleGuideDeg = null;
    const popped = this.anchors.pop();
    if (popped) {
      this.redoAnchors.push(cloneAnchor(popped));
    }
    if (this.anchors.length === 0) {
      this.closeHover = false;
      activeCtx?.setSnapGuides([]);
      activeCtx?.setTelemetry(null);
      activeCtx?.notifyDraftStateChange?.(false);
    } else {
      this.updateHoverTelemetry(this.hoverPos, activeCtx!);
      activeCtx?.notifyDraftStateChange?.(true);
    }
    activeCtx?.requestRender();
    return true;
  }

  public onRedo(ctx?: ToolContext): boolean {
    const activeCtx = ctx ?? this.lastCtx;
    if (this.redoAnchors.length === 0) return false;
    const restored = this.redoAnchors.pop();
    if (!restored) return false;
    this.anchors.push(cloneAnchor(restored));
    if (activeCtx) {
      this.updateHoverTelemetry(this.hoverPos, activeCtx);
      activeCtx.notifyDraftStateChange?.(this.anchors.length > 0);
      activeCtx.requestRender();
    }
    return true;
  }

  private resetState(): void {
    this.anchors = [];
    this.redoAnchors = [];
    this.isDraggingHandle = false;
    this.hasExceededDeadzone = false;
    this.activePointerId = null;
    this.rawHoverWorld = null;
    this.hoverPos = null;
    this.angleGuideDeg = null;
    this.closeHover = false;
    this.tangentLockBadgePos = null;
    this.lastAnchorDragWorld = null;
    this.lastCtx?.notifyDraftStateChange?.(false);
  }

  private resolveTargetPos(
    worldPos: Vec2,
    shiftKey: boolean,
    bypassSnap: boolean,
    ctx: ToolContext,
  ): { pos: Vec2; angleDeg: number | null; closing: boolean } {
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();

    if (shiftKey && this.anchors.length > 0) {
      const last = this.anchors[this.anchors.length - 1];
      const constrained = constrainAngle45(last.pos, worldPos);
      ctx.setSnapGuides([]);
      return { pos: constrained.point, angleDeg: constrained.angleDeg, closing: false };
    }

    const prevSeg =
      this.anchors.length >= 2
        ? {
            from: this.anchors[this.anchors.length - 2].pos,
            to: this.anchors[this.anchors.length - 1].pos,
          }
        : null;

    const snapRes = computeSmartSnap(worldPos, {
      doc,
      spatialIndex: ctx.spatialIndex,
      snapConfig: ctx.getSnapConfig(),
      zoom: cam.zoom,
      bypassSnap,
      activePathStart: this.anchors.length >= 3 ? this.anchors[0].pos : null,
      prevSegment: prevSeg,
    });
    ctx.setSnapGuides(snapRes.guides);
    return { pos: snapRes.snappedPos, angleDeg: null, closing: snapRes.closing };
  }

  private updateHoverTelemetry(target: Vec2 | null, ctx: ToolContext): void {
    if (!target || this.anchors.length === 0) {
      ctx.setTelemetry(null);
      return;
    }
    const last = this.anchors[this.anchors.length - 1];
    const len = Math.hypot(target.x - last.pos.x, target.y - last.pos.y);
    const deg =
      (((Math.atan2(target.y - last.pos.y, target.x - last.pos.x) * 180) / Math.PI) % 360 +
        360) %
      360;
    ctx.setTelemetry(`L: ${len.toFixed(1)}px · ${deg.toFixed(1)}°`, this.lastScreenPos);
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    this.lastCtx = ctx;
    const cam = ctx.getCamera();
    const mods = ctx.getModifiers();
    const shift = e.shiftKey || mods.shift;
    const bypass = e.ctrlKey || e.metaKey || mods.ctrl || mods.meta;
    this.lastScreenPos = e.screenPos;

    // Retract outgoing handle on clicking active last anchor (SPEC_V2_OVERHAUL §A.2.2)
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

    const resolved = this.resolveTargetPos(e.worldPos, shift, bypass, ctx);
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
    this.redoAnchors = [];
    this.isDraggingHandle = true;
    this.hasExceededDeadzone = false;
    this.activePointerId = e.pointerId;
    this.downScreenPos = e.screenPos;
    this.lastAnchorDragWorld = e.worldPos;
    this.hoverPos = resolved.pos;
    this.angleGuideDeg = resolved.angleDeg;
    this.tangentLockBadgePos = null;
    ctx.notifyDraftStateChange?.(true);
    ctx.capturePointer(e.pointerId);
    ctx.requestRender();
  }

  private updateActiveHandleDrag(
    worldPos: Vec2,
    shift: boolean,
    alt: boolean,
    space: boolean,
    ctx: ToolContext,
  ): void {
    const cur = this.anchors[this.anchors.length - 1];
    if (space && this.lastAnchorDragWorld) {
      const delta = vecSub(worldPos, this.lastAnchorDragWorld);
      cur.pos = vecAdd(cur.pos, delta);
      this.lastAnchorDragWorld = worldPos;
      this.tangentLockBadgePos = null;
      return;
    }

    let target = worldPos;
    if (shift) {
      const c = constrainAngle45(cur.pos, target);
      target = c.point;
      this.angleGuideDeg = c.angleDeg;
    } else {
      this.angleGuideDeg = null;
    }

    const doc = ctx.store.getDocument();
    const rawHandleOut = vecSub(target, cur.pos);
    const symLock = applySymmetryTangentLock(
      cur.pos,
      rawHandleOut,
      doc.symmetry.mode,
      doc.tileWidth,
      doc.tileHeight,
    );
    const handleOut = symLock.handle;
    this.tangentLockBadgePos = symLock.locked ? vecAdd(cur.pos, handleOut) : null;

    cur.handleOut = handleOut;
    if (alt) {
      cur.mode = 'corner';
    } else {
      cur.mode = 'mirrored';
      cur.handleIn = { x: -handleOut.x, y: -handleOut.y };
    }
    this.lastAnchorDragWorld = worldPos;

    const hLen = Math.hypot(handleOut.x, handleOut.y);
    const hDeg =
      (((Math.atan2(handleOut.y, handleOut.x) * 180) / Math.PI) % 360 + 360) % 360;
    ctx.setTelemetry(`L: ${hLen.toFixed(1)}px · ${hDeg.toFixed(1)}°`, this.lastScreenPos);
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.lastCtx = ctx;
    this.rawHoverWorld = e.worldPos;
    this.lastScreenPos = e.screenPos;
    const mods = ctx.getModifiers();
    const shift = e.shiftKey || mods.shift;
    const alt = e.altKey || mods.alt;
    const bypass = e.ctrlKey || e.metaKey || mods.ctrl || mods.meta;

    if (this.isDraggingHandle && e.pointerId === this.activePointerId && this.anchors.length > 0) {
      const screenMove = Math.hypot(
        e.screenPos.x - this.downScreenPos.x,
        e.screenPos.y - this.downScreenPos.y,
      );
      if (!this.hasExceededDeadzone && screenMove < DRAG_DEADZONE_PX) {
        return;
      }
      this.hasExceededDeadzone = true;
      this.updateActiveHandleDrag(e.worldPos, shift, alt, mods.space, ctx);
      ctx.requestRender();
      return;
    }

    const resolved = this.resolveTargetPos(e.worldPos, shift, bypass, ctx);
    this.hoverPos = resolved.pos;
    this.angleGuideDeg = resolved.angleDeg;
    this.closeHover = resolved.closing;
    this.tangentLockBadgePos = null;
    this.updateHoverTelemetry(resolved.pos, ctx);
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
      this.tangentLockBadgePos = null;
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
    const bypass = mods.ctrl || mods.meta;

    if (this.isDraggingHandle && this.hasExceededDeadzone) {
      this.updateActiveHandleDrag(world, mods.shift, mods.alt, mods.space, ctx);
    } else if (!this.isDraggingHandle) {
      const resolved = this.resolveTargetPos(world, mods.shift, bypass, ctx);
      this.hoverPos = resolved.pos;
      this.angleGuideDeg = resolved.angleDeg;
      this.closeHover = resolved.closing;
      this.updateHoverTelemetry(resolved.pos, ctx);
    }
    ctx.requestRender();
  }

  public onDoubleClick(_e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.anchors.length >= 2) {
      this.commitPath(ctx, false);
    }
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    this.lastCtx = ctx;
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (this.anchors.length >= 2) {
        this.commitPath(ctx, false);
        return true;
      }
      if (this.anchors.length > 0) {
        this.resetState();
        ctx.setSnapGuides([]);
        ctx.setTelemetry(null);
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
    ctx.setTelemetry(null);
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
      renderCtx.strokeStyle =
        this.angleGuideDeg !== null ? '#22d3ee' : 'rgba(56, 189, 248, 0.78)';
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

    if (this.tangentLockBadgePos) {
      const bx = this.tangentLockBadgePos.x + 8 * invZoom;
      const by = this.tangentLockBadgePos.y - 18 * invZoom;
      renderCtx.fillStyle = 'rgba(232, 121, 249, 0.92)';
      renderCtx.fillRect(bx, by, 16 * invZoom, 14 * invZoom);
      renderCtx.fillStyle = '#0f172a';
      renderCtx.font = `700 ${10 * invZoom}px Inter, sans-serif`;
      renderCtx.textBaseline = 'middle';
      renderCtx.fillText('⊥', bx + 4 * invZoom, by + 7 * invZoom);
    }

    renderCtx.restore();
  }
}
