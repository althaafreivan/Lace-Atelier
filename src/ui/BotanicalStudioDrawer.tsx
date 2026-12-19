import { useState, type DragEvent } from 'react';
import {
  Download,
  FileImage,
  Layers,
  Leaf,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type {
  BorderRailStyle,
  ImageToLaceArchitecture,
} from '../engine/botanical/botanicalTypes';
import type { BotanicalExtractionParams } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { useBotanicalStore } from '../store/useBotanicalStore';
import { CollapsibleSection, FillSlider, SegmentedControl } from './primitives';

const EXTRACT_MODE_OPTS: ReadonlyArray<{
  id: BotanicalExtractionParams['extractionMode'];
  label: string;
}> = [
  { id: 'engrave-bw', label: 'B&W Engrave' },
  { id: 'lace-thread', label: 'Lace Thread' },
];

const ARCH_OPTS: ReadonlyArray<{ id: ImageToLaceArchitecture; label: string }> = [
  { id: 'none', label: 'Motif' },
  { id: 'scalloped-trim', label: 'Scallop' },
  { id: 'insertion-band', label: 'Insertion' },
  { id: 'allover-2d', label: '2D Lace' },
];

const RAIL_OPTS: ReadonlyArray<{ id: BorderRailStyle; label: string }> = [
  { id: 'fan-shell', label: 'Fan Shell' },
  { id: 'diamond-chevron', label: 'Chevron' },
  { id: 'scalloped-picot', label: 'Picot' },
];

/**
 * Botanical Studio Inspector body (rendered inside the detached Right Floating Sheet).
 * The full-resolution interactive Split-Wipe & Touch-Up Brush canvas lives in
 * `BotanicalHeroViewport.tsx` (Unified Hero Viewport Sharing).
 */
export function BotanicalStudioDrawer() {
  const setBotanicalOpen = useAppStore((s) => s.setBotanicalOpen);
  const {
    sourceWidth,
    sourceHeight,
    sampleName,
    extraction,
    laceParams,
    activeStep,
    isProcessing,
    workerResult,
    setExtraction,
    setLaceParams,
    setActiveStep,
    loadSample,
    triggerFileUpload,
    handleFileUpload,
    exportPng,
    exportSvg,
    applyToCanvas,
  } = useBotanicalStore(
    useShallow((s) => ({
      sourceWidth: s.sourceImage.width,
      sourceHeight: s.sourceImage.height,
      sampleName: s.sampleName,
      extraction: s.extraction,
      laceParams: s.laceParams,
      activeStep: s.activeStep,
      isProcessing: s.isProcessing,
      workerResult: s.workerResult,
      setExtraction: s.setExtraction,
      setLaceParams: s.setLaceParams,
      setActiveStep: s.setActiveStep,
      loadSample: s.loadSample,
      triggerFileUpload: s.triggerFileUpload,
      handleFileUpload: s.handleFileUpload,
      exportPng: s.exportPng,
      exportSvg: s.exportSvg,
      applyToCanvas: s.applyToCanvas,
    })),
  );

  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  return (
    <div
      data-testid="botanical-studio-drawer"
      data-focus-scope="studio-preview"
      onContextMenu={(e) => {
        e.preventDefault();
        useAppStore.getState().openContextMenu({
          x: e.clientX,
          y: e.clientY,
          target: { kind: 'botanical-studio' },
        });
      }}
      style={{ color: 'var(--text-primary)' }}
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
        <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
          <Leaf size={14} strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
          <span>Botanical</span>
        </span>
        <div className="flex items-center gap-2">
          <span
            style={{
              backgroundColor: 'var(--bg-control)',
              color: isProcessing ? 'var(--text-secondary)' : 'var(--semantic-success)',
              fontFamily: 'var(--font-mono)',
              borderRadius: '999px',
            }}
            className="tabular-nums px-2 py-0.5 text-[10px]"
          >
            {isProcessing
              ? '…'
              : workerResult
                ? `${Math.round(workerResult.elapsedMs)}ms`
                : 'ready'}
          </span>
          <button
            type="button"
            data-testid="btn-close-botanical-studio"
            onClick={() => setBotanicalOpen(false)}
            style={{
              width: '24px',
              height: '24px',
              borderRadius: '999px',
              color: 'var(--text-secondary)',
            }}
            className="ui-control flex items-center justify-center hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]"
            title="Close Botanical Studio"
          >
            <X size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Scrollable Controls */}
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto py-2">
        {/* Compact Dropzone & Sample Picker */}
        <div
          data-dropzone="true"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          style={{
            backgroundColor: isDraggingFile ? 'var(--accent-subtle)' : 'var(--bg-control)',
            boxShadow: isDraggingFile
              ? 'inset 0 0 0 1px var(--accent)'
              : 'var(--specular-hairline-subtle)',
            borderRadius: '12px',
          }}
          className="mx-3 flex flex-col gap-2 p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {sampleName}
            </span>
            <span
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}
              className="tabular-nums shrink-0 text-[10px]"
            >
              {sourceWidth}×{sourceHeight}
            </span>
          </div>

          <button
            type="button"
            data-testid="btn-botanical-upload"
            onClick={triggerFileUpload}
            style={{
              height: '26px',
              backgroundColor: 'var(--bg-control-hover)',
              boxShadow: 'var(--specular-hairline-subtle)',
              borderRadius: '8px',
              color: 'var(--text-primary)',
            }}
            className="ui-control ui-btn-press flex w-full items-center justify-center gap-1.5 px-2 text-[11px] font-medium hover:bg-[var(--bg-control-active)]"
          >
            <Upload size={12} strokeWidth={1.6} />
            <span>Upload BHL / Scan</span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="btn-sample-orchid"
              onClick={() => loadSample('orchid-lithograph')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-well)',
                borderRadius: '7px',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center justify-center gap-1 px-1.5 text-[10.5px] hover:bg-[var(--bg-control-active)] hover:text-[var(--text-primary)]"
            >
              <FileImage size={11} />
              <span>Orchid</span>
            </button>
            <button
              type="button"
              data-testid="btn-sample-rose"
              onClick={() => loadSample('rose-fern-study')}
              style={{
                height: '24px',
                backgroundColor: 'var(--bg-well)',
                borderRadius: '7px',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center justify-center gap-1 px-1.5 text-[10.5px] hover:bg-[var(--bg-control-active)] hover:text-[var(--text-primary)]"
            >
              <FileImage size={11} />
              <span>Rose Study</span>
            </button>
          </div>
        </div>

        {/* Step 1: Clean & Engrave */}
        <CollapsibleSection
          title="1 · Clean & Engrave"
          open={activeStep === 'clean'}
          onOpenChange={(open) => {
            if (open) setActiveStep('clean');
          }}
        >
          <SegmentedControl
            options={EXTRACT_MODE_OPTS}
            value={extraction.extractionMode}
            onChange={(mode) =>
              setExtraction((cur) => ({ ...cur, extractionMode: mode }))
            }
            size="sm"
            fullWidth
          />

          <FillSlider
            label="Denoise & Foxing"
            value={extraction.foxingRemoval}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) =>
              setExtraction((cur) => ({
                ...cur,
                foxingRemoval: v,
                denoiseStrength: Math.min(1, v * 0.9 + 0.05),
              }))
            }
          />
          <FillSlider
            label="Ink Threshold"
            value={extraction.inkThreshold}
            min={0.05}
            max={0.95}
            step={0.01}
            onChange={(v) => setExtraction((cur) => ({ ...cur, inkThreshold: v }))}
          />
          <FillSlider
            label="Line Crispness (XDoG)"
            value={extraction.lineCrispness}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => setExtraction((cur) => ({ ...cur, lineCrispness: v }))}
          />
          <FillSlider
            label="Inkwash Shadow Depth"
            value={extraction.inkwashDepth}
            min={0.3}
            max={2.5}
            step={0.05}
            onChange={(v) => setExtraction((cur) => ({ ...cur, inkwashDepth: v }))}
          />

          {extraction.extractionMode === 'lace-thread' && (
            <>
              <FillSlider
                label="Thread Pitch"
                value={extraction.threadPitchPx}
                min={3}
                max={12}
                step={0.5}
                unit="px"
                onChange={(v) => setExtraction((cur) => ({ ...cur, threadPitchPx: v }))}
              />
              <FillSlider
                label="Cordonnet Width"
                value={extraction.cordonnetWidthPx}
                min={0}
                max={10}
                step={0.5}
                unit="px"
                onChange={(v) =>
                  setExtraction((cur) => ({ ...cur, cordonnetWidthPx: v }))
                }
              />
            </>
          )}

          <div className="flex flex-col gap-1.5 pt-1 text-[11.5px]">
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Flat-Field Normalize</span>
              <input
                type="checkbox"
                checked={extraction.paperNormalize}
                style={{ accentColor: 'var(--accent)' }}
                onChange={(e) =>
                  setExtraction((cur) => ({ ...cur, paperNormalize: e.target.checked }))
                }
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Auto-Remove Caption</span>
              <input
                type="checkbox"
                checked={extraction.autoRemoveCaption}
                style={{ accentColor: 'var(--accent)' }}
                onChange={(e) =>
                  setExtraction((cur) => ({
                    ...cur,
                    autoRemoveCaption: e.target.checked,
                  }))
                }
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>Transparent Bg</span>
              <input
                type="checkbox"
                checked={extraction.transparentBg}
                style={{ accentColor: 'var(--accent)' }}
                onChange={(e) =>
                  setExtraction((cur) => ({ ...cur, transparentBg: e.target.checked }))
                }
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              data-testid="btn-export-engrave-png"
              onClick={() => void exportPng()}
              style={{
                height: '26px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10.5px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Download size={12} strokeWidth={1.6} />
              <span>Engrave PNG</span>
            </button>
            <button
              type="button"
              data-testid="btn-export-engrave-svg"
              onClick={() => void exportSvg()}
              style={{
                height: '26px',
                backgroundColor: 'var(--bg-control)',
                boxShadow: 'var(--specular-hairline-subtle)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
              }}
              className="ui-control ui-btn-press flex items-center justify-center gap-1 text-[10.5px] font-medium hover:bg-[var(--bg-control-hover)]"
            >
              <Download size={12} strokeWidth={1.6} />
              <span>Vector SVG</span>
            </button>
          </div>
        </CollapsibleSection>

        {/* Step 2: Frame Into Seamless Lace */}
        <CollapsibleSection
          title="2 · Image-to-Lace"
          open={activeStep === 'frame'}
          onOpenChange={(open) => {
            if (open) setActiveStep('frame');
          }}
        >
          <SegmentedControl
            options={ARCH_OPTS}
            value={laceParams.architecture}
            onChange={(arch) =>
              setLaceParams((cur) => ({ ...cur, architecture: arch }))
            }
            size="sm"
            fullWidth
          />

          {laceParams.architecture === 'insertion-band' && (
            <SegmentedControl
              options={RAIL_OPTS}
              value={laceParams.borderRailStyle}
              onChange={(style) =>
                setLaceParams((cur) => ({ ...cur, borderRailStyle: style }))
              }
              size="sm"
              fullWidth
            />
          )}

          {laceParams.architecture !== 'none' && (
            <>
              <FillSlider
                label="Repeat Count (k)"
                value={laceParams.repeatCount}
                min={1}
                max={4}
                step={1}
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, repeatCount: Math.round(v) }))
                }
              />
              {laceParams.architecture === 'scalloped-trim' && (
                <FillSlider
                  label="Scallop Margin"
                  value={laceParams.scallopMarginPx}
                  min={12}
                  max={64}
                  step={1}
                  unit="px"
                  onChange={(v) =>
                    setLaceParams((cur) => ({ ...cur, scallopMarginPx: v }))
                  }
                />
              )}
              {laceParams.architecture === 'insertion-band' && (
                <FillSlider
                  label="Filler Tendrils"
                  value={laceParams.fillerTendrils}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) =>
                    setLaceParams((cur) => ({ ...cur, fillerTendrils: v }))
                  }
                />
              )}
              <FillSlider
                label="Ground Net Scale"
                value={laceParams.groundNetScale}
                min={14}
                max={48}
                step={1}
                unit="px"
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, groundNetScale: v }))
                }
              />
              <FillSlider
                label="Knockout Gap"
                value={laceParams.knockoutGapPx}
                min={0}
                max={12}
                step={0.5}
                unit="px"
                onChange={(v) =>
                  setLaceParams((cur) => ({ ...cur, knockoutGapPx: v }))
                }
              />
            </>
          )}
        </CollapsibleSection>
      </div>

      {/* Sticky Footer Actions */}
      <div
        style={{ boxShadow: 'inset 0 1px 0 var(--menu-divider)' }}
        className="flex shrink-0 flex-col gap-1.5 p-3"
      >
        <button
          type="button"
          data-testid="btn-botanical-insert"
          onClick={() => void applyToCanvas(false)}
          disabled={!workerResult}
          style={{
            height: '30px',
            backgroundColor: 'var(--accent)',
            color: '#ffffff',
            borderRadius: '10px',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[12px] font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          <Sparkles size={13} strokeWidth={1.7} />
          <span>Insert Into Canvas</span>
        </button>
        <button
          type="button"
          data-testid="btn-botanical-bake"
          onClick={() => void applyToCanvas(true)}
          disabled={!workerResult}
          style={{
            height: '28px',
            backgroundColor: 'var(--bg-control)',
            boxShadow: 'var(--specular-hairline-subtle)',
            borderRadius: '10px',
            color: 'var(--text-primary)',
          }}
          className="ui-control ui-btn-press flex items-center justify-center gap-1.5 text-[11.5px] font-medium hover:bg-[var(--bg-control-hover)] disabled:opacity-45"
        >
          <Layers size={13} strokeWidth={1.6} />
          <span>Bake to Editable Layers</span>
        </button>
      </div>
    </div>
  );
}
