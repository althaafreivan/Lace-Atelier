import {
  createNodeId,
  type ActiveTool,
  type Camera2D,
  type NodeId,
  type PathNode,
  type SceneNode,
  type Transform2D,
  type Vec2,
} from '../document/schema';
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
import {
  applySymmetryTangentLock,
  constrainAngle45,
  constrainMove45,
  type ModifierState,
} from '../interaction/constraints';
import { computeSmartSnap } from '../interaction/smartGuides';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

type ScaleHandleKey = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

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
      shiftDeselectOnClickId?: NodeId;
      didMove?: boolean;
    }
  | {
      kind: 'scale';
      pointerId: number;
      anchorPoint: Vec2;
      startBox: BBox;
      handleKey: ScaleHandleKey;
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
      startWorld: Vec2;
      origPositions: Record<string, Vec2>;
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
    }
  | {
      kind: 'guide';
      pointerId: number;
      guideId: string;
      axis: 'x' | 'y';
      origPos: number;
    };

function getSubPathRef(
  node: PathNode,
  subPathIndex: number,
): { closed: boolean; anchors: PathNode['anchors'] } | null {
  if (subPathIndex === 0) return node;
  return node.subPaths?.[subPathIndex - 1] ?? null;
}

function cloneNodeWithFreshIds(orig: SceneNode): SceneNode {
  const cloned = JSON.parse(JSON.stringify(orig)) as SceneNode;
  cloned.id = createNodeId(orig.type === 'group' ? 'grp' : 'node');
  cloned.name = `${orig.name} Copy`;
  if (cloned.type === 'path') {
    cloned.anchors = cloned.anchors.map((a) => ({ ...a, id: createNodeId('anc') }));
    if (cloned.subPaths) {
      cloned.subPaths = cloned.subPaths.map((sp) => ({
        ...sp,
        anchors: sp.anchors.map((a) => ({ ...a, id: createNodeId('anc') })),
      }));
    }
  }
  return cloned;
}

export class SelectTool implements ITool {
  public readonly id: ActiveTool;
  private drag: SelectDragState = { kind: 'none' };
  private lastDragWorld: Vec2 | null = null;
  private lastDragScreen: Vec2 | null = null;
  private tangentLockWorldPos: Vec2 | null = null;

  constructor(mode: 'select' | 'node-edit' = 'select') {
    this.id = mode;
  }

  public onDeactivate(ctx: ToolContext): void {
    if (ctx.store.getHistoryManager().isTransactionActive()) {
      ctx.store.abortTransaction();
    }
    this.drag = { kind: 'none' };
    this.lastDragWorld = null;
    this.lastDragScreen = null;
    this.tangentLockWorldPos = null;
    ctx.setMarqueeRect(null);
    ctx.setSnapGuides([]);
    ctx.setTelemetry(null);
  }

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const hitRadius = 9 / cam.zoom;
    const doc = ctx.store.getDocument();
    const selectedIds = ctx.getSelectedIds();
    this.lastDragWorld = e.worldPos;
    this.lastDragScreen = e.screenPos;
    this.tangentLockWorldPos = null;

