import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type Camera2D,
  type PathNode,
  type Vec2,
} from '../document/schema';
import {
  fitCubicBeziersSchneider,
  PulledStringStabilizer,
  simplifyRDP,
} from '../geometry/stabilizer';
import { buildLineAnchors, constrainAngle15, type ModifierState } from './constraints';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

export class BrushTool implements ITool {
  public readonly id = 'brush' as const;
  private stabilizer = new PulledStringStabilizer(18);
  private strokePoints: Vec2[] = [];
  private straightStart: Vec2 | null = null;
  private straightEnd: Vec2 | null = null;
  private cursorPos: Vec2 | null = null;
  private activePointerId: number | null = null;

  public setStabilizerRadius(radiusPx: number): void {
    this.stabilizer.setRadius(radiusPx);
  }

  public getStabilizerRadius(): number {
    return this.stabilizer.getRadius();
  }

  public onDeactivate(ctx: ToolContext): void {
    this.strokePoints = [];
    this.straightStart = null;
    this.straightEnd = null;
    this.activePointerId = null;
    this.cursorPos = null;
    ctx.requestRender();
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    this.activePointerId = e.pointerId;
    this.cursorPos = e.worldPos;
    this.stabilizer.reset(e.worldPos);
    const shift = e.shiftKey || ctx.getModifiers().shift;
    if (shift) {
      this.straightStart = { ...e.worldPos };
      this.straightEnd = { ...e.worldPos };
      this.strokePoints = [];
    } else {
      this.straightStart = null;
      this.straightEnd = null;
      this.strokePoints = [{ ...e.worldPos }];
    }
    ctx.capturePointer(e.pointerId);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.cursorPos = e.worldPos;
    if (this.activePointerId === e.pointerId) {
      const shift = e.shiftKey || ctx.getModifiers().shift;
      if (this.straightStart && shift) {
        this.straightEnd = constrainAngle15(this.straightStart, e.worldPos).point;
      } else {
        if (this.straightStart) {
          // Switched out of Shift mid-stroke: seed freehand from straightEnd
          this.strokePoints = [this.straightStart, this.straightEnd ?? e.worldPos];
          this.stabilizer.reset(this.straightEnd ?? e.worldPos);
          this.straightStart = null;
          this.straightEnd = null;
        }
        const nextPt = this.stabilizer.step(e.worldPos);
        const last = this.strokePoints[this.strokePoints.length - 1];
        if (!last || Math.hypot(nextPt.x - last.x, nextPt.y - last.y) >= 1.5) {
          this.strokePoints.push(nextPt);
        }
      }
    }
    ctx.requestRender();
  }

  public onModifiersChange(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    if (this.activePointerId === null || !this.straightStart) return;
    const pos = lastWorldPos ?? this.cursorPos;
    if (mods.shift && pos) {
      this.straightEnd = constrainAngle15(this.straightStart, pos).point;
      ctx.requestRender();
    }
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.activePointerId !== e.pointerId) return;
    ctx.releasePointer(e.pointerId);
    this.activePointerId = null;

    if (this.straightStart && this.straightEnd) {
      if (Math.hypot(this.straightEnd.x - this.straightStart.x, this.straightEnd.y - this.straightStart.y) >= 3) {
        const selBefore = ctx.getSelectedIds();
        const node: PathNode = {
          id: createNodeId('path'),
          type: 'path',
          name: 'Brush Line',
          parentId: null,
          visible: true,
          locked: false,
          booleanOp: 'add',
          transform: createIdentityTransform(0, 0),
          style: createDefaultStyle({
            fillEnabled: false,
            strokeEnabled: true,
            strokeWidth: 7,
          }),
          closed: false,
          anchors: buildLineAnchors(this.straightStart, this.straightEnd),
        };
        ctx.store.execute(
          'Draw Brush Line',
          selBefore,
          (draft) => {
            draft.nodes[node.id] = node;
            draft.rootIds.push(node.id);
          },
          [node.id],
        );
        ctx.setSelectedIds([node.id]);
      }
      this.straightStart = null;
      this.straightEnd = null;
      ctx.requestRender();
      return;
    }

    if (this.strokePoints.length >= 2) {
      const simplified = simplifyRDP(this.strokePoints, 1.5);
      const anchors = fitCubicBeziersSchneider(simplified, 2.0, 60);
      if (anchors.length >= 2) {
        const selBefore = ctx.getSelectedIds();
        const node: PathNode = {
          id: createNodeId('path'),
          type: 'path',
          name: 'Brush Stroke',
          parentId: null,
          visible: true,
          locked: false,
          booleanOp: 'add',
          transform: createIdentityTransform(0, 0),
          style: createDefaultStyle({
            fillEnabled: false,
            strokeEnabled: true,
            strokeWidth: 7,
          }),
          closed: false,
          anchors,
        };
        ctx.store.execute(
          'Draw Brush Stroke',
          selBefore,
          (draft) => {
            draft.nodes[node.id] = node;
            draft.rootIds.push(node.id);
          },
          [node.id],
        );
        ctx.setSelectedIds([node.id]);
      }
    }

    this.strokePoints = [];
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    const invZoom = 1 / camera.zoom;
    renderCtx.save();

    if (this.straightStart && this.straightEnd) {
      renderCtx.strokeStyle = '#22d3ee';
      renderCtx.lineWidth = 3 * invZoom;
      renderCtx.lineCap = 'round';
      renderCtx.beginPath();
      renderCtx.moveTo(this.straightStart.x, this.straightStart.y);
      renderCtx.lineTo(this.straightEnd.x, this.straightEnd.y);
      renderCtx.stroke();
    } else if (this.strokePoints.length >= 2) {
      renderCtx.strokeStyle = '#f5f0e6';
      renderCtx.lineWidth = 3 * invZoom;
      renderCtx.lineCap = 'round';
      renderCtx.lineJoin = 'round';
      renderCtx.beginPath();
      renderCtx.moveTo(this.strokePoints[0].x, this.strokePoints[0].y);
      for (let i = 1; i < this.strokePoints.length; i++) {
        renderCtx.lineTo(this.strokePoints[i].x, this.strokePoints[i].y);
      }
      renderCtx.stroke();
    }

    if (this.cursorPos) {
      const r = this.stabilizer.getRadius();
      renderCtx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      renderCtx.lineWidth = 1.25 * invZoom;
      renderCtx.beginPath();
      renderCtx.arc(this.cursorPos.x, this.cursorPos.y, r, 0, Math.PI * 2);
      renderCtx.stroke();

      const brushPos = this.stabilizer.getBrushPos();
      if (this.activePointerId !== null && !this.straightStart && brushPos) {
        renderCtx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        renderCtx.beginPath();
        renderCtx.moveTo(this.cursorPos.x, this.cursorPos.y);
        renderCtx.lineTo(brushPos.x, brushPos.y);
        renderCtx.stroke();
      }
    }

    renderCtx.restore();
  }
}
