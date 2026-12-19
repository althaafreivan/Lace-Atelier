import { memo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Combine,
  Crosshair,
  Dices,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Leaf,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  resolveNodeSemantics,
  type BooleanOp,
  type FillPattern,
  type HandleMode,
  type LayerRole,
  type NodeStyle,
  type SceneNode,
  type StrokeAlign,
  type SymmetryMode,
  type TaperPresetId,
} from '../engine/document/schema';
import { getBBoxForNodes } from '../engine/geometry/spatialIndex';
import { isEmptyBBox } from '../engine/geometry/transform';
import { getArchetypePreset } from '../engine/procedural/laceShui/presets';
import { useAppStore } from '../store/useAppStore';
import { SpringContentSlide } from './motion';
import { NodeInspector } from './NodeInspector';
import { PBRSkirtInspector } from './PBRSkirtInspector';
import {
  CollapsibleSection,
  FillSlider,
  ScrubInput,
  SegmentedControl,
} from './primitives';

const HANDLE_MODES: ReadonlyArray<{ id: HandleMode; label: string }> = [
  { id: 'corner', label: 'Corner' },
  { id: 'mirrored', label: 'Mirror' },
  { id: 'asymmetric', label: 'Asym' },
  { id: 'auto-smooth', label: 'Smooth' },
];

const TAPER_PRESETS: ReadonlyArray<{ id: TaperPresetId; label: string }> = [
  { id: 'uniform', label: 'Uniform' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'teardrop', label: 'Tear' },
  { id: 'ribbon', label: 'Ribbon' },
];

const BOOL_OPS: ReadonlyArray<{ id: BooleanOp; label: string }> = [
  { id: 'add', label: '+ Add' },
  { id: 'subtract', label: '− Hole' },
  { id: 'intersect', label: '∩ Clip' },
  { id: 'exclude', label: '⊕ XOR' },
];

const TILE_PRESETS: ReadonlyArray<{ id: string; label: string; w: number; h: number }> = [
  { id: '2:1', label: '2:1', w: 1024, h: 512 },
  { id: '3:1', label: '3:1', w: 1536, h: 512 },
  { id: '1:1', label: '1:1', w: 1024, h: 1024 },
];

const SYM_MODES: ReadonlyArray<{ mode: SymmetryMode; label: string }> = [
  { mode: 'frieze-p1', label: 'Frieze Repeat (p1)' },
  { mode: 'frieze-p1m1', label: 'Frieze Mirror (p1m1)' },
  { mode: 'frieze-p11g', label: 'Frieze Glide (p11g)' },
  { mode: 'wall-p1', label: 'Wallpaper Grid (p1)' },
  { mode: 'wall-p2mm', label: 'Wallpaper Mirror (p2mm)' },
  { mode: 'wall-p4m', label: 'Kaleidoscope (p4m)' },
  { mode: 'wall-halfdrop', label: 'Half-Drop Brick' },
  { mode: 'none', label: 'None' },
];

const SPLIT_TABS: ReadonlyArray<{ id: 'selection' | 'lookdev'; label: string }> = [
  { id: 'selection', label: 'Selection' },
  { id: 'lookdev', label: '3D & PBR' },
];

const STROKE_ALIGNS: ReadonlyArray<{ id: StrokeAlign; label: string }> = [
  { id: 'inside', label: 'In' },
  { id: 'center', label: 'Center' },
  { id: 'outside', label: 'Out' },
];

const FILL_PATTERNS: ReadonlyArray<{ id: FillPattern; label: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'gauze-hatch', label: 'Gauze' },
  { id: 'fine-mesh', label: 'Mesh' },
];

const LAYER_ROLES: ReadonlyArray<{ id: LayerRole; label: string }> = [
  { id: 'fond', label: 'Fond' },
  { id: 'motif', label: 'Motif' },
  { id: 'hole', label: 'Hole' },
];

const STYLE_QUICK_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  patch: Partial<NodeStyle>;
}> = [
  {
    id: 'solid',
    label: 'Solid',
    patch: {
      fillEnabled: true,
      fillPattern: 'solid',
      fillOpacity: 1,
      strokeEnabled: false,
      doubleOutline: false,
    },
  },
  {
    id: 'outline',
    label: 'Outline',
    patch: {
      fillEnabled: false,
      strokeEnabled: true,
      strokeWidth: 6,
      strokeAlign: 'outside',
    },
  },
  {
    id: 'fill-out',
    label: 'Fill + Out',
    patch: {
      fillEnabled: true,
      fillPattern: 'solid',
      fillOpacity: 1,
      strokeEnabled: true,
      strokeWidth: 4,
      strokeAlign: 'center',
    },
  },
  {
    id: 'lace-petal',
    label: 'Lace Petal',
    patch: {
      fillEnabled: true,
      fillPattern: 'gauze-hatch',
      fillOpacity: 0.65,
      fillHatchSpacing: 5,
      fillHatchAngleDeg: 45,
      strokeEnabled: true,
      strokeWidth: 5,
      strokeAlign: 'outside',
      elevation: 0.95,
    },
  },
];

