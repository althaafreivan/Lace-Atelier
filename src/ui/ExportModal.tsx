import { useRef, useState, type ChangeEvent } from 'react';
import { Download, FileCode2, FolderOpen, Save, X } from 'lucide-react';
import { SPRING_SHEET, SpringPresence } from './motion';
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
    <SpringPresence
      present={open}
      spring={SPRING_SHEET}
      from={{ x: 0, y: 10, scale: 0.97, opacity: 0 }}
      style={{ zIndex: 'var(--z-modal)', backgroundColor: 'rgba(0, 0, 0, 0.56)' }}
      className="fixed inset-0 flex items-center justify-center p-4"
    >
      <div
        style={{
          backgroundColor: 'var(--surface-solid-3)',
          boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
          borderRadius: '16px',
          color: 'var(--text-primary)',
        }}
        className="w-full max-w-lg p-4 text-[12px]"
      >
        <div
          style={{ boxShadow: 'inset 0 -1px 0 var(--menu-divider)' }}
          className="mb-3 flex items-center justify-between pb-2.5"
        >
          <h2 className="text-[13px] font-semibold">Production Export & Project I/O</h2>
          <button
            type="button"
            onClick={onClose}
            style={{ color: 'var(--text-secondary)', borderRadius: 'var(--radius-sm)' }}
            className="ui-control p-1 hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
          >
            <X size={15} strokeWidth={1.5} />
          </button>
        </div>

        {/* Resolution */}
        <div className="mb-3">
          <div style={{ color: 'var(--text-secondary)' }} className="mb-1.5 text-[11px] font-medium">
            PBR Texture Resolution (longest edge)
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {RESOLUTIONS.map((res) => {
              const active = options.resolution === res;
              return (
                <button
                  key={res}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, resolution: res }))}
                  style={{
                    height: '28px',
                    backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                    boxShadow: active
                      ? 'inset 0 0 0 1px var(--accent-border)'
                      : 'var(--specular-hairline-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    color: active ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                  className="ui-control ui-btn-press tabular-nums text-[11px] font-medium"
                >
                  {res}px
                </button>
              );
            })}
          </div>
        </div>

        {/* Normal Convention & Height Bit Depth */}
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div>
            <div style={{ color: 'var(--text-secondary)' }} className="mb-1 text-[11px] font-medium">
              Normal Convention
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(['opengl', 'directx'] as const).map((fmt) => {
                const active = options.normalFormat === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, normalFormat: fmt }))}
                    style={{
                      height: 'var(--control-h)',
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                      boxShadow: active
                        ? 'inset 0 0 0 1px var(--accent-border)'
                        : 'var(--specular-hairline-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                    className="ui-control text-[11px] font-medium uppercase"
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ color: 'var(--text-secondary)' }} className="mb-1 text-[11px] font-medium">
              Height Bit Depth
            </div>
            <div className="grid grid-cols-2 gap-1">
              {([8, 16] as const).map((depth) => {
                const active = options.heightBitDepth === depth;
                return (
                  <button
                    key={depth}
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, heightBitDepth: depth }))}
                    style={{
                      height: 'var(--control-h)',
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-control)',
                      boxShadow: active
                        ? 'inset 0 0 0 1px var(--accent-border)'
                        : 'var(--specular-hairline-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                    className="ui-control text-[11px] font-medium"
                  >
                    {depth}-bit Gray
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Channel Checklist */}
        <div className="mb-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
              Channels Included in ZIP
            </span>
            <span style={{ color: 'var(--text-secondary)' }} className="tabular-nums">
              Est. Bundle: {estimateExportSizeMB(doc, options)}
            </span>
          </div>
          <div
            style={{
              backgroundColor: 'var(--bg-panel)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
            }}
            className="grid grid-cols-2 gap-1.5 p-2 text-[11px]"
          >
            {CHANNELS.map((ch) => (
              <label key={ch.id} className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <input
                  type="checkbox"
                  checked={options.channels[ch.id]}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      channels: { ...o.channels, [ch.id]: e.target.checked },
                    }))
                  }
                  style={{ accentColor: 'var(--accent)' }}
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
            style={{
              height: '30px',
              backgroundColor: 'var(--accent)',
              borderRadius: 'var(--radius-sm)',
              color: '#FFFFFF',
            }}
            className="ui-control ui-btn-press flex items-center justify-center gap-2 text-[12px] font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            <Download size={14} strokeWidth={1.75} />
            <span>{busy ? 'Rendering...' : `Export ${options.resolution}px PBR ZIP`}</span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleExportSvg}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              <FileCode2 size={13} strokeWidth={1.5} style={{ color: 'var(--semantic-success)' }} />
              <span>Export SVG</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveProject()}
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              <Save size={13} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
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
              style={{
                height: 'var(--control-h)',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11px] hover:bg-[var(--bg-control-hover)]"
            >
              <FolderOpen size={13} strokeWidth={1.5} style={{ color: 'var(--semantic-hem)' }} />
              <span>Load .laceproj</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            style={{
              backgroundColor: 'var(--bg-panel)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--semantic-success)',
            }}
            className="mt-3 px-2.5 py-1.5 text-[11px]"
          >
            {statusMsg}
          </div>
        )}
      </div>
    </SpringPresence>
  );
}
