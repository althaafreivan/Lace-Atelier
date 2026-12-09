import { encode as encodePng } from 'fast-png';
import JSZip from 'jszip';
import type { DocumentState } from '../engine/document/schema';
import type { ExportPixelBuffers, PBRPipeline } from '../gpu/pbrPipeline';

export type ExportChannel = 'albedo' | 'alpha' | 'height' | 'normal' | 'ao' | 'roughness';
export type ExportResolution = 512 | 1024 | 2048 | 4096;

export interface ExportOptions {
  resolution: ExportResolution;
  heightBitDepth: 8 | 16;
  normalFormat: 'opengl' | 'directx';
  channels: Record<ExportChannel, boolean>;
}

export function createDefaultExportOptions(doc: DocumentState): ExportOptions {
  return {
    resolution: 2048,
    heightBitDepth: 16,
    normalFormat: doc.pbr.normalFormat,
    channels: {
      albedo: true,
      alpha: true,
      height: true,
      normal: true,
      ao: true,
      roughness: true,
    },
  };
}

export function sanitizeProjectFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Lace_Atelier';
}

export function quantizeHeight16Bit(heightFloat: Float32Array): Uint16Array {
  const out = new Uint16Array(heightFloat.length);
  for (let i = 0; i < heightFloat.length; i++) {
    const v = Math.max(0, Math.min(1, heightFloat[i]));
    out[i] = Math.round(v * 65535);
  }
  return out;
}

export function quantizeHeight8Bit(heightFloat: Float32Array): Uint8Array {
  const out = new Uint8Array(heightFloat.length);
  for (let i = 0; i < heightFloat.length; i++) {
    const v = Math.max(0, Math.min(1, heightFloat[i]));
    out[i] = Math.round(v * 255);
  }
  return out;
}

export function stripAlphaChannelRGB(rgba: Uint8Array): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const rgb = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    rgb[i * 3] = rgba[i * 4];
    rgb[i * 3 + 1] = rgba[i * 4 + 1];
    rgb[i * 3 + 2] = rgba[i * 4 + 2];
  }
  return rgb;
}

export function extractGrayChannel(rgba: Uint8Array, channelOffset = 0): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const gray = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    gray[i] = rgba[i * 4 + channelOffset];
  }
  return gray;
}

export function encodePbrBuffersToFiles(
  doc: DocumentState,
  buffers: ExportPixelBuffers,
  options: ExportOptions,
): Record<string, Uint8Array> {
  const prefix = sanitizeProjectFilename(doc.name);
  const { width, height } = buffers;
  const files: Record<string, Uint8Array> = {};

  if (options.channels.albedo) {
    files[`${prefix}_Albedo.png`] = encodePng({
      width,
      height,
      depth: 8,
      channels: 3,
      data: stripAlphaChannelRGB(buffers.albedo),
    });
  }

  if (options.channels.alpha) {
    files[`${prefix}_Alpha.png`] = encodePng({
      width,
      height,
      depth: 8,
      channels: 1,
      data: extractGrayChannel(buffers.alpha, 0),
    });
  }

  if (options.channels.height) {
    files[`${prefix}_Height.png`] =
      options.heightBitDepth === 16
        ? encodePng({
            width,
            height,
            depth: 16,
            channels: 1,
            data: quantizeHeight16Bit(buffers.heightFloat),
          })
        : encodePng({
            width,
            height,
            depth: 8,
            channels: 1,
            data: quantizeHeight8Bit(buffers.heightFloat),
          });
  }

  if (options.channels.normal) {
    const convention = options.normalFormat === 'directx' ? 'DirectX' : 'OpenGL';
    files[`${prefix}_Normal_${convention}.png`] = encodePng({
      width,
      height,
      depth: 8,
      channels: 3,
      data: stripAlphaChannelRGB(buffers.normal),
    });
  }

  if (options.channels.ao) {
    files[`${prefix}_AO.png`] = encodePng({
      width,
      height,
      depth: 8,
      channels: 1,
      data: extractGrayChannel(buffers.ao, 0),
    });
  }

  if (options.channels.roughness) {
    files[`${prefix}_Roughness.png`] = encodePng({
      width,
      height,
      depth: 8,
      channels: 1,
      data: extractGrayChannel(buffers.roughness, 0),
    });
  }

  const metadata = {
    generator: 'Lace Atelier v1.0',
    projectName: doc.name,
    tileWidth: doc.tileWidth,
    tileHeight: doc.tileHeight,
    aspectRatio: doc.tileWidth / doc.tileHeight,
    exportWidth: width,
    exportHeight: height,
    symmetryMode: doc.symmetry.mode,
    heightBitDepth: options.heightBitDepth,
    normalFormat: options.normalFormat,
    pbr: doc.pbr,
    exportedAt: new Date().toISOString(),
  };
  files[`${prefix}_metadata.json`] = new TextEncoder().encode(
    JSON.stringify(metadata, null, 2),
  );

  return files;
}

export async function buildPbrZipBytes(
  doc: DocumentState,
  buffers: ExportPixelBuffers,
  options: ExportOptions,
): Promise<{ zipBytes: Uint8Array; fileNames: string[] }> {
  const files = encodePbrBuffersToFiles(doc, buffers, options);
  const zip = new JSZip();
  const fileNames = Object.keys(files);
  for (const name of fileNames) {
    zip.file(name, files[name]);
  }
  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  return { zipBytes, fileNames };
}

export function estimateExportSizeMB(doc: DocumentState, options: ExportOptions): string {
  const ratio = doc.tileHeight / Math.max(1, doc.tileWidth);
  const w = options.resolution;
  const h = Math.round(w * (ratio <= 1 ? ratio : 1 / ratio));
  const pixels = w * h;
  let bytesPerPixel = 0;
  if (options.channels.albedo) bytesPerPixel += 1.4;
  if (options.channels.alpha) bytesPerPixel += 0.45;
  if (options.channels.height) bytesPerPixel += options.heightBitDepth === 16 ? 1.1 : 0.5;
  if (options.channels.normal) bytesPerPixel += 1.6;
  if (options.channels.ao) bytesPerPixel += 0.45;
  if (options.channels.roughness) bytesPerPixel += 0.45;
  const mb = (pixels * bytesPerPixel) / (1024 * 1024);
  return `~${mb.toFixed(1)} MB`;
}

export function triggerBrowserDownload(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string,
): void {
  const copy =
    typeof bytes === 'string'
      ? bytes
      : new Uint8Array(bytes).buffer;
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportPbrZip(
  pipeline: PBRPipeline,
  doc: DocumentState,
  options: ExportOptions,
): Promise<{ fileNames: string[]; byteLength: number }> {
  const docWithFormat: DocumentState = {
    ...doc,
    pbr: {
      ...doc.pbr,
      normalFormat: options.normalFormat,
    },
  };
  const buffers = pipeline.renderToPixels(docWithFormat, options.resolution);
  const { zipBytes, fileNames } = await buildPbrZipBytes(docWithFormat, buffers, options);
  const prefix = sanitizeProjectFilename(doc.name);
  triggerBrowserDownload(
    zipBytes,
    `${prefix}_PBR_${options.resolution}px.zip`,
    'application/zip',
  );
  return { fileNames, byteLength: zipBytes.byteLength };
}