    if (this.id === 'node-edit') {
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

        ctx.capturePointer(e.pointerId);

        if (anchorHit.part === 'anchor') {
          let nextAnchorIds = ctx.getSelectedAnchorIds();
          if (e.shiftKey) {
            nextAnchorIds = nextAnchorIds.includes(anchor.id)
              ? nextAnchorIds.filter((id) => id !== anchor.id)
              : [...nextAnchorIds, anchor.id];
          } else if (!nextAnchorIds.includes(anchor.id)) {
            nextAnchorIds = [anchor.id];
          }
          ctx.setSelectedAnchorIds(nextAnchorIds);

          const origPositions: Record<string, Vec2> = {};
          for (const a of sp.anchors) {
            if (nextAnchorIds.includes(a.id)) {
              origPositions[a.id] = { ...a.pos };
            }
          }
          if (Object.keys(origPositions).length === 0) {
            origPositions[anchor.id] = { ...anchor.pos };
          }

          ctx.store.beginTransaction('Move Anchor', selectedIds, `anc:${anchor.id}`);
          this.drag = {
            kind: 'anchor',
            pointerId: e.pointerId,
            nodeId: node.id,
            subPathIndex: anchorHit.subPathIndex,
            startWorld: e.worldPos,
            origPositions,
          };
        } else {
          ctx.setSelectedAnchorIds([anchor.id]);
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

      // Check segment hit for Direct Segment Dragging (SPEC.md §3.3)
      for (const selId of selectedIds) {
        const node = doc.nodes[selId];
        if (!node || node.type !== 'path' || node.locked) continue;
        const segHit = ctx.spatialIndex.hitTestSegment(doc, node, e.worldPos, hitRadius);
        if (segHit) {
          const sp = getSubPathRef(node, segHit.subPathIndex);
          if (!sp) continue;
          const [, p1, p2] = getSegmentControlPoints(
            sp.anchors,
            segHit.segmentIndex,
            sp.closed,
          );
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

      // Click another path in node-edit to switch selection, or marquee-select anchors
      const hitNode = ctx.spatialIndex.hitTestPath(doc, e.worldPos, hitRadius);
      if (hitNode && !selectedIds.includes(hitNode) && doc.nodes[hitNode]?.type === 'path') {
        ctx.setSelectedIds([hitNode]);
        ctx.setSelectedAnchorIds([]);
        ctx.requestRender();
        return;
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
      return;
    }

    // Select Mode: check bounding box 8 scale handles + 1 rotation handle
    if (selectedIds.length > 0) {
      const box = getBBoxForNodes(doc, selectedIds);
      if (!isEmptyBBox(box)) {
        const handleRadius = 9 / cam.zoom;
        const cx = (box.minX + box.maxX) * 0.5;
        const cy = (box.minY + box.maxY) * 0.5;
        const rotHandle = { x: cx, y: box.minY - 24 / cam.zoom };
        const outerCornerRotZone = [
          { x: box.minX - 14 / cam.zoom, y: box.minY - 14 / cam.zoom },
          { x: box.maxX + 14 / cam.zoom, y: box.minY - 14 / cam.zoom },
          { x: box.maxX + 14 / cam.zoom, y: box.maxY + 14 / cam.zoom },
          { x: box.minX - 14 / cam.zoom, y: box.maxY + 14 / cam.zoom },
        ];
        const hitRot =
          Math.hypot(e.worldPos.x - rotHandle.x, e.worldPos.y - rotHandle.y) <= handleRadius ||
          outerCornerRotZone.some(
            (rc) => Math.hypot(e.worldPos.x - rc.x, e.worldPos.y - rc.y) <= handleRadius * 1.15,
          );
        if (hitRot) {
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
              center: { x: cx, y: cy },
              startAngle: Math.atan2(e.worldPos.y - cy, e.worldPos.x - cx),
              initialTransforms,
            };
            return;
          }
        }

        const scaleHandles: Array<{ key: ScaleHandleKey; pos: Vec2; opp: Vec2 }> = [
          { key: 'nw', pos: { x: box.minX, y: box.minY }, opp: { x: box.maxX, y: box.maxY } },
          { key: 'n', pos: { x: cx, y: box.minY }, opp: { x: cx, y: box.maxY } },
          { key: 'ne', pos: { x: box.maxX, y: box.minY }, opp: { x: box.minX, y: box.maxY } },
          { key: 'e', pos: { x: box.maxX, y: cy }, opp: { x: box.minX, y: cy } },
          { key: 'se', pos: { x: box.maxX, y: box.maxY }, opp: { x: box.minX, y: box.minY } },
          { key: 's', pos: { x: cx, y: box.maxY }, opp: { x: cx, y: box.minY } },
          { key: 'sw', pos: { x: box.minX, y: box.maxY }, opp: { x: box.maxX, y: box.minY } },
          { key: 'w', pos: { x: box.minX, y: cy }, opp: { x: box.maxX, y: cy } },
        ];
        for (const h of scaleHandles) {
          if (Math.hypot(e.worldPos.x - h.pos.x, e.worldPos.y - h.pos.y) <= handleRadius) {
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
                anchorPoint: h.opp,
                startBox: box,
                handleKey: h.key,
                initialTransforms,
              };
              return;
            }
          }
        }
      }
    }

