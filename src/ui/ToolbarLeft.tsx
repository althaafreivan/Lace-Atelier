import { useRef, useState } from 'react';
import {
  Brush,
  Circle,
  Combine,
  Flower2,
  Grid3x3,
  Layers,
  Minus,
  MousePointer2,
  MoveHorizontal,
  PenTool,
  Pointer,
  Sparkles,
  Spline,
  Square,
  Stamp,
  Waves,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ProTooltip } from './primitives';

type FlyoutGroup = 'pen' | 'shapes' | 'generators' | null;

export function ToolbarLeft() {
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const layerDrawerOpen = useAppStore((s) => s.viewport.layerDrawerOpen);

  const setActiveTool = useAppStore((s) => s.setActiveTool);
  const setLayerDrawerOpen = useAppStore((s) => s.setLayerDrawerOpen);
  const addScallopLayer = useAppStore((s) => s.addScallopLayer);
  const addTulleLayer = useAppStore((s) => s.addTulleLayer);
  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);

  const [openFlyout, setOpenFlyout] = useState<FlyoutGroup>(null);
  const [lastPenTool, setLastPenTool] = useState<'pen' | 'curvature'>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<'line' | 'ellipse' | 'rect' | 'petal'>(
    'line',
  );
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectPenVariant = (tool: 'pen' | 'curvature') => {
    setLastPenTool(tool);
    setActiveTool(tool);
    setOpenFlyout(null);
  };

  const selectShapeVariant = (tool: 'line' | 'ellipse' | 'rect' | 'petal') => {
    setLastShapeTool(tool);
    setActiveTool(tool);
    setOpenFlyout(null);
  };

  const PenIcon = lastPenTool === 'curvature' ? Spline : PenTool;
  const ShapeIcon =
    lastShapeTool === 'ellipse'
      ? Circle
      : lastShapeTool === 'rect'
        ? Square
        : lastShapeTool === 'petal'
          ? Flower2
          : Minus;

  const isPenActive = activeTool === 'pen' || activeTool === 'curvature';
  const isShapeActive =
    activeTool === 'line' ||
    activeTool === 'ellipse' ||
    activeTool === 'rect' ||
    activeTool === 'petal';

  const startHoldFlyout = (flyout?: FlyoutGroup) => {
    if (!flyout) return;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      setOpenFlyout(flyout);
      holdTimerRef.current = null;
    }, 240);
  };

  const cancelHoldFlyout = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const slotButton = (
    active: boolean,
    label: string,
    shortcut: string,
    onClick: () => void,
    Icon: typeof MousePointer2,
    flyout?: FlyoutGroup,
  ) => (
    <ProTooltip label={label} shortcut={shortcut} side="right">
      <button
        type="button"
        onClick={onClick}
        onPointerDown={() => startHoldFlyout(flyout)}
        onPointerUp={cancelHoldFlyout}
        onPointerLeave={cancelHoldFlyout}
        onContextMenu={(e) => {
          if (flyout) {
            e.preventDefault();
            setOpenFlyout((cur) => (cur === flyout ? null : flyout));
          }
        }}
        aria-label={`${label} (${shortcut})`}
        style={{
          width: '32px',
          height: '32px',
          borderRadius: 'var(--radius-sm)',
          backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
          color: active ? 'var(--accent)' : 'var(--text-secondary)',
          border: active ? '1px solid var(--accent-border)' : '1px solid transparent',
        }}
        className="ui-control ui-btn-press relative flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
      >
        <Icon size={16} strokeWidth={1.5} />
        {flyout && (
          <span
            aria-hidden="true"
            style={{
              width: 0,
              height: 0,
              borderLeft: '4px solid transparent',
              borderBottom: `4px solid ${active ? 'var(--accent)' : 'var(--text-muted)'}`,
            }}
            className="pointer-events-none absolute right-[3px] bottom-[3px]"
          />
        )}
      </button>
    </ProTooltip>
  );

  const flyoutStyle = {
    zIndex: 'var(--z-popover)',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-default)',
    borderRadius: 'var(--radius-md)',
  };

  return (
    <aside
      style={{
        width: '44px',
        backgroundColor: 'var(--bg-panel)',
        borderRight: '1px solid var(--border-subtle)',
        zIndex: 'var(--z-panels)',
      }}
      className="relative flex shrink-0 flex-col items-center gap-[4px] py-2"
    >
      {/* 1. Select & Transform (V) */}
      {slotButton(
        activeTool === 'select',
        'Select & Transform',
        'V',
        () => {
          setActiveTool('select');
          setOpenFlyout(null);
        },
        MousePointer2,
      )}

      {/* 2. Direct Node & Segment Edit (A) */}
      {slotButton(
        activeTool === 'node-edit',
        'Direct Node & Segment Edit',
        'A',
        () => {
          setActiveTool('node-edit');
          setOpenFlyout(null);
        },
        Pointer,
      )}

      {/* 3. Pen / Curvature Flyout */}
      <div className="relative">
        {slotButton(
          isPenActive,
          lastPenTool === 'curvature' ? 'Curvature Spline' : 'Bezier Pen',
          lastPenTool === 'curvature' ? 'C' : 'P',
          () => {
            if (isPenActive) {
              setOpenFlyout((cur) => (cur === 'pen' ? null : 'pen'));
            } else {
              selectPenVariant(lastPenTool);
            }
          },
          PenIcon,
          'pen',
        )}
        {openFlyout === 'pen' && (
          <div style={flyoutStyle} className="ui-popover absolute top-0 left-10 flex w-44 flex-col p-1 text-[11px]">
            <button
              type="button"
              onClick={() => selectPenVariant('pen')}
              style={{
                backgroundColor: activeTool === 'pen' ? 'var(--accent-subtle)' : 'transparent',
                color: activeTool === 'pen' ? 'var(--accent)' : 'var(--text-primary)',
                borderRadius: 'var(--radius-sm)',
              }}
              className="ui-control flex items-center justify-between px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <span className="flex items-center gap-2">
                <PenTool size={14} strokeWidth={1.5} /> Classic Pen
              </span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                P
              </span>
            </button>
            <button
              type="button"
              onClick={() => selectPenVariant('curvature')}
              style={{
                backgroundColor: activeTool === 'curvature' ? 'var(--accent-subtle)' : 'transparent',
                color: activeTool === 'curvature' ? 'var(--accent)' : 'var(--text-primary)',
                borderRadius: 'var(--radius-sm)',
              }}
              className="ui-control flex items-center justify-between px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <span className="flex items-center gap-2">
                <Spline size={14} strokeWidth={1.5} /> Curvature Tool
              </span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                C
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Shapes Flyout */}
      <div className="relative">
        {slotButton(
          isShapeActive,
          lastShapeTool === 'ellipse'
            ? 'Ellipse / Eyelet'
            : lastShapeTool === 'rect'
              ? 'Rectangle'
              : lastShapeTool === 'petal'
                ? 'Lace Petal / Teardrop'
                : 'Straight Line',
          lastShapeTool === 'ellipse'
            ? 'O'
            : lastShapeTool === 'rect'
              ? 'R'
              : lastShapeTool === 'petal'
                ? 'S'
                : 'L',
          () => {
            if (isShapeActive) {
              setOpenFlyout((cur) => (cur === 'shapes' ? null : 'shapes'));
            } else {
              selectShapeVariant(lastShapeTool);
            }
          },
          ShapeIcon,
          'shapes',
        )}
        {openFlyout === 'shapes' && (
          <div style={flyoutStyle} className="ui-popover absolute top-0 left-10 flex w-44 flex-col p-1 text-[11px]">
            {(
              [
                ['line', 'Line', 'L', Minus],
                ['ellipse', 'Ellipse / Eyelet', 'O', Circle],
                ['rect', 'Rectangle', 'R', Square],
                ['petal', 'Petal / Teardrop', 'S', Flower2],
              ] as const
            ).map(([toolId, label, key, SubIcon]) => (
              <button
                key={toolId}
                type="button"
                onClick={() => selectShapeVariant(toolId)}
                style={{
                  backgroundColor: activeTool === toolId ? 'var(--accent-subtle)' : 'transparent',
                  color: activeTool === toolId ? 'var(--accent)' : 'var(--text-primary)',
                  borderRadius: 'var(--radius-sm)',
                }}
                className="ui-control flex items-center justify-between px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
              >
                <span className="flex items-center gap-2">
                  <SubIcon size={14} strokeWidth={1.5} /> {label}
                </span>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                  {key}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 5. Stabilized Brush (B) */}
      {slotButton(
        activeTool === 'brush',
        'Stabilized Brush',
        'B',
        () => {
          setActiveTool('brush');
          setOpenFlyout(null);
        },
        Brush,
      )}

      {/* 6. Shape Builder (M) */}
      {slotButton(
        activeTool === 'shape-builder',
        'Shape Builder (Union / Alt-Punch)',
        'M',
        () => {
          setActiveTool('shape-builder');
          setOpenFlyout(null);
        },
        Combine,
      )}

      {/* 7. Stroke Width / Taper (W) */}
      {slotButton(
        activeTool === 'width',
        'Stroke Width / Taper',
        'W',
        () => {
          setActiveTool('width');
          setOpenFlyout(null);
        },
        MoveHorizontal,
      )}

      {/* 8. Generators Flyout (Lace-Shui, Scallop, Tulle, Stamp) */}
      <div className="relative">
        {slotButton(
          activeTool === 'stamp',
          'Lace Generators & Picot Stamp',
          'G',
          () => setOpenFlyout((cur) => (cur === 'generators' ? null : 'generators')),
          Sparkles,
          'generators',
        )}
        {openFlyout === 'generators' && (
          <div style={flyoutStyle} className="ui-popover absolute top-0 left-10 flex w-48 flex-col p-1 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setLaceShuiOpen(true);
                setOpenFlyout(null);
              }}
              style={{ color: 'var(--accent)', borderRadius: 'var(--radius-sm)' }}
              className="ui-control flex items-center gap-2 px-2 py-1.5 text-left font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Sparkles size={14} strokeWidth={1.5} />
              <span>Lace-Shui Studio...</span>
            </button>
            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
            <button
              type="button"
              onClick={() => {
                addScallopLayer();
                setOpenFlyout(null);
              }}
              style={{ color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
              className="ui-control flex items-center gap-2 px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <Waves size={14} strokeWidth={1.5} />
              <span>Add Scallop Arch</span>
            </button>
            <button
              type="button"
              onClick={() => {
                addTulleLayer();
                setOpenFlyout(null);
              }}
              style={{ color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
              className="ui-control flex items-center gap-2 px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <Grid3x3 size={14} strokeWidth={1.5} />
              <span>Add Tulle Netting</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTool('stamp');
                setOpenFlyout(null);
              }}
              style={{
                backgroundColor: activeTool === 'stamp' ? 'var(--accent-subtle)' : 'transparent',
                color: activeTool === 'stamp' ? 'var(--accent)' : 'var(--text-primary)',
                borderRadius: 'var(--radius-sm)',
              }}
              className="ui-control flex items-center justify-between px-2 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
            >
              <span className="flex items-center gap-2">
                <Stamp size={14} strokeWidth={1.5} /> Path Stamp / Picot
              </span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                G
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom: Toggle Layer Drawer */}
      <div className="mt-auto pt-2">
        <ProTooltip label="Toggle Layer Drawer" side="right">
          <button
            type="button"
            onClick={() => setLayerDrawerOpen(!layerDrawerOpen)}
            aria-label="Toggle Layers Drawer"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: layerDrawerOpen ? 'var(--bg-control-active)' : 'transparent',
              color: layerDrawerOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <Layers size={16} strokeWidth={1.5} />
          </button>
        </ProTooltip>
      </div>
    </aside>
  );
}
