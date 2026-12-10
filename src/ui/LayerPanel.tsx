import { useState, type DragEvent } from 'react';
import {
  Combine,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  Grid3x3,
  Lock,
  Plus,
  Sparkles,
  Spline,
  Stamp,
  Unlock,
  Waves,
} from 'lucide-react';
import type { BooleanOp, NodeId, SceneNode } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const OP_CYCLE: BooleanOp[] = ['add', 'subtract', 'intersect', 'exclude'];
const OP_GLYPH: Record<BooleanOp, { glyph: string; label: string }> = {
  add: { glyph: '+', label: 'Add (Union)' },
  subtract: { glyph: '−', label: 'Subtract (Hole)' },
  intersect: { glyph: '∩', label: 'Intersect' },
  exclude: { glyph: '⊕', label: 'Exclude (XOR)' },
};

function NodeTypeGlyph({ node }: { node: SceneNode }) {
  const color = 'var(--text-secondary)';
  switch (node.type) {
    case 'group':
      return <Folder size={13} strokeWidth={1.5} style={{ color }} />;
    case 'procedural-laceshui':
      return <Sparkles size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />;
    case 'procedural-scallop':
      return <Waves size={13} strokeWidth={1.5} style={{ color }} />;
    case 'procedural-tulle':
      return <Grid3x3 size={13} strokeWidth={1.5} style={{ color }} />;
    case 'procedural-stamp':
      return <Stamp size={13} strokeWidth={1.5} style={{ color }} />;
    default:
      return <Spline size={13} strokeWidth={1.5} style={{ color }} />;
  }
}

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
  const addBlankPathLayer = useAppStore((s) => s.addBlankPathLayer);
  const groupSelectedNodes = useAppStore((s) => s.groupSelectedNodes);
  const flattenSelectedBoolean = useAppStore((s) => s.flattenSelectedBoolean);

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
    const opInfo = OP_GLYPH[node.booleanOp];
    const elevPct = Math.round(Math.max(0, Math.min(1, node.style.elevation)) * 100);
    const isSubtract = node.booleanOp === 'subtract';

    return (
      <div key={node.id} className="flex flex-col">
        <div
          draggable={isRoot}
          onDragStart={() => isRoot && setDragIndex(rootIdx)}
          onDragOver={(e) => isRoot && e.preventDefault()}
          onDrop={(e) => isRoot && handleDrop(rootIdx, e)}
          onClick={(e) => handleSelect(node.id, e.shiftKey)}
          style={{
            height: '28px',
            paddingLeft: `${8 + depth * 12}px`,
            paddingRight: '6px',
            backgroundColor: isSelected ? 'var(--accent-subtle)' : 'transparent',
            borderBottom: '1px solid transparent',
            color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
          className="group ui-control flex items-center gap-1.5 text-[11px] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
        >
          {/* Boolean Op Badge */}
          <button
            type="button"
            title={`${opInfo.label} — click to cycle`}
            onClick={(e) => {
              e.stopPropagation();
              cycleBooleanOp(node.id, node.booleanOp);
            }}
            style={{
              width: '16px',
              height: '16px',
              borderRadius: '3px',
              backgroundColor: isSubtract ? 'rgba(239, 68, 68, 0.14)' : 'var(--bg-control)',
              color: isSubtract ? 'var(--semantic-danger)' : 'var(--text-secondary)',
            }}
            className="flex shrink-0 items-center justify-center text-[10px] font-semibold"
          >
            {opInfo.glyph}
          </button>

          {/* Node Type Icon */}
          <span className="shrink-0">
            <NodeTypeGlyph node={node} />
          </span>

          {/* Layer Name */}
          <span className="min-w-0 flex-1 truncate font-medium">{node.name}</span>

          {/* Mini Elevation Bar 24x3px */}
          <div
            title={`Elevation ${elevPct}%`}
            style={{
              width: '24px',
              height: '3px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: '2px',
            }}
            className="shrink-0 overflow-hidden"
          >
            <div
              style={{
                width: `${elevPct}%`,
                height: '100%',
                backgroundColor: isSubtract ? 'var(--semantic-danger)' : 'var(--text-secondary)',
              }}
            />
          </div>

          {/* Hover / Active Lock & Eye */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleNodeLock(node.id);
            }}
            title={node.locked ? 'Unlock' : 'Lock'}
            style={{ color: node.locked ? 'var(--semantic-hem)' : 'var(--text-muted)' }}
            className={`shrink-0 transition-opacity ${
              node.locked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 hover:text-[var(--text-primary)]'
            }`}
          >
            {node.locked ? <Lock size={12} strokeWidth={1.5} /> : <Unlock size={12} strokeWidth={1.5} />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleNodeVisibility(node.id);
            }}
            title={node.visible ? 'Hide' : 'Show'}
            style={{ color: node.visible ? 'var(--text-secondary)' : 'var(--text-muted)' }}
            className={`shrink-0 transition-opacity ${
              !node.visible ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 hover:text-[var(--text-primary)]'
            }`}
          >
            {node.visible ? <Eye size={12} strokeWidth={1.5} /> : <EyeOff size={12} strokeWidth={1.5} />}
          </button>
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
    <aside
      style={{
        width: '216px',
        backgroundColor: 'var(--bg-panel)',
        borderRight: '1px solid var(--border-subtle)',
        zIndex: 'var(--z-panels)',
      }}
      className="flex h-full shrink-0 flex-col"
    >
      <div
        style={{
          height: '32px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
        className="flex shrink-0 items-center justify-between px-2.5"
      >
        <span style={{ color: 'var(--text-secondary)' }} className="text-[11px] font-medium">
          Layers
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={addBlankPathLayer}
            title="Add Path Layer"
            style={{
              height: '20px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control flex items-center gap-0.5 px-1.5 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <Plus size={11} strokeWidth={1.5} />
            <span>Path</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={groupSelectedNodes}
            title="Group Selected"
            style={{
              height: '20px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control flex items-center gap-0.5 px-1.5 text-[10px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
          >
            <FolderPlus size={11} strokeWidth={1.5} />
            <span>Group</span>
          </button>
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={flattenSelectedBoolean}
              title="Flatten Boolean (Clipper2)"
              style={{
                height: '20px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--semantic-hem)',
              }}
              className="ui-control flex items-center px-1 hover:bg-[var(--bg-control-hover)]"
            >
              <Combine size={11} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto py-1">
        {reversedRootIndices.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }} className="px-3 py-6 text-center text-[11px]">
            Empty document. Draw on canvas or open Lace-Shui.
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
