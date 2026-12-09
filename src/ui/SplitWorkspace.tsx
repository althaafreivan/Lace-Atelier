import { useRef, useState, type ReactNode } from 'react';
import { PanelLeftClose, PanelRightClose } from 'lucide-react';

interface SplitWorkspaceProps {
  leftPane: ReactNode;
  rightPane: ReactNode;
}

export function SplitWorkspace({ leftPane, rightPane }: SplitWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [splitPct, setSplitPct] = useState(52);
  const [collapsed, setCollapsed] = useState<'none' | 'left' | 'right'>('none');

  const startResize = () => {
    const onMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setSplitPct(Math.max(25, Math.min(75, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-1 overflow-hidden">
      {/* Left 2D Pane (kept mounted so canvas & camera state survive collapse) */}
      <div
        style={{
          width: collapsed === 'right' ? '100%' : `${splitPct}%`,
        }}
        className={`relative min-w-0 flex-col overflow-hidden ${
          collapsed === 'left' ? 'hidden' : 'flex'
        }`}
      >
        {leftPane}
        <button
          type="button"
          onClick={() => setCollapsed(collapsed === 'right' ? 'none' : 'right')}
          title={collapsed === 'right' ? 'Restore Split View' : 'Expand 2D Canvas'}
          className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900/90 px-2 py-1 text-[10px] font-medium text-zinc-200 backdrop-blur hover:border-violet-400"
        >
          <PanelRightClose className="h-3 w-3" />
          <span>{collapsed === 'right' ? 'Split View' : '2D Only'}</span>
        </button>
      </div>

      {/* Drag Divider */}
      {collapsed === 'none' && (
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={startResize}
          title="Drag to resize 2D / 3D split"
          className="w-1.5 shrink-0 cursor-col-resize bg-zinc-800/90 transition hover:bg-violet-500"
        />
      )}

      {/* Right 3D Pane (kept mounted so Three.js WebGL context survives collapse) */}
      <div
        style={{
          width: collapsed === 'left' ? '100%' : `${100 - splitPct}%`,
        }}
        className={`relative min-w-0 flex-col overflow-hidden ${
          collapsed === 'right' ? 'hidden' : 'flex'
        }`}
      >
        {rightPane}
        <button
          type="button"
          onClick={() => setCollapsed(collapsed === 'left' ? 'none' : 'left')}
          title={collapsed === 'left' ? 'Restore Split View' : 'Expand 3D Viewport'}
          className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900/90 px-2 py-1 text-[10px] font-medium text-zinc-200 backdrop-blur hover:border-violet-400"
        >
          <PanelLeftClose className="h-3 w-3" />
          <span>{collapsed === 'left' ? 'Split View' : '3D Only'}</span>
        </button>
      </div>
    </div>
  );
}
