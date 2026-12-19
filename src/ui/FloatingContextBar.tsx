import { memo } from 'react';
import {
  AlignCenterHorizontal,
  Combine,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  MinusCircle,
  Trash2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore';
import { SPRING_SNAPPY, SpringPresence, useGlassSurface, type MotionValues } from './motion';

function composeBottomBarTransform(v: MotionValues): string {
  return `translate3d(-50%, ${v.y.toFixed(2)}px, 0) scale3d(${v.scaleX.toFixed(4)}, ${v.scaleY.toFixed(4)}, 1)`;
}

export const FloatingContextBar = memo(function FloatingContextBar() {
  const {
    workspaceMode,
    selectedIds,
    isSubtract,
    toggleSelectedSubtract,
    duplicateSelectedNodes,
    flipSelectedNodes,
    alignSelectedCenter,
    flattenSelectedBoolean,
    deleteSelectedNodes,
  } = useAppStore(
    useShallow((s) => ({
      workspaceMode: s.viewport.workspaceMode,
      selectedIds: s.ephemeral.selectedIds,
      isSubtract: s.ephemeral.selectedIds.some((id) => s.doc.nodes[id]?.booleanOp === 'subtract'),
      toggleSelectedSubtract: s.toggleSelectedSubtract,
      duplicateSelectedNodes: s.duplicateSelectedNodes,
      flipSelectedNodes: s.flipSelectedNodes,
      alignSelectedCenter: s.alignSelectedCenter,
      flattenSelectedBoolean: s.flattenSelectedBoolean,
      deleteSelectedNodes: s.deleteSelectedNodes,
    })),
  );

  const visible = workspaceMode !== '3d-lookdev' && selectedIds.length > 0;
  const useBarGlass = useGlassSurface('floating-context-bar', visible);

  return (
    <SpringPresence
      present={visible}
      spring={SPRING_SNAPPY}
      from={{ x: 0, y: 8, scale: 0.96, opacity: 0 }}
      composeTransform={composeBottomBarTransform}
      style={{
        bottom: '12px',
        left: '50%',
        zIndex: 'var(--z-floating)',
        backgroundColor: useBarGlass ? undefined : 'var(--surface-solid-2)',
        boxShadow: useBarGlass ? undefined : 'var(--shadow-float-sm), var(--specular-hairline)',
        borderRadius: '10px',
        pointerEvents: visible ? 'auto' : 'none',
      }}
      className={`${useBarGlass ? 'glass-surface ' : ''}absolute flex items-center gap-1 px-1.5 py-1 text-[11px]`}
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

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--menu-divider)' }} />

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

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--menu-divider)' }} />

      <button
        type="button"
        onClick={deleteSelectedNodes}
        title="Delete Selected (Del)"
        style={{ height: '22px', color: 'var(--semantic-danger)', borderRadius: 'var(--radius-sm)' }}
        className="ui-control flex items-center px-1.5 hover:bg-[rgba(239,68,68,0.14)]"
      >
        <Trash2 size={12} strokeWidth={1.5} />
      </button>
    </SpringPresence>
  );
});
