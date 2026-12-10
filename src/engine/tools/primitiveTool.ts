import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type ActiveTool,
  type Camera2D,
  type PathNode,
  type Vec2,
} from '../document/schema';
import {
  buildEllipseAnchors,
  buildLineAnchors,
  buildPetalAnchors,
  buildRectAnchors,
  computePrimitiveBounds,
  constrainAngle45,
  type ModifierState,
} from '../interaction/constraints';
import { computeSmartSnap } from '../interaction/smartGuides';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

abstract class BasePrimitiveTool implements ITool {
  public abstract readonly id: ActiveTool;
  protected dragging = false;
  protected pointerId: number | null = null;
  protected startWorld: Vec2 = { x: 0, y: 0 };
  protected currentWorld: Vec2 = { x: 0, y: 0 };
  protected lastScreenPos: Vec2 = { x: 0, y: 0 };
  protected shiftActive = false;
  protected altActive = false;

  public onDeactivate(ctx: ToolContext): void {
    this.dragging = false;
    this.pointerId = null;
    ctx.setSnapGuides([]);
    ctx.setTelemetry(null);
    ctx.requestRender();
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const mods = ctx.getModifiers();
    const bypass = e.ctrlKey || e.metaKey || mods.ctrl || mods.meta;
    const snap = computeSmartSnap(e.worldPos, {
      doc,
      spatialIndex: ctx.spatialIndex,
      snapConfig: ctx.getSnapConfig(),
      zoom: cam.zoom,
      bypassSnap: bypass,
    });
    ctx.setSnapGuides(snap.guides);
    this.startWorld = snap.snappedPos;
    this.currentWorld = snap.snappedPos;
    this.lastScreenPos = e.screenPos;
    this.shiftActive = e.shiftKey || mods.shift;
    this.altActive = e.altKey || mods.alt;
    this.dragging = true;
    this.pointerId = e.pointerId;
    ctx.capturePointer(e.pointerId);
    this.updateTelemetry(ctx);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const mods = ctx.getModifiers();
    this.shiftActive = e.shiftKey || mods.shift;
    this.altActive = e.altKey || mods.alt;
    this.lastScreenPos = e.screenPos;
    const bypass = e.ctrlKey || e.metaKey || mods.ctrl || mods.meta;

    if (!this.shiftActive) {
      const snap = computeSmartSnap(e.worldPos, {
        doc,
        spatialIndex: ctx.spatialIndex,
        snapConfig: ctx.getSnapConfig(),
        zoom: cam.zoom,
        bypassSnap: bypass,
      });
      ctx.setSnapGuides(snap.guides);
      this.currentWorld = snap.snappedPos;
    } else {
      ctx.setSnapGuides([]);
      this.currentWorld = e.worldPos;
    }
    this.updateTelemetry(ctx);
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    ctx.releasePointer(e.pointerId);
    this.dragging = false;
    this.pointerId = null;
    ctx.setSnapGuides([]);
    ctx.setTelemetry(null);

    const mods = ctx.getModifiers();
    this.shiftActive = e.shiftKey || mods.shift;
    this.altActive = e.altKey || mods.alt;
    this.commitShape(ctx);
    ctx.requestRender();
  }

  public onModifiersChange(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    if (!this.dragging) return;
    this.shiftActive = mods.shift;
    this.altActive = mods.alt;
    if (lastWorldPos) {
      this.currentWorld = lastWorldPos;
    }
    this.updateTelemetry(ctx);
    ctx.requestRender();
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.key === 'Escape' && this.dragging) {
      this.dragging = false;
      this.pointerId = null;
      ctx.setSnapGuides([]);
      ctx.setTelemetry(null);
      ctx.requestRender();
      return true;
    }
    return false;
  }

  protected updateTelemetry(ctx: ToolContext): void {
    const b = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );
    ctx.setTelemetry(`W: ${b.width.toFixed(1)} × H: ${b.height.toFixed(1)}`, this.lastScreenPos);
  }

  protected abstract commitShape(ctx: ToolContext): void;
  public abstract renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void;
}

export class LineTool extends BasePrimitiveTool {
  public readonly id = 'line' as const;

  private getEndpoints(): { a: Vec2; b: Vec2; angleDeg: number | null } {
    let b = this.currentWorld;
    let angleDeg: number | null = null;
    if (this.shiftActive) {
      const c = constrainAngle45(this.startWorld, b);
      b = c.point;
      angleDeg = c.angleDeg;
    }
    if (this.altActive) {
      const dx = b.x - this.startWorld.x;
      const dy = b.y - this.startWorld.y;
      return {
        a: { x: this.startWorld.x - dx, y: this.startWorld.y - dy },
        b: { x: this.startWorld.x + dx, y: this.startWorld.y + dy },
        angleDeg,
      };
    }
    return { a: this.startWorld, b, angleDeg };
  }

