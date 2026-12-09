import { describe, expect, it } from 'vitest';
import {
  createDefaultDocument,
  createDefaultStyle,
  createIdentityTransform,
  type PathNode,
} from '../../engine/document/schema';
import { exportCleanClippedSvg } from '../svgExporter';

describe('svgExporter', () => {
  it('flattens symmetry, 9-cell wrap, and Clipper2 subtract, clipped to [0, 0, W, H]', () => {
    const doc = createDefaultDocument('Clip Test');
    doc.rootIds = [];
    doc.nodes = {};
    doc.symmetry.mode = 'frieze-p1m1';

    // Rect extending past right boundary [924..1124] (wraps to left [0..100])
    const band: PathNode = {
      id: 'band',
      type: 'path',
      name: 'Band',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({ fillEnabled: true, strokeEnabled: false }),
      closed: true,
      anchors: [
        { id: 'b0', pos: { x: 924, y: 100 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'b1', pos: { x: 1124, y: 100 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'b2', pos: { x: 1124, y: 300 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'b3', pos: { x: 924, y: 300 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      ],
    };

    const hole: PathNode = {
      id: 'hole',
      type: 'path',
      name: 'Hole',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'subtract',
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({ fillEnabled: true, strokeEnabled: false }),
      closed: true,
      anchors: [
        { id: 'h0', pos: { x: 950, y: 150 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'h1', pos: { x: 1000, y: 150 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'h2', pos: { x: 1000, y: 250 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
        { id: 'h3', pos: { x: 950, y: 250 }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      ],
    };

    doc.nodes[band.id] = band;
    doc.nodes[hole.id] = hole;
    doc.rootIds = [band.id, hole.id];

    const svg = exportCleanClippedSvg(doc);
    expect(svg).toContain(`viewBox="0 0 ${doc.tileWidth} ${doc.tileHeight}"`);
    expect(svg).toContain('fill-rule="evenodd"');

    // Verify all coordinates inside d="..." are clipped within [0, tileWidth] x [0, tileHeight]
    const dMatches = [...svg.matchAll(/d="([^"]+)"/g)];
    expect(dMatches.length).toBeGreaterThanOrEqual(1);
    for (const m of dMatches) {
      const nums = m[1].match(/[-+]?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        expect(nums[i]).toBeGreaterThanOrEqual(-0.01);
        expect(nums[i]).toBeLessThanOrEqual(doc.tileWidth + 0.01);
        expect(nums[i + 1]).toBeGreaterThanOrEqual(-0.01);
        expect(nums[i + 1]).toBeLessThanOrEqual(doc.tileHeight + 0.01);
      }
    }
  });
});
