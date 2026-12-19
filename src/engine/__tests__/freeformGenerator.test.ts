import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { createDefaultDocument, createDefaultSymmetryConfig } from '../document/schema';
import { evalCubic, evalCubicDerivative } from '../geometry/bezierMath';
import {
  GENE_KEYS,
  buildFreeformTrim1DCandidate,
  countUniqueFreeformAnchors,
  createFreeformRecipe,
  decodeFreeformDNA,
  encodeFreeformDNA,
  generateFreeformLace,
  getFreeformSymmetryMode,
  rollSingleGene,
  rollUnlockedGenes,
  toggleGeneLock,
} from '../procedural/freeform';
import {
  bakeLaceShuiToGroup,
  createProceduralLaceShuiNode,
  generateLaceShuiLayers,
} from '../procedural/laceShui/laceShuiEngine';
import { createDefaultLaceShuiParams } from '../procedural/laceShui/presets';
import { exportCleanClippedSvg } from '../../export/svgExporter';

describe('V8 Phase 5: Freeform Seed-Driven Generative Lace Engine', () => {
  it('encodes and decodes Shareable Seed DNA Codes losslessly (1D, 2D, short code, JSON)', () => {
    const r1 = toggleGeneLock(
      toggleGeneLock(
        createFreeformRecipe(12345, 'trim-1d', {
          density: 0.67,
          organicImperfection: 0.32,
          complexity: 0.81,
          openworkRatio: 0.44,
        }),
        'motifSpecies',
      ),
      'groundNet',
    );
    const code1 = encodeFreeformDNA(r1);
    expect(code1.startsWith('LACE1D-')).toBe(true);
    expect(decodeFreeformDNA(code1)).toEqual(r1);

    const r2 = createFreeformRecipe(99887, 'pattern-2d', {
      density: 0.4,
      organicImperfection: 0.7,
      complexity: 0.55,
      openworkRatio: 0.62,
    });
    const code2 = encodeFreeformDNA(r2);
    expect(code2.startsWith('LACE2D-')).toBe(true);
    expect(decodeFreeformDNA(code2)).toEqual(r2);

    // Short code fallback
    const short1 = decodeFreeformDNA('LACE1D-4208');
    expect(short1?.domain).toBe('trim-1d');
    expect(short1?.seed).toBe(4208);

    const short2 = decodeFreeformDNA('LACE2D-7777');
    expect(short2?.domain).toBe('pattern-2d');
    expect(short2?.seed).toBe(7777);

    // JSON fallback
    const jsonDecoded = decodeFreeformDNA(JSON.stringify(r2));
    expect(jsonDecoded).toEqual(r2);

    // Invalid codes return null cleanly
    expect(decodeFreeformDNA('')).toBeNull();
    expect(decodeFreeformDNA('INVALID-CODE')).toBeNull();
    expect(decodeFreeformDNA('{bad json')).toBeNull();
  });

  it('produces bit-identical output for identical seeds (1D and 2D determinism)', () => {
    const r1 = createFreeformRecipe(5150, 'trim-1d');
    const p1 = { ...createDefaultLaceShuiParams('freeform-trim-1d', 5150), freeformRecipe: r1 };
    const a1 = generateFreeformLace(r1, p1, 1024, 512);
    const b1 = generateFreeformLace(r1, p1, 1024, 512);
    expect(JSON.stringify(a1.layers)).toBe(JSON.stringify(b1.layers));
    expect(a1.freeformMeta).toEqual(b1.freeformMeta);

    const r2 = createFreeformRecipe(8421, 'pattern-2d');
    const p2 = { ...createDefaultLaceShuiParams('freeform-pattern-2d', 8421), freeformRecipe: r2 };
    const a2 = generateFreeformLace(r2, p2, 1024, 1024);
    const b2 = generateFreeformLace(r2, p2, 1024, 1024);
    expect(JSON.stringify(a2.layers)).toBe(JSON.stringify(b2.layers));
    expect(JSON.stringify(a2.symbolDefs)).toBe(JSON.stringify(b2.symbolDefs));
    expect(a2.freeformMeta).toEqual(b2.freeformMeta);
  });

  it('enforces strict gene lock independence when rolling edge vs motifSpecies', () => {
    const base = toggleGeneLock(createFreeformRecipe(4208, 'trim-1d'), 'motifSpecies');
    const pBase = { ...createDefaultLaceShuiParams('freeform-trim-1d', 4208), freeformRecipe: base };

    const edgeRolled = rollSingleGene(base, 'edge');
    expect(edgeRolled.geneSeeds.motifSpecies).toBe(base.geneSeeds.motifSpecies);
    expect(edgeRolled.geneSeeds.edge).not.toBe(base.geneSeeds.edge);

    const candA = buildFreeformTrim1DCandidate(base, pBase, 1024, 512, 0);
    const candB = buildFreeformTrim1DCandidate(edgeRolled, pBase, 1024, 512, 0);

    // Botanical motifs must remain identical while the edge scallop layer changes
    const motifsA = candA.layers.filter((l) => l.role === 'botanical');
    const motifsB = candB.layers.filter((l) => l.role === 'botanical');
    expect(JSON.stringify(motifsA)).toBe(JSON.stringify(motifsB));
    expect(candA.speciesTag).toBe(candB.speciesTag);

    const edgeA = candA.layers.find((l) => l.name.startsWith('Scallop Edge'));
    const edgeB = candB.layers.find((l) => l.name.startsWith('Scallop Edge'));
    expect(edgeA).toBeDefined();
    expect(edgeB).toBeDefined();
    expect(JSON.stringify(edgeA?.subPaths)).not.toBe(JSON.stringify(edgeB?.subPaths));

    // Rolling unlocked genes preserves ALL locked gene seeds
    let multiLocked = toggleGeneLock(base, 'structure');
    multiLocked = toggleGeneLock(multiLocked, 'groundNet');
    const rolled = rollUnlockedGenes(multiLocked);
    expect(rolled.seed).not.toBe(multiLocked.seed);
    expect(rolled.geneSeeds.motifSpecies).toBe(multiLocked.geneSeeds.motifSpecies);
    expect(rolled.geneSeeds.structure).toBe(multiLocked.geneSeeds.structure);
    expect(rolled.geneSeeds.groundNet).toBe(multiLocked.geneSeeds.groundNet);
    expect(GENE_KEYS.length).toBe(7);

    // Rolling motifSpecies changes species tag over a few rolls
    let mRec = createFreeformRecipe(4208, 'trim-1d');
    const seenTags = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const c = buildFreeformTrim1DCandidate(mRec, pBase, 1024, 512, 0);
      seenTags.add(c.speciesTag);
      mRec = rollSingleGene(mRec, 'motifSpecies');
    }
    expect(seenTags.size).toBeGreaterThanOrEqual(4);
  });

  it('generates 50 diverse 1D freeform seeds: zero NaN, C1-continuous, <120ms, <8000 anchors', () => {
    const speciesSet = new Set<string>();
    const structSet = new Set<string>();
    let maxMs = 0;
    let maxAnchors = 0;

    for (let i = 0; i < 50; i++) {
      const seed = 10000 + i * 733;
      const recipe = createFreeformRecipe(seed, 'trim-1d');
      const params = { ...createDefaultLaceShuiParams('freeform-trim-1d', seed), freeformRecipe: recipe };
      const t0 = performance.now();
      const set = generateFreeformLace(recipe, params, 1024, 512);
      const dt = performance.now() - t0;
      if (dt > maxMs) maxMs = dt;

      const anchors = countUniqueFreeformAnchors(set.layers, set.symbolDefs);
      if (anchors > maxAnchors) maxAnchors = anchors;

      expect(anchors).toBeGreaterThan(100);
      expect(anchors).toBeLessThan(8000);
      expect(dt).toBeLessThan(120);
      expect(set.freeformMeta).toBeDefined();
      expect(set.freeformMeta!.tasteScore).toBeGreaterThanOrEqual(0.5);

      speciesSet.add(set.freeformMeta!.speciesTag);
      structSet.add(set.freeformMeta!.structureKind);

      // Verify C1 periodic scallop seam
      const edgeLayer = set.layers.find((l) => l.name.startsWith('Scallop Edge'));
      expect(edgeLayer).toBeDefined();
      const sp = edgeLayer!.subPaths[0];
      const anc = sp.anchors;
      const a0 = anc[0];
      const a1 = anc[1];
      const aPrev = anc[anc.length - 2];
      const aN = anc[anc.length - 1];
      expect(Math.abs(a0.pos.y - aN.pos.y)).toBeLessThan(1e-4);

      const pStart = evalCubic(
        a0.pos,
        { x: a0.pos.x + a0.handleOut.x, y: a0.pos.y + a0.handleOut.y },
        { x: a1.pos.x + a1.handleIn.x, y: a1.pos.y + a1.handleIn.y },
        a1.pos,
        0,
      );
      const pEnd = evalCubic(
        aPrev.pos,
        { x: aPrev.pos.x + aPrev.handleOut.x, y: aPrev.pos.y + aPrev.handleOut.y },
        { x: aN.pos.x + aN.handleIn.x, y: aN.pos.y + aN.handleIn.y },
        aN.pos,
        1,
      );
      const dStart = evalCubicDerivative(
        a0.pos,
        { x: a0.pos.x + a0.handleOut.x, y: a0.pos.y + a0.handleOut.y },
        { x: a1.pos.x + a1.handleIn.x, y: a1.pos.y + a1.handleIn.y },
        a1.pos,
        0,
      );
      const dEnd = evalCubicDerivative(
        aPrev.pos,
        { x: aPrev.pos.x + aPrev.handleOut.x, y: aPrev.pos.y + aPrev.handleOut.y },
        { x: aN.pos.x + aN.handleIn.x, y: aN.pos.y + aN.handleIn.y },
        aN.pos,
        1,
      );
      expect(Math.abs(pStart.y - pEnd.y)).toBeLessThan(1e-4);
      expect(Math.abs(dStart.y / dStart.x - dEnd.y / dEnd.x)).toBeLessThan(1e-3);
    }

    expect(speciesSet.size).toBeGreaterThanOrEqual(20);
    expect(structSet.size).toBeGreaterThanOrEqual(12);
    expect(maxMs).toBeLessThan(120);
    expect(maxAnchors).toBeLessThan(8000);
  });

  it('generates 50 diverse 2D freeform seeds with symbolDefs instancing, <120ms, <8000 anchors', () => {
    const speciesSet = new Set<string>();
    const structSet = new Set<string>();
    const symSet = new Set<string>();
    let maxMs = 0;
    let maxAnchors = 0;

    for (let i = 0; i < 50; i++) {
      const seed = 20000 + i * 811;
      const recipe = createFreeformRecipe(seed, 'pattern-2d');
      const params = { ...createDefaultLaceShuiParams('freeform-pattern-2d', seed), freeformRecipe: recipe };
      const t0 = performance.now();
      const set = generateFreeformLace(recipe, params, 1024, 1024);
      const dt = performance.now() - t0;
      if (dt > maxMs) maxMs = dt;

      const anchors = countUniqueFreeformAnchors(set.layers, set.symbolDefs);
      if (anchors > maxAnchors) maxAnchors = anchors;

      expect(anchors).toBeGreaterThan(80);
      expect(anchors).toBeLessThan(8000);
      expect(dt).toBeLessThan(120);
      expect(Object.keys(set.symbolDefs ?? {}).length).toBeGreaterThan(0);

      speciesSet.add(set.freeformMeta!.speciesTag);
      structSet.add(set.freeformMeta!.structureKind);
      symSet.add(getFreeformSymmetryMode(recipe));
    }

    expect(speciesSet.size).toBeGreaterThanOrEqual(20);
    expect(structSet.size).toBe(5);
    expect(symSet.size).toBeGreaterThanOrEqual(3);
    expect(maxMs).toBeLessThan(120);
    expect(maxAnchors).toBeLessThan(8000);
  });

  it('bakes Freeform 2D with symbolDefs into semantic groups in 1 Undo step & exports Clean SVG', () => {
    const recipe = createFreeformRecipe(4208, 'pattern-2d');
    const params = { ...createDefaultLaceShuiParams('freeform-pattern-2d', 4208), freeformRecipe: recipe };
    const symMode = getFreeformSymmetryMode(recipe);
    const doc = createDefaultDocument('Freeform 2D Test');
    doc.patternDomain = 'pattern-2d';
    doc.tileWidth = 1024;
    doc.tileHeight = 1024;
    doc.symmetry = createDefaultSymmetryConfig(symMode);
    const lsNode = createProceduralLaceShuiNode(params, 'Freeform 2D');
    doc.nodes = { [lsNode.id]: lsNode };
    doc.rootIds = [lsNode.id];

    const store = new DocumentStore(doc);
    const layerSet = generateLaceShuiLayers(params, 1024, 1024);
    const { group, semanticGroups, children, symbolDefs } = bakeLaceShuiToGroup(layerSet);

    expect(Object.keys(symbolDefs).length).toBeGreaterThan(0);
    expect(semanticGroups.length).toBeGreaterThanOrEqual(2);

    store.execute('Bake Freeform 2D', [lsNode.id], (draft) => {
      draft.symbolDefs = { ...(draft.symbolDefs ?? {}), ...symbolDefs };
      draft.nodes = { [group.id]: group };
      draft.rootIds = [group.id];
      for (const sg of semanticGroups) draft.nodes[sg.id] = sg;
      for (const c of children) draft.nodes[c.id] = c;
    }, [group.id]);

    const bakedDoc = store.getDocument();
    expect(bakedDoc.rootIds).toEqual([group.id]);
    expect(Object.keys(bakedDoc.symbolDefs ?? {}).length).toBeGreaterThan(0);

    // Export Clean SVG from baked instanced doc
    const svg = exportCleanClippedSvg(bakedDoc);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');

    // Single-step Undo restores the live procedural node
    store.undo();
    const undone = store.getDocument();
    expect(undone.rootIds).toEqual([lsNode.id]);
    expect(undone.nodes[lsNode.id]?.type).toBe('procedural-laceshui');
  });
});
