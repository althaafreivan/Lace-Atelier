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
    <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900/92 px-1.5 py-1 text-[10px] shadow-lg backdrop-blur">
      <button
        type="button"
        onClick={toggleSelectedSubtract}
        title="Toggle Hole / Subtract Cutout"
        className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
          isSubtract
            ? 'bg-rose-600 text-white'
            : 'text-zinc-200 hover:bg-zinc-800'
        }`}
      >
        <MinusCircle className="h-3 w-3" />
        <span>{isSubtract ? 'Hole ON' : 'Hole'}</span>
      </button>

      <div className="h-3.5 w-px bg-zinc-700" />

      <button
        type="button"
        onClick={duplicateSelectedNodes}
        title="Duplicate (Alt+Drag)"
        className="flex items-center gap-1 rounded px-1.5 py-1 text-zinc-200 hover:bg-zinc-800"
      >
        <Copy className="h-3 w-3" />
        <span className="hidden sm:inline">Dup</span>
      </button>

      <button
        type="button"
        onClick={() => flipSelectedNodes('h')}
        title="Flip Horizontal"
        className="rounded p-1 text-zinc-200 hover:bg-zinc-800"
      >
        <FlipHorizontal2 className="h-3 w-3" />
      </button>

      <button
        type="button"
        onClick={() => flipSelectedNodes('v')}
        title="Flip Vertical"
        className="rounded p-1 text-zinc-200 hover:bg-zinc-800"
      >
        <FlipVertical2 className="h-3 w-3" />
      </button>

      <button
        type="button"
        onClick={alignSelectedCenter}
        title="Center in Master Tile"
        className="rounded p-1 text-zinc-200 hover:bg-zinc-800"
      >
        <AlignCenterHorizontal className="h-3 w-3" />
      </button>

      {selectedIds.length >= 2 && (
        <button
          type="button"
          onClick={flattenSelectedBoolean}
          title="Flatten Boolean via Clipper2"
          className="flex items-center gap-1 rounded px-1.5 py-1 text-amber-300 hover:bg-zinc-800"
        >
          <Combine className="h-3 w-3" />
          <span>Bake</span>
        </button>
      )}

      <div className="h-3.5 w-px bg-zinc-700" />

      <button
        type="button"
        onClick={deleteSelectedNodes}
        title="Delete Selected (Del)"
        className="rounded p-1 text-rose-300 hover:bg-rose-950/60"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}
