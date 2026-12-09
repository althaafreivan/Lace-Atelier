import type { ActiveTool, Camera2D, NodeId, PathNode, Transform2D, Vec2 } from '../document/schema';
import {
  applyAnchorHandleMode,
  directSegmentDrag,
  getSegmentControlPoints,
  healDeletedAnchor,
  insertAnchorOnSubPath,
  vecAdd,
  vecSub,
} from '../geometry/bezierMath';
import { getBBoxForNodes } from '../geometry/spatialIndex';
import {
  applyMatrixToPoint,
  getNodeWorldMatrix,
  invertMatrix,
  isEmptyBBox,
  type BBox,
} from '../geometry/transform';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

type SelectDragState =
  | { kind: 'none' }
  | {
      kind: 'marquee';
      startWorld: Vec2;
      pointerId: number;
      additive: boolean;
    }
  | {
      kind: 'move';
      startWorld: Vec2;
      pointerId: number;
      initialTransforms: Record<NodeId, { x: number; y: number }>;
    }
  | {
      kind: 'scale';
      pointerId: number;
      anchorCorner: Vec2;
      startBox: BBox;
      handleCorner: 'nw' | 'ne' | 'se' | 'sw';
      initialTransforms: Record<NodeId, Transform2D>;
    }
  | {
      kind: 'rotate';
      pointerId: number;
      center: Vec2;
      startAngle: number;
      initialTransforms: Record<NodeId, Transform2D>;
    }
  | {
      kind: 'anchor';
      pointerId: number;
      nodeId: NodeId;
      subPathIndex: number;
      anchorIndex: number;
      startWorld: Vec2;
      origPos: Vec2;
    }
  | {
      kind: 'handle';
      pointerId: number;
      nodeId: NodeId;
      subPathIndex: number;
      anchorIndex: number;
      part: 'handleIn' | 'handleOut';
      origAnchorPos: Vec2;
    }
  | {
      kind: 'segment';
      pointerId: number;
      nodeId: NodeId;
      subPathIndex: number;
      segmentIndex: number;
      tStar: number;
      startWorld: Vec2;
      p1OrigLocal: Vec2;
      p2OrigLocal: Vec2;
    };

function getSubPathRef(
  node: PathNode,
  subPathIndex: number,
): { closed: boolean; anchors: PathNode['anchors'] } | null {
  if (subPathIndex === 0) return node;
  return node.subPaths?.[subPathIndex - 1] ?? null;
}

export class SelectTool implements ITool {
  public readonly id: ActiveTool;
  private drag: SelectDragState = { kind: 'none' };

  constructor(mode: 'select' | 'node-edit' = 'select') {
    this.id = mode;
  }

