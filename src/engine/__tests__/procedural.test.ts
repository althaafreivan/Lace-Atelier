import { describe, expect, it } from 'vitest';
import { createDefaultDocument, createSampleMotifNode } from '../document/schema';
import {
  convertProceduralToPathNode,
  createDefaultPathStampNode,
  createDefaultScallopNode,
  createDefaultTulleNode,
  evaluateNodeGeometry,
} from '../geometry/procedural';

describe('procedural lace generators', () => {
  it('generates seamless ScallopNode arches with double border and fill body above', () => {
    const doc = createDefaultDocument();
    const scallop = createDefaultScallopNode(doc.tileWidth, doc.tileHeight);
    scallop.params.archCount = 4;
    scallop.params.doubleBorder = true;
    scallop.params.fillBodyAbove = true;

    const geo = evaluateNodeGeometry(scallop, doc.nodes, doc.tileWidth, doc.tileHeight);
    expect(geo.subPaths).toHaveLength(2); // main arch + inner double border
    expect(geo.fillSubPaths).toHaveLength(1);
    expect(geo.subPaths[0].anchors[0].pos.x).toBe(0);
    expect(geo.subPaths[0].anchors[geo.subPaths[0].anchors.length - 1].pos.x).toBe(doc.tileWidth);

    const baked = convertProceduralToPathNode(scallop, doc);
    expect(baked.type).toBe('path');
    expect(baked.anchors.length).toBeGreaterThan(4);
  });

  it('generates hex, diamond, and square TulleNode meshes and clips when clipPathId is set', () => {
    const doc = createDefaultDocument();
    const oval = createSampleMotifNode('oval', doc.tileWidth, doc.tileHeight);
    doc.nodes[oval.id] = oval;

    const tulleUnclipped = createDefaultTulleNode(null);
    tulleUnclipped.params.pattern = 'hex';
    const fullGeo = evaluateNodeGeometry(tulleUnclipped, doc.nodes, doc.tileWidth, doc.tileHeight);

    const tulleClipped = createDefaultTulleNode(oval.id);
    tulleClipped.params.pattern = 'hex';
    const clippedGeo = evaluateNodeGeometry(tulleClipped, doc.nodes, doc.tileWidth, doc.tileHeight);

    expect(fullGeo.subPaths.length).toBeGreaterThan(clippedGeo.subPaths.length);
    expect(clippedGeo.subPaths.length).toBeGreaterThan(0);

    tulleUnclipped.params.pattern = 'diamond';
    expect(
      evaluateNodeGeometry(tulleUnclipped, doc.nodes, doc.tileWidth, doc.tileHeight).subPaths.length,
    ).toBeGreaterThan(10);

    tulleUnclipped.params.pattern = 'square';
    expect(
      evaluateNodeGeometry(tulleUnclipped, doc.nodes, doc.tileWidth, doc.tileHeight).subPaths.length,
    ).toBeGreaterThan(10);
  });

  it('generates uniform PathStampNode picots, pearls, and eyelets along ScallopNode', () => {
    const doc = createDefaultDocument();
    const scallop = createDefaultScallopNode(doc.tileWidth, doc.tileHeight);
    scallop.params.doubleBorder = false;
    doc.nodes[scallop.id] = scallop;

    const stamp = createDefaultPathStampNode(scallop.id);
    stamp.params.stampKind = 'picot';
    stamp.params.spacing = 40;
    const picotGeo = evaluateNodeGeometry(stamp, doc.nodes, doc.tileWidth, doc.tileHeight);
    expect(picotGeo.subPaths.length).toBeGreaterThan(15);

    stamp.params.stampKind = 'eyelet';
    const eyeletGeo = evaluateNodeGeometry(stamp, doc.nodes, doc.tileWidth, doc.tileHeight);
    // Eyelet has 2 subPaths per stamp (outer + inner ring)
    expect(eyeletGeo.subPaths.length).toBe(picotGeo.subPaths.length * 2);
  });
});