export const ContextInspector = memo(function ContextInspector() {
  const {
    workspaceMode,
    activeTool,
    selectedIds,
    selectedAnchorIds,
    doc,
    showGrid,
    snapEnabled,
    smartAxes,
    beginHistoryScrub,
    commitHistoryScrub,
    cancelHistoryScrub,
    setTileSize,
    setSymmetryMode,
    updateSymmetry,
    setShowGrid,
    updateSnapConfig,
    updateSelectedStyle,
    updateSelectedTransform,
    updateSelectedDimensions,
    updateSelectedAnchorPos,
    updateSelectedAnchorHandleMode,
    healDeleteSelectedAnchors,
    setNodeBooleanOp,
    offsetSelectedPath,
    expandSelectedOutlineToPath,
    setSelectedTaperPreset,
    setSelectedCornerRadius,
    flattenSelectedBoolean,
    flipSelectedNodes,
    updateSelectedSemantics,
    alignSelectedNodes,
    distributeSelectedNodes,
  } = useAppStore(
    useShallow((s) => ({
      workspaceMode: s.viewport.workspaceMode,
      activeTool: s.viewport.activeTool,
      selectedIds: s.ephemeral.selectedIds,
      selectedAnchorIds: s.ephemeral.selectedAnchorIds,
      doc: s.doc,
      showGrid: s.viewport.showGrid,
      snapEnabled: s.viewport.snapConfig.enabled,
      smartAxes: s.viewport.snapConfig.snapToAxes,
      beginHistoryScrub: s.beginHistoryScrub,
      commitHistoryScrub: s.commitHistoryScrub,
      cancelHistoryScrub: s.cancelHistoryScrub,
      setTileSize: s.setTileSize,
      setSymmetryMode: s.setSymmetryMode,
      updateSymmetry: s.updateSymmetry,
      setShowGrid: s.setShowGrid,
      updateSnapConfig: s.updateSnapConfig,
      updateSelectedStyle: s.updateSelectedStyle,
      updateSelectedTransform: s.updateSelectedTransform,
      updateSelectedDimensions: s.updateSelectedDimensions,
      updateSelectedAnchorPos: s.updateSelectedAnchorPos,
      updateSelectedAnchorHandleMode: s.updateSelectedAnchorHandleMode,
      healDeleteSelectedAnchors: s.healDeleteSelectedAnchors,
      setNodeBooleanOp: s.setNodeBooleanOp,
      offsetSelectedPath: s.offsetSelectedPath,
      expandSelectedOutlineToPath: s.expandSelectedOutlineToPath,
      setSelectedTaperPreset: s.setSelectedTaperPreset,
      setSelectedCornerRadius: s.setSelectedCornerRadius,
      flattenSelectedBoolean: s.flattenSelectedBoolean,
      flipSelectedNodes: s.flipSelectedNodes,
      updateSelectedSemantics: s.updateSelectedSemantics,
      alignSelectedNodes: s.alignSelectedNodes,
      distributeSelectedNodes: s.distributeSelectedNodes,
    })),
  );

  const [splitTab, setSplitTab] = useState<'selection' | 'lookdev'>('selection');

  if (workspaceMode === '3d-lookdev') {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div
          style={{
            height: '42px',
            boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
          }}
          className="flex shrink-0 items-center justify-between px-3.5"
        >
          <span style={{ color: 'var(--text-primary)' }} className="text-[13.5px] font-semibold">
            3D & PBR
          </span>
        </div>
        <div className="flex-1 overflow-y-auto">
          <PBRSkirtInspector />
        </div>
      </div>
    );
  }

  const showLookDevInSplit = workspaceMode === 'split' && splitTab === 'lookdev';

  const renderFlatToggle = (active: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: 'var(--control-h)',
        backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
        boxShadow: active
          ? 'inset 0 0 0 1px var(--accent-border)'
          : 'none',
        borderRadius: 'var(--radius-sm)',
        color: active ? 'var(--accent)' : 'var(--text-secondary)',
      }}
      className="ui-control ui-btn-press flex items-center justify-center px-2 text-[11px] font-medium hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
    >
      {label}
    </button>
  );

  const renderCompositingAndNeatness = (primary: SceneNode) => {
    const sem = resolveNodeSemantics(primary);
    return (
      <CollapsibleSection title="Compositing & Neatness" defaultOpen>
        <SegmentedControl
          ariaLabel="Semantic Layer Role"
          options={LAYER_ROLES}
          value={sem.layerRole}
          onChange={(layerRole) => updateSelectedSemantics({ layerRole })}
          size="sm"
          fullWidth
        />

        {sem.layerRole === 'motif' && (
          <div className="grid grid-cols-[1fr_92px] items-center gap-1.5">
            {renderFlatToggle(sem.knockoutBelow, 'Auto-Knockout', () =>
              updateSelectedSemantics({ knockoutBelow: !sem.knockoutBelow }),
            )}
            <ScrubInput
              label="Gap"
              value={sem.knockoutGapPx}
              min={0}
              max={12}
              step={0.5}
              precision={1}
              unit="px"
              defaultValue={0}
              onScrubStart={() => beginHistoryScrub('Knockout Gap')}
              onChange={(knockoutGapPx) => updateSelectedSemantics({ knockoutGapPx })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
          </div>
        )}

        {sem.layerRole === 'hole' && (
          <div className="grid grid-cols-2 gap-1.5">
            {renderFlatToggle(sem.punchThroughFond, 'Punch Fond', () =>
              updateSelectedSemantics({ punchThroughFond: !sem.punchThroughFond }),
            )}
            {renderFlatToggle(primary.style.strokeEnabled, 'Eyelet Ring', () =>
              updateSelectedSemantics({ eyeletBorderRing: !primary.style.strokeEnabled }),
            )}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-medium">
            Auto-Neatness Align & Distribute
          </span>
          <div className="grid grid-cols-6 gap-1">
            <button
              type="button"
              data-testid="align-left-btn"
              title="Align Left"
              onClick={() => alignSelectedNodes('left')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignStartVertical size={12} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="align-cx-btn"
              title="Align Horizontal Center"
              onClick={() => alignSelectedNodes('center-x')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignCenterVertical size={12} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="align-right-btn"
              title="Align Right"
              onClick={() => alignSelectedNodes('right')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignEndVertical size={12} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="align-top-btn"
              title="Align Top"
              onClick={() => alignSelectedNodes('top')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignStartHorizontal size={12} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="align-cy-btn"
              title="Align Vertical Middle"
              onClick={() => alignSelectedNodes('center-y')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignCenterHorizontal size={12} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="align-bottom-btn"
              title="Align Bottom"
              onClick={() => alignSelectedNodes('bottom')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center hover:bg-[var(--bg-control-hover)]"
            >
              <AlignEndHorizontal size={12} strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              data-testid="distribute-h-btn"
              disabled={selectedIds.length < 2}
              title="Distribute Horizontally"
              onClick={() => distributeSelectedNodes('h')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
            >
              <AlignHorizontalDistributeCenter size={12} strokeWidth={1.5} />
              <span>Dist H</span>
            </button>
            <button
              type="button"
              data-testid="distribute-v-btn"
              disabled={selectedIds.length < 2}
              title="Distribute Vertically"
              onClick={() => distributeSelectedNodes('v')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
            >
              <AlignVerticalDistributeCenter size={12} strokeWidth={1.5} />
              <span>Dist V</span>
            </button>
            <button
              type="button"
              data-testid="snap-tile-center-btn"
              title="Snap Selection to Master Tile Center"
              onClick={() => alignSelectedNodes('tile-center')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] hover:bg-[var(--bg-control-hover)]"
            >
              <Crosshair size={11} strokeWidth={1.5} />
              <span>Tile Center</span>
            </button>
            <button
              type="button"
              data-testid="bake-knockout-btn"
              disabled={selectedIds.length < 2}
              title="Flatten & Bake Cumulative Knockout via Clipper2"
              onClick={flattenSelectedBoolean}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--semantic-hem)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
            >
              <Combine size={11} strokeWidth={1.5} />
              <span>Bake Knockout</span>
            </button>
          </div>
        </div>
      </CollapsibleSection>
    );
  };

  const render2DContext = () => {
    if (selectedIds.length === 0) {
      return (
        <div className="flex flex-col">
          <CollapsibleSection title="Master Tile" defaultOpen>
            <div className="grid grid-cols-3 gap-1">
              {TILE_PRESETS.map((p) => {
                const active = doc.tileWidth === p.w && doc.tileHeight === p.h;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`tile-preset-${p.id}`}
                    onClick={() => setTileSize(p.w, p.h)}
                    style={{
                      height: 'var(--control-h)',
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                      boxShadow: active
                        ? 'inset 0 0 0 1px var(--accent-border)'
                        : 'none',
                      borderRadius: 'var(--radius-sm)',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                    className="ui-control ui-btn-press text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <ScrubInput
                label="W"
                value={doc.tileWidth}
                min={256}
                max={2048}
                step={64}
                defaultValue={1024}
                unit="px"
                onScrubStart={() => beginHistoryScrub('Resize Tile Width')}
                onChange={(v) => setTileSize(v, doc.tileHeight)}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
              <ScrubInput
                label="H"
                value={doc.tileHeight}
                min={256}
                max={2048}
                step={64}
                defaultValue={512}
                unit="px"
                onScrubStart={() => beginHistoryScrub('Resize Tile Height')}
                onChange={(v) => setTileSize(doc.tileWidth, v)}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Symmetry" defaultOpen>
            <select
              aria-label="Symmetry Mode"
              value={doc.symmetry.mode}
              onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-2 text-[11px] outline-none focus:border-[var(--accent)]"
            >
              {SYM_MODES.map((s) => (
                <option key={s.mode} value={s.mode}>
                  {s.label}
                </option>
              ))}
            </select>

            <FillSlider
              label="Ghost Opacity"
              value={doc.symmetry.ghostOpacity}
              min={0.1}
              max={1.0}
              step={0.05}
              defaultValue={0.65}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onScrubStart={() => beginHistoryScrub('Adjust Ghost Opacity')}
              onChange={(v) => updateSymmetry({ ghostOpacity: v })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />

            {renderFlatToggle(
              doc.symmetry.showAxes,
              `Symmetry Axes: ${doc.symmetry.showAxes ? 'Visible' : 'Hidden'}`,
              () => updateSymmetry({ showAxes: !doc.symmetry.showAxes }),
            )}
          </CollapsibleSection>

          <CollapsibleSection title="Snapping" defaultOpen>
            <div className="grid grid-cols-3 gap-1">
              {renderFlatToggle(snapEnabled, 'Snap', () =>
                updateSnapConfig({ enabled: !snapEnabled }),
              )}
              {renderFlatToggle(showGrid, 'Grid', () => setShowGrid(!showGrid))}
              {renderFlatToggle(smartAxes, 'Guides', () =>
                updateSnapConfig({ snapToAxes: !smartAxes }),
              )}
            </div>
          </CollapsibleSection>
        </div>
      );
    }

    const primary = doc.nodes[selectedIds[0]];
    if (!primary) return null;

    // Anchor Selected in Node Edit mode
    if (
      activeTool === 'node-edit' &&
      selectedAnchorIds.length > 0 &&
      primary.type === 'path'
    ) {
      const selAnc = primary.anchors.find((a) => selectedAnchorIds.includes(a.id));
      return (
        <CollapsibleSection title={`Node (${selectedAnchorIds.length})`} defaultOpen>
          <SegmentedControl
            ariaLabel="Anchor Handle Mode"
            options={HANDLE_MODES}
            value={selAnc?.mode ?? 'corner'}
            onChange={(m) => updateSelectedAnchorHandleMode(m)}
            size="sm"
            fullWidth
          />

          {selAnc && (
            <div className="grid grid-cols-2 gap-1.5">
              <ScrubInput
                label="X"
                value={selAnc.pos.x}
                step={0.5}
                precision={1}
                onScrubStart={() => beginHistoryScrub('Adjust Anchor X')}
                onChange={(x) => updateSelectedAnchorPos({ x })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
              <ScrubInput
                label="Y"
                value={selAnc.pos.y}
                step={0.5}
                precision={1}
                onScrubStart={() => beginHistoryScrub('Adjust Anchor Y')}
                onChange={(y) => updateSelectedAnchorPos({ y })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
            </div>
          )}

          <button
            type="button"
            onClick={healDeleteSelectedAnchors}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'rgba(239, 68, 68, 0.14)',
              boxShadow: 'inset 0 0 0 1px rgba(239, 68, 68, 0.35)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--semantic-danger)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[rgba(239,68,68,0.22)]"
          >
            <Trash2 size={13} strokeWidth={1.5} />
            <span>Heal Delete</span>
          </button>
        </CollapsibleSection>
      );
    }

    // Botanical Motif Node selected
    if (primary.type === 'botanical-motif') {
      const setBotanicalOpen = useAppStore.getState().setBotanicalOpen;
      const bakeSelectedBotanicalMotifNode =
        useAppStore.getState().bakeSelectedBotanicalMotifNode;
      return (
        <CollapsibleSection title="Botanical Motif" defaultOpen>
          <div className="flex flex-col gap-0.5 py-0.5 text-[11px]">
            <span style={{ color: 'var(--text-primary)' }} className="font-medium">
              {primary.name}
            </span>
            <span
              style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}
              className="tabular-nums text-[10px]"
            >
              {primary.width}×{primary.height}px ·{' '}
              {primary.extraction.extractionMode === 'engrave-bw'
                ? 'B&W Engrave'
                : 'Lace Thread'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setBotanicalOpen(true)}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <Leaf size={13} strokeWidth={1.5} />
            <span>Open Botanical Studio</span>
          </button>

          <button
            type="button"
            onClick={() => bakeSelectedBotanicalMotifNode(primary.id)}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--accent)',
              color: '#ffffff',
              borderRadius: 'var(--radius-sm)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium"
          >
            <Layers size={13} strokeWidth={1.5} />
            <span>Bake to Editable Layers</span>
          </button>
        </CollapsibleSection>
      );
    }

    // Live Procedural Lace-Shui Node selected
    if (primary.type === 'procedural-laceshui') {
      const preset = getArchetypePreset(primary.params.archetype);
      const setLaceShuiOpen = useAppStore.getState().setLaceShuiOpen;
      const rollLaceShuiSeed = useAppStore.getState().rollLaceShuiSeed;
      const bakeLaceShuiToLayers = useAppStore.getState().bakeLaceShuiToLayers;
      return (
        <CollapsibleSection title="Live Lace-Shui" defaultOpen>
          <div className="flex flex-col gap-0.5 py-0.5 text-[11px]">
            <span style={{ color: 'var(--text-primary)' }} className="font-medium">
              {preset.name}
            </span>
            <span
              style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}
              className="tabular-nums text-[10px]"
            >
              Seed #{primary.params.seed} · {primary.params.archCount} Arches · α{' '}
              {primary.params.archPointiness.toFixed(2)}
            </span>
          </div>

          <button
            type="button"
            onClick={rollLaceShuiSeed}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <Dices size={13} strokeWidth={1.5} />
            <span>Roll Seed</span>
          </button>

          <button
            type="button"
            onClick={() => setLaceShuiOpen(true)}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            <Sparkles size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
            <span>Open Lace-Shui Studio</span>
          </button>

          <button
            type="button"
            onClick={bakeLaceShuiToLayers}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--accent)',
              borderRadius: 'var(--radius-sm)',
              color: '#FFFFFF',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-semibold hover:bg-[var(--accent-hover)]"
          >
            <Layers size={13} strokeWidth={1.5} />
            <span>Bake to Editable Layers</span>
          </button>
        </CollapsibleSection>
      );
    }

    // Legacy procedural node
    if (
      primary.type === 'procedural-scallop' ||
      primary.type === 'procedural-tulle' ||
      primary.type === 'procedural-stamp'
    ) {
      return (
        <div className="flex flex-col">
          {renderCompositingAndNeatness(primary)}
          <NodeInspector />
        </div>
      );
    }

    const bbox = getBBoxForNodes(doc, selectedIds);
    const boxW = isEmptyBBox(bbox) ? 0 : bbox.maxX - bbox.minX;
    const boxH = isEmptyBBox(bbox) ? 0 : bbox.maxY - bbox.minY;
    const degRot = (primary.transform.rotation * 180) / Math.PI;
    const primarySem = resolveNodeSemantics(primary);
    const isHoleRole = primarySem.layerRole === 'hole';

    return (
      <div className="flex flex-col">
        {renderCompositingAndNeatness(primary)}

        <CollapsibleSection
          title={selectedIds.length > 1 ? `Transform (${selectedIds.length})` : 'Transform'}
          defaultOpen
        >
          <div className="grid grid-cols-2 gap-1.5">
            <ScrubInput
              label="X"
              value={primary.transform.x}
              step={1}
              precision={1}
              onScrubStart={() => beginHistoryScrub('Move X')}
              onChange={(x) => updateSelectedTransform({ x })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
            <ScrubInput
              label="Y"
              value={primary.transform.y}
              step={1}
              precision={1}
              onScrubStart={() => beginHistoryScrub('Move Y')}
              onChange={(y) => updateSelectedTransform({ y })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
            <ScrubInput
              label="W"
              value={boxW}
              min={4}
              max={4096}
              step={1}
              precision={0}
              onScrubStart={() => beginHistoryScrub('Resize Width')}
              onChange={(width) => updateSelectedDimensions({ width })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
            <ScrubInput
              label="H"
              value={boxH}
              min={4}
              max={4096}
              step={1}
              precision={0}
              onScrubStart={() => beginHistoryScrub('Resize Height')}
              onChange={(height) => updateSelectedDimensions({ height })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
          </div>
          <ScrubInput
            label="Rot"
            value={degRot}
            min={-360}
            max={360}
            step={1}
            precision={1}
            unit="°"
            defaultValue={0}
            onScrubStart={() => beginHistoryScrub('Rotate Selection')}
            onChange={(deg) => updateSelectedTransform({ rotation: (deg * Math.PI) / 180 })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
        </CollapsibleSection>

        {isHoleRole ? (
          primary.style.strokeEnabled ? (
            <CollapsibleSection title="Eyelet Border" defaultOpen>
              <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
                <ScrubInput
                  label="Width"
                  value={primary.style.strokeWidth}
                  min={0.5}
                  max={64}
                  step={0.5}
                  precision={1}
                  unit="px"
                  defaultValue={2}
                  onScrubStart={() => beginHistoryScrub('Eyelet Ring Width')}
                  onChange={(strokeWidth) => updateSelectedStyle({ strokeWidth })}
                  onScrubEnd={commitHistoryScrub}
                  onScrubCancel={cancelHistoryScrub}
                />
                <input
                  type="color"
                  aria-label="Eyelet Border Color"
                  value={primary.style.strokeColor}
                  onChange={(e) => updateSelectedStyle({ strokeColor: e.target.value })}
                  style={{
                    width: '26px',
                    height: '20px',
                    boxShadow: 'var(--specular-hairline)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  className="cursor-pointer bg-transparent p-0"
                />
              </div>
              <div className="grid grid-cols-[44px_1fr] items-center gap-1.5">
                <span style={{ color: 'var(--text-secondary)' }} className="text-[11px]">
                  Align
                </span>
                <SegmentedControl
                  ariaLabel="Eyelet Stroke Alignment"
                  options={STROKE_ALIGNS}
                  value={primary.style.strokeAlign ?? 'center'}
                  onChange={(strokeAlign) => updateSelectedStyle({ strokeAlign })}
                  size="sm"
                  fullWidth
                />
              </div>
            </CollapsibleSection>
          ) : null
        ) : (
        <CollapsibleSection title="Appearance & Outline" defaultOpen>
          {/* 4 Flat Quick Style Presets */}
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="Quick Style Presets">
            {STYLE_QUICK_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`style-preset-${preset.id}`}
                onClick={() => updateSelectedStyle(preset.patch)}
                style={{
                  height: '24px',
                  backgroundColor: 'var(--bg-control)',
                  boxShadow: 'var(--specular-hairline-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press px-1 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[auto_1fr] items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={primary.style.fillEnabled}
                onChange={(e) => updateSelectedStyle({ fillEnabled: e.target.checked })}
                style={{ accentColor: 'var(--accent)' }}
              />
              <span>Fill</span>
            </label>
            <div className="flex items-center justify-end gap-1.5">
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} className="text-[10px]">
                {primary.style.fillColor.toUpperCase()}
              </span>
              <input
                type="color"
                aria-label="Fill Color"
                value={primary.style.fillColor}
                onChange={(e) => updateSelectedStyle({ fillColor: e.target.value })}
                style={{
                  width: '26px',
                  height: '20px',
                  boxShadow: 'var(--specular-hairline)',
                  borderRadius: 'var(--radius-sm)',
                }}
                className="cursor-pointer bg-transparent p-0"
              />
            </div>
          </div>

          {primary.style.fillEnabled && (
            <>
              <SegmentedControl
                ariaLabel="Fill Pattern"
                options={FILL_PATTERNS}
                value={primary.style.fillPattern ?? 'solid'}
                onChange={(fillPattern) => updateSelectedStyle({ fillPattern })}
                size="sm"
                fullWidth
              />

              <FillSlider
                label="Fill Opacity"
                value={primary.style.fillOpacity ?? 1}
                min={0}
                max={1}
                step={0.05}
                defaultValue={1}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onScrubStart={() => beginHistoryScrub('Adjust Fill Opacity')}
                onChange={(fillOpacity) => updateSelectedStyle({ fillOpacity })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />

              {(primary.style.fillPattern === 'gauze-hatch' ||
                primary.style.fillPattern === 'fine-mesh') && (
                <div className="grid grid-cols-2 gap-1.5">
                  <ScrubInput
                    label="Gap"
                    value={primary.style.fillHatchSpacing ?? 5}
                    min={2.5}
                    max={24}
                    step={0.5}
                    precision={1}
                    unit="px"
                    defaultValue={5}
                    onScrubStart={() => beginHistoryScrub('Hatch Spacing')}
                    onChange={(fillHatchSpacing) => updateSelectedStyle({ fillHatchSpacing })}
                    onScrubEnd={commitHistoryScrub}
                    onScrubCancel={cancelHistoryScrub}
                  />
                  <ScrubInput
                    label="Ang"
                    value={primary.style.fillHatchAngleDeg ?? 45}
                    min={-180}
                    max={180}
                    step={5}
                    precision={0}
                    unit="°"
                    defaultValue={45}
                    onScrubStart={() => beginHistoryScrub('Hatch Angle')}
                    onChange={(fillHatchAngleDeg) => updateSelectedStyle({ fillHatchAngleDeg })}
                    onScrubEnd={commitHistoryScrub}
                    onScrubCancel={cancelHistoryScrub}
                  />
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5">
            <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={primary.style.strokeEnabled}
                onChange={(e) => updateSelectedStyle({ strokeEnabled: e.target.checked })}
                style={{ accentColor: 'var(--accent)' }}
              />
              <span>Stroke</span>
            </label>
            <ScrubInput
              label="S"
              value={primary.style.strokeWidth}
              min={0.5}
              max={64}
              step={0.5}
              precision={1}
              unit="px"
              defaultValue={2}
              onScrubStart={() => beginHistoryScrub('Stroke Width')}
              onChange={(strokeWidth) => updateSelectedStyle({ strokeWidth })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
            <input
              type="color"
              aria-label="Stroke Color"
              value={primary.style.strokeColor}
              onChange={(e) => updateSelectedStyle({ strokeColor: e.target.value })}
              style={{
                width: '26px',
                height: '20px',
                boxShadow: 'var(--specular-hairline)',
                borderRadius: 'var(--radius-sm)',
              }}
              className="cursor-pointer bg-transparent p-0"
            />
          </div>

          {primary.style.strokeEnabled && (
            <>
              <div className="grid grid-cols-[44px_1fr] items-center gap-1.5">
                <span style={{ color: 'var(--text-secondary)' }} className="text-[11px]">
                  Align
                </span>
                <SegmentedControl
                  ariaLabel="Stroke Alignment"
                  options={STROKE_ALIGNS}
                  value={primary.style.strokeAlign ?? 'center'}
                  onChange={(strokeAlign) => updateSelectedStyle({ strokeAlign })}
                  size="sm"
                  fullWidth
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {renderFlatToggle(
                  primary.style.doubleOutline ?? false,
                  'Double Outline',
                  () =>
                    updateSelectedStyle({
                      doubleOutline: !(primary.style.doubleOutline ?? false),
                      strokeEnabled: true,
                    }),
                )}
                <button
                  type="button"
                  data-testid="expand-outline-btn"
                  disabled={primary.style.strokeWidth <= 0}
                  onClick={expandSelectedOutlineToPath}
                  style={{
                    height: 'var(--control-h)',
                    backgroundColor: 'var(--bg-control)',
                    boxShadow: 'var(--specular-hairline-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                  }}
                  className="ui-control ui-btn-press px-1.5 text-[10px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
                >
                  Expand Outline
                </button>
              </div>

              {primary.style.doubleOutline && (
                <div className="grid grid-cols-2 gap-1.5">
                  <ScrubInput
                    label="Gap"
                    value={primary.style.doubleOutlineGap ?? 6}
                    min={1}
                    max={40}
                    step={0.5}
                    precision={1}
                    unit="px"
                    defaultValue={6}
                    onScrubStart={() => beginHistoryScrub('Double Outline Gap')}
                    onChange={(doubleOutlineGap) => updateSelectedStyle({ doubleOutlineGap })}
                    onScrubEnd={commitHistoryScrub}
                    onScrubCancel={cancelHistoryScrub}
                  />
                  <ScrubInput
                    label="W2"
                    value={primary.style.doubleOutlineWidth ?? 2.5}
                    min={0.5}
                    max={24}
                    step={0.5}
                    precision={1}
                    unit="px"
                    defaultValue={2.5}
                    onScrubStart={() => beginHistoryScrub('Double Outline Width')}
                    onChange={(doubleOutlineWidth) => updateSelectedStyle({ doubleOutlineWidth })}
                    onScrubEnd={commitHistoryScrub}
                    onScrubCancel={cancelHistoryScrub}
                  />
                </div>
              )}
            </>
          )}

          <FillSlider
            label="Opacity"
            value={primary.style.opacity}
            min={0}
            max={1}
            step={0.05}
            defaultValue={1}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onScrubStart={() => beginHistoryScrub('Adjust Opacity')}
            onChange={(opacity) => updateSelectedStyle({ opacity })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          <FillSlider
            label="Elevation"
            value={primary.style.elevation}
            min={0}
            max={1}
            step={0.05}
            precision={2}
            defaultValue={0.75}
            onScrubStart={() => beginHistoryScrub('Adjust Relief Elevation')}
            onChange={(elevation) => updateSelectedStyle({ elevation })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {primary.type === 'path' && primary.cornerRadius !== undefined && (
            <FillSlider
              label="Corner Radius"
              value={primary.cornerRadius}
              min={0}
              max={120}
              step={1}
              unit="px"
              defaultValue={0}
              onScrubStart={() => beginHistoryScrub('Corner Radius')}
              onChange={(r) => setSelectedCornerRadius(r)}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
          )}
        </CollapsibleSection>
        )}

        <CollapsibleSection title="Actions" defaultOpen>
          <SegmentedControl
            ariaLabel="Boolean Operation"
            options={BOOL_OPS}
            value={primary.booleanOp}
            onChange={(op) => setNodeBooleanOp(primary.id, op)}
            size="sm"
            fullWidth
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => offsetSelectedPath(10, 'round')}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              Offset +10px
            </button>
            <button
              type="button"
              disabled={selectedIds.length < 2}
              onClick={flattenSelectedBoolean}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[11px] hover:bg-[var(--bg-control-hover)] disabled:opacity-35"
            >
              <Combine size={12} strokeWidth={1.5} />
              <span>Boolean</span>
            </button>
            <button
              type="button"
              onClick={() => flipSelectedNodes('h')}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              <FlipHorizontal2 size={12} strokeWidth={1.5} />
              <span>Flip H</span>
            </button>
            <button
              type="button"
              onClick={() => flipSelectedNodes('v')}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              <FlipVertical2 size={12} strokeWidth={1.5} />
              <span>Flip V</span>
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection title="Advanced Stroke" defaultOpen={false}>
          {primary.type === 'path' && (
            <SegmentedControl
              ariaLabel="Stroke Taper Preset"
              options={TAPER_PRESETS}
              value={primary.taperPreset ?? 'uniform'}
              onChange={setSelectedTaperPreset}
              size="sm"
              fullWidth
            />
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Stroke Cap"
              value={primary.style.strokeCap}
              onChange={(e) =>
                updateSelectedStyle({
                  strokeCap: e.target.value as 'round' | 'butt' | 'square',
                })
              }
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-2 text-[11px] outline-none"
            >
              <option value="round">Cap: Round</option>
              <option value="butt">Cap: Butt</option>
              <option value="square">Cap: Square</option>
            </select>

            <select
              aria-label="Stroke Join"
              value={primary.style.strokeJoin}
              onChange={(e) =>
                updateSelectedStyle({
                  strokeJoin: e.target.value as 'round' | 'miter' | 'bevel',
                })
              }
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="px-2 text-[11px] outline-none"
            >
              <option value="round">Join: Round</option>
              <option value="miter">Join: Miter</option>
              <option value="bevel">Join: Bevel</option>
            </select>
          </div>

          <FillSlider
            label="Thread Roundness"
            value={primary.style.threadRoundness}
            min={0}
            max={1}
            step={0.05}
            precision={2}
            defaultValue={0.85}
            onScrubStart={() => beginHistoryScrub('Thread Roundness')}
            onChange={(threadRoundness) => updateSelectedStyle({ threadRoundness })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
        </CollapsibleSection>
      </div>
    );
  };

  const selectionKind =
    selectedIds.length === 0
      ? 'empty'
      : selectedIds.length > 1
        ? 'multi'
        : (() => {
            const p = doc.nodes[selectedIds[0]];
            if (!p) return 'empty';
            if (activeTool === 'node-edit' && selectedAnchorIds.length > 0 && p.type === 'path') {
              return 'anchor';
            }
            if (p.type === 'botanical-motif') return 'botanical-motif';
            if (p.type === 'procedural-laceshui') return 'procedural-laceshui';
            return resolveNodeSemantics(p).layerRole;
          })();
  const contextSlideKey = `${workspaceMode}-${splitTab}-${selectionKind}`;

  const contextTitle =
    selectedIds.length === 0
      ? 'Inspector'
      : selectedIds.length > 1
        ? `Selection (${selectedIds.length})`
        : (() => {
            const p = doc.nodes[selectedIds[0]];
            if (!p) return 'Inspector';
            if (p.type === 'botanical-motif') return 'Botanical Motif';
            if (p.type === 'procedural-laceshui') return 'Live Lace';
            const role = resolveNodeSemantics(p).layerRole;
            if (role === 'hole') return 'Hole';
            if (role === 'fond') return 'Fond';
            return 'Motif';
          })();

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div
        style={{
          height: '42px',
          boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        }}
        className="flex shrink-0 items-center justify-between px-3.5"
      >
        <span style={{ color: 'var(--text-primary)' }} className="text-[13.5px] font-semibold">
          {showLookDevInSplit ? '3D & PBR' : contextTitle}
        </span>
      </div>

      {workspaceMode === 'split' && (
        <div className="shrink-0 px-3 pt-2.5 pb-1">
          <SegmentedControl
            ariaLabel="Inspector Mode"
            options={SPLIT_TABS}
            value={splitTab}
            onChange={setSplitTab}
            size="sm"
            fullWidth
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <SpringContentSlide contentKey={contextSlideKey} offsetY={6}>
          {showLookDevInSplit ? <PBRSkirtInspector /> : render2DContext()}
        </SpringContentSlide>
      </div>
    </div>
  );
});