  public onDeactivate(ctx: ToolContext): void {
    if (ctx.store.getHistoryManager().isTransactionActive()) {
      ctx.store.abortTransaction();
    }
    this.drag = { kind: 'none' };
    ctx.setMarqueeRect(null);
    ctx.setSnapGuides([]);
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const hitRadius = 9 / cam.zoom;
    const doc = ctx.store.getDocument();
    const selectedIds = ctx.getSelectedIds();

    if (this.id === 'node-edit') {
      // 1. Check anchor or handle hit on currently selected nodes
      const anchorHit = ctx.spatialIndex.hitTestAnchorOrHandle(
        doc,
        selectedIds,
        e.worldPos,
        hitRadius,
      );
      if (anchorHit) {
        const node = doc.nodes[anchorHit.nodeId];
        if (!node || node.type !== 'path' || node.locked) return;
        const sp = getSubPathRef(node, anchorHit.subPathIndex);
        if (!sp) return;
        const anchor = sp.anchors[anchorHit.anchorIndex];
        if (!anchor) return;

        ctx.setSelectedAnchorIds([anchor.id]);
        ctx.capturePointer(e.pointerId);

        if (anchorHit.part === 'anchor') {
          ctx.store.beginTransaction('Move Anchor', selectedIds, `anc:${anchor.id}`);
          this.drag = {
            kind: 'anchor',
            pointerId: e.pointerId,
            nodeId: node.id,
            subPathIndex: anchorHit.subPathIndex,
            anchorIndex: anchorHit.anchorIndex,
            startWorld: e.worldPos,
            origPos: { ...anchor.pos },
          };
        } else {
          ctx.store.beginTransaction('Adjust Handle', selectedIds, `hdl:${anchor.id}:${anchorHit.part}`);
          this.drag = {
            kind: 'handle',
            pointerId: e.pointerId,
            nodeId: node.id,
            subPathIndex: anchorHit.subPathIndex,
            anchorIndex: anchorHit.anchorIndex,
            part: anchorHit.part,
            origAnchorPos: { ...anchor.pos },
          };
        }
        ctx.requestRender();
        return;
      }

      // 2. Check segment hit for Direct Segment Dragging (SPEC.md §3.3)
      for (const selId of selectedIds) {
        const node = doc.nodes[selId];
        if (!node || node.type !== 'path' || node.locked) continue;
        const segHit = ctx.spatialIndex.hitTestSegment(doc, node, e.worldPos, hitRadius);
        if (segHit) {
          const sp = getSubPathRef(node, segHit.subPathIndex);
          if (!sp) continue;
          const [p0, p1, p2, p3] = getSegmentControlPoints(
            sp.anchors,
            segHit.segmentIndex,
            sp.closed,
          );
          void p0;
          void p3;
          ctx.capturePointer(e.pointerId);
          ctx.store.beginTransaction(
            'Drag Curve Segment',
            selectedIds,
            `seg:${node.id}:${segHit.segmentIndex}`,
          );
          this.drag = {
            kind: 'segment',
            pointerId: e.pointerId,
            nodeId: node.id,
            subPathIndex: segHit.subPathIndex,
            segmentIndex: segHit.segmentIndex,
            tStar: segHit.t,
            startWorld: e.worldPos,
            p1OrigLocal: { ...p1 },
            p2OrigLocal: { ...p2 },
          };
          ctx.requestRender();
          return;
        }
      }
    }

    // Check bounding box transform handles in Select mode
    if (this.id === 'select' && selectedIds.length > 0) {
      const box = getBBoxForNodes(doc, selectedIds);
      if (!isEmptyBBox(box)) {
        const handleRadius = 8 / cam.zoom;
        const cx = (box.minX + box.maxX) * 0.5;
        const rotHandle = { x: cx, y: box.minY - 24 / cam.zoom };
        if (Math.hypot(e.worldPos.x - rotHandle.x, e.worldPos.y - rotHandle.y) <= handleRadius) {
          const center = { x: cx, y: (box.minY + box.maxY) * 0.5 };
          const initialTransforms: Record<NodeId, Transform2D> = {};
          for (const id of selectedIds) {
            const n = doc.nodes[id];
            if (n && !n.locked) initialTransforms[id] = { ...n.transform };
          }
          if (Object.keys(initialTransforms).length > 0) {
            ctx.capturePointer(e.pointerId);
            ctx.store.beginTransaction('Rotate Selection', selectedIds, `rot:${selectedIds.join(',')}`);
            this.drag = {
              kind: 'rotate',
              pointerId: e.pointerId,
              center,
              startAngle: Math.atan2(e.worldPos.y - center.y, e.worldPos.x - center.x),
              initialTransforms,
            };
            return;
          }
        }

        const corners: Array<{
          key: 'nw' | 'ne' | 'se' | 'sw';
          pos: Vec2;
          opp: Vec2;
        }> = [
          { key: 'nw', pos: { x: box.minX, y: box.minY }, opp: { x: box.maxX, y: box.maxY } },
          { key: 'ne', pos: { x: box.maxX, y: box.minY }, opp: { x: box.minX, y: box.maxY } },
          { key: 'se', pos: { x: box.maxX, y: box.maxY }, opp: { x: box.minX, y: box.minY } },
          { key: 'sw', pos: { x: box.minX, y: box.maxY }, opp: { x: box.maxX, y: box.minY } },
        ];
        for (const c of corners) {
          if (Math.hypot(e.worldPos.x - c.pos.x, e.worldPos.y - c.pos.y) <= handleRadius) {
            const initialTransforms: Record<NodeId, Transform2D> = {};
            for (const id of selectedIds) {
              const n = doc.nodes[id];
              if (n && !n.locked) initialTransforms[id] = { ...n.transform };
            }
            if (Object.keys(initialTransforms).length > 0) {
              ctx.capturePointer(e.pointerId);
              ctx.store.beginTransaction('Scale Selection', selectedIds, `scl:${selectedIds.join(',')}`);
              this.drag = {
                kind: 'scale',
                pointerId: e.pointerId,
                anchorCorner: c.opp,
                startBox: box,
                handleCorner: c.key,
                initialTransforms,
              };
              return;
            }
          }
        }
      }
    }

    // Hit test any node via RBush R-Tree
    const hitId = ctx.spatialIndex.hitTestPath(doc, e.worldPos, hitRadius);
    if (hitId) {
      let nextSel = selectedIds;
      if (e.shiftKey) {
        nextSel = selectedIds.includes(hitId)
          ? selectedIds.filter((id) => id !== hitId)
          : [...selectedIds, hitId];
      } else if (!selectedIds.includes(hitId)) {
        nextSel = [hitId];
      }
      ctx.setSelectedIds(nextSel);
      ctx.setSelectedAnchorIds([]);

      const movableIds = nextSel.filter((id) => {
        const n = doc.nodes[id];
        return n !== undefined && !n.locked;
      });
      if (movableIds.length > 0 && this.id === 'select') {
        const initialTransforms: Record<NodeId, { x: number; y: number }> = {};
        for (const id of movableIds) {
          const n = doc.nodes[id];
          if (n) initialTransforms[id] = { x: n.transform.x, y: n.transform.y };
        }
        ctx.capturePointer(e.pointerId);
        ctx.store.beginTransaction(
          movableIds.length > 1 ? `Move ${movableIds.length} Layers` : `Move ${doc.nodes[movableIds[0]]?.name ?? 'Layer'}`,
          selectedIds,
          `move:${movableIds.join(',')}`,
        );
        this.drag = {
          kind: 'move',
          startWorld: e.worldPos,
          pointerId: e.pointerId,
          initialTransforms,
        };
      }
      ctx.requestRender();
      return;
    }

    // Empty space -> start marquee selection
    if (!e.shiftKey) {
      ctx.setSelectedIds([]);
      ctx.setSelectedAnchorIds([]);
    }
    ctx.capturePointer(e.pointerId);
    this.drag = {
      kind: 'marquee',
      startWorld: e.worldPos,
      pointerId: e.pointerId,
      additive: e.shiftKey,
    };
    ctx.setMarqueeRect({ x: e.worldPos.x, y: e.worldPos.y, width: 0, height: 0 });
    ctx.requestRender();
  }

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.drag.kind === 'none' || e.pointerId !== this.drag.pointerId) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const snapThresh = 8 / cam.zoom;

    if (this.drag.kind === 'marquee') {
      const x = Math.min(this.drag.startWorld.x, e.worldPos.x);
      const y = Math.min(this.drag.startWorld.y, e.worldPos.y);
      const width = Math.abs(e.worldPos.x - this.drag.startWorld.x);
      const height = Math.abs(e.worldPos.y - this.drag.startWorld.y);
      ctx.setMarqueeRect({ x, y, width, height });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'move') {
      const exclude = new Set(Object.keys(this.drag.initialTransforms));
      const snap = ctx.spatialIndex.findSnapTargets(
        e.worldPos,
        doc,
        ctx.getSnapConfig(),
        snapThresh,
        exclude,
      );
      ctx.setSnapGuides(snap.guides);
      const dx = snap.snappedPos.x - this.drag.startWorld.x;
      const dy = snap.snappedPos.y - this.drag.startWorld.y;
      const dragInit = this.drag.initialTransforms;

      ctx.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(dragInit)) {
          const n = draft.nodes[id];
          if (n) {
            n.transform.x = orig.x + dx;
            n.transform.y = orig.y + dy;
          }
        }
      });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'scale') {
      const { anchorCorner, startBox, initialTransforms } = this.drag;
      const origW = Math.max(4, startBox.maxX - startBox.minX);
      const origH = Math.max(4, startBox.maxY - startBox.minY);
      let sx = (e.worldPos.x - anchorCorner.x) / (this.drag.handleCorner.includes('e') ? origW : -origW);
      let sy = (e.worldPos.y - anchorCorner.y) / (this.drag.handleCorner.includes('s') ? origH : -origH);
      sx = Math.max(0.05, Math.min(20, sx));
      sy = Math.max(0.05, Math.min(20, sy));
      if (e.shiftKey) {
        const uniform = Math.max(sx, sy);
        sx = uniform;
        sy = uniform;
      }

      ctx.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(initialTransforms)) {
          const n = draft.nodes[id];
          if (!n) continue;
          n.transform.scaleX = orig.scaleX * sx;
          n.transform.scaleY = orig.scaleY * sy;
          n.transform.x = anchorCorner.x + (orig.x - anchorCorner.x) * sx;
          n.transform.y = anchorCorner.y + (orig.y - anchorCorner.y) * sy;
        }
      });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'rotate') {
      const { center, startAngle, initialTransforms } = this.drag;
      let deltaAngle =
        Math.atan2(e.worldPos.y - center.y, e.worldPos.x - center.x) - startAngle;
      if (e.shiftKey) {
        const snapRad = (15 * Math.PI) / 180;
        deltaAngle = Math.round(deltaAngle / snapRad) * snapRad;
      }
      const cos = Math.cos(deltaAngle);
      const sin = Math.sin(deltaAngle);

      ctx.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(initialTransforms)) {
          const n = draft.nodes[id];
          if (!n) continue;
          const dx = orig.x - center.x;
          const dy = orig.y - center.y;
          n.transform.rotation = orig.rotation + deltaAngle;
          n.transform.x = center.x + dx * cos - dy * sin;
          n.transform.y = center.y + dx * sin + dy * cos;
        }
      });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'anchor') {
      const d = this.drag;
      const node = doc.nodes[d.nodeId];
      if (!node || node.type !== 'path') return;
      const snap = ctx.spatialIndex.findSnapTargets(
        e.worldPos,
        doc,
        ctx.getSnapConfig(),
        snapThresh,
        new Set([d.nodeId]),
      );
      ctx.setSnapGuides(snap.guides);
      const inv = invertMatrix(getNodeWorldMatrix(node, doc.nodes));
      if (!inv) return;
      const startLocal = applyMatrixToPoint(inv, d.startWorld);
      const curLocal = applyMatrixToPoint(inv, snap.snappedPos);
      const deltaLocal = vecSub(curLocal, startLocal);

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[d.nodeId];
        if (!dn || dn.type !== 'path') return;
        const sp = getSubPathRef(dn, d.subPathIndex);
        if (!sp) return;
        const anc = sp.anchors[d.anchorIndex];
        if (anc) {
          anc.pos.x = d.origPos.x + deltaLocal.x;
          anc.pos.y = d.origPos.y + deltaLocal.y;
        }
      });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'handle') {
      const d = this.drag;
      const node = doc.nodes[d.nodeId];
      if (!node || node.type !== 'path') return;
      const inv = invertMatrix(getNodeWorldMatrix(node, doc.nodes));
      if (!inv) return;
      const curLocal = applyMatrixToPoint(inv, e.worldPos);
      const rel = vecSub(curLocal, d.origAnchorPos);
      const movedSide = d.part === 'handleIn' ? 'in' : 'out';

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[d.nodeId];
        if (!dn || dn.type !== 'path') return;
        const sp = getSubPathRef(dn, d.subPathIndex);
        if (!sp) return;
        const anc = sp.anchors[d.anchorIndex];
        if (!anc) return;
        if (e.altKey) {
          anc.mode = 'corner';
        }
        if (d.part === 'handleIn') {
          anc.handleIn = rel;
        } else {
          anc.handleOut = rel;
        }
        const adjusted = applyAnchorHandleMode(anc, movedSide);
        anc.handleIn = adjusted.handleIn;
        anc.handleOut = adjusted.handleOut;
      });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'segment') {
      const d = this.drag;
      const node = doc.nodes[d.nodeId];
      if (!node || node.type !== 'path') return;
      const inv = invertMatrix(getNodeWorldMatrix(node, doc.nodes));
      if (!inv) return;
      const startLocal = applyMatrixToPoint(inv, d.startWorld);
      const curLocal = applyMatrixToPoint(inv, e.worldPos);
      const deltaLocal = vecSub(curLocal, startLocal);
      const { p1New, p2New } = directSegmentDrag(
        d.p1OrigLocal,
        d.p2OrigLocal,
        d.tStar,
        deltaLocal,
      );

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[d.nodeId];
        if (!dn || dn.type !== 'path') return;
        const sp = getSubPathRef(dn, d.subPathIndex);
        if (!sp || sp.anchors.length < 2) return;
        const a0 = sp.anchors[d.segmentIndex];
        const a1 = sp.anchors[(d.segmentIndex + 1) % sp.anchors.length];
        if (!a0 || !a1) return;
        a0.handleOut = vecSub(p1New, a0.pos);
        a1.handleIn = vecSub(p2New, a1.pos);
        if (a0.mode === 'mirrored') a0.mode = 'asymmetric';
        if (a1.mode === 'mirrored') a1.mode = 'asymmetric';
      });
      ctx.requestRender();
    }
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.drag.kind === 'none' || e.pointerId !== this.drag.pointerId) return;
    ctx.releasePointer(e.pointerId);
    ctx.setSnapGuides([]);

    if (this.drag.kind === 'marquee') {
      const x = Math.min(this.drag.startWorld.x, e.worldPos.x);
      const y = Math.min(this.drag.startWorld.y, e.worldPos.y);
      const w = Math.abs(e.worldPos.x - this.drag.startWorld.x);
      const h = Math.abs(e.worldPos.y - this.drag.startWorld.y);
      ctx.setMarqueeRect(null);
      if (w > 2 || h > 2) {
        const hits = ctx.spatialIndex.queryRect(ctx.store.getDocument(), {
          minX: x,
          minY: y,
          maxX: x + w,
          maxY: y + h,
        });
        if (this.drag.additive) {
          const merged = new Set([...ctx.getSelectedIds(), ...hits]);
          ctx.setSelectedIds([...merged]);
        } else {
          ctx.setSelectedIds(hits);
        }
      }
      this.drag = { kind: 'none' };
      ctx.requestRender();
      return;
    }

    if (ctx.store.getHistoryManager().isTransactionActive()) {
      ctx.store.commitTransaction(ctx.getSelectedIds());
    }
    this.drag = { kind: 'none' };
    ctx.requestRender();
  }

  public onDoubleClick(e: ToolPointerEvent, ctx: ToolContext): void {
    const cam = ctx.getCamera();
    const hitRadius = 9 / cam.zoom;
    const doc = ctx.store.getDocument();

    if (this.id === 'select') {
      const hitId = ctx.spatialIndex.hitTestPath(doc, e.worldPos, hitRadius);
      if (hitId && doc.nodes[hitId]?.type === 'path') {
        ctx.setSelectedIds([hitId]);
        ctx.setActiveTool('node-edit');
      }
      return;
    }

    // Node-Edit: double-click segment -> De Casteljau insert anchor
    const selectedIds = ctx.getSelectedIds();
    for (const selId of selectedIds) {
      const node = doc.nodes[selId];
      if (!node || node.type !== 'path' || node.locked) continue;
      const segHit = ctx.spatialIndex.hitTestSegment(doc, node, e.worldPos, hitRadius);
      if (segHit) {
        let insertedId = '';
        ctx.store.execute(
          'Insert Bezier Anchor',
          selectedIds,
          (draft) => {
            const dn = draft.nodes[selId];
            if (!dn || dn.type !== 'path') return;
            const sp = getSubPathRef(dn, segHit.subPathIndex);
            if (!sp) return;
            const res = insertAnchorOnSubPath(
              sp.anchors,
              sp.closed,
              segHit.segmentIndex,
              segHit.t,
            );
            sp.anchors = res.anchors;
            insertedId = res.insertedId;
          },
          selectedIds,
        );
        if (insertedId) {
          ctx.setSelectedAnchorIds([insertedId]);
        }
        ctx.requestRender();
        return;
      }
    }
  }

  public onKeyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (this.id !== 'node-edit') return false;
    if (e.key !== 'Backspace' && e.key !== 'Delete') return false;

    const selectedAnchorIds = ctx.getSelectedAnchorIds();
    if (selectedAnchorIds.length === 0) return false;
    const anchorSet = new Set(selectedAnchorIds);
    const selectedIds = ctx.getSelectedIds();
    const doc = ctx.store.getDocument();

    let healedAny = false;
    for (const id of selectedIds) {
      const node = doc.nodes[id];
      if (node && node.type === 'path') {
        if (node.anchors.some((a) => anchorSet.has(a.id))) {
          healedAny = true;
        }
      }
    }
    if (!healedAny) return false;

    ctx.store.execute(
      'Heal & Delete Anchor',
      selectedIds,
      (draft) => {
        for (const id of selectedIds) {
          const dn = draft.nodes[id];
          if (!dn || dn.type !== 'path') continue;
          const removeIndices: number[] = [];
          dn.anchors.forEach((a, idx) => {
            if (anchorSet.has(a.id)) removeIndices.push(idx);
          });
          // Remove from highest index downward
          for (let k = removeIndices.length - 1; k >= 0; k--) {
            dn.anchors = healDeletedAnchor(dn.anchors, dn.closed, removeIndices[k]);
          }
        }
      },
      selectedIds,
    );
    ctx.setSelectedAnchorIds([]);
    ctx.requestRender();
    return true;
  }

  public renderOverlay(
    renderCtx: CanvasRenderingContext2D,
    camera: Camera2D,
    ctx: ToolContext,
  ): void {
    const doc = ctx.store.getDocument();
    const selectedIds = ctx.getSelectedIds();
    const selectedAnchors = new Set(ctx.getSelectedAnchorIds());

    if (this.id === 'select' && selectedIds.length > 0) {
      const box = getBBoxForNodes(doc, selectedIds);
      if (!isEmptyBBox(box)) {
        const invZoom = 1 / camera.zoom;
        renderCtx.save();
        renderCtx.strokeStyle = '#38bdf8';
        renderCtx.lineWidth = 1.5 * invZoom;
        renderCtx.strokeRect(
          box.minX,
          box.minY,
          box.maxX - box.minX,
          box.maxY - box.minY,
        );

        const cx = (box.minX + box.maxX) * 0.5;
        const rotY = box.minY - 24 * invZoom;
        renderCtx.beginPath();
        renderCtx.moveTo(cx, box.minY);
        renderCtx.lineTo(cx, rotY);
        renderCtx.stroke();

        renderCtx.fillStyle = '#0f172a';
        renderCtx.beginPath();
        renderCtx.arc(cx, rotY, 5 * invZoom, 0, Math.PI * 2);
        renderCtx.fill();
        renderCtx.stroke();

        const hs = 4.5 * invZoom;
        const corners = [
          { x: box.minX, y: box.minY },
          { x: box.maxX, y: box.minY },
          { x: box.maxX, y: box.maxY },
          { x: box.minX, y: box.maxY },
        ];
        for (const c of corners) {
          renderCtx.fillStyle = '#f8fafc';
          renderCtx.fillRect(c.x - hs, c.y - hs, hs * 2, hs * 2);
          renderCtx.strokeRect(c.x - hs, c.y - hs, hs * 2, hs * 2);
        }
        renderCtx.restore();
      }
    }

    if (this.id === 'node-edit') {
      const invZoom = 1 / camera.zoom;
      for (const id of selectedIds) {
        const node = doc.nodes[id];
        if (!node || node.type !== 'path') continue;
        const m = getNodeWorldMatrix(node, doc.nodes);
        const subPaths = [
          { closed: node.closed, anchors: node.anchors },
          ...(node.subPaths ?? []),
        ];

        renderCtx.save();
        for (const sp of subPaths) {
          for (const a of sp.anchors) {
            const p = applyMatrixToPoint(m, a.pos);
            const hIn = applyMatrixToPoint(m, vecAdd(a.pos, a.handleIn));
            const hOut = applyMatrixToPoint(m, vecAdd(a.pos, a.handleOut));

            // Control arm lines
            renderCtx.strokeStyle = 'rgba(167, 139, 250, 0.8)';
            renderCtx.lineWidth = 1 * invZoom;
            if (Math.hypot(a.handleIn.x, a.handleIn.y) > 0.5) {
              renderCtx.beginPath();
              renderCtx.moveTo(p.x, p.y);
              renderCtx.lineTo(hIn.x, hIn.y);
              renderCtx.stroke();
              renderCtx.fillStyle = '#c4b5fd';
              renderCtx.beginPath();
              renderCtx.arc(hIn.x, hIn.y, 3.5 * invZoom, 0, Math.PI * 2);
              renderCtx.fill();
            }
            if (Math.hypot(a.handleOut.x, a.handleOut.y) > 0.5) {
              renderCtx.beginPath();
              renderCtx.moveTo(p.x, p.y);
              renderCtx.lineTo(hOut.x, hOut.y);
              renderCtx.stroke();
              renderCtx.fillStyle = '#c4b5fd';
              renderCtx.beginPath();
              renderCtx.arc(hOut.x, hOut.y, 3.5 * invZoom, 0, Math.PI * 2);
              renderCtx.fill();
            }

            const isSel = selectedAnchors.has(a.id);
            const s = (isSel ? 5 : 4) * invZoom;
            renderCtx.fillStyle = isSel ? '#38bdf8' : '#ffffff';
            renderCtx.strokeStyle = '#0f172a';
            renderCtx.lineWidth = 1.25 * invZoom;
            if (a.mode === 'corner') {
              renderCtx.fillRect(p.x - s, p.y - s, s * 2, s * 2);
              renderCtx.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
            } else {
              renderCtx.beginPath();
              renderCtx.arc(p.x, p.y, s, 0, Math.PI * 2);
              renderCtx.fill();
              renderCtx.stroke();
            }
          }
        }
        renderCtx.restore();
      }
    }
  }
}
