import { useState, type DragEvent } from 'react';
import {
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

const BOOLEAN_OPS: Array<{ op: BooleanOp; glyph: string; label: string }> = [
  { op: 'add', glyph: '+', label: 'Add (Union)' },
  { op: 'subtract', glyph: '−', label: 'Subtract (Hole)' },
  { op: 'intersect', glyph: '∩', label: 'Intersect' },
  { op: 'exclude', glyph: '⊕', label: 'Exclude (XOR)' },
];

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
  const updateSelectedStyle = useAppStore((s) => s.updateSelectedStyle);

  // Display top-most layer first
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

  const renderLayerRow = (
    node: SceneNode,
    rootIdx: number | null,
    depth: number,
  ) => {
    const isSelected = selectedIds.includes(node.id);
    const isRoot = rootIdx !== null;

    return (
      <div key={node.id} className="flex flex-col gap-0.5">
        <div
          draggable={isRoot}
          onDragStart={() => isRoot && setDragIndex(rootIdx)}
          onDragOver={(e) => isRoot && e.preventDefault()}
          onDrop={(e) => isRoot && handleDrop(rootIdx, e)}
          onClick={(e) => handleSelect(node.id, e.shiftKey)}
          style={{ paddingLeft: `${6 + depth * 12}px` }}
          className={`flex items-center gap-1.5 rounded border px-1.5 py-1 text-[11px] transition ${
            isSelected
              ? 'border-sky-500/70 bg-sky-950/50 text-sky-100'
              : 'border-zinc-800/80 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
          }`}
        >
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
            {node.locked ? <Lock className="h-3 w-3 text-amber-400" /> : <Unlock className="h-3 w-3 text-zinc-600" />}
          </button>

          <span className="min-w-0 flex-1 truncate font-medium">{node.name}</span>

          <div
            className="flex items-center rounded border border-zinc-800 bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            {BOOLEAN_OPS.map(({ op, glyph, label }) => {
              const active = node.booleanOp === op;
              return (
                <button
                  key={op}
                  type="button"
                  title={label}
                  onClick={() => setNodeBooleanOp(node.id, op)}
                  className={`px-1 text-[10px] font-bold ${
                    active
                      ? op === 'subtract'
                        ? 'bg-rose-600/80 text-white'
                        : 'bg-violet-600/80 text-white'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {glyph}
                </button>
              );
            })}
          </div>
        </div>

        {isSelected && (
          <div
            className="mx-1 mb-1 flex items-center gap-2 rounded bg-zinc-950/90 px-2 py-1 text-[10px] text-zinc-400"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="shrink-0">Elev</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={node.style.elevation}
              onChange={(e) => updateSelectedStyle({ elevation: parseFloat(e.target.value) })}
              className="h-1 flex-1 accent-violet-500"
            />
            <span className="w-7 text-right tabular-nums">
              {node.style.elevation.toFixed(2)}
            </span>
          </div>
        )}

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
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Layers ({rootIds.length})
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={groupSelectedNodes}
            title="Group Selected Layers"
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700 disabled:opacity-35"
          >
            <FolderPlus className="h-3 w-3" />
            <span>Group</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={flattenSelectedBoolean}
            title="Bake Boolean via Clipper2"
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-zinc-700 disabled:opacity-35"
          >
            <Combine className="h-3 w-3" />
            <span>Flatten</span>
          </button>
        </div>
      </div>

      <div className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-0.5">
        {reversedRootIndices.map(({ id, rootIdx }) => {
          const node = nodes[id];
          return node ? renderLayerRow(node, rootIdx, 0) : null;
        })}
      </div>
    </div>
  );
}