    const altPressed = e.altKey || ctx.getModifiers().alt;
    const shiftPressed = e.shiftKey || ctx.getModifiers().shift;

    // Hit test draggable User Guides (created from Canvas Rulers)
    const guideHitThresh = 6 / Math.max(0.1, cam.zoom);
    for (const g of doc.guides ?? []) {
      const dist =
        g.axis === 'x'
          ? Math.abs(e.worldPos.x - g.position)
          : Math.abs(e.worldPos.y - g.position);
      if (dist <= guideHitThresh) {
        ctx.capturePointer(e.pointerId);
        ctx.store.beginTransaction('Move Guide', selectedIds, `guide:${g.id}`);
        this.drag = {
          kind: 'guide',
          pointerId: e.pointerId,
          guideId: g.id,
          axis: g.axis,
          origPos: g.position,
        };
        ctx.setTelemetry(
          `${g.axis.toUpperCase()}: ${g.position.toFixed(1)}px`,
          e.screenPos,
        );
        ctx.requestRender();
        return;
      }
    }

    // Hit test any node via RBush R-Tree
    const hitId = ctx.spatialIndex.hitTestPath(doc, e.worldPos, hitRadius);
    if (hitId) {
      let nextSel = selectedIds;
      let shiftDeselectOnClickId: NodeId | undefined;
      if (shiftPressed && !altPressed) {
        if (!selectedIds.includes(hitId)) {
          nextSel = [...selectedIds, hitId];
        } else {
          // Defer Shift+click deselection until pointerUp without drag,
          // so Shift+Drag can still axis-constrain the selected node.
          shiftDeselectOnClickId = hitId;
        }
      } else if (!selectedIds.includes(hitId)) {
        nextSel = [hitId];
      }
      ctx.setSelectedIds(nextSel);
      ctx.setSelectedAnchorIds([]);

      const movableIds = nextSel.filter((id) => {
        const n = doc.nodes[id];
        return n !== undefined && !n.locked;
      });
      if (movableIds.length > 0) {
        ctx.capturePointer(e.pointerId);

        // Alt + Drag -> Duplicate in place & move duplicates (Figma/Illustrator standard)
        if (altPressed) {
          const clones: SceneNode[] = [];
          const cloneIds: NodeId[] = [];
          const initialTransforms: Record<NodeId, { x: number; y: number }> = {};

          for (const id of movableIds) {
            const orig = doc.nodes[id];
            if (!orig || orig.type === 'group') continue;
            const clone = cloneNodeWithFreshIds(orig);
            clones.push(clone);
            cloneIds.push(clone.id);
            initialTransforms[clone.id] = { x: clone.transform.x, y: clone.transform.y };
          }

          if (clones.length > 0) {
            ctx.store.beginTransaction('Duplicate & Move', nextSel);
            ctx.store.updateDraft((draft) => {
              for (const c of clones) {
                draft.nodes[c.id] = c;
                draft.rootIds.push(c.id);
              }
            });
            ctx.setSelectedIds(cloneIds);
            this.drag = {
              kind: 'move',
              startWorld: e.worldPos,
              pointerId: e.pointerId,
              initialTransforms,
            };
            ctx.requestRender();
            return;
          }
        }

        const initialTransforms: Record<NodeId, { x: number; y: number }> = {};
        for (const id of movableIds) {
          const n = doc.nodes[id];
          if (n) initialTransforms[id] = { x: n.transform.x, y: n.transform.y };
        }
        ctx.store.beginTransaction(
          movableIds.length > 1
            ? `Move ${movableIds.length} Layers`
            : `Move ${doc.nodes[movableIds[0]]?.name ?? 'Layer'}`,
          selectedIds,
          `move:${movableIds.join(',')}`,
        );
        this.drag = {
          kind: 'move',
          startWorld: e.worldPos,
          pointerId: e.pointerId,
          initialTransforms,
          shiftDeselectOnClickId,
          didMove: false,
        };
      }
      ctx.requestRender();
      return;
    }

