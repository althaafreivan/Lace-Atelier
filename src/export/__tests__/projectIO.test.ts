import { describe, expect, it } from 'vitest';
import { createDefaultDocument } from '../../engine/document/schema';
import {
  compressProjectBytes,
  decompressProjectBytes,
  parseProjectJson,
  serializeProjectJson,
} from '../projectIO';

describe('projectIO (.laceproj)', () => {
  it('round-trips DocumentState through JSON and gzipped .laceproj bytes', async () => {
    const doc = createDefaultDocument('Porcelain Trim');
    const jsonText = serializeProjectJson(doc);
    const parsedFromJson = parseProjectJson(jsonText);
    expect(parsedFromJson).toEqual(doc);

    const compressed = await compressProjectBytes(jsonText);
    const recovered = await decompressProjectBytes(compressed);
    expect(recovered).toEqual(doc);
  });

  it('rejects malformed or wrong-schemaVersion project payloads', () => {
    expect(() => parseProjectJson('not json')).toThrow();
    expect(() =>
      parseProjectJson(JSON.stringify({ format: 'lace-atelier-project', schemaVersion: 99 })),
    ).toThrow();
  });
});
