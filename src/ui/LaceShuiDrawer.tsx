import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Dices,
  Layers,
  Lock,
  Sparkles,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  resolvePatternDomain,
  type PatternDomain,
} from '../engine/document/schema';
import {
  GENE_KEYS,
  GENE_LABELS,
  encodeFreeformDNA,
  type GeneKey,
} from '../engine/procedural/freeform/genome';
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
  { id: 'trim-1d', label: '1D Trim' },
  { id: 'pattern-2d', label: '2D Pattern' },
];

const CURATED_DOMAINS: ReadonlyArray<{ id: PatternDomain; label: string }> = [
  { id: 'trim-1d', label: '1D Trim (5)' },
  { id: 'pattern-2d', label: '2D Pattern (4)' },
];

const LACE_MODE_OPTIONS: ReadonlyArray<{ id: 'freeform' | 'curated'; label: string }> = [
  { id: 'freeform', label: 'Freeform Seed' },
  { id: 'curated', label: 'Curated Presets' },
];

type InsertMode = 'replace' | 'add-layer';

const INSERT_MODE_OPTIONS: ReadonlyArray<{ id: InsertMode; label: string }> = [
  { id: 'replace', label: 'Replace' },
  { id: 'add-layer', label: 'Add Layer' },
];

/**
 * Lace Studio Inspector body (rendered inside the detached Right Floating Sheet).
 * The full-size live seamless tiled preview runs directly inside the Hero Viewport.
 */
