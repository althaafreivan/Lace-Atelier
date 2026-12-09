import { useRef, useState, type ChangeEvent } from 'react';
import { Download, FileCode2, FolderOpen, Save, X } from 'lucide-react';
import {
  createDefaultExportOptions,
  estimateExportSizeMB,
  exportPbrZip,
  sanitizeProjectFilename,
  triggerBrowserDownload,
  type ExportChannel,
  type ExportOptions,
  type ExportResolution,
} from '../export/exportManager';
import { decompressProjectBytes, downloadProjectFile } from '../export/projectIO';
import { exportCleanClippedSvg } from '../export/svgExporter';
import type { PBRPipeline } from '../gpu/pbrPipeline';
import { documentStore, useAppStore } from '../store/useAppStore';

interface ExportModalProps {
  open: boolean;
  pipeline: PBRPipeline | null;
  onClose: () => void;
}

const RESOLUTIONS: ExportResolution[] = [512, 1024, 2048, 4096];
const CHANNELS: Array<{ id: ExportChannel; label: string }> = [
  { id: 'albedo', label: 'Albedo (Dilated RGB)' },
  { id: 'alpha', label: 'Alpha (8-bit Mask)' },
  { id: 'height', label: 'Height (8/16-bit)' },
  { id: 'normal', label: 'Normal Map' },
  { id: 'ao', label: 'Ambient Occlusion' },
  { id: 'roughness', label: 'Roughness' },
];

export function ExportModal({ open, pipeline, onClose }: ExportModalProps) {
  const doc = useAppStore((s) => s.doc);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [options, setOptions] = useState<ExportOptions>(() => createDefaultExportOptions(doc));
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleExportZip = async () => {
    if (!pipeline) return;
    setBusy(true);
    setStatusMsg('Rendering high-resolution PBR maps on GPU...');
    try {
      const res = await exportPbrZip(pipeline, doc, options);
      setStatusMsg(
        `Exported ${res.fileNames.length} files (${(res.byteLength / 1024).toFixed(0)} KB).`,
      );
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSvg = () => {
    const svg = exportCleanClippedSvg(doc);
    const prefix = sanitizeProjectFilename(doc.name);
    triggerBrowserDownload(svg, `${prefix}_Seamless.svg`, 'image/svg+xml');
    setStatusMsg(`Exported ${prefix}_Seamless.svg`);
  };

  const handleSaveProject = async () => {
    await downloadProjectFile(doc);
    setStatusMsg('Saved .laceproj project archive.');
  };

  const handleLoadProject = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = await decompressProjectBytes(bytes);
      documentStore.replaceDocument(loaded, true);
      useAppStore.getState().setSelectedIds([]);
      setStatusMsg(`Loaded project "${loaded.name}".`);
      onClose();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Invalid .laceproj file');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-xs shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-zinc-800 pb-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Production Export & Project I/O
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Resolution */}
        <div className="mb-3">
          <label className="mb-1.5 block font-medium text-zinc-300">
            PBR Texture Resolution (longest edge)
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {RESOLUTIONS.map((res) => (
              <button
                key={res}
                type="button"
                onClick={() => setOptions((o) => ({ ...o, resolution: res }))}
                className={`rounded border py-1.5 font-semibold transition ${
                  options.resolution === res
                    ? 'border-violet-400 bg-violet-600/30 text-violet-100'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                {res}px
              </button>
            ))}
          </div>
        </div>

        {/* Normal Convention & Height Bit Depth */}
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium text-zinc-300">Normal Convention</label>
            <div className="grid grid-cols-2 gap-1">
              {(['opengl', 'directx'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, normalFormat: fmt }))}
                  className={`rounded border py-1 text-[11px] uppercase ${
                    options.normalFormat === fmt
                      ? 'border-sky-400 bg-sky-600/30 text-sky-100'
                      : 'border-zinc-700 bg-zinc-950 text-zinc-400'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-zinc-300">Height Bit Depth</label>
            <div className="grid grid-cols-2 gap-1">
              {([8, 16] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, heightBitDepth: depth }))}
                  className={`rounded border py-1 text-[11px] ${
                    options.heightBitDepth === depth
                      ? 'border-sky-400 bg-sky-600/30 text-sky-100'
                      : 'border-zinc-700 bg-zinc-950 text-zinc-400'
                  }`}
                >
                  {depth}-bit Gray
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Channel Checklist */}
        <div className="mb-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-medium text-zinc-300">Channels Included in ZIP</span>
            <span className="text-[11px] text-zinc-400">
              Est. Bundle: {estimateExportSizeMB(doc, options)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 rounded border border-zinc-800 bg-zinc-950/70 p-2">
            {CHANNELS.map((ch) => (
              <label key={ch.id} className="flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  checked={options.channels[ch.id]}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      channels: { ...o.channels, [ch.id]: e.target.checked },
                    }))
                  }
                  className="accent-violet-500"
                />
                <span>{ch.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={busy || !pipeline}
            onClick={() => void handleExportZip()}
            className="flex items-center justify-center gap-2 rounded bg-violet-600 py-2 font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{busy ? 'Rendering...' : `Export ${options.resolution}px PBR ZIP`}</span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleExportSvg}
              className="flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <FileCode2 className="h-3.5 w-3.5 text-emerald-300" />
              <span>Export SVG</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveProject()}
              className="flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <Save className="h-3.5 w-3.5 text-sky-300" />
              <span>Save .laceproj</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".laceproj,.json"
              onChange={(e) => void handleLoadProject(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
              <span>Load .laceproj</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="mt-3 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-emerald-300">
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
}
