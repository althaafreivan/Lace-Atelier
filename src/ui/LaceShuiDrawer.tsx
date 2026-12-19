import { useMemo, useState } from 'react';
import { Dices, Layers, Sparkles, Wand2, X } from 'lucide-react';
import {
  resolvePatternDomain,
  type PatternDomain,
} from '../engine/document/schema';
import type { LaceShuiArchetypeId } from '../engine/procedural/laceShui/grammarTypes';
import { generateLaceShuiLayers } from '../engine/procedural/laceShui/laceShuiEngine';
import {
  LACE_SHUI_ARCHETYPES,
  V7_PATTERN2D_PRESETS,
  V7_TRIM1D_PRESETS,
  normalizeArchetypeId,
} from '../engine/procedural/laceShui/presets';
import { useAppStore } from '../store/useAppStore';
import { FillSlider, ScrubInput, SegmentedControl } from './primitives';

const STUDIO_DOMAINS: ReadonlyArray<{ id: PatternDomain; label: string }> = [
  { id: 'trim-1d', label: '1D Trim (5)' },
  { id: 'pattern-2d', label: '2D Pattern (4)' },
];

type InsertMode = 'replace' | 'add-layer';

const INSERT_MODE_OPTIONS: ReadonlyArray<{ id: InsertMode; label: string }> = [
  { id: 'replace', label: 'Replace Canvas' },
  { id: 'add-layer', label: 'Add as Layer' },
];