    // Empty space -> marquee selection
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

  private applyDragAt(
    worldPos: Vec2,
    shiftKey: boolean,
    altKey: boolean,
    bypassSnap: boolean,
    ctx: ToolContext,
  ): void {
    if (this.drag.kind === 'none') return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();

    if (this.drag.kind === 'guide') {
      const targetVal = this.drag.axis === 'x' ? worldPos.x : worldPos.y;
      const gId = this.drag.guideId;
      ctx.store.updateDraft((draft) => {
        const g = (draft.guides ?? []).find((item) => item.id === gId);
        if (g) g.position = targetVal;
      });
      ctx.setTelemetry(
        `${this.drag.axis.toUpperCase()}: ${targetVal.toFixed(1)}px`,
        this.lastDragScreen,
      );
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'marquee') {
      const x = Math.min(this.drag.startWorld.x, worldPos.x);
      const y = Math.min(this.drag.startWorld.y, worldPos.y);
      const width = Math.abs(worldPos.x - this.drag.startWorld.x);
      const height = Math.abs(worldPos.y - this.drag.startWorld.y);
      ctx.setMarqueeRect({ x, y, width, height });
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'move') {
      let delta = vecSub(worldPos, this.drag.startWorld);
      if (shiftKey) {
        delta = constrainMove45(delta);
        ctx.setSnapGuides([]);
      } else {
        const exclude = new Set(Object.keys(this.drag.initialTransforms));
        const snap = computeSmartSnap(worldPos, {
          doc,
          spatialIndex: ctx.spatialIndex,
          snapConfig: ctx.getSnapConfig(),
          zoom: cam.zoom,
          bypassSnap,
          excludeNodeIds: exclude,
        });
        ctx.setSnapGuides(snap.guides);
        delta = vecSub(snap.snappedPos, this.drag.startWorld);
      }

      if (Math.hypot(delta.x, delta.y) > 2) {
        this.drag.didMove = true;
      }

      const dragInit = this.drag.initialTransforms;
      ctx.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(dragInit)) {
          const n = draft.nodes[id];
          if (n) {
            n.transform.x = orig.x + delta.x;
            n.transform.y = orig.y + delta.y;
          }
        }
      });
      const signX = delta.x >= 0 ? '+' : '';
      const signY = delta.y >= 0 ? '+' : '';
      ctx.setTelemetry(
        `ΔX: ${signX}${delta.x.toFixed(1)} · ΔY: ${signY}${delta.y.toFixed(1)}`,
        this.lastDragScreen,
      );
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'scale') {
      const { anchorPoint, startBox, handleKey, initialTransforms } = this.drag;
      const origW = Math.max(4, startBox.maxX - startBox.minX);
      const origH = Math.max(4, startBox.maxY - startBox.minY);
      const cx = (startBox.minX + startBox.maxX) * 0.5;
      const cy = (startBox.minY + startBox.maxY) * 0.5;
      const pivot = altKey ? { x: cx, y: cy } : anchorPoint;

      let sx = 1;
      let sy = 1;
      const mul = altKey ? 2 : 1;
      if (handleKey.includes('e')) {
        sx = ((worldPos.x - pivot.x) * mul) / origW;
      } else if (handleKey.includes('w')) {
        sx = ((pivot.x - worldPos.x) * mul) / origW;
      }
      if (handleKey.includes('s')) {
        sy = ((worldPos.y - pivot.y) * mul) / origH;
      } else if (handleKey.includes('n')) {
        sy = ((pivot.y - worldPos.y) * mul) / origH;
      }

      sx = Math.max(0.05, Math.min(20, sx));
      sy = Math.max(0.05, Math.min(20, sy));
      if (shiftKey && (handleKey.length === 2 || handleKey === 'e' || handleKey === 'w' || handleKey === 'n' || handleKey === 's')) {
        if (handleKey === 'e' || handleKey === 'w') sy = sx;
        else if (handleKey === 'n' || handleKey === 's') sx = sy;
        else {
          const uniform = Math.max(sx, sy);
          sx = uniform;
          sy = uniform;
        }
      }

      ctx.store.updateDraft((draft) => {
        for (const [id, orig] of Object.entries(initialTransforms)) {
          const n = draft.nodes[id];
          if (!n) continue;
          n.transform.scaleX = orig.scaleX * sx;
          n.transform.scaleY = orig.scaleY * sy;
          n.transform.x = pivot.x + (orig.x - pivot.x) * sx;
          n.transform.y = pivot.y + (orig.y - pivot.y) * sy;
        }
      });
      ctx.setTelemetry(
        `W: ${(origW * sx).toFixed(1)} × H: ${(origH * sy).toFixed(1)}`,
        this.lastDragScreen,
      );
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'rotate') {
      const { center, startAngle, initialTransforms } = this.drag;
      let deltaAngle =
        Math.atan2(worldPos.y - center.y, worldPos.x - center.x) - startAngle;
      if (shiftKey) {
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
      const deg = ((deltaAngle * 180) / Math.PI).toFixed(1);
      ctx.setTelemetry(`∠ ${deg}°`, this.lastDragScreen);
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'anchor') {
      const d = this.drag;
      const node = doc.nodes[d.nodeId];
      if (!node || node.type !== 'path') return;
      let targetWorld = worldPos;
      if (shiftKey) {
        targetWorld = constrainAngle45(d.startWorld, worldPos).point;
        ctx.setSnapGuides([]);
      } else {
        const snap = computeSmartSnap(worldPos, {
          doc,
          spatialIndex: ctx.spatialIndex,
          snapConfig: ctx.getSnapConfig(),
          zoom: cam.zoom,
          bypassSnap,
          excludeNodeIds: new Set([d.nodeId]),
        });
        ctx.setSnapGuides(snap.guides);
        targetWorld = snap.snappedPos;
      }
      const inv = invertMatrix(getNodeWorldMatrix(node, doc.nodes));
      if (!inv) return;
      const startLocal = applyMatrixToPoint(inv, d.startWorld);
      const curLocal = applyMatrixToPoint(inv, targetWorld);
      const deltaLocal = vecSub(curLocal, startLocal);

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[d.nodeId];
        if (!dn || dn.type !== 'path') return;
        const sp = getSubPathRef(dn, d.subPathIndex);
        if (!sp) return;
        for (const anc of sp.anchors) {
          const orig = d.origPositions[anc.id];
          if (orig) {
            anc.pos.x = orig.x + deltaLocal.x;
            anc.pos.y = orig.y + deltaLocal.y;
          }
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
      let curLocal = applyMatrixToPoint(inv, worldPos);
      if (shiftKey) {
        curLocal = constrainAngle45(d.origAnchorPos, curLocal).point;
      }
      const rawRel = vecSub(curLocal, d.origAnchorPos);
      const symLock = applySymmetryTangentLock(
        d.origAnchorPos,
        rawRel,
        doc.symmetry.mode,
        doc.tileWidth,
        doc.tileHeight,
      );
      const rel = symLock.handle;
      this.tangentLockWorldPos = symLock.locked
        ? applyMatrixToPoint(
            getNodeWorldMatrix(node, doc.nodes),
            vecAdd(d.origAnchorPos, rel),
          )
        : null;
      const movedSide = d.part === 'handleIn' ? 'in' : 'out';

      ctx.store.updateDraft((draft) => {
        const dn = draft.nodes[d.nodeId];
        if (!dn || dn.type !== 'path') return;
        const sp = getSubPathRef(dn, d.subPathIndex);
        if (!sp) return;
        const anc = sp.anchors[d.anchorIndex];
        if (!anc) return;
        if (altKey) {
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
      const curLocal = applyMatrixToPoint(inv, worldPos);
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

  public onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.lastDragWorld = e.worldPos;
    this.lastDragScreen = e.screenPos;
    if (this.drag.kind === 'none' || e.pointerId !== this.drag.pointerId) return;
    const mods = ctx.getModifiers();
    this.applyDragAt(
      e.worldPos,
      e.shiftKey || mods.shift,
      e.altKey || mods.alt,
      e.ctrlKey || e.metaKey || mods.ctrl || mods.meta,
      ctx,
    );
  }

  public onModifiersChange(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void {
    if (this.drag.kind === 'none') return;
    const pos = lastWorldPos ?? this.lastDragWorld;
    if (!pos) return;
    this.applyDragAt(pos, mods.shift, mods.alt, mods.ctrl || mods.meta, ctx);
  }

  public onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.drag.kind === 'none' || e.pointerId !== this.drag.pointerId) return;
    ctx.releasePointer(e.pointerId);
    ctx.setSnapGuides([]);
    ctx.setTelemetry(null);
    this.tangentLockWorldPos = null;

    if (this.drag.kind === 'guide') {
      const removedToRuler =
        (this.drag.axis === 'x' && e.screenPos.x < 4) ||
        (this.drag.axis === 'y' && e.screenPos.y < 4);
      const gId = this.drag.guideId;
      if (removedToRuler) {
        ctx.store.updateDraft((draft) => {
          draft.guides = (draft.guides ?? []).filter((item) => item.id !== gId);
        });
      }
      if (ctx.store.getHistoryManager().isTransactionActive()) {
        ctx.store.commitTransaction(ctx.getSelectedIds());
      }
      this.drag = { kind: 'none' };
      ctx.requestRender();
      return;
    }

    if (this.drag.kind === 'marquee') {
      const x = Math.min(this.drag.startWorld.x, e.worldPos.x);
      const y = Math.min(this.drag.startWorld.y, e.worldPos.y);
      const w = Math.abs(e.worldPos.x - this.drag.startWorld.x);
      const h = Math.abs(e.worldPos.y - this.drag.startWorld.y);
      const rect: BBox = { minX: x, minY: y, maxX: x + w, maxY: y + h };
      ctx.setMarqueeRect(null);

      if (this.id === 'node-edit') {
        const doc = ctx.store.getDocument();
        const foundAnchors: string[] = this.drag.additive ? [...ctx.getSelectedAnchorIds()] : [];
        for (const id of ctx.getSelectedIds()) {
          const n = doc.nodes[id];
          if (!n || n.type !== 'path') continue;
          const m = getNodeWorldMatrix(n, doc.nodes);
          for (const a of n.anchors) {
            const wp = applyMatrixToPoint(m, a.pos);
            if (wp.x >= rect.minX && wp.x <= rect.maxX && wp.y >= rect.minY && wp.y <= rect.maxY) {
              if (!foundAnchors.includes(a.id)) foundAnchors.push(a.id);
            }
          }
        }
        ctx.setSelectedAnchorIds(foundAnchors);
      } else if (w > 2 || h > 2) {
        const hits = ctx.spatialIndex.queryRect(ctx.store.getDocument(), rect);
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
    if (
      this.drag.kind === 'move' &&
      this.drag.shiftDeselectOnClickId &&
      !this.drag.didMove
    ) {
      const targetId = this.drag.shiftDeselectOnClickId;
      ctx.setSelectedIds(ctx.getSelectedIds().filter((id) => id !== targetId));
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

    const selectedIds = ctx.getSelectedIds();

    // Node-Edit: double-click anchor -> toggle corner <-> mirrored smooth
    const anchorHit = ctx.spatialIndex.hitTestAnchorOrHandle(
      doc,
      selectedIds,
      e.worldPos,
      hitRadius,
    );
    if (anchorHit && anchorHit.part === 'anchor') {
      ctx.store.execute(
        'Toggle Anchor Smooth/Corner',
        selectedIds,
        (draft) => {
          const dn = draft.nodes[anchorHit.nodeId];
          if (!dn || dn.type !== 'path') return;
          const sp = getSubPathRef(dn, anchorHit.subPathIndex);
          if (!sp) return;
          const idx = anchorHit.anchorIndex;
          const anc = sp.anchors[idx];
          if (!anc) return;
          if (anc.mode !== 'corner') {
            anc.mode = 'corner';
            anc.handleIn = { x: 0, y: 0 };
            anc.handleOut = { x: 0, y: 0 };
          } else {
            anc.mode = 'mirrored';
            const prev = sp.anchors[(idx - 1 + sp.anchors.length) % sp.anchors.length];
            const next = sp.anchors[(idx + 1) % sp.anchors.length];
            const dir = vecSub(next.pos, prev.pos);
            const len = Math.hypot(dir.x, dir.y);
            if (len > 1e-4) {
              const handleLen = Math.min(48, len * 0.2);
              anc.handleOut = { x: (dir.x / len) * handleLen, y: (dir.y / len) * handleLen };
              anc.handleIn = { x: -anc.handleOut.x, y: -anc.handleOut.y };
            }
          }
        },
        selectedIds,
      );
      ctx.requestRender();
      return;
    }

    // Double-click segment -> De Casteljau insert anchor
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
    if (this.id === 'select') {
      if (e.key === 'Escape' && ctx.getSelectedIds().length > 0) {
        ctx.setSelectedIds([]);
        ctx.setSelectedAnchorIds([]);
        ctx.requestRender();
        return true;
      }
      const arrows: Record<string, Vec2> = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      };
      const dir = arrows[e.key];
      if (dir) {
        const selectedIds = ctx.getSelectedIds();
        if (selectedIds.length === 0) return false;
        const step = e.shiftKey ? 10 : 1;
        ctx.store.execute(
          'Nudge Selection',
          selectedIds,
          (draft) => {
            for (const id of selectedIds) {
              const n = draft.nodes[id];
              if (n && !n.locked) {
                n.transform.x += dir.x * step;
                n.transform.y += dir.y * step;
              }
            }
          },
          selectedIds,
          `nudge:${selectedIds.join(',')}`,
        );
        ctx.requestRender();
        return true;
      }
    }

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
      if (node && node.type === 'path' && node.anchors.some((a) => anchorSet.has(a.id))) {
        healedAny = true;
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
        const cx = (box.minX + box.maxX) * 0.5;
        const cy = (box.minY + box.maxY) * 0.5;
        renderCtx.save();
        renderCtx.strokeStyle = '#38bdf8';
        renderCtx.lineWidth = 1.5 * invZoom;
        renderCtx.strokeRect(
          box.minX,
          box.minY,
          box.maxX - box.minX,
          box.maxY - box.minY,
        );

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

        // 8 scale handles (4 corners + 4 side midpoints)
        const hs = 4.2 * invZoom;
        const handles = [
          { x: box.minX, y: box.minY },
          { x: cx, y: box.minY },
          { x: box.maxX, y: box.minY },
          { x: box.maxX, y: cy },
          { x: box.maxX, y: box.maxY },
          { x: cx, y: box.maxY },
          { x: box.minX, y: box.maxY },
          { x: box.minX, y: cy },
        ];
        for (const h of handles) {
          renderCtx.fillStyle = '#f8fafc';
          renderCtx.fillRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
          renderCtx.strokeRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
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

            renderCtx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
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
      if (this.tangentLockWorldPos) {
        renderCtx.save();
        const bx = this.tangentLockWorldPos.x + 8 * invZoom;
        const by = this.tangentLockWorldPos.y - 18 * invZoom;
        renderCtx.fillStyle = 'rgba(232, 121, 249, 0.92)';
        renderCtx.fillRect(bx, by, 16 * invZoom, 14 * invZoom);
        renderCtx.fillStyle = '#0f172a';
        renderCtx.font = `700 ${10 * invZoom}px Inter, sans-serif`;
        renderCtx.textBaseline = 'middle';
        renderCtx.fillText('⊥', bx + 4 * invZoom, by + 7 * invZoom);
        renderCtx.restore();
      }
    }
  }
}