  protected override updateTelemetry(ctx: ToolContext): void {
    const { a, b } = this.getEndpoints();
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const deg = (((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 360 + 360) % 360;
    ctx.setTelemetry(`L: ${len.toFixed(1)}px · ${deg.toFixed(1)}°`, this.lastScreenPos);
  }

  protected commitShape(ctx: ToolContext): void {
    const { a, b } = this.getEndpoints();
    if (Math.hypot(b.x - a.x, b.y - a.y) < 3) return;

    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: 'Line Segment',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: false,
        strokeEnabled: true,
        strokeWidth: 8,
      }),
      closed: false,
      anchors: buildLineAnchors(a, b),
    };

    ctx.store.execute(
      'Draw Line',
      selBefore,
      (draft) => {
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
      },
      [node.id],
    );
    ctx.setSelectedIds([node.id]);
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (!this.dragging) return;
    const invZoom = 1 / camera.zoom;
    const { a, b, angleDeg } = this.getEndpoints();

    renderCtx.save();
    renderCtx.strokeStyle = angleDeg !== null ? '#22d3ee' : '#38bdf8';
    renderCtx.lineWidth = 2 * invZoom;
    renderCtx.beginPath();
    renderCtx.moveTo(a.x, a.y);
    renderCtx.lineTo(b.x, b.y);
    renderCtx.stroke();
    renderCtx.restore();
  }
}

export class RectTool extends BasePrimitiveTool {
  public readonly id = 'rect' as const;

  protected commitShape(ctx: ToolContext): void {
    const bounds = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );
    if (bounds.width < 3 || bounds.height < 3) return;

    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: this.shiftActive ? 'Square' : 'Rectangle',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: true,
        strokeEnabled: true,
        strokeWidth: 4,
      }),
      closed: true,
      cornerRadius: 0,
      anchors: buildRectAnchors(bounds.x, bounds.y, bounds.width, bounds.height, 0),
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
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (!this.dragging) return;
    const invZoom = 1 / camera.zoom;
    const b = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );

    renderCtx.save();
    renderCtx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    renderCtx.strokeStyle = '#38bdf8';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.fillRect(b.x, b.y, b.width, b.height);
    renderCtx.strokeRect(b.x, b.y, b.width, b.height);
    renderCtx.restore();
  }
}

export class EllipseTool extends BasePrimitiveTool {
  public readonly id = 'ellipse' as const;

  protected commitShape(ctx: ToolContext): void {
    const bounds = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );
    if (bounds.rx < 2 || bounds.ry < 2) return;

    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: this.shiftActive ? 'Circle / Eyelet' : 'Ellipse',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: true,
        strokeEnabled: true,
        strokeWidth: 4,
      }),
      closed: true,
      anchors: buildEllipseAnchors(bounds.cx, bounds.cy, bounds.rx, bounds.ry),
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
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (!this.dragging) return;
    const invZoom = 1 / camera.zoom;
    const b = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );

    renderCtx.save();
    renderCtx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    renderCtx.strokeStyle = '#38bdf8';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.beginPath();
    renderCtx.ellipse(b.cx, b.cy, Math.max(0.5, b.rx), Math.max(0.5, b.ry), 0, 0, Math.PI * 2);
    renderCtx.fill();
    renderCtx.stroke();
    renderCtx.restore();
  }
}

export class PetalTool extends BasePrimitiveTool {
  public readonly id = 'petal' as const;

  protected commitShape(ctx: ToolContext): void {
    const bounds = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );
    if (bounds.width < 3 || bounds.height < 3) return;

    const selBefore = ctx.getSelectedIds();
    const node: PathNode = {
      id: createNodeId('path'),
      type: 'path',
      name: 'Lace Petal',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: true,
        strokeEnabled: true,
        strokeWidth: 4,
        elevation: 0.85,
      }),
      closed: true,
      anchors: buildPetalAnchors(bounds.x, bounds.y, bounds.width, bounds.height),
    };

    ctx.store.execute(
      'Draw Lace Petal',
      selBefore,
      (draft) => {
        draft.nodes[node.id] = node;
        draft.rootIds.push(node.id);
      },
      [node.id],
    );
    ctx.setSelectedIds([node.id]);
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (!this.dragging) return;
    const invZoom = 1 / camera.zoom;
    const b = computePrimitiveBounds(
      this.startWorld,
      this.currentWorld,
      this.shiftActive,
      this.altActive,
    );
    const anchors = buildPetalAnchors(b.x, b.y, Math.max(1, b.width), Math.max(1, b.height));

    renderCtx.save();
    renderCtx.fillStyle = 'rgba(232, 121, 249, 0.14)';
    renderCtx.strokeStyle = '#e879f9';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.beginPath();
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
    const last = anchors[anchors.length - 1];
    const first = anchors[0];
    renderCtx.bezierCurveTo(
      last.pos.x + last.handleOut.x,
      last.pos.y + last.handleOut.y,
      first.pos.x + first.handleIn.x,
      first.pos.y + first.handleIn.y,
      first.pos.x,
      first.pos.y,
    );
    renderCtx.closePath();
    renderCtx.fill();
    renderCtx.stroke();
    renderCtx.restore();
  }
}
