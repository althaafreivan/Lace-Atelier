import { useMemo } from 'react';
import { Dices, Lock, PenTool, Sparkles, Unlock, Wand2 } from 'lucide-react';
import {
  generatePresetThumbnailSvg,
  PROCEDURAL_PRESETS,
  type ProceduralLayerKey,
} from '../engine/procedural/laceComposer';
import { useAppStore } from '../store/useAppStore';

const LOCK_ITEMS: Array<{ key: ProceduralLayerKey; label: string }> = [
  { key: 'silhouette', label: 'Scallop' },
  { key: 'tulle', label: 'Tulle' },
  { key: 'heroMotif', label: 'Motif' },
  { key: 'edging', label: 'Edging' },
];

export function ProceduralStudioPanel() {
  const recipe = useAppStore((s) => s.proceduralRecipe);
  const selectProceduralPreset = useAppStore((s) => s.selectProceduralPreset);
  const updateProceduralRecipe = useAppStore((s) => s.updateProceduralRecipe);
  const randomizeProcedural = useAppStore((s) => s.randomizeProcedural);
  const mutateProcedural = useAppStore((s) => s.mutateProcedural);
  const toggleProceduralLock = useAppStore((s) => s.toggleProceduralLock);
  const bakeProceduralToVector = useAppStore((s) => s.bakeProceduralToVector);

  const thumbnails = useMemo(() => {
    const map: Record<string, string> = {};
    for (const preset of PROCEDURAL_PRESETS) {
      map[preset.id] = generatePresetThumbnailSvg(preset.recipe);
    }
    return map;
  }, []);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col gap-3 overflow-y-auto border-r border-zinc-800 bg-zinc-900/95 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
          <Sparkles className="h-3.5 w-3.5" />
          Lace Presets
        </span>
        <span className="text-[10px] tabular-nums text-zinc-500">#{recipe.seed}</span>
      </div>

      {/* 6 Curated Visual Presets with SVG Thumbnails */}
      <div className="grid grid-cols-2 gap-1.5">
        {PROCEDURAL_PRESETS.map((preset) => {
          const active = recipe.presetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => selectProceduralPreset(preset.id)}
              title={preset.subtitle}
              className={`flex flex-col overflow-hidden rounded border text-left transition ${
                active
                  ? 'border-violet-400 bg-violet-950/50 text-violet-100'
                  : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div
                className="flex h-12 w-full items-center justify-center bg-zinc-950 p-1 [&_svg]:h-full [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: thumbnails[preset.id] }}
              />
              <div className="truncate px-1.5 py-1 text-[10px] font-medium">
                {preset.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* Randomize & Mutate */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-zinc-800 pt-2.5">
        <button
          type="button"
          onClick={randomizeProcedural}
          title="Randomize unlocked layers (R)"
          className="flex items-center justify-center gap-1.5 rounded bg-violet-600/90 py-1.5 text-[11px] font-semibold text-white transition hover:bg-violet-500"
        >
          <Dices className="h-3.5 w-3.5" />
          <span>Randomize</span>
        </button>
        <button
          type="button"
          onClick={mutateProcedural}
          title="Mutate parameters by ~20%"
          className="flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
        >
          <Wand2 className="h-3.5 w-3.5 text-sky-300" />
          <span>Mutate 20%</span>
        </button>
      </div>

      {/* Layer Locks (preserve selected layers during Randomize) */}
      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Layer Locks
        </div>
        <div className="grid grid-cols-2 gap-1">
          {LOCK_ITEMS.map(({ key, label }) => {
            const locked = recipe.locks[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleProceduralLock(key)}
                className={`flex items-center justify-between rounded border px-2 py-1 text-[10px] transition ${
                  locked
                    ? 'border-amber-500/70 bg-amber-950/40 text-amber-200'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <span>{label}</span>
                {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3 opacity-50" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 Macro Sliders */}
      <div className="flex flex-col gap-2 border-t border-zinc-800 pt-2.5 text-[11px]">
        <div>
          <div className="mb-0.5 flex justify-between text-zinc-300">
            <span>Complexity</span>
            <span className="tabular-nums text-zinc-400">{Math.round(recipe.complexity * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Complexity"
            min={0.05}
            max={1}
            step={0.05}
            value={recipe.complexity}
            onChange={(e) => updateProceduralRecipe({ complexity: Number(e.target.value) })}
            className="w-full accent-violet-500"
          />
        </div>

        <div>
          <div className="mb-0.5 flex justify-between text-zinc-300">
            <span>Openness / Sheer</span>
            <span className="tabular-nums text-zinc-400">{Math.round(recipe.openness * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Openness / Sheer"
            min={0.05}
            max={1}
            step={0.05}
            value={recipe.openness}
            onChange={(e) => updateProceduralRecipe({ openness: Number(e.target.value) })}
            className="w-full accent-violet-500"
          />
        </div>

        <div>
          <div className="mb-0.5 flex justify-between text-zinc-300">
            <span>Arch Density</span>
            <span className="tabular-nums text-zinc-400">{Math.round(recipe.archDensity * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Arch Density"
            min={0}
            max={1}
            step={0.05}
            value={recipe.archDensity}
            onChange={(e) => updateProceduralRecipe({ archDensity: Number(e.target.value) })}
            className="w-full accent-violet-500"
          />
        </div>

        <div>
          <div className="mb-0.5 flex justify-between text-zinc-300">
            <span>Thread Weight</span>
            <span className="tabular-nums text-zinc-400">{Math.round(recipe.threadWeight * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Thread Weight"
            min={0.1}
            max={1}
            step={0.05}
            value={recipe.threadWeight}
            onChange={(e) => updateProceduralRecipe({ threadWeight: Number(e.target.value) })}
            className="w-full accent-violet-500"
          />
        </div>
      </div>

      {/* Bridge to Manual Vector Editor */}
      <div className="mt-auto border-t border-zinc-800 pt-2.5">
        <button
          type="button"
          onClick={bakeProceduralToVector}
          className="flex w-full items-center justify-center gap-1.5 rounded border border-sky-500/70 bg-sky-600/25 py-2 text-[11px] font-semibold text-sky-100 transition hover:bg-sky-600/40"
        >
          <PenTool className="h-3.5 w-3.5" />
          <span>Bake to Vector Editor</span>
        </button>
      </div>
    </aside>
  );
}
