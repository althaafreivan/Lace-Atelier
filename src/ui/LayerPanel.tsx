import { memo, useEffect, useRef, useState, type DragEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  CircleDashed,
  Combine,
  Eye,
  EyeOff,
  Flower2,
  Folder,
  FolderPlus,
  Grid3x3,
  Leaf,
  Lock,
  Plus,
  Sparkles,
  Spline,
  Stamp,
  Unlock,
  Waves,
  X,
} from 'lucide-react';
import {
  resolveNodeSemantics,
  type LayerRole,
  type NodeId,
  type SceneNode,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { SlidingRowHighlight } from './motion';

const ROLE_CYCLE: LayerRole[] = ['fond', 'motif', 'hole'];
const ROLE_META: Record<
  LayerRole,
  { label: string; color: string; bg: string; border: string }
> = {
  fond: {
    label: 'Fond (Ground Mesh)',
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.14)',
    border: 'rgba(45, 212, 191, 0.35)',
  },
  motif: {
    label: 'Motif (Auto-Knockout)',
    color: '#E4E4E7',
    bg: 'var(--bg-control)',
    border: 'var(--border-subtle)',
  },
  hole: {
    label: 'Hole (Punch-Through)',
    color: '#F87171',
    bg: 'rgba(248, 113, 113, 0.16)',
    border: 'rgba(248, 113, 113, 0.35)',
  },
};

function SemanticRoleGlyph({ role }: { role: LayerRole }) {
  if (role === 'fond') {
    return <Grid3x3 size={11} strokeWidth={1.75} style={{ color: '#2DD4BF' }} />;
  }
  if (role === 'hole') {
    return <CircleDashed size={11} strokeWidth={1.75} style={{ color: '#F87171' }} />;
  }
  return <Flower2 size={11} strokeWidth={1.75} style={{ color: '#E4E4E7' }} />;
}

