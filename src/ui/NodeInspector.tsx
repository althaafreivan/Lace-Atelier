import type {
  HandleMode,
  PathStampNode,
  TaperPresetId,
  TulleNode,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import {
  CollapsibleSection,
  FillSlider,
  ScrubInput,
  SegmentedControl,
} from './primitives';

const TAPER_PRESETS: ReadonlyArray<{ id: TaperPresetId; label: string }> = [
  { id: 'uniform', label: 'Uniform' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'teardrop', label: 'Tear' },
  { id: 'ribbon', label: 'Ribbon' },
];

const HANDLE_MODES: ReadonlyArray<{ id: HandleMode; label: string }> = [
  { id: 'corner', label: 'Corner' },
  { id: 'mirrored', label: 'Mirror' },
  { id: 'asymmetric', label: 'Asym' },
  { id: 'auto-smooth', label: 'Smooth' },
];

export function NodeInspector() {
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const selectedAnchorIds = useAppStore((s) => s.ephemeral.selectedAnchorIds);
  const nodes = useAppStore((s) => s.doc.nodes);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);

  const beginHistoryScrub = useAppStore((s) => s.beginHistoryScrub);
  const commitHistoryScrub = useAppStore((s) => s.commitHistoryScrub);
  const cancelHistoryScrub = useAppStore((s) => s.cancelHistoryScrub);
  const updateSelectedStyle = useAppStore((s) => s.updateSelectedStyle);
  const updateSelectedAnchorHandleMode = useAppStore((s) => s.updateSelectedAnchorHandleMode);
  const updateScallopParams = useAppStore((s) => s.updateScallopParams);
  const updateTulleParams = useAppStore((s) => s.updateTulleParams);
  const updateStampParams = useAppStore((s) => s.updateStampParams);
  const convertSelectedProceduralToPath = useAppStore((s) => s.convertSelectedProceduralToPath);
  const offsetSelectedPath = useAppStore((s) => s.offsetSelectedPath);
  const setSelectedTaperPreset = useAppStore((s) => s.setSelectedTaperPreset);
  const setSelectedCornerRadius = useAppStore((s) => s.setSelectedCornerRadius);

  if (selectedIds.length === 0) {
    return (
      <div style={{ color: 'var(--text-muted)' }} className="p-3 text-[11px]">
        Select a layer to inspect style or procedural lace parameters.
      </div>
    );
  }

  const primary = nodes[selectedIds[0]];
  if (!primary) return null;

  const isProcedural =
    primary.type === 'procedural-scallop' ||
    primary.type === 'procedural-tulle' ||
    primary.type === 'procedural-stamp';

  return (
    <div className="flex flex-col">
      <CollapsibleSection title="Style & Relief" defaultOpen>
        <div className="flex items-center justify-between text-[11px]">
          <label className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={primary.style.fillEnabled}
              onChange={(e) => updateSelectedStyle({ fillEnabled: e.target.checked })}
              style={{ accentColor: 'var(--accent)' }}
            />
            <span>Fill</span>
          </label>
          <input
            type="color"
            aria-label="Fill Color"
            value={primary.style.fillColor}
            onChange={(e) => updateSelectedStyle({ fillColor: e.target.value })}
            style={{
              width: '26px',
              height: '20px',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
            }}
            className="cursor-pointer bg-transparent p-0"
          />
        </div>

        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5 text-[11px]">
          <label className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={primary.style.strokeEnabled}
              onChange={(e) => updateSelectedStyle({ strokeEnabled: e.target.checked })}
              style={{ accentColor: 'var(--accent)' }}
            />
            <span>Stroke</span>
          </label>
          <ScrubInput
            label="W"
            value={primary.style.strokeWidth}
            min={0.5}
            max={64}
            step={0.5}
            precision={1}
            unit="px"
            defaultValue={3}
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
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
            }}
            className="cursor-pointer bg-transparent p-0"
          />
        </div>

        <FillSlider
          label="Elevation"
          value={primary.style.elevation}
          min={0}
          max={1}
          step={0.05}
          precision={2}
          defaultValue={0.75}
          onScrubStart={() => beginHistoryScrub('Adjust Elevation')}
          onChange={(elevation) => updateSelectedStyle({ elevation })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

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

        {primary.type === 'path' && (
          <>
            <SegmentedControl
              ariaLabel="Stroke Taper Preset"
              options={TAPER_PRESETS}
              value={primary.taperPreset ?? 'uniform'}
              onChange={setSelectedTaperPreset}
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
                onClick={() => offsetSelectedPath(-10, 'round')}
                style={{
                  height: 'var(--control-h)',
                  backgroundColor: 'var(--bg-control)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press text-[11px] hover:bg-[var(--bg-control-hover)]"
              >
                Inset −10px
              </button>
            </div>
            {primary.cornerRadius !== undefined && (
              <FillSlider
                label="Corner Radius"
                value={primary.cornerRadius}
                min={0}
                max={120}
                step={1}
                unit="px"
                defaultValue={0}
                onScrubStart={() => beginHistoryScrub('Corner Radius')}
                onChange={setSelectedCornerRadius}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
            )}
          </>
        )}
      </CollapsibleSection>

      {selectedAnchorIds.length > 0 && primary.type === 'path' && (
        <CollapsibleSection title="Anchor Handle Mode" defaultOpen>
          <SegmentedControl
            ariaLabel="Anchor Handle Mode"
            options={HANDLE_MODES}
            value="corner"
            onChange={updateSelectedAnchorHandleMode}
            size="sm"
            fullWidth
          />
        </CollapsibleSection>
      )}

      {primary.type === 'procedural-scallop' && (
        <CollapsibleSection title="Scallop Generator" defaultOpen>
          <ScrubInput
            label="Arches"
            value={primary.params.archCount}
            min={1}
            max={16}
            step={1}
            defaultValue={2}
            onScrubStart={() => beginHistoryScrub('Scallop Arch Count')}
            onChange={(archCount) => updateScallopParams(primary.id, { archCount })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Y Baseline"
            value={primary.params.yBaseline}
            min={32}
            max={tileHeight - 24}
            step={1}
            unit="px"
            defaultValue={280}
            onScrubStart={() => beginHistoryScrub('Scallop Baseline')}
            onChange={(yBaseline) => updateScallopParams(primary.id, { yBaseline })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Arch Depth"
            value={primary.params.archDepth}
            min={16}
            max={240}
            step={1}
            unit="px"
            defaultValue={110}
            onScrubStart={() => beginHistoryScrub('Scallop Depth')}
            onChange={(archDepth) => updateScallopParams(primary.id, { archDepth })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Cusp Sharpness"
            value={primary.params.cuspSharpness}
            min={0}
            max={1}
            step={0.05}
            precision={2}
            defaultValue={0.7}
            onScrubStart={() => beginHistoryScrub('Cusp Sharpness')}
            onChange={(cuspSharpness) => updateScallopParams(primary.id, { cuspSharpness })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <label className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={primary.params.doubleBorder}
                onChange={(e) =>
                  updateScallopParams(primary.id, { doubleBorder: e.target.checked })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
              <span>Double Border</span>
            </label>
            <label className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={primary.params.fillBodyAbove}
                onChange={(e) =>
                  updateScallopParams(primary.id, { fillBodyAbove: e.target.checked })
                }
                style={{ accentColor: 'var(--accent)' }}
              />
              <span>Fill Above</span>
            </label>
          </div>
        </CollapsibleSection>
      )}

      {primary.type === 'procedural-tulle' && (
        <CollapsibleSection title="Tulle Netting" defaultOpen>
          <select
            aria-label="Tulle Pattern"
            value={primary.params.pattern}
            onChange={(e) =>
              updateTulleParams(primary.id, {
                pattern: e.target.value as TulleNode['params']['pattern'],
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
            <option value="hex">Hexagon</option>
            <option value="diamond">Diamond</option>
            <option value="square">Square</option>
          </select>
          <FillSlider
            label="Cell Size"
            value={primary.params.cellSize}
            min={8}
            max={128}
            step={1}
            unit="px"
            defaultValue={32}
            onScrubStart={() => beginHistoryScrub('Tulle Cell Size')}
            onChange={(cellSize) => updateTulleParams(primary.id, { cellSize })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Thread Width"
            value={primary.params.threadWidth}
            min={0.5}
            max={8}
            step={0.25}
            precision={2}
            unit="px"
            defaultValue={2.2}
            onScrubStart={() => beginHistoryScrub('Tulle Thread Width')}
            onChange={(threadWidth) => updateTulleParams(primary.id, { threadWidth })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Rotation"
            value={primary.params.rotationDeg}
            min={0}
            max={90}
            step={1}
            unit="°"
            defaultValue={0}
            onScrubStart={() => beginHistoryScrub('Tulle Rotation')}
            onChange={(rotationDeg) => updateTulleParams(primary.id, { rotationDeg })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
        </CollapsibleSection>
      )}

      {primary.type === 'procedural-stamp' && (
        <CollapsibleSection title="Path Stamp / Picot" defaultOpen>
          <select
            aria-label="Stamp Kind"
            value={primary.params.stampKind}
            onChange={(e) =>
              updateStampParams(primary.id, {
                stampKind: e.target.value as PathStampNode['params']['stampKind'],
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
            <option value="picot">Picot Loop</option>
            <option value="pearl">Pearl Bead</option>
            <option value="eyelet">Eyelet Ring</option>
          </select>
          <FillSlider
            label="Spacing"
            value={primary.params.spacing}
            min={8}
            max={96}
            step={1}
            unit="px"
            defaultValue={30}
            onScrubStart={() => beginHistoryScrub('Stamp Spacing')}
            onChange={(spacing) => updateStampParams(primary.id, { spacing })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Stamp Size"
            value={primary.params.stampSize}
            min={6}
            max={48}
            step={1}
            unit="px"
            defaultValue={15}
            onScrubStart={() => beginHistoryScrub('Stamp Size')}
            onChange={(stampSize) => updateStampParams(primary.id, { stampSize })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <FillSlider
            label="Normal Offset"
            value={primary.params.normalOffset}
            min={-24}
            max={24}
            step={1}
            unit="px"
            defaultValue={4}
            onScrubStart={() => beginHistoryScrub('Stamp Offset')}
            onChange={(normalOffset) => updateStampParams(primary.id, { normalOffset })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />
          <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={primary.params.alternateFlip}
              onChange={(e) =>
                updateStampParams(primary.id, { alternateFlip: e.target.checked })
              }
              style={{ accentColor: 'var(--accent)' }}
            />
            <span>Alternate Flip</span>
          </label>
        </CollapsibleSection>
      )}

      {isProcedural && (
        <div className="p-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            onClick={convertSelectedProceduralToPath}
            style={{
              height: 'var(--control-h)',
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press w-full text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
          >
            Convert to Editable Path
          </button>
        </div>
      )}
    </div>
  );
}
