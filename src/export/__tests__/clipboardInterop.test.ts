import { describe, expect, it } from 'vitest';
import { createDefaultDocument } from '../../engine/document/schema';
import {
  parseClipboardContent,
  serializeSelectionForClipboard,
} from '../clipboardInterop';

describe('clipboardInterop', () => {
  it('serializes dual MIME (Lace JSON + SVG) and pastes with fresh unique IDs', () => {
    const doc = createDefaultDocument('Clipboard Test');
    const sel = [doc.rootIds[0]];

    const serialized = serializeSelectionForClipboard(doc, sel);
    expect(serialized).not.toBeNull();
    expect(serialized!.svgText).toContain('<svg');

    const pasted = parseClipboardContent(
      { laceJson: serialized!.laceJson, svgText: serialized!.svgText },
      doc.tileWidth,
      doc.tileHeight,
      20,
    );
    expect(pasted).not.toBeNull();
    expect(pasted!.rootIds).toHaveLength(1);
    expect(pasted!.rootIds[0]).not.toBe(sel[0]);
    expect(pasted!.nodes[0].transform.x).toBe(doc.nodes[sel[0]].transform.x + 20);
  });

  it('pastes external SVG strings from plain text or image/svg+xml fallback', () => {
    const externalSvg = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="30"/></svg>`;
    const pasted = parseClipboardContent(
      { plainText: externalSvg },
      1024,
      512,
    );
    expect(pasted).not.toBeNull();
    expect(pasted!.rootIds).toHaveLength(1);
    expect(pasted!.nodes.length).toBe(2); // GroupNode + PathNode
  });
});