function NodeTypeGlyph({ node }: { node: SceneNode }) {
  const color = 'var(--text-secondary)';
  switch (node.type) {
    case 'group':
      return <Folder size={13} strokeWidth={1.5} style={{ color }} />;
    case 'procedural-laceshui':
      return <Sparkles size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />;
    case 'botanical-motif':
      return <Leaf size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />;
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

export const LayerPanel = memo(function LayerPanel() {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [hoveredLayerId, setHoveredLayerId] = useState<NodeId | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const layerListRef = useRef<HTMLDivElement | null>(null);
  const layerRowRefs = useRef<Map<NodeId, HTMLDivElement>>(new Map());
  const {
    rootIds,
    nodes,
    selectedIds,
    inlineRenameNodeId,
    setSelectedIds,
    setInlineRenameNodeId,
    renameNode,
    openContextMenu,
    toggleNodeVisibility,
    toggleNodeLock,
    setNodeLayerRole,
    reorderRootNode,
    addBlankPathLayer,
    groupSelectedNodes,
    flattenSelectedBoolean,
    setLayerDrawerOpen,
  } = useAppStore(
    useShallow((s) => ({
      rootIds: s.doc.rootIds,
      nodes: s.doc.nodes,
      selectedIds: s.ephemeral.selectedIds,
      inlineRenameNodeId: s.inlineRenameNodeId,
      setSelectedIds: s.setSelectedIds,
      setInlineRenameNodeId: s.setInlineRenameNodeId,
      renameNode: s.renameNode,
      openContextMenu: s.openContextMenu,
      toggleNodeVisibility: s.toggleNodeVisibility,
      toggleNodeLock: s.toggleNodeLock,
      setNodeLayerRole: s.setNodeLayerRole,
      reorderRootNode: s.reorderRootNode,
      addBlankPathLayer: s.addBlankPathLayer,
      groupSelectedNodes: s.groupSelectedNodes,
      flattenSelectedBoolean: s.flattenSelectedBoolean,
      setLayerDrawerOpen: s.setLayerDrawerOpen,
    })),
  );

  useEffect(() => {
    if (!inlineRenameNodeId) return;
    const node = nodes[inlineRenameNodeId];
    if (!node) {
      setInlineRenameNodeId(null);
      return;
    }
    setRenameDraft(node.name);
    requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  }, [inlineRenameNodeId, nodes, setInlineRenameNodeId]);

  const commitInlineRename = () => {
    if (!inlineRenameNodeId) return;
    const trimmed = renameDraft.trim();
    if (trimmed) renameNode(inlineRenameNodeId, trimmed);
    setInlineRenameNodeId(null);
  };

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

  const cycleRole = (id: NodeId, current: LayerRole) => {
    const idx = ROLE_CYCLE.indexOf(current);
    const next = ROLE_CYCLE[(idx + 1) % ROLE_CYCLE.length];
    setNodeLayerRole(id, next);
  };

  const renderLayerRow = (
    node: SceneNode,
    rootIdx: number | null,
    depth: number,
  ) => {
    const isSelected = selectedIds.includes(node.id);
    const isRoot = rootIdx !== null;
    const { layerRole } = resolveNodeSemantics(node);
    const roleMeta = ROLE_META[layerRole];
    const elevPct = Math.round(Math.max(0, Math.min(1, node.style.elevation)) * 100);

    return (
      <div key={node.id} className="flex flex-col">
        <div
          ref={(el) => {
            if (el) layerRowRefs.current.set(node.id, el);
            else layerRowRefs.current.delete(node.id);
          }}
          draggable={isRoot && inlineRenameNodeId !== node.id}
          onDragStart={() => isRoot && setDragIndex(rootIdx)}
          onDragOver={(e) => isRoot && e.preventDefault()}
          onDrop={(e) => isRoot && handleDrop(rootIdx, e)}
          onPointerEnter={() => setHoveredLayerId(node.id)}
          onPointerOver={() => setHoveredLayerId(node.id)}
          onClick={(e) => handleSelect(node.id, e.shiftKey)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!selectedIds.includes(node.id)) {
              setSelectedIds([node.id]);
            }
            openContextMenu({
              x: e.clientX,
              y: e.clientY,
              target: { kind: 'layer', nodeId: node.id },
            });
          }}
          style={{
            height: '28px',
            paddingLeft: `${8 + depth * 12}px`,
            paddingRight: '6px',
            borderRadius: '7px',
            backgroundColor: isSelected ? 'var(--accent-subtle)' : 'transparent',
            boxShadow: 'inset 0 -1px 0 transparent',
            color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
          className="group ui-control relative z-10 mx-1 flex items-center gap-1.5 text-[11px] hover:text-[var(--text-primary)]"
        >
          {/* Clickable Semantic Role Badge (Fond / Motif / Hole) */}
          <button
            type="button"
            data-testid={`layer-role-badge-${node.id}`}
            title={`${roleMeta.label} — click to cycle Fond / Motif / Hole`}
            aria-label={`Layer Role ${layerRole}`}
            onClick={(e) => {
              e.stopPropagation();
              cycleRole(node.id, layerRole);
            }}
            style={{
              width: '18px',
              height: '18px',
              borderRadius: '3px',
              backgroundColor: roleMeta.bg,
              boxShadow: `inset 0 0 0 0.5px ${roleMeta.border}`,
              color: roleMeta.color,
            }}
            className="flex shrink-0 items-center justify-center hover:brightness-110"
          >
            <SemanticRoleGlyph role={layerRole} />
          </button>

          {/* Node Type Icon */}
          <span className="shrink-0">
            <NodeTypeGlyph node={node} />
          </span>

          {/* Layer Name (double-click to inline rename) */}
          {inlineRenameNodeId === node.id ? (
            <input
              ref={renameInputRef}
              type="text"
              data-testid="layer-inline-rename-input"
              value={renameDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitInlineRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitInlineRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInlineRenameNodeId(null);
                }
              }}
              style={{
                backgroundColor: 'var(--bg-control-active)',
                color: 'var(--text-primary)',
                borderRadius: '4px',
                height: '20px',
              }}
              className="min-w-0 flex-1 px-1 text-[11px] font-medium outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setInlineRenameNodeId(node.id);
              }}
              className="min-w-0 flex-1 truncate font-medium"
            >
              {node.name}
            </span>
          )}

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
                backgroundColor:
                  layerRole === 'hole'
                    ? '#F87171'
                    : layerRole === 'fond'
                      ? '#2DD4BF'
                      : 'var(--text-secondary)',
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
            className={`shrink-0 ${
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
            className={`shrink-0 ${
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
    <div
      data-focus-scope="layers"
      data-testid="floating-layer-panel"
      className="flex h-full flex-col overflow-hidden"
    >
      <div
        style={{
          height: '42px',
          boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        }}
        className="flex shrink-0 items-center justify-between px-3.5"
      >
        <div className="flex items-center gap-2">
          <span style={{ color: 'var(--text-primary)' }} className="text-[13.5px] font-semibold">
            Layers
          </span>
          <span
            style={{
              backgroundColor: 'var(--bg-control)',
              color: 'var(--text-secondary)',
              fontFamily: 'var(--font-mono)',
              borderRadius: '999px',
            }}
            className="tabular-nums px-1.5 py-0 text-[10px] leading-[16px]"
          >
            {rootIds.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={addBlankPathLayer}
            title="Add Path Layer"
            style={{
              height: '22px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: '7px',
              color: 'var(--text-primary)',
            }}
            className="ui-control flex items-center gap-0.5 px-1.5 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <Plus size={11} strokeWidth={1.6} />
            <span>Path</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={groupSelectedNodes}
            title="Group Selected"
            style={{
              height: '22px',
              backgroundColor: 'var(--bg-control)',
              borderRadius: '7px',
              color: 'var(--text-primary)',
            }}
            className="ui-control flex items-center px-1.5 text-[10px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
          >
            <FolderPlus size={12} strokeWidth={1.6} />
          </button>
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={flattenSelectedBoolean}
              title="Flatten / Bake Knockout (Clipper2)"
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: '7px',
                color: 'var(--semantic-hem)',
              }}
              className="ui-control flex items-center px-1.5 hover:bg-[var(--bg-control-hover)]"
            >
              <Combine size={12} strokeWidth={1.6} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setLayerDrawerOpen(false)}
            aria-label="Close Layers"
            style={{
              width: '22px',
              height: '22px',
              borderRadius: '999px',
              color: 'var(--text-secondary)',
            }}
            className="ui-control ml-0.5 flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <X size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      <div
        ref={layerListRef}
        onPointerLeave={() => setHoveredLayerId(null)}
        className="relative flex flex-1 flex-col overflow-y-auto py-1.5"
      >
        {reversedRootIndices.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }} className="relative z-10 px-3 py-6 text-center text-[11px]">
            Empty document. Draw on canvas or open Lace Studio.
          </div>
        ) : (
          reversedRootIndices.map(({ id, rootIdx }) => {
            const node = nodes[id];
            return node ? renderLayerRow(node, rootIdx, 0) : null;
          })
        )}
        <SlidingRowHighlight
          activeKey={hoveredLayerId}
          containerRef={layerListRef}
          getActiveRow={() =>
            hoveredLayerId ? (layerRowRefs.current.get(hoveredLayerId) ?? null) : null
          }
          insetX={4}
          borderRadius="7px"
          backgroundColor="rgba(255, 255, 255, 0.075)"
          dataTestId="layer-sliding-highlight"
        />
      </div>
    </div>
  );
});
