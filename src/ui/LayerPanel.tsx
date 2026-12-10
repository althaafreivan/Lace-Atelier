import { useState, type DragEvent } from 'react';
import {
  ChevronLeft,
  Combine,
  Eye,
  EyeOff,
  FolderPlus,
  GripVertical,
  Lock,
  Unlock,
} from 'lucide-react';
import type { BooleanOp, NodeId, SceneNode } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const OP_CYCLE: BooleanOp[] = ['add', 'subtract', 'intersect', 'exclude'];
const OP_BADGE: Record<BooleanOp, { glyph: string; label: string; cls: string }> = {
  add: { glyph: '+', label: 'Add (Union)', cls: 'border-violet-500/50 bg-violet-950/60 text-violet-200' },
  subtract: { glyph: '−', label: 'Subtract (Hole)', cls: 'border-rose-500/60 bg-rose-950/70 text-rose-200' },
  intersect: { glyph: '∩', label: 'Intersect', cls: 'border-cyan-500/60 bg-cyan-950/60 text-cyan-200' },
  exclude: { glyph: '⊕', label: 'Exclude (XOR)', cls: 'border-amber-500/60 bg-amber-950/60 text-amber-200' },
};

export function LayerPanel() {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const rootIds = useAppStore((s) => s.doc.rootIds);
  const nodes = useAppStore((s) => s.doc.nodes);
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);

  const setSelectedIds = useAppStore((s) => s.setSelectedIds);
  const toggleNodeVisibility = useAppStore((s) => s.toggleNodeVisibility);
  const toggleNodeLock = useAppStore((s) => s.toggleNodeLock);
  const setNodeBooleanOp = useAppStore((s) => s.setNodeBooleanOp);
  const reorderRootNode = useAppStore((s) => s.reorderRootNode);
  const groupSelectedNodes = useAppStore((s) => s.groupSelectedNodes);
  const flattenSelectedBoolean = useAppStore((s) => s.flattenSelectedBoolean);
  const setLayerDrawerOpen = useAppStore((s) => s.setLayerDrawerOpen);

  const reversedRootIndices = rootIds
    .map((id, rootIdx) => ({ id, rootIdx }))
    .reverse();

  const handleSelect = (id: NodeId, shiftKey: boolean) => {
    if (shiftKey) {
      const next = selectedIds.includes(id)
        ? selectedIds.filter((s) => s !== id)
        : [...selectedIds, id];
      setSelectedIds(next);
    } else {
      setSelectedIds([id]);
    }
  };

  const handleDrop = (targetRootIdx: number, e: DragEvent) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== targetRootIdx) {
      reorderRootNode(dragIndex, targetRootIdx);
    }
    setDragIndex(null);
  };

  const cycleBooleanOp = (id: NodeId, current: BooleanOp) => {
    const idx = OP_CYCLE.indexOf(current);
    const next = OP_CYCLE[(idx + 1) % OP_CYCLE.length];
    setNodeBooleanOp(id, next);
  };

  const renderLayerRow = (
    node: SceneNode,
    rootIdx: number | null,
    depth: number,
  ) => {
    const isSelected = selectedIds.includes(node.id);
    const isRoot = rootIdx !== null;
    const badge = OP_BADGE[node.booleanOp];
    const elevPct = Math.round(Math.max(0, Math.min(1, node.style.elevation)) * 100);

    return (
      <div key={node.id} className="flex flex-col">
        <div
          draggable={isRoot}
          onDragStart={() => isRoot && setDragIndex(rootIdx)}
          onDragOver={(e) => isRoot && e.preventDefault()}
          onDrop={(e) => isRoot && handleDrop(rootIdx, e)}
          onClick={(e) => handleSelect(node.id, e.shiftKey)}
          style={{ paddingLeft: `${6 + depth * 12}px` }}
          className={`flex flex-col gap-1 rounded border px-1.5 py-1 text-[11px] transition ${
            isSelected
              ? 'border-sky-500/70 bg-sky-950/45 text-sky-100'
              : 'border-zinc-800/70 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {isRoot && <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-zinc-600" />}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleNodeVisibility(node.id);
              }}
              className="text-zinc-400 hover:text-zinc-100"
              title={node.visible ? 'Hide' : 'Show'}
            >
              {node.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 text-zinc-600" />}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleNodeLock(node.id);
              }}
              className="text-zinc-400 hover:text-zinc-100"
              title={node.locked ? 'Unlock' : 'Lock'}
            >
              {node.locked ? (
                <Lock className="h-3 w-3 text-amber-400" />
              ) : (
                <Unlock className="h-3 w-3 text-zinc-600" />
              )}
            </button>

            <span className="min-w-0 flex-1 truncate font-medium">{node.name}</span>

            <button
              type="button"
              title={`${badge.label} — click to cycle`}
              onClick={(e) => {
                e.stopPropagation();
                cycleBooleanOp(node.id, node.booleanOp);
              }}
              className={`flex h-4 w-5 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${badge.cls}`}
            >
              {badge.glyph}
            </button>
          </div>

          {/* Subtle Elevation Progress Indicator */}
          <div className="h-0.5 w-full overflow-hidden rounded bg-zinc-800">
            <div
              className="h-full bg-violet-400/70"
              style={{ width: `${elevPct}%` }}
            />
          </div>
        </div>

        {node.type === 'group' &&
          node.expanded &&
          [...node.childIds].reverse().map((cid) => {
            const child = nodes[cid];
            return child ? renderLayerRow(child, null, depth + 1) : null;
          })}
      </div>
    );
  };

  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/95">
      <div className="flex items-center justify-between border-b border-zinc-800 px-2.5 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Layers ({rootIds.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={groupSelectedNodes}
            title="Group Selected"
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-35"
          >
            <FolderPlus className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={flattenSelectedBoolean}
            title="Flatten Boolean (Clipper2)"
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-amber-200 hover:bg-zinc-700 disabled:opacity-35"
          >
            <Combine className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setLayerDrawerOpen(false)}
            title="Collapse Layer Drawer"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-1 overflow-y-auto p-2">
        {reversedRootIndices.length === 0 ? (
          <div className="rounded border border-dashed border-zinc-800 p-3 text-center text-[11px] text-zinc-500">
            Blank canvas. Draw with Pen (P), Shapes (L/O/R/S), or open Lace-Shui.
          </div>
        ) : (
          reversedRootIndices.map(({ id, rootIdx }) => {
            const node = nodes[id];
            return node ? renderLayerRow(node, rootIdx, 0) : null;
          })
        )}
      </div>
    </aside>
  );
}
