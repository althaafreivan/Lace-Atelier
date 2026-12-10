import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { SkirtPresetId } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { SKIRT_PRESETS } from '../viewport3d/skirtGenerator';

const PRESET_LIST = Object.values(SKIRT_PRESETS);

export function PBRSkirtInspector() {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const pbr = useAppStore((s) => s.doc.pbr);
  const skirt = useAppStore((s) => s.viewport.skirtParams);
  const updatePBR = useAppStore((s) => s.updatePBR);
  const updateSkirtParams = useAppStore((s) => s.updateSkirtParams);
  const isAdvancedVisible = advancedOpen || workspaceMode === '3d-lookdev';

  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* Essential Controls (Always Open) */}
      <div>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
          3D Garment & Look
        </h2>
        <div className="flex flex-col gap-1">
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
                className={`flex items-center justify-between rounded border px-2 py-1.5 text-left text-[11px] transition ${
                  active
                    ? 'border-violet-400 bg-violet-950/50 text-violet-100'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <span>{preset.label}</span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.skirtColor }}
                  />
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.satinColor }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-col gap-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300">Lace Thread Color</span>
            <input
              type="color"
              value={pbr.baseColorHex}
              onChange={(e) => updatePBR({ baseColorHex: e.target.value })}
              className="h-5 w-10 cursor-pointer rounded border border-zinc-700 bg-transparent"
            />
          </div>

          <div>
            <div className="flex justify-between text-zinc-400">
              <span>Lace Repeat Count</span>
              <span className="tabular-nums">{skirt.repeatCount}×</span>
            </div>
            <input
              type="range"
              min={4}
              max={36}
              step={1}
              value={skirt.repeatCount}
              onChange={(e) => updateSkirtParams({ repeatCount: Number(e.target.value) })}
              className="w-full accent-violet-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-zinc-400">
              <span>Thread Relief (Normal)</span>
              <span className="tabular-nums">{pbr.normalStrength.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={10}
              step={0.1}
              value={pbr.normalStrength}
              onChange={(e) => updatePBR({ normalStrength: Number(e.target.value) })}
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-zinc-400">
              <span>Skirt Pleat Count</span>
              <span className="tabular-nums">{skirt.pleatCount}</span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              step={1}
              value={skirt.pleatCount}
              onChange={(e) => updateSkirtParams({ pleatCount: Number(e.target.value) })}
              className="w-full accent-violet-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-zinc-400">
              <span>Trim Overhang</span>
              <span className="tabular-nums">{skirt.overhangHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.02}
              max={0.35}
              step={0.01}
              value={skirt.overhangHeight}
              onChange={(e) => updateSkirtParams({ overhangHeight: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>
        </div>
      </div>

      {/* Collapsible PBR Synthesis (Auto-open in 3D LookDev) */}
      <div className="border-t border-zinc-800 pt-2">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="flex w-full items-center justify-between py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
        >
          <span>PBR Synthesis</span>
          {isAdvancedVisible ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>

        {isAdvancedVisible && (
          <div className="mt-2 flex flex-col gap-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300">Preview Resolution</span>
              <div className="flex rounded border border-zinc-700 bg-zinc-950">
                {([512, 1024] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => updatePBR({ previewResolution: res })}
                    className={`px-2 py-0.5 text-[10px] font-semibold ${
                      pbr.previewResolution === res
                        ? 'bg-sky-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {res}px
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Ruffle Amplitude</span>
                <span className="tabular-nums">{skirt.pleatAmplitude.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.35}
                step={0.01}
                value={skirt.pleatAmplitude}
                onChange={(e) => updateSkirtParams({ pleatAmplitude: Number(e.target.value) })}
                className="w-full accent-violet-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Bevel Radius (SDF)</span>
                <span className="tabular-nums">{pbr.bevelRadiusPx}px</span>
              </div>
              <input
                type="range"
                min={2}
                max={32}
                step={1}
                value={pbr.bevelRadiusPx}
                onChange={(e) => updatePBR({ bevelRadiusPx: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Micro-Weave Intensity</span>
                <span className="tabular-nums">{pbr.weaveIntensity.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.02}
                value={pbr.weaveIntensity}
                onChange={(e) => updatePBR({ weaveIntensity: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Weave Scale</span>
                <span className="tabular-nums">{pbr.weaveScale}</span>
              </div>
              <input
                type="range"
                min={12}
                max={120}
                step={4}
                value={pbr.weaveScale}
                onChange={(e) => updatePBR({ weaveScale: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-zinc-300">Normal Convention</span>
              <select
                value={pbr.normalFormat}
                onChange={(e) =>
                  updatePBR({ normalFormat: e.target.value as 'opengl' | 'directx' })
                }
                className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-100"
              >
                <option value="opengl">OpenGL (+Y)</option>
                <option value="directx">DirectX (-Y)</option>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Pseudo-AO Strength</span>
                <span className="tabular-nums">{pbr.aoStrength.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={pbr.aoStrength}
                onChange={(e) => updatePBR({ aoStrength: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Edge Alpha Dilation</span>
                <span className="tabular-nums">{pbr.dilationPx}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={pbr.dilationPx}
                onChange={(e) => updatePBR({ dilationPx: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Roughness Base</span>
                <span className="tabular-nums">{pbr.roughnessBase.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.02}
                value={pbr.roughnessBase}
                onChange={(e) => updatePBR({ roughnessBase: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Thread Sheen</span>
                <span className="tabular-nums">{pbr.sheenIntensity.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={pbr.sheenIntensity}
                onChange={(e) => updatePBR({ sheenIntensity: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