export function LaceShuiDrawer() {
  const laceShuiOpen = useAppStore((s) => s.laceShuiOpen);
  const params = useAppStore((s) => s.laceShuiParams);
  const tileWidth = useAppStore((s) => s.doc.tileWidth);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);
  const patternDomainRaw = useAppStore((s) => s.doc.patternDomain);
  const symmetry = useAppStore((s) => s.doc.symmetry);
  const patternDomain = resolvePatternDomain({ patternDomain: patternDomainRaw, symmetry });

  const [insertMode, setInsertMode] = useState<InsertMode>('replace');

  const beginHistoryScrub = useAppStore((s) => s.beginHistoryScrub);
  const commitHistoryScrub = useAppStore((s) => s.commitHistoryScrub);
  const cancelHistoryScrub = useAppStore((s) => s.cancelHistoryScrub);
  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);
  const setPatternDomain = useAppStore((s) => s.setPatternDomain);
  const selectLaceShuiArchetype = useAppStore((s) => s.selectLaceShuiArchetype);
  const updateLaceShuiParams = useAppStore((s) => s.updateLaceShuiParams);
  const rollLaceShuiSeed = useAppStore((s) => s.rollLaceShuiSeed);
  const commitLiveLaceShui = useAppStore((s) => s.commitLiveLaceShui);
  const bakeLaceShuiToLayers = useAppStore((s) => s.bakeLaceShuiToLayers);

  const stats = useMemo(() => {
    const res = generateLaceShuiLayers(params, tileWidth, tileHeight);
    return res.stats;
  }, [params, tileWidth, tileHeight]);

  if (!laceShuiOpen) return null;

  const activePresets =
    patternDomain === 'pattern-2d' ? V7_PATTERN2D_PRESETS : V7_TRIM1D_PRESETS;
  const activeCanonical = normalizeArchetypeId(params.archetype);
  const organicImperfectionPct = Math.round((params.organicImperfection ?? 0.45) * 100);
  const fondMeshScale = params.fondMeshScale ?? 24;
  const knockoutGapPx = params.knockoutGapPx ?? 1.5;
  const flowAlignedHatch = params.flowAlignedHatch ?? true;
  const openworkHoles = params.openworkHoles ?? true;

  return (
    <aside
      aria-label="Lace-Shui Procedural Studio"
      data-testid="lace-shui-dock"
      data-focus-scope="studio-preview"
      onContextMenu={(e) => {
        e.preventDefault();
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'lace-studio' },
        });
      }}
      style={{
        width: '264px',
        backgroundColor: 'var(--bg-panel)',
        boxShadow: 'inset -1px 0 0 var(--menu-divider)',
        zIndex: 'var(--z-panels)',
      }}
      className="flex h-full shrink-0 flex-col overflow-hidden"
    >
      {/* Header */}
      <div
        style={{
          height: '32px',
          boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        }}
        className="flex shrink-0 items-center justify-between px-3"
      >
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
          <h2 style={{ color: 'var(--text-primary)' }} className="text-[11px] font-medium">
            Artisan Lace Studio
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            style={{
              backgroundColor: 'var(--bg-control)',
              color: 'var(--semantic-success)',
              fontFamily: 'var(--font-mono)',
              borderRadius: '3px',
            }}
            className="tabular-nums px-1.5 py-0.2 text-[10px]"
          >
            {stats.generationMs.toFixed(1)}ms
          </span>
          <button
            type="button"
            onClick={() => setLaceShuiOpen(false)}
            aria-label="Close Lace-Shui Studio"
            style={{ color: 'var(--text-secondary)', borderRadius: 'var(--radius-sm)' }}
            className="ui-control p-0.5 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 text-[11px]">
        <div data-testid="domain-switcher-studio">
          <SegmentedControl
            ariaLabel="Studio Pattern Domain"
            options={STUDIO_DOMAINS}
            value={patternDomain}
            onChange={setPatternDomain}
            size="sm"
            fullWidth
          />
        </div>

        <div data-testid="studio-insert-mode">
          <SegmentedControl
            ariaLabel="Preset Insert Mode"
            options={INSERT_MODE_OPTIONS}
            value={insertMode}
            onChange={setInsertMode}
            size="sm"
            fullWidth
          />
        </div>

        <div className="flex flex-col gap-1">
          <span style={{ color: 'var(--text-secondary)' }} className="text-[11px] font-medium">
            {patternDomain === 'pattern-2d' ? '2D All-Over Presets' : '1D Artisan Trim Presets'}
          </span>
          <div className="flex flex-col gap-1">
            {activePresets.map((preset) => {
              const active = activeCanonical === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`preset-card-${preset.id}`}
                  onClick={() => selectLaceShuiArchetype(preset.id, insertMode)}
                  style={{
                    backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                    boxShadow: active
                      ? 'inset 0 0 0 1px var(--accent-border)'
                      : 'none',
                    borderRadius: 'var(--radius-sm)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                  className="ui-control ui-btn-press flex flex-col px-2 py-1 text-left hover:bg-[var(--bg-control-hover)]"
                >
                  <span style={{ color: 'var(--text-primary)' }} className="font-medium leading-tight">
                    {preset.name}
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }} className="mt-0.5 text-[10px] leading-tight">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {patternDomain === 'trim-1d' && (
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--text-muted)' }} className="text-[10px]">
              Legacy V4
            </span>
            <select
              aria-label="Legacy V4 Presets"
              value={
                LACE_SHUI_ARCHETYPES.some((p) => p.id === activeCanonical)
                  ? activeCanonical
                  : ''
              }
              onChange={(e) => {
                if (e.target.value) {
                  selectLaceShuiArchetype(e.target.value as LaceShuiArchetypeId, insertMode);
                }
              }}
              style={{
                height: '22px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="flex-1 px-1.5 text-[10px] outline-none focus:border-[var(--accent)]"
            >
              <option value="">Select legacy preset…</option>
              {LACE_SHUI_ARCHETYPES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          style={{ boxShadow: 'inset 0 1px 0 var(--menu-divider)' }}
          className="flex flex-col gap-1.5 pt-2"
        >
          {/* 1. Seed + Roll Seed */}
          <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
            <ScrubInput
              label="Seed"
              value={params.seed}
              min={1}
              max={9999999}
              step={1}
              defaultValue={4208}
              onScrubStart={() => beginHistoryScrub('Scrub Lace-Shui Seed')}
              onChange={(seed) => updateLaceShuiParams({ seed: Math.max(1, Math.round(seed)) })}
              onScrubEnd={commitHistoryScrub}
              onScrubCancel={cancelHistoryScrub}
            />
            <button
              type="button"
              onClick={rollLaceShuiSeed}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center gap-1 px-2 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Dices size={13} strokeWidth={1.5} />
              <span>Roll Seed</span>
            </button>
          </div>

          {/* 2. Repeat / Scale */}
          <FillSlider
            label={patternDomain === 'pattern-2d' ? 'Repeat / Scale' : 'Repeat Count'}
            value={params.archCount}
            min={patternDomain === 'pattern-2d' ? 1 : 2}
            max={patternDomain === 'pattern-2d' ? 4 : 8}
            step={1}
            defaultValue={patternDomain === 'pattern-2d' ? 2 : 3}
            onScrubStart={() => beginHistoryScrub('Adjust Repeat Count')}
            onChange={(archCount) => updateLaceShuiParams({ archCount })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 3. Motif Density */}
          <FillSlider
            label="Motif Density"
            value={params.floralDensity}
            min={0.15}
            max={1.0}
            step={0.01}
            defaultValue={0.8}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onScrubStart={() => beginHistoryScrub('Adjust Motif Density')}
            onChange={(floralDensity) => updateLaceShuiParams({ floralDensity })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 4. Organic Imperfection (%) */}
          <FillSlider
            label="Organic Imperfection (%)"
            value={organicImperfectionPct}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={45}
            onScrubStart={() => beginHistoryScrub('Adjust Organic Imperfection')}
            onChange={(pct) => updateLaceShuiParams({ organicImperfection: pct / 100 })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 5. Fond Mesh Scale */}
          <FillSlider
            label="Fond Mesh Scale"
            value={fondMeshScale}
            min={14}
            max={48}
            step={1}
            unit="px"
            defaultValue={24}
            onScrubStart={() => beginHistoryScrub('Adjust Fond Mesh Scale')}
            onChange={(val) => updateLaceShuiParams({ fondMeshScale: val })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 6. Knockout Gap */}
          <FillSlider
            label="Knockout Gap"
            value={knockoutGapPx}
            min={0}
            max={6}
            step={0.5}
            precision={1}
            unit="px"
            defaultValue={1.5}
            onScrubStart={() => beginHistoryScrub('Adjust Knockout Gap')}
            onChange={(val) => updateLaceShuiParams({ knockoutGapPx: val })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 7. Thread Weight */}
          <FillSlider
            label="Thread Weight"
            value={params.threadWeight}
            min={0.6}
            max={1.6}
            step={0.05}
            precision={2}
            unit="×"
            defaultValue={1.0}
            onScrubStart={() => beginHistoryScrub('Adjust Thread Weight')}
            onChange={(threadWeight) => updateLaceShuiParams({ threadWeight })}
            onScrubEnd={commitHistoryScrub}
            onScrubCancel={cancelHistoryScrub}
          />

          {/* 8. Feature Toggles */}
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              data-testid="toggle-flow-hatch"
              aria-pressed={flowAlignedHatch}
              onClick={() => updateLaceShuiParams({ flowAlignedHatch: !flowAlignedHatch })}
              style={{
                height: '24px',
                backgroundColor: flowAlignedHatch ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: flowAlignedHatch
                  ? 'inset 0 0 0 1px var(--accent-border)'
                  : 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: flowAlignedHatch ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
              className="ui-control ui-btn-press px-1.5 text-[10px] font-medium"
            >
              Flow-Aligned Hatch
            </button>
            <button
              type="button"
              data-testid="toggle-openwork-holes"
              aria-pressed={openworkHoles}
              onClick={() => updateLaceShuiParams({ openworkHoles: !openworkHoles })}
              style={{
                height: '24px',
                backgroundColor: openworkHoles ? 'var(--accent-subtle)' : 'var(--bg-control)',
                boxShadow: openworkHoles
                  ? 'inset 0 0 0 1px var(--accent-border)'
                  : 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: openworkHoles ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
              className="ui-control ui-btn-press px-1.5 text-[10px] font-medium"
            >
              Openwork Holes
            </button>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bg-control)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-secondary)',
            fontFamily: 'var(--font-mono)',
          }}
          className="tabular-nums px-2 py-1 text-[10px]"
        >
          {stats.scrollCount} scrolls · {stats.botanicalCount} botanical ·{' '}
          {stats.bridgeCount} brides · {stats.eyeletCount} eyelets
        </div>
      </div>

      {/* Footer */}
      <div
        style={{
          boxShadow: 'inset 0 1px 0 var(--menu-divider)',
          backgroundColor: 'var(--bg-panel)',
        }}
        className="flex shrink-0 flex-col gap-1.5 p-2.5"
      >
        <button
          type="button"
          data-testid="btn-bake-laceshui"
          onClick={bakeLaceShuiToLayers}
          style={{
            height: '28px',
            backgroundColor: 'var(--accent)',
            borderRadius: 'var(--radius-sm)',
            color: '#FFFFFF',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-semibold hover:bg-[var(--accent-hover)]"
        >
          <Layers size={13} strokeWidth={1.5} />
          <span>Bake to Editable Layers</span>
        </button>
        <button
          type="button"
          onClick={commitLiveLaceShui}
          style={{
            height: 'var(--control-h)',
            backgroundColor: 'var(--bg-control)',
            boxShadow: 'var(--specular-hairline)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-primary)',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
        >
          <Wand2 size={13} strokeWidth={1.5} style={{ color: 'var(--semantic-seam)' }} />
          <span>Keep Live Procedural</span>
        </button>
      </div>
    </aside>
  );
}
