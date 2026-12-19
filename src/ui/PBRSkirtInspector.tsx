import type {
  Camera3DPresetId,
  PBRMaterialMode,
  SkirtDisplayMode,
  SkirtPresetId,
  StudioThemeId,
  Viewport3DChannel,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { SKIRT_PRESETS } from '../viewport3d/skirtGenerator';
import {
  CollapsibleSection,
  FillSlider,
  SegmentedControl,
} from './primitives';

const PRESET_LIST = Object.values(SKIRT_PRESETS);

const DISPLAY_MODES: ReadonlyArray<{ id: SkirtDisplayMode; label: string }> = [
  { id: 'ruffle-petticoat', label: 'Petticoat' },
  { id: 'single-strip', label: 'Strip' },
  { id: 'hem-trim', label: 'Hem' },
  { id: 'full-skirt', label: 'Full' },
  { id: 'draped-fabric', label: 'Drape' },
];

const MATERIAL_MODES: ReadonlyArray<{ id: PBRMaterialMode; label: string }> = [
  { id: 'sheer-lace', label: 'Sheer Lace' },
  { id: 'opaque-brocade', label: 'Opaque Brocade' },
];

const STUDIO_THEMES: ReadonlyArray<{ id: StudioThemeId; label: string }> = [
  { id: 'bright', label: 'Bright Daylight' },
  { id: 'dark', label: 'Dark Studio' },
];

const CAMERA_PRESETS: ReadonlyArray<{ id: Camera3DPresetId; label: string }> = [
  { id: 'front-full', label: 'Front' },
  { id: 'hem-closeup', label: 'Macro' },
  { id: 'backlight-sheer', label: 'Sheer' },
];

const CHANNELS: ReadonlyArray<{ id: Viewport3DChannel; label: string }> = [
  { id: 'final', label: 'PBR' },
  { id: 'alpha', label: 'Alpha' },
  { id: 'height', label: 'Height' },
  { id: 'normal', label: 'Normal' },
  { id: 'ao', label: 'AO' },
  { id: 'roughness', label: 'Rough' },
];

const NORMAL_FORMATS: ReadonlyArray<{ id: 'opengl' | 'directx'; label: string }> = [
  { id: 'opengl', label: 'OpenGL (+Y)' },
  { id: 'directx', label: 'DirectX (−Y)' },
];

const RESOLUTIONS: ReadonlyArray<{ id: '512' | '1024'; label: string }> = [
  { id: '512', label: '512px' },
  { id: '1024', label: '1024px' },
];

export function PBRSkirtInspector() {
  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const pbr = useAppStore((s) => s.doc.pbr);
  const skirt = useAppStore((s) => s.viewport.skirtParams);
  const cameraPreset = useAppStore((s) => s.viewport.camera3DPreset ?? 'front-full');
  const studioTheme = useAppStore((s) => s.viewport.studioTheme ?? 'bright');
  const channel = useAppStore((s) => s.viewport.viewport3DChannel);

  const beginHistoryScrub = useAppStore((s) => s.beginHistoryScrub);
  const commitHistoryScrub = useAppStore((s) => s.commitHistoryScrub);
  const cancelHistoryScrub = useAppStore((s) => s.cancelHistoryScrub);
  const updatePBR = useAppStore((s) => s.updatePBR);
  const updateSkirtParams = useAppStore((s) => s.updateSkirtParams);
  const setSkirtDisplayMode = useAppStore((s) => s.setSkirtDisplayMode);
  const setCamera3DPreset = useAppStore((s) => s.setCamera3DPreset);
  const setStudioTheme = useAppStore((s) => s.setStudioTheme);
  const setViewport3DChannel = useAppStore((s) => s.setViewport3DChannel);

  const pbrDefaultOpen = workspaceMode === '3d-lookdev';
  const materialMode: PBRMaterialMode = pbr.materialMode ?? 'sheer-lace';
  const brocadeBaseColor = pbr.brocadeBaseColor ?? '#23202A';
  const displayMode: SkirtDisplayMode = skirt.displayMode ?? 'ruffle-petticoat';
  const showFabricLining = skirt.showFabricLining ?? true;

  return (
    <div className="flex flex-col">
      <CollapsibleSection title="Garment Mapping" defaultOpen>
        <SegmentedControl
          ariaLabel="3D Lace Mapping Mode"
          options={DISPLAY_MODES}
          value={displayMode}
          onChange={setSkirtDisplayMode}
          size="sm"
          fullWidth
        />

        <SegmentedControl
          ariaLabel="Material Mode"
          options={MATERIAL_MODES}
          value={materialMode}
          onChange={(nextMode) => updatePBR({ materialMode: nextMode })}
          size="sm"
          fullWidth
        />

        {materialMode === 'opaque-brocade' && (
          <div className="flex items-center justify-between text-[11px]">
            <span style={{ color: 'var(--text-secondary)' }}>Cloth Base</span>
            <div className="flex items-center gap-1.5">
              <span
                style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
                className="text-[10px]"
              >
                {brocadeBaseColor.toUpperCase()}
              </span>
              <input
                type="color"
                aria-label="Brocade Cloth Base Color"
                value={brocadeBaseColor}
                onChange={(e) => updatePBR({ brocadeBaseColor: e.target.value })}
                style={{
                  width: '28px',
                  height: '20px',
                  boxShadow: 'var(--specular-hairline)',
                  borderRadius: 'var(--radius-sm)',
                }}
                className="cursor-pointer bg-transparent p-0"
              />
            </div>
          </div>
        )}

        {displayMode === 'draped-fabric' && materialMode !== 'opaque-brocade' && (
          <button
            type="button"
            aria-pressed={showFabricLining}
            onClick={() => updateSkirtParams({ showFabricLining: !showFabricLining })}
            style={{
              height: 'var(--control-h)',
              backgroundColor: showFabricLining ? 'var(--accent-subtle)' : 'var(--bg-control)',
              boxShadow: showFabricLining
                ? 'inset 0 0 0 1px var(--accent-border)'
                : 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: showFabricLining ? 'var(--accent)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press flex w-full items-center justify-center text-[11px] font-medium hover:text-[var(--text-primary)]"
          >
            {showFabricLining ? 'Dark Lining: On' : 'Dark Lining: Off'}
          </button>
        )}

        <div className="grid grid-cols-3 gap-1">
          {PRESET_LIST.map((preset) => {
            const active = skirt.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  updateSkirtParams({ presetId: preset.id as SkirtPresetId });
                  updatePBR({ baseColorHex: preset.laceTint });
                }}
                style={{
                  height: 'var(--control-h)',
                  backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                  boxShadow: active
                    ? 'inset 0 0 0 1px var(--accent-border)'
                    : 'none',
                  borderRadius: 'var(--radius-sm)',
                  color: active ? 'var(--accent)' : 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press flex items-center justify-center gap-1 px-1 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
              >
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: preset.skirtColor,
                    boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.18)',
                  }}
                />
                <span className="truncate">{preset.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span style={{ color: 'var(--text-secondary)' }}>Thread Tint</span>
          <div className="flex items-center gap-1.5">
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="text-[10px]"
            >
              {pbr.baseColorHex.toUpperCase()}
            </span>
            <input
              type="color"
              aria-label="Lace Thread Color"
              value={pbr.baseColorHex}
              onChange={(e) => updatePBR({ baseColorHex: e.target.value })}
              style={{
                width: '28px',
                height: '20px',
                boxShadow: 'var(--specular-hairline)',
                borderRadius: 'var(--radius-sm)',
              }}
              className="cursor-pointer bg-transparent p-0"
            />
          </div>
        </div>

        <FillSlider
          label="Pleat Count"
          value={skirt.pleatCount}
          min={4}
          max={28}
          step={1}
          defaultValue={14}
          onChange={(pleatCount) => updateSkirtParams({ pleatCount })}
        />

        <FillSlider
          label="Gather Depth"
          value={skirt.pleatAmplitude}
          min={0}
          max={0.35}
          step={0.01}
          precision={2}
          defaultValue={0.16}
          onChange={(pleatAmplitude) => updateSkirtParams({ pleatAmplitude })}
        />

        <FillSlider
          label="Repeat Count"
          value={skirt.repeatCount}
          min={4}
          max={36}
          step={1}
          unit="×"
          defaultValue={16}
          onChange={(repeatCount) => updateSkirtParams({ repeatCount })}
        />

        <FillSlider
          label="Trim Overhang"
          value={skirt.overhangHeight}
          min={0.02}
          max={0.35}
          step={0.01}
          precision={2}
          defaultValue={0.14}
          onChange={(overhangHeight) => updateSkirtParams({ overhangHeight })}
        />
      </CollapsibleSection>

      <CollapsibleSection title="PBR Synthesis" defaultOpen={pbrDefaultOpen}>
        <SegmentedControl
          ariaLabel="Preview Resolution"
          options={RESOLUTIONS}
          value={String(pbr.previewResolution) as '512' | '1024'}
          onChange={(val) => updatePBR({ previewResolution: val === '1024' ? 1024 : 512 })}
          size="sm"
          fullWidth
        />

        <FillSlider
          label="Bevel Radius"
          value={pbr.bevelRadiusPx}
          min={2}
          max={32}
          step={1}
          unit="px"
          defaultValue={12}
          onScrubStart={() => beginHistoryScrub('Adjust Bevel Radius')}
          onChange={(bevelRadiusPx) => updatePBR({ bevelRadiusPx })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="Normal Strength"
          value={pbr.normalStrength}
          min={0.1}
          max={10}
          step={0.1}
          precision={1}
          defaultValue={4.2}
          onScrubStart={() => beginHistoryScrub('Adjust Normal Strength')}
          onChange={(normalStrength) => updatePBR({ normalStrength })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="Weave Intensity"
          value={pbr.weaveIntensity}
          min={0}
          max={0.6}
          step={0.02}
          precision={2}
          defaultValue={0.22}
          onScrubStart={() => beginHistoryScrub('Adjust Weave Intensity')}
          onChange={(weaveIntensity) => updatePBR({ weaveIntensity })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="AO Strength"
          value={pbr.aoStrength}
          min={0}
          max={1}
          step={0.05}
          precision={2}
          defaultValue={0.65}
          onScrubStart={() => beginHistoryScrub('Adjust AO Strength')}
          onChange={(aoStrength) => updatePBR({ aoStrength })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="Edge Dilation"
          value={pbr.dilationPx}
          min={0}
          max={24}
          step={1}
          unit="px"
          defaultValue={8}
          onScrubStart={() => beginHistoryScrub('Adjust Edge Dilation')}
          onChange={(dilationPx) => updatePBR({ dilationPx })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="Roughness"
          value={pbr.roughnessBase}
          min={0.2}
          max={1}
          step={0.02}
          precision={2}
          defaultValue={0.68}
          onScrubStart={() => beginHistoryScrub('Adjust Roughness')}
          onChange={(roughnessBase) => updatePBR({ roughnessBase })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <FillSlider
          label="Thread Sheen"
          value={pbr.sheenIntensity}
          min={0}
          max={1}
          step={0.05}
          precision={2}
          defaultValue={0.45}
          onScrubStart={() => beginHistoryScrub('Adjust Thread Sheen')}
          onChange={(sheenIntensity) => updatePBR({ sheenIntensity })}
          onScrubEnd={commitHistoryScrub}
          onScrubCancel={cancelHistoryScrub}
        />

        <SegmentedControl
          ariaLabel="Normal Convention"
          options={NORMAL_FORMATS}
          value={pbr.normalFormat}
          onChange={(normalFormat) => updatePBR({ normalFormat })}
          size="sm"
          fullWidth
        />
      </CollapsibleSection>

      <CollapsibleSection title="Viewport & Lighting" defaultOpen>
        <SegmentedControl
          ariaLabel="Studio Light"
          options={STUDIO_THEMES}
          value={studioTheme}
          onChange={setStudioTheme}
          size="sm"
          fullWidth
        />

        <SegmentedControl
          ariaLabel="Camera Preset"
          options={CAMERA_PRESETS}
          value={cameraPreset}
          onChange={setCamera3DPreset}
          size="sm"
          fullWidth
        />

        <div
          role="radiogroup"
          aria-label="Channel Inspector"
          className="grid grid-cols-3 gap-1"
        >
          {CHANNELS.map((ch) => {
            const active = (channel === 'wireframe' ? 'final' : channel) === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setViewport3DChannel(ch.id)}
                style={{
                  height: '22px',
                  backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                  boxShadow: active
                    ? 'inset 0 0 0 1px var(--accent-border)'
                    : 'var(--specular-hairline-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
                className="ui-control ui-btn-press px-1 text-[10px] font-medium hover:text-[var(--text-primary)]"
              >
                {ch.id === 'roughness' ? 'Roughness' : ch.label}
              </button>
            );
          })}
        </div>
      </CollapsibleSection>
    </div>
  );
}
