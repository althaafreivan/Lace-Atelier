import type { Camera2D, NodeId, PathNode, Vec2 } from '../document/schema';
import { buildArcLengthLUT, sampleAtArcLength } from '../geometry/pathSampler';
import { applyMatrixToPoint, getNodeWorldMatrix, invertMatrix } from '../geometry/transform';
import { getPresetWidthProfile, upsertWidthProfilePoint } from '../geometry/widthProfile';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

interface WidthHover {
  nodeId: NodeId;
  t: number;
  worldPos: Vec2;
  worldNormal: Vec2;
  width: number;
}

export class WidthTool implements ITool {
  public readonly id = 'width' as const;
  private hover: WidthHover | null = null;
  private dragState: {
    pointerId: number;
    nodeId: NodeId;
    t: number;
    worldPos: Vec2;
    worldNormal: Vec2;
  } | null = null;

  public onDeactivate(ctx: ToolContext): void {
    this.hover = null;
    this.dragState = null;
    ctx.setTelemetry(null);
    ctx.requestRender();
  }

  private findHover(worldPos: Vec2, ctx: ToolContext): WidthHover | null {
    const doc = ctx.store.getDocument();
    const cam = ctx.getCamera();
    const thresh = 16 / Math.max(0.1, cam.zoom);

    const candidateIds =
      ctx.getSelectedIds().length > 0 ? ctx.getSelectedIds() : [...doc.rootIds].reverse();

    let best: { hover: WidthHover; dist: number } | null = null;
    for (const id of candidateIds) {
      const node = doc.nodes[id];
      if (!node || node.type !== 'path' || node.locked || !node.visible || node.anchors.length < 2) {
        continue;
      }
      const m = getNodeWorldMatrix(node, doc.nodes);
      const inv = invertMatrix(m);
      if (!inv) continue;
      const localQuery = applyMatrixToPoint(inv, worldPos);
      const lut = buildArcLengthLUT(node.anchors, node.closed, 24);
      if (lut.totalLength < 1) continue;

      const steps = Math.max(24, Math.min(80, Math.ceil(lut.totalLength / 8)));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const sample = sampleAtArcLength(lut, t * lut.totalLength);
        if (!sample) continue;
        const d = Math.hypot(localQuery.x - sample.pos.x, localQuery.y - sample.pos.y);
        if (d <= thresh + node.style.strokeWidth && (!best || d < best.dist)) {
          const wp = applyMatrixToPoint(m, sample.pos);
          const wnPt = applyMatrixToPoint(m, {
            x: sample.pos.x + sample.normal.x,
            y: sample.pos.y + sample.normal.y,
          });
          const nx = wnPt.x - wp.x;
          const ny = wnPt.y - wp.y;
          const nLen = Math.hypot(nx, ny) || 1;
          best = {
            dist: d,
            hover: {
              nodeId: node.id,
              t,
              worldPos: wp,
              worldNormal: { x: nx / nLen, y: ny / nLen },
              width: node.style.strokeWidth,
            },
          };
        }
      }
    }
    return best?.hover ?? null;
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const hit = this.findHover(e.worldPos, ctx);
    if (!hit) return;

    const selBefore = ctx.getSelectedIds();
    ctx.setSelectedIds([hit.nodeId]);
    ctx.capturePointer(e.pointerId);
    ctx.store.beginTransaction('Edit Variable Width', selBefore, `width:${hit.nodeId}`);
    this.dragState = {
      pointerId: e.pointerId,
      nodeId: hit.nodeId,
      t: hit.t,
      worldPos: hit.worldPos,
      worldNormal: hit.worldNormal,
    };
    this.hover = hit;
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.dragState && e.pointerId === this.dragState.pointerId) {
      const dist = Math.hypot(
        e.worldPos.x - this.dragState.worldPos.x,
        e.worldPos.y - this.dragState.worldPos.y,
      );
      const nextWidth = Math.max(0.8, dist * 2);
      const targetT = this.dragState.t;
      const targetNodeId = this.dragState.nodeId;

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[targetNodeId] as PathNode | undefined;
        if (!dn || dn.type !== 'path') return;
        const baseProfile =
          dn.widthProfile && dn.widthProfile.length > 0
            ? dn.widthProfile
            : getPresetWidthProfile('uniform', dn.style.strokeWidth);
        dn.widthProfile = upsertWidthProfilePoint(baseProfile, targetT, nextWidth);
        dn.taperPreset = 'custom';
        dn.style.strokeEnabled = true;
      });
      this.hover = {
        nodeId: targetNodeId,
        t: targetT,
        worldPos: this.dragState.worldPos,
        worldNormal: this.dragState.worldNormal,
        width: nextWidth,
      };
      ctx.setTelemetry(`W: ${nextWidth.toFixed(1)}px`, e.screenPos);
      ctx.requestRender();
      return;
    }

    this.hover = this.findHover(e.worldPos, ctx);
    ctx.requestRender();
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
    ctx.releasePointer(e.pointerId);
    if (ctx.store.getHistoryManager().isTransactionActive()) {
      ctx.store.commitTransaction(ctx.getSelectedIds());
    }
    this.dragState = null;
    ctx.setTelemetry(null);
    ctx.requestRender();
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    if (!this.hover) return;
    const invZoom = 1 / camera.zoom;
    const { worldPos, worldNormal, width } = this.hover;
    const half = width * 0.5;
    const a = { x: worldPos.x + worldNormal.x * half, y: worldPos.y + worldNormal.y * half };
    const b = { x: worldPos.x - worldNormal.x * half, y: worldPos.y - worldNormal.y * half };

    renderCtx.save();
    renderCtx.strokeStyle = '#38bdf8';
    renderCtx.lineWidth = 1.5 * invZoom;
    renderCtx.beginPath();
    renderCtx.moveTo(a.x, a.y);
    renderCtx.lineTo(b.x, b.y);
    renderCtx.stroke();

    for (const p of [a, b]) {
      renderCtx.fillStyle = '#22d3ee';
      renderCtx.beginPath();
      renderCtx.arc(p.x, p.y, 4 * invZoom, 0, Math.PI * 2);
      renderCtx.fill();
    }
    renderCtx.restore();
  }
}
