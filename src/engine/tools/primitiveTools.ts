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
  buildRectAnchors,
  computePrimitiveBounds,
  constrainAngle45,
  type ModifierState,
} from './constraints';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

abstract class BasePrimitiveTool implements ITool {
  public abstract readonly id: ActiveTool;
  protected dragging = false;
  protected pointerId: number | null = null;
  protected startWorld: Vec2 = { x: 0, y: 0 };
  protected currentWorld: Vec2 = { x: 0, y: 0 };
  protected shiftActive = false;
  protected altActive = false;

  public onDeactivate(ctx: ToolContext): void {
    this.dragging = false;
    this.pointerId = null;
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
    this.startWorld = snap.snappedPos;
    this.currentWorld = snap.snappedPos;
    this.shiftActive = e.shiftKey || ctx.getModifiers().shift;
    this.altActive = e.altKey || ctx.getModifiers().alt;
    this.dragging = true;
    this.pointerId = e.pointerId;
    ctx.capturePointer(e.pointerId);
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const mods = ctx.getModifiers();
    this.shiftActive = e.shiftKey || mods.shift;
    this.altActive = e.altKey || mods.alt;

    if (!this.shiftActive) {
      const snap = ctx.spatialIndex.findSnapTargets(
        e.worldPos,
        doc,
        ctx.getSnapConfig(),
        8 / cam.zoom,
      );
      ctx.setSnapGuides(snap.guides);
      this.currentWorld = snap.snappedPos;
    } else {
      ctx.setSnapGuides([]);
      this.currentWorld = e.worldPos;
    }
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    ctx.releasePointer(e.pointerId);
    this.dragging = false;
    this.pointerId = null;
    ctx.setSnapGuides([]);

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
    ctx.requestRender();
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.key === 'Escape' && this.dragging) {
      this.dragging = false;
      this.pointerId = null;
      ctx.setSnapGuides([]);
      ctx.requestRender();
      return true;
    }
    return false;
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

    const len = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
    const label = angleDeg !== null ? `${len}px · ${angleDeg}°` : `${len}px`;
    renderCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    renderCtx.strokeStyle = '#38bdf8';
    renderCtx.lineWidth = 1 * invZoom;
    const bx = b.x + 10 * invZoom;
    const by = b.y - 22 * invZoom;
    const w = (label.length * 6.5 + 10) * invZoom;
    const h = 16 * invZoom;
    renderCtx.fillRect(bx, by, w, h);
    renderCtx.strokeRect(bx, by, w, h);
    renderCtx.fillStyle = '#bae6fd';
    renderCtx.font = `600 ${10 * invZoom}px Inter, sans-serif`;
    renderCtx.textBaseline = 'middle';
    renderCtx.fillText(label, bx + 5 * invZoom, by + h * 0.5);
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
      anchors: buildRectAnchors(bounds.x, bounds.y, bounds.width, bounds.height),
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

    const label = `${Math.round(b.width)} × ${Math.round(b.height)}`;
    const bx = b.x + b.width + 8 * invZoom;
    const by = b.y + b.height + 6 * invZoom;
    renderCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    renderCtx.fillRect(bx, by, (label.length * 6.5 + 10) * invZoom, 16 * invZoom);
    renderCtx.fillStyle = '#bae6fd';
    renderCtx.font = `600 ${10 * invZoom}px Inter, sans-serif`;
    renderCtx.textBaseline = 'middle';
    renderCtx.fillText(label, bx + 5 * invZoom, by + 8 * invZoom);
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
    renderCtx.fillStyle = 'rgba(167, 139, 250, 0.16)';
    renderCtx.strokeStyle = '#a78bfa';
    renderCtx.lineWidth = 1.75 * invZoom;
    renderCtx.beginPath();
    renderCtx.ellipse(b.cx, b.cy, Math.max(0.5, b.rx), Math.max(0.5, b.ry), 0, 0, Math.PI * 2);
    renderCtx.fill();
    renderCtx.stroke();

    const label = `${Math.round(b.width)} × ${Math.round(b.height)}`;
    const bx = b.cx + b.rx + 8 * invZoom;
    const by = b.cy + b.ry + 6 * invZoom;
    renderCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    renderCtx.fillRect(bx, by, (label.length * 6.5 + 10) * invZoom, 16 * invZoom);
    renderCtx.fillStyle = '#ddd6fe';
    renderCtx.font = `600 ${10 * invZoom}px Inter, sans-serif`;
    renderCtx.textBaseline = 'middle';
    renderCtx.fillText(label, bx + 5 * invZoom, by + 8 * invZoom);
    renderCtx.restore();
  }
}
