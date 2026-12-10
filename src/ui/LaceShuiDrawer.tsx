import { useMemo } from 'react';
import { Dices, Layers, Sparkles, Wand2, X } from 'lucide-react';
import { generateLaceShuiLayers } from '../engine/procedural/laceShui/laceShuiEngine';
import { LACE_SHUI_ARCHETYPES } from '../engine/procedural/laceShui/presets';
import { useAppStore } from '../store/useAppStore';

export function LaceShuiDrawer() {
  const laceShuiOpen = useAppStore((s) => s.laceShuiOpen);
  const params = useAppStore((s) => s.laceShuiParams);
  const tileWidth = useAppStore((s) => s.doc.tileWidth);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);

  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);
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

  return (
    <section
      aria-label="Lace-Shui Procedural Studio"
      className="absolute top-[60px] left-3 z-30 flex max-h-[calc(100%-72px)] w-[296px] flex-col overflow-hidden rounded-xl border border-violet-500/45 bg-zinc-900/95 shadow-2xl backdrop-blur"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-violet-400" />
          <h2 className="text-[11px] font-semibold tracking-wide text-violet-200 uppercase">
            Lace-Shui Studio
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300">
            {stats.generationMs.toFixed(1)}ms
          </span>
          <button
            type="button"
            onClick={() => setLaceShuiOpen(false)}
            aria-label="Close Lace-Shui Studio"
            className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 text-[11px]">
        {/* 5 Archetype Presets (1-Click) */}
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
            Archetype Presets
          </span>
          <div className="flex flex-col gap-1">
            {LACE_SHUI_ARCHETYPES.map((preset) => {
              const active = params.archetype === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => selectLaceShuiArchetype(preset.id)}
                  className={`flex flex-col rounded-md border px-2 py-1 text-left transition ${
                    active
                      ? 'border-violet-400 bg-violet-600/25 text-violet-100'
                      : 'border-zinc-800 bg-zinc-950/75 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
                  }`}
                >
                  <span className="font-semibold leading-tight">{preset.name}</span>
                  <span className="mt-0.5 text-[9.5px] leading-tight text-zinc-400">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Macro Controls (Max 7 clean controls) */}
        <div className="flex flex-col gap-2 border-t border-zinc-800/80 pt-2">
          {/* 1. Seed + Roll Seed */}
          <div className="flex items-center gap-1.5">
            <label className="flex min-w-0 flex-1 items-center justify-between rounded border border-zinc-700/80 bg-zinc-950 px-2 py-1">
              <span className="text-[10px] text-zinc-400">Seed</span>
              <input
                type="number"
                min={1}
                max={9999999}
                value={params.seed}
                onChange={(e) => {
                  const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                  updateLaceShuiParams({ seed: val });
                }}
                className="w-20 bg-transparent text-right font-mono text-[11px] text-zinc-100 outline-none"
              />
            </label>
            <button
              type="button"
              onClick={rollLaceShuiSeed}
              className="flex shrink-0 items-center gap-1 rounded border border-violet-500/60 bg-violet-600/25 px-2.5 py-1 font-semibold text-violet-100 transition hover:bg-violet-600/40"
            >
              <Dices className="h-3.5 w-3.5" />
              <span>Roll Seed</span>
            </button>
          </div>

          {/* 2. Arch Count (1-8) */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Arch Count</span>
              <span className="font-mono text-zinc-400">{params.archCount}</span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={params.archCount}
              onChange={(e) =>
                updateLaceShuiParams({ archCount: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>

          {/* 3. Arch Pointiness (alpha) */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Arch Pointiness (α)</span>
              <span className="font-mono text-zinc-400">
                {params.archPointiness.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.45}
              max={1.55}
              step={0.05}
              value={params.archPointiness}
              onChange={(e) =>
                updateLaceShuiParams({ archPointiness: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>

          {/* 4. Floral Density */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Floral Density</span>
              <span className="font-mono text-zinc-400">
                {Math.round(params.floralDensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1.0}
              step={0.01}
              value={params.floralDensity}
              onChange={(e) =>
                updateLaceShuiParams({ floralDensity: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>

          {/* 5. Vine Complexity */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Vine Complexity</span>
              <span className="font-mono text-zinc-400">
                {Math.round(params.vineComplexity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.0}
              max={1.0}
              step={0.01}
              value={params.vineComplexity}
              onChange={(e) =>
                updateLaceShuiParams({ vineComplexity: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>

          {/* 6. Bridge / Tulle Mix */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Bridge / Tulle Mix</span>
              <span className="font-mono text-zinc-400">
                {params.bridgeTulleMix <= 0.1
                  ? 'Guipure'
                  : `${Math.round(params.bridgeTulleMix * 100)}% Tulle`}
              </span>
            </div>
            <input
              type="range"
              min={0.0}
              max={1.0}
              step={0.01}
              value={params.bridgeTulleMix}
              onChange={(e) =>
                updateLaceShuiParams({ bridgeTulleMix: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>

          {/* 7. Thread Weight */}
          <label className="flex flex-col gap-0.5">
            <div className="flex justify-between text-zinc-300">
              <span>Thread Weight</span>
              <span className="font-mono text-zinc-400">
                {params.threadWeight.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={params.threadWeight}
              onChange={(e) =>
                updateLaceShuiParams({ threadWeight: Number(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </label>
        </div>

        {/* Live Telemetry Summary */}
        <div className="rounded border border-zinc-800/80 bg-zinc-950/70 px-2 py-1 text-[10px] text-zinc-400">
          {stats.scrollCount} scrolls · {stats.botanicalCount} botanical ·{' '}
          {stats.bridgeCount} brides · {stats.eyeletCount} eyelets
        </div>
      </div>

      {/* Footer Commit Modes */}
      <div className="flex shrink-0 flex-col gap-1.5 border-t border-zinc-800 bg-zinc-950/80 p-2.5">
        <button
          type="button"
          onClick={bakeLaceShuiToLayers}
          className="flex items-center justify-center gap-1.5 rounded-md bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-violet-500"
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Bake to Editable Layers</span>
        </button>
        <button
          type="button"
          onClick={commitLiveLaceShui}
          className="flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/90 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
        >
          <Wand2 className="h-3.5 w-3.5 text-cyan-300" />
          <span>Keep Live Procedural</span>
        </button>
      </div>
    </section>
  );
}
