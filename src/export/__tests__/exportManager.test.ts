import { decode as decodePng } from 'fast-png';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createDefaultDocument } from '../../engine/document/schema';
import type { ExportPixelBuffers } from '../../gpu/pbrPipeline';
import {
  buildPbrZipBytes,
  createDefaultExportOptions,
  encodePbrBuffersToFiles,
  quantizeHeight16Bit,
} from '../exportManager';

describe('exportManager (16-bit PNG & PBR ZIP)', () => {
  it('quantizes float heights to 16-bit Uint16Array and round-trips through fast-png', async () => {
    const doc = createDefaultDocument('Royal Lace');
    const width = 4;
    const height = 2;
    const n = width * height;

    const buffers: ExportPixelBuffers = {
      width,
      height,
      albedo: new Uint8Array(n * 4).fill(240),
      alpha: new Uint8Array(n * 4).fill(255),
      heightFloat: new Float32Array([0, 0.25, 0.5, 0.75, 1.0, 0.125, 0.625, 0.999]),
      normal: new Uint8Array(n * 4).fill(128),
      ao: new Uint8Array(n * 4).fill(200),
      roughness: new Uint8Array(n * 4).fill(160),
    };

    const q16 = quantizeHeight16Bit(buffers.heightFloat);
    expect(q16[0]).toBe(0);
    expect(q16[4]).toBe(65535);
    expect(q16[2]).toBe(32768);

    const opts = createDefaultExportOptions(doc);
    opts.heightBitDepth = 16;
    opts.normalFormat = 'directx';

    const files = encodePbrBuffersToFiles(doc, buffers, opts);
    expect(Object.keys(files)).toEqual([
      'Royal_Lace_Albedo.png',
      'Royal_Lace_Alpha.png',
      'Royal_Lace_Height.png',
      'Royal_Lace_Normal_DirectX.png',
      'Royal_Lace_AO.png',
      'Royal_Lace_Roughness.png',
      'Royal_Lace_metadata.json',
    ]);

    const decodedHeight = decodePng(files['Royal_Lace_Height.png']);
    expect(decodedHeight.width).toBe(width);
    expect(decodedHeight.height).toBe(height);
    expect(decodedHeight.depth).toBe(16);
    expect(decodedHeight.channels).toBe(1);
    expect(decodedHeight.data[0]).toBe(0);
    expect(decodedHeight.data[4]).toBe(65535);

    const { zipBytes, fileNames } = await buildPbrZipBytes(doc, buffers, opts);
    expect(fileNames).toHaveLength(7);

    const loadedZip = await JSZip.loadAsync(zipBytes);
    const metaJson = await loadedZip.file('Royal_Lace_metadata.json')!.async('text');
    const meta = JSON.parse(metaJson) as { heightBitDepth: number; normalFormat: string };
    expect(meta.heightBitDepth).toBe(16);
    expect(meta.normalFormat).toBe('directx');
  });
});
