import { migrateDocumentState } from '../engine/document/persistence';
import type { DocumentState } from '../engine/document/schema';
import { sanitizeProjectFilename, triggerBrowserDownload } from './exportManager';

export const LACEPROJ_FORMAT_TAG = 'lace-atelier-project';

export interface LaceProjectEnvelope {
  format: typeof LACEPROJ_FORMAT_TAG;
  schemaVersion: 1;
  savedAt: string;
  document: DocumentState;
}

export function serializeProjectJson(doc: DocumentState): string {
  const envelope: LaceProjectEnvelope = {
    format: LACEPROJ_FORMAT_TAG,
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    document: doc,
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseProjectJson(rawText: string): DocumentState {
  const parsed = JSON.parse(rawText) as unknown;
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Invalid .laceproj file: root must be a JSON object.');
  }

  const candidate = parsed as Record<string, unknown>;
  if (candidate.format === LACEPROJ_FORMAT_TAG) {
    if (candidate.schemaVersion !== 1) {
      throw new Error('Unsupported or corrupted .laceproj schemaVersion.');
    }
    const migrated = migrateDocumentState(candidate.document);
    if (!migrated) {
      throw new Error('Unsupported or corrupted .laceproj schemaVersion.');
    }
    return migrated;
  }

  const migrated = migrateDocumentState(parsed);
  if (migrated) {
    return migrated;
  }

  throw new Error('File is not a valid Lace Atelier project (schemaVersion 1 required).');
}

export async function compressProjectBytes(jsonText: string): Promise<Uint8Array> {
  const rawBytes = new TextEncoder().encode(jsonText);
  if (typeof CompressionStream === 'undefined') {
    return rawBytes;
  }
  const stream = new Blob([rawBytes.buffer as ArrayBuffer])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function decompressProjectBytes(bytes: Uint8Array): Promise<DocumentState> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Gzipped .laceproj requires DecompressionStream support.');
    }
    const stream = new Blob([new Uint8Array(bytes).buffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return parseProjectJson(text);
  }
  const text = new TextDecoder().decode(bytes);
  return parseProjectJson(text);
}

export async function downloadProjectFile(doc: DocumentState): Promise<void> {
  const json = serializeProjectJson(doc);
  const bytes = await compressProjectBytes(json);
  const prefix = sanitizeProjectFilename(doc.name);
  triggerBrowserDownload(bytes, `${prefix}.laceproj`, 'application/octet-stream');
}
