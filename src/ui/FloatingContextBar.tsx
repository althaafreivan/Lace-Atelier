import {
  AlignCenterHorizontal,
  Combine,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  MinusCircle,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function FloatingContextBar() {
  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const nodes = useAppStore((s) => s.doc.nodes);

  const toggleSelectedSubtract = useAppStore((s) => s.toggleSelectedSubtract);
  const duplicateSelectedNodes = useAppStore((s) => s.duplicateSelectedNodes);
  const flipSelectedNodes = useAppStore((s) => s.flipSelectedNodes);
  const alignSelectedCenter = useAppStore((s) => s.alignSelectedCenter);
  const flattenSelectedBoolean = useAppStore((s) => s.flattenSelectedBoolean);
  const deleteSelectedNodes = useAppStore((s) => s.deleteSelectedNodes);

  if (workspaceMode === '3d-lookdev' || selectedIds.length === 0) return null;

  const isSubtract = selectedIds.some((id) => nodes[id]?.booleanOp === 'subtract');

  return (
    <div
      style={{
        bottom: '12px',
        zIndex: 'var(--z-floating)',
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border-default)',
        borderRadius: 'var(--radius-md)',
      }}
      className="ui-popover absolute left-1/2 flex -translate-x-1/2 items-center gap-1 px-1.5 py-1 text-[11px]"
    >
      <button
        type="button"
        onClick={toggleSelectedSubtract}
        title="Toggle Hole / Subtract Cutout"
        style={{
          height: '22px',
          backgroundColor: isSubtract ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
          color: isSubtract ? 'var(--semantic-danger)' : 'var(--text-primary)',
          borderRadius: 'var(--radius-sm)',
        }}
        className="ui-control flex items-center gap-1 px-2 font-medium hover:bg-[var(--bg-control-hover)]"
      >
        <MinusCircle size={12} strokeWidth={1.5} />
        <span>{isSubtract ? 'Hole ON' : 'Hole'}</span>
      </button>

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        onClick={duplicateSelectedNodes}
        title="Duplicate (Alt+Drag)"
        style={{ height: '22px', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center gap-1 px-1.5 hover:bg-[var(--bg-control-hover)]"
      >
        <Copy size={12} strokeWidth={1.5} />
        <span className="hidden sm:inline">Dup</span>
      </button>

      <button
        type="button"
        onClick={() => flipSelectedNodes('h')}
        title="Flip Horizontal"
        style={{ height: '22px', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center px-1.5 hover:bg-[var(--bg-control-hover)]"
      >
        <FlipHorizontal2 size={12} strokeWidth={1.5} />
      </button>

      <button
        type="button"
        onClick={() => flipSelectedNodes('v')}
        title="Flip Vertical"
        style={{ height: '22px', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center px-1.5 hover:bg-[var(--bg-control-hover)]"
      >
        <FlipVertical2 size={12} strokeWidth={1.5} />
      </button>

      <button
        type="button"
        onClick={alignSelectedCenter}
        title="Center in Master Tile"
        style={{ height: '22px', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center px-1.5 hover:bg-[var(--bg-control-hover)]"
      >
        <AlignCenterHorizontal size={12} strokeWidth={1.5} />
      </button>

      {selectedIds.length >= 2 && (
        <button
          type="button"
          onClick={flattenSelectedBoolean}
          title="Flatten Boolean via Clipper2"
          style={{ height: '22px', color: 'var(--semantic-hem)', borderRadius: 'var(--radius-sm)' }}
          className="ui-control flex items-center gap-1 px-1.5 hover:bg-[var(--bg-control-hover)]"
        >
          <Combine size={12} strokeWidth={1.5} />
          <span>Bake</span>
        </button>
      )}

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        onClick={deleteSelectedNodes}
        title="Delete Selected (Del)"
        style={{ height: '22px', color: 'var(--semantic-danger)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center px-1.5 hover:bg-[rgba(239,68,68,0.14)]"
      >
        <Trash2 size={12} strokeWidth={1.5} />
      </button>
    </div>
  );
}