export function LaceShuiDrawer() {
  const {
    laceShuiOpen,
    params,
    tileWidth,
    tileHeight,
    patternDomainRaw,
    symmetry,
    laceStudioMode,
    freeformRecipe,
    laceDnaLocks,
    beginHistoryScrub,
    commitHistoryScrub,
    cancelHistoryScrub,
    setLaceShuiOpen,
    setPatternDomain,
    setLaceStudioMode,
    toggleLaceDnaLock,
    rollFreeformGene,
    updateFreeformRecipe,
    applyFreeformDnaCode,
    selectLaceShuiArchetype,
    updateLaceShuiParams,
    rollLaceShuiSeed,
    commitLiveLaceShui,
    bakeLaceShuiToLayers,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      laceShuiOpen: s.laceShuiOpen,
      params: s.laceShuiParams,
      tileWidth: s.doc.tileWidth,
      tileHeight: s.doc.tileHeight,
      patternDomainRaw: s.doc.patternDomain,
      symmetry: s.doc.symmetry,
      laceStudioMode: s.laceStudioMode,
      freeformRecipe: s.freeformRecipe,
      laceDnaLocks: s.laceDnaLocks,
      beginHistoryScrub: s.beginHistoryScrub,
      commitHistoryScrub: s.commitHistoryScrub,
      cancelHistoryScrub: s.cancelHistoryScrub,
      setLaceShuiOpen: s.setLaceShuiOpen,
      setPatternDomain: s.setPatternDomain,
      setLaceStudioMode: s.setLaceStudioMode,
      toggleLaceDnaLock: s.toggleLaceDnaLock,
      rollFreeformGene: s.rollFreeformGene,
      updateFreeformRecipe: s.updateFreeformRecipe,
      applyFreeformDnaCode: s.applyFreeformDnaCode,
      selectLaceShuiArchetype: s.selectLaceShuiArchetype,
      updateLaceShuiParams: s.updateLaceShuiParams,
      rollLaceShuiSeed: s.rollLaceShuiSeed,
      commitLiveLaceShui: s.commitLiveLaceShui,
      bakeLaceShuiToLayers: s.bakeLaceShuiToLayers,
      showToast: s.showToast,
    })),
  );

  const patternDomain = resolvePatternDomain({ patternDomain: patternDomainRaw, symmetry });
  const [insertMode, setInsertMode] = useState<InsertMode>('replace');
  const [dnaInput, setDnaInput] = useState('');
  const [dnaCopied, setDnaCopied] = useState(false);

  const effectiveParams = useMemo(() => {
    if (laceStudioMode === 'freeform') {
      const arch: LaceShuiArchetypeId =
        freeformRecipe.domain === 'pattern-2d' ? 'freeform-pattern-2d' : 'freeform-trim-1d';
      return {
        ...params,
        archetype: arch,
        seed: freeformRecipe.seed,
        floralDensity: freeformRecipe.density,
        organicImperfection: freeformRecipe.organicImperfection,
        vineComplexity: freeformRecipe.complexity,
        freeformRecipe,
      };
    }
    return params;
  }, [laceStudioMode, freeformRecipe, params]);

  const layerSetInfo = useMemo(() => {
    const res = generateLaceShuiLayers(effectiveParams, tileWidth, tileHeight);
    return { stats: res.stats, freeformMeta: res.freeformMeta };
  }, [effectiveParams, tileWidth, tileHeight]);

  const dnaCode = useMemo(() => encodeFreeformDNA(freeformRecipe), [freeformRecipe]);

  if (!laceShuiOpen) return null;

  const activePresets =
    patternDomain === 'pattern-2d' ? V7_PATTERN2D_PRESETS : V7_TRIM1D_PRESETS;
  const activeCanonical = normalizeArchetypeId(params.archetype);
  const organicImperfectionPct = Math.round((params.organicImperfection ?? 0.45) * 100);
  const fondMeshScale = params.fondMeshScale ?? 24;
  const knockoutGapPx = params.knockoutGapPx ?? 1.5;
  const flowAlignedHatch = params.flowAlignedHatch ?? true;
  const openworkHoles = params.openworkHoles ?? true;

  const handleCopyDna = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(dnaCode).catch((err) => {
        console.warn('DNA copy failed:', err);
      });
    }
    setDnaCopied(true);
    showToast('Copied Seed DNA Code', 'success');
    window.setTimeout(() => setDnaCopied(false), 1400);
  };

  const handleApplyDna = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyFreeformDnaCode(dnaInput);
    if (ok) {
      setDnaInput('');
      showToast('Applied Seed DNA Code', 'success');
    } else {
      showToast('Invalid DNA code', 'warning');
    }
  };

  return (
    <div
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
      className="flex h-full flex-col overflow-hidden select-none"
    >
      {/* Floating Sheet Header */}
      <div
        style={{
          height: '42px',
          boxShadow: 'inset 0 -1px 0 var(--menu-divider)',
        }}
        className="flex shrink-0 items-center justify-between px-3.5"
      >
        <div className="flex items-center gap-1.5">
          <Sparkles size={14} strokeWidth={1.7} style={{ color: 'var(--accent)' }} />
          <h2 style={{ color: 'var(--text-primary)' }} className="text-[13.5px] font-semibold">
            Lace Studio
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            style={{
              backgroundColor: 'var(--bg-control)',
              color: 'var(--semantic-success)',
              fontFamily: 'var(--font-mono)',
              borderRadius: '999px',
            }}
            className="tabular-nums px-2 py-0.5 text-[10px]"
          >
            {layerSetInfo.stats.generationMs.toFixed(1)}ms
          </span>
          <button
            type="button"
            onClick={() => setLaceShuiOpen(false)}
            aria-label="Close Lace-Shui Studio"
            style={{
              width: '24px',
              height: '24px',
              color: 'var(--text-secondary)',
              borderRadius: '999px',
            }}
            className="ui-control flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <X size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3 text-[12px]">
        <div data-testid="lace-mode-switcher">
          <SegmentedControl
            ariaLabel="Generator Mode"
            options={LACE_MODE_OPTIONS}
            value={laceStudioMode}
            onChange={setLaceStudioMode}
            size="sm"
            fullWidth
          />
        </div>

        <div data-testid="domain-switcher-studio">
          <SegmentedControl
            ariaLabel="Studio Pattern Domain"
            options={laceStudioMode === 'freeform' ? STUDIO_DOMAINS : CURATED_DOMAINS}
            value={patternDomain}
            onChange={setPatternDomain}
            size="sm"
            fullWidth
          />
        </div>

        {laceStudioMode === 'freeform' ? (
          <>
            {/* Master Seed + Roll */}
            <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
              <ScrubInput
                label="Seed"
                value={freeformRecipe.seed}
                min={1}
                max={9999999}
                step={1}
                defaultValue={4208}
                onScrubStart={() => beginHistoryScrub('Scrub Freeform Seed')}
                onChange={(seed) => updateFreeformRecipe({ seed: Math.max(1, Math.round(seed)) })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />
              <button
                type="button"
                data-testid="btn-freeform-roll"
                onClick={rollLaceShuiSeed}
                style={{
                  height: 'var(--control-h)',
                  backgroundColor: 'var(--bg-control)',
                  boxShadow: 'var(--specular-hairline)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                }}
                className="ui-control ui-btn-press flex items-center gap-1 px-2.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
              >
                <Dices size={13} strokeWidth={1.6} />
                <span>Roll</span>
              </button>
            </div>

            {/* Shareable Seed DNA Code (selectable text) */}
            <div className="flex flex-col gap-1">
              <span
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-medium uppercase tracking-[0.04em]"
              >
                Seed DNA Code
              </span>
              <div
                style={{
                  backgroundColor: 'var(--bg-control)',
                  boxShadow: 'var(--specular-hairline-subtle)',
                  borderRadius: '9px',
                }}
                className="flex items-center gap-1 px-2 py-1"
              >
                <code
                  data-selectable-text="true"
                  data-testid="freeform-dna-code"
                  style={{
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                  }}
                  className="min-w-0 flex-1 truncate text-[10px]"
                  title={dnaCode}
                >
                  {dnaCode}
                </code>
                <button
                  type="button"
                  data-testid="btn-copy-dna"
                  aria-label="Copy Seed DNA Code"
                  onClick={handleCopyDna}
                  style={{ color: dnaCopied ? 'var(--semantic-success)' : 'var(--text-secondary)' }}
                  className="ui-control shrink-0 p-1 hover:text-[var(--text-primary)]"
                >
                  {dnaCopied ? <Check size={12} strokeWidth={1.8} /> : <Copy size={12} strokeWidth={1.6} />}
                </button>
              </div>
              <form onSubmit={handleApplyDna} className="flex items-center gap-1">
                <input
                  type="text"
                  data-testid="input-apply-dna"
                  data-selectable-text="true"
                  value={dnaInput}
                  onChange={(e) => setDnaInput(e.target.value)}
                  placeholder="Paste LACE1D-... or LACE2D-..."
                  aria-label="Paste Seed DNA Code"
                  style={{
                    height: '24px',
                    backgroundColor: 'var(--bg-control)',
                    boxShadow: 'var(--specular-hairline-subtle)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                  }}
                  className="min-w-0 flex-1 px-2 text-[10px] outline-none placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="submit"
                  data-testid="btn-apply-dna"
                  style={{
                    height: '24px',
                    backgroundColor: 'var(--bg-control)',
                    boxShadow: 'var(--specular-hairline-subtle)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                  }}
                  className="ui-control shrink-0 px-2 text-[10px] font-medium hover:bg-[var(--bg-control-hover)]"
                >
                  Load
                </button>
              </form>
            </div>

            {/* 7 Independent DNA Genome Chips (Lock / Roll per gene) */}
            <div className="flex flex-col gap-1.5">
              <span
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-medium uppercase tracking-[0.04em]"
              >
                DNA Genome (Lock / Roll)
              </span>
              <div className="grid grid-cols-2 gap-1">
                {GENE_KEYS.map((gene: GeneKey) => {
                  const locked = laceDnaLocks[gene];
                  const meta = GENE_LABELS[gene];
                  return (
                    <div
                      key={gene}
                      style={{
                        height: '26px',
                        backgroundColor: locked ? 'var(--accent-subtle)' : 'var(--bg-control)',
                        boxShadow: locked
                          ? 'inset 0 0 0 1px var(--accent-border)'
                          : 'var(--specular-hairline-subtle)',
                        borderRadius: '999px',
                      }}
                      className="flex items-center justify-between overflow-hidden px-1.5"
                    >
                      <button
                        type="button"
                        data-testid={`dna-lock-${gene}`}
                        aria-label={`${locked ? 'Unlock' : 'Lock'} ${meta.full}`}
                        aria-pressed={locked}
                        onClick={() => toggleLaceDnaLock(gene)}
                        style={{ color: locked ? 'var(--accent)' : 'var(--text-muted)' }}
                        className="ui-control flex items-center gap-1 text-[10.5px] font-medium hover:text-[var(--text-primary)]"
                      >
                        {locked ? (
                          <Lock size={10} strokeWidth={1.8} />
                        ) : (
                          <Unlock size={10} strokeWidth={1.5} />
                        )}
                        <span style={{ color: locked ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          {meta.short}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid={`dna-roll-${gene}`}
                        aria-label={`Roll ${meta.full}`}
                        onClick={() => rollFreeformGene(gene)}
                        style={{ color: 'var(--text-secondary)' }}
                        className="ui-control rounded-full p-1 hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Dices size={10} strokeWidth={1.6} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Freeform Macro Sliders */}
            <div
              style={{ boxShadow: 'inset 0 1px 0 var(--menu-divider)' }}
              className="flex flex-col gap-2 pt-2.5"
            >
              <FillSlider
                label="Density"
                value={freeformRecipe.density}
                min={0.15}
                max={1.0}
                step={0.01}
                defaultValue={0.55}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onScrubStart={() => beginHistoryScrub('Adjust Freeform Density')}
                onChange={(density) => updateFreeformRecipe({ density })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />

              <FillSlider
                label="Organic Imperfection"
                value={freeformRecipe.organicImperfection}
                min={0}
                max={1.0}
                step={0.01}
                defaultValue={0.45}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onScrubStart={() => beginHistoryScrub('Adjust Organic Imperfection')}
                onChange={(organicImperfection) => updateFreeformRecipe({ organicImperfection })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />

              <FillSlider
                label="Complexity"
                value={freeformRecipe.complexity}
                min={0}
                max={1.0}
                step={0.01}
                defaultValue={0.6}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onScrubStart={() => beginHistoryScrub('Adjust Freeform Complexity')}
                onChange={(complexity) => updateFreeformRecipe({ complexity })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />

              <FillSlider
                label="Openwork Ratio"
                value={freeformRecipe.openworkRatio}
                min={0}
                max={1.0}
                step={0.01}
                defaultValue={0.5}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onScrubStart={() => beginHistoryScrub('Adjust Openwork Ratio')}
                onChange={(openworkRatio) => updateFreeformRecipe({ openworkRatio })}
                onScrubEnd={commitHistoryScrub}
                onScrubCancel={cancelHistoryScrub}
              />

              <FillSlider
                label="Mesh Scale"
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
            </div>

            {layerSetInfo.freeformMeta && (
              <div
                data-testid="freeform-meta-pill"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  borderRadius: '10px',
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono)',
                }}
                className="tabular-nums flex flex-col gap-0.5 px-2.5 py-1.5 text-[9.5px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span>Taste {Math.round(layerSetInfo.freeformMeta.tasteScore * 100)}</span>
                  <span>Cov {Math.round(layerSetInfo.freeformMeta.coverage * 100)}%</span>
                  <span>{layerSetInfo.freeformMeta.anchorCount} anc</span>
                </div>
                <span className="truncate opacity-80" title={layerSetInfo.freeformMeta.speciesTag}>
                  {layerSetInfo.freeformMeta.symmetryMode} · {layerSetInfo.freeformMeta.structureKind}
                </span>
              </div>
            )}
          </>
        ) : (
          <>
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

            {/* Presets */}
            <div className="flex flex-col gap-1.5">
              <span
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-medium uppercase tracking-[0.04em]"
              >
                {patternDomain === 'pattern-2d' ? '2D All-Over' : '1D Artisan Trim'}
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
                        boxShadow: active ? 'inset 0 0 0 1px var(--accent-border)' : 'none',
                        borderRadius: '10px',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                      className="ui-control ui-btn-press flex flex-col px-2.5 py-1.5 text-left hover:bg-[var(--bg-control-hover)]"
                    >
                      <span style={{ color: 'var(--text-primary)' }} className="text-[11.5px] font-medium leading-tight">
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
                <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px]">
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
                    height: '24px',
                    backgroundColor: 'var(--bg-control)',
                    boxShadow: 'var(--specular-hairline-subtle)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                  }}
                  className="flex-1 px-2 text-[10.5px] outline-none"
                >
                  <option value="">Select legacy…</option>
                  {LACE_SHUI_ARCHETYPES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Parameters */}
            <div
              style={{ boxShadow: 'inset 0 1px 0 var(--menu-divider)' }}
              className="flex flex-col gap-2 pt-2.5"
            >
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
                  className="ui-control ui-btn-press flex items-center gap-1 px-2.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
                >
                  <Dices size={13} strokeWidth={1.6} />
                  <span>Roll</span>
                </button>
              </div>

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

              <FillSlider
                label="Imperfection"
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

              <FillSlider
                label="Mesh Scale"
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
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            data-testid="toggle-flow-hatch"
            aria-pressed={flowAlignedHatch}
            onClick={() => updateLaceShuiParams({ flowAlignedHatch: !flowAlignedHatch })}
            style={{
              height: '26px',
              backgroundColor: flowAlignedHatch ? 'var(--accent-subtle)' : 'var(--bg-control)',
              boxShadow: flowAlignedHatch
                ? 'inset 0 0 0 1px var(--accent-border)'
                : 'var(--specular-hairline-subtle)',
              borderRadius: '8px',
              color: flowAlignedHatch ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press px-1.5 text-[10.5px] font-medium"
          >
            Flow Hatch
          </button>
          <button
            type="button"
            data-testid="toggle-openwork-holes"
            aria-pressed={openworkHoles}
            onClick={() => updateLaceShuiParams({ openworkHoles: !openworkHoles })}
            style={{
              height: '26px',
              backgroundColor: openworkHoles ? 'var(--accent-subtle)' : 'var(--bg-control)',
              boxShadow: openworkHoles
                ? 'inset 0 0 0 1px var(--accent-border)'
                : 'var(--specular-hairline-subtle)',
              borderRadius: '8px',
              color: openworkHoles ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
            className="ui-control ui-btn-press px-1.5 text-[10.5px] font-medium"
          >
            Openwork
          </button>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bg-control)',
            borderRadius: '8px',
            color: 'var(--text-secondary)',
            fontFamily: 'var(--font-mono)',
          }}
          className="tabular-nums px-2.5 py-1.5 text-[10px]"
        >
          {layerSetInfo.stats.scrollCount} scrolls · {layerSetInfo.stats.botanicalCount} botanical ·{' '}
          {layerSetInfo.stats.bridgeCount} brides · {layerSetInfo.stats.eyeletCount} eyelets
        </div>
      </div>

      {/* Footer */}
      <div
        style={{ boxShadow: 'inset 0 1px 0 var(--menu-divider)' }}
        className="flex shrink-0 flex-col gap-1.5 p-3"
      >
        <button
          type="button"
          data-testid="btn-bake-laceshui"
          onClick={bakeLaceShuiToLayers}
          style={{
            height: '30px',
            backgroundColor: 'var(--accent)',
            borderRadius: '10px',
            color: '#FFFFFF',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[12px] font-semibold hover:bg-[var(--accent-hover)]"
        >
          <Layers size={13} strokeWidth={1.7} />
          <span>Bake to Editable Layers</span>
        </button>
        <button
          type="button"
          onClick={commitLiveLaceShui}
          style={{
            height: '28px',
            backgroundColor: 'var(--bg-control)',
            boxShadow: 'var(--specular-hairline-subtle)',
            borderRadius: '10px',
            color: 'var(--text-primary)',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11.5px] font-medium hover:bg-[var(--bg-control-hover)]"
        >
          <Wand2 size={13} strokeWidth={1.6} style={{ color: 'var(--semantic-seam)' }} />
          <span>Keep Live Procedural</span>
        </button>
      </div>
    </div>
  );
}
