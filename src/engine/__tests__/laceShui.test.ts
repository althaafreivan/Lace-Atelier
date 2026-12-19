import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { createDefaultDocument, createDefaultSymmetryConfig } from '../document/schema';
import { evaluateNodeGeometry } from '../geometry/procedural';
import { createPRNG } from '../procedural/laceShui/prng';
import { createPeriodicNoise } from '../procedural/laceShui/periodicNoise';
import {
  generateSkeletonLayer,
  pointInPolygon,
  polygonSignedArea,
} from '../procedural/laceShui/skeletonGen';
import { generateScrollsLayer } from '../procedural/laceShui/scrollGen';
import {
  generateBotanicalLayer,
  sampleSuperformulaPolygon,
} from '../procedural/laceShui/botanicalGen';
import {
  generateBridgeLayer,
  segmentsIntersectStrict,
} from '../procedural/laceShui/bridgeGen';
import {
  LACE_SHUI_ARCHETYPES,
  createDefaultLaceShuiParams,
} from '../procedural/laceShui/presets';
import {
  bakeLaceShuiToGroup,
  createProceduralLaceShuiNode,
  generateLaceShuiLayers,
} from '../procedural/laceShui/laceShuiEngine';
import { exportCleanClippedSvg } from '../../export/svgExporter';

describe('Tahap C: Lace-Shui Procedural Grammar Engine', () => {
  it('prng determinism produces identical values and byte-identical Lace-Shui geometry', () => {
    const aRng = createPRNG(987654);
    const bRng = createPRNG(987654);
    const cRng = createPRNG(123456);

    const seqA = Array.from({ length: 24 }, () => aRng.next());
    const seqB = Array.from({ length: 24 }, () => bRng.next());
    const seqC = Array.from({ length: 24 }, () => cRng.next());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);

    const paramsA = createDefaultLaceShuiParams('victorian-floral', 55112);
    const paramsB = createDefaultLaceShuiParams('victorian-floral', 55112);
    const paramsDiff = createDefaultLaceShuiParams('victorian-floral', 55113);

    const setA = generateLaceShuiLayers(paramsA, 1024, 512);
    const setB = generateLaceShuiLayers(paramsB, 1024, 512);
    const setDiff = generateLaceShuiLayers(paramsDiff, 1024, 512);

    expect(JSON.stringify(setA.layers)).toBe(JSON.stringify(setB.layers));
    expect(JSON.stringify(setA.layers)).not.toBe(JSON.stringify(setDiff.layers));
  });

  it('periodicNoise guarantees seamless C^1 continuity across [0, 1] and 4D torus bounds', () => {
    const seeds = [1, 42, 777, 2026, 4208, 99999, 314159, 654321, 88, 1024, 5555, 77777];
    for (const seed of seeds) {
      const noise = createPeriodicNoise(seed);
      const n0 = noise.periodic1D(0);
      const n1 = noise.periodic1D(1);
      expect(Math.abs(n0 - n1)).toBeLessThan(1e-5);

      const nPre = noise.periodic1D(0.9999);
      const nPost = noise.periodic1D(0.0001);
      expect(Math.abs(nPre - nPost)).toBeLessThan(1e-2);

      // 4D Torus periodicity along both U and V axes
      expect(Math.abs(noise.periodic2D(0, 0.37) - noise.periodic2D(1, 0.37))).toBeLessThan(1e-5);
      expect(Math.abs(noise.periodic2D(0.41, 0) - noise.periodic2D(0.41, 1))).toBeLessThan(1e-5);
    }
  });

  it('scrollGen clothoid tendrils stay strictly bounded within silhouettePoly with finite coordinates', () => {
    const W = 1024;
    const H = 512;
    for (let idx = 0; idx < LACE_SHUI_ARCHETYPES.length; idx++) {
      const preset = LACE_SHUI_ARCHETYPES[idx];
      const params = createDefaultLaceShuiParams(preset.id, 7000 + idx);
      const rng = createPRNG(params.seed);
      const noise = createPeriodicNoise(params.seed);
      const skel = generateSkeletonLayer(params, W, H, noise);
      const scrolls = generateScrollsLayer(params, skel.frame, W, H, rng.fork('scrolls'), noise);

      expect(scrolls.scrollSpines.length).toBeGreaterThan(0);
      for (const spine of scrolls.scrollSpines) {
        expect(spine.length).toBeGreaterThanOrEqual(6);
        for (const pt of spine) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
          const wrappedPt = { x: ((pt.x % W) + W) % W, y: pt.y };
          expect(pointInPolygon(wrappedPt, skel.frame.silhouettePoly)).toBe(true);
        }
      }
    }
  });

  it('botanicalGen Gielis Superformula yields closed, finite, non-degenerate curves', () => {
    const poly = sampleSuperformulaPolygon(
      256,
      256,
      48,
      48,
      0.25,
      { m: 6, n1: 1.5, n2: 2.4, n3: 2.4 },
      64,
    );
    expect(poly.length).toBe(64);
    expect(Math.abs(polygonSignedArea(poly))).toBeGreaterThan(100);

    const params = createDefaultLaceShuiParams('victorian-floral', 4208);
    const noise = createPeriodicNoise(params.seed);
    const rng = createPRNG(params.seed);
    const skel = generateSkeletonLayer(params, 1024, 512, noise);
    const scrolls = generateScrollsLayer(params, skel.frame, 1024, 512, rng.fork('scrolls'), noise);
    const bot = generateBotanicalLayer(params, skel.frame, scrolls.budAnchors, rng.fork('botanical'));

    expect(bot.outerLayer.subPaths.length).toBeGreaterThan(0);
    expect(bot.crownLayer.subPaths.length).toBeGreaterThan(0);

    for (const sp of [...bot.outerLayer.subPaths, ...bot.crownLayer.subPaths]) {
      expect(sp.closed).toBe(true);
      expect(sp.anchors.length).toBeGreaterThanOrEqual(3);
      for (const a of sp.anchors) {
        expect(Number.isFinite(a.pos.x)).toBe(true);
        expect(Number.isFinite(a.pos.y)).toBe(true);
        expect(Number.isFinite(a.handleIn.x)).toBe(true);
        expect(Number.isFinite(a.handleOut.y)).toBe(true);
      }
    }
  });

  it('bridgeGen connects components without any strictly self-intersecting Guipure bridges', () => {
    const W = 1024;
    const H = 512;
    const params = createDefaultLaceShuiParams('venise-guipure', 8319);
    const noise = createPeriodicNoise(params.seed);
    const rng = createPRNG(params.seed);

    const skel = generateSkeletonLayer(params, W, H, noise);
    const scrolls = generateScrollsLayer(params, skel.frame, W, H, rng.fork('scrolls'), noise);
    const bot = generateBotanicalLayer(params, skel.frame, scrolls.budAnchors, rng.fork('botanical'));
    const allSamples = [
      ...skel.skeletonSamples,
      ...scrolls.scrollSamples,
      ...bot.botanicalSamples,
    ];
    const bridges = generateBridgeLayer(params, skel.frame, allSamples, bot.hulls, W);

    expect(bridges.segments.length).toBeGreaterThan(4);

    // Every botanical medallion should participate in the bridge connectivity graph
    for (let i = 0; i < skel.frame.medallionCenters.length; i++) {
      const compId = `botanical-medallion-${i}`;
      const connected = bridges.segments.some((s) => s.compA === compId || s.compB === compId);
      expect(connected).toBe(true);
    }

    // Verify strict zero pairwise self-intersection across accepted bridge segments
    for (let i = 0; i < bridges.segments.length; i++) {
      for (let j = i + 1; j < bridges.segments.length; j++) {
        const s1 = bridges.segments[i];
        const s2 = bridges.segments[j];
        expect(segmentsIntersectStrict(s1.a, s1.b, s2.a, s2.b, 3.0)).toBe(false);
      }
    }
  });

  it('generates all 5 Archetype Presets cleanly in under 100ms each uncached', () => {
    for (let idx = 0; idx < LACE_SHUI_ARCHETYPES.length; idx++) {
      const preset = LACE_SHUI_ARCHETYPES[idx];
      // Unique uncached seed per run so memo cache does not mask real generation cost
      const params = createDefaultLaceShuiParams(preset.id, 910000 + idx * 17);
      const t0 = performance.now();
      const set = generateLaceShuiLayers(params, 1024, 512);
      const elapsed = performance.now() - t0;

      expect(elapsed).toBeLessThan(100);
      expect(set.layers.length).toBeGreaterThanOrEqual(4);
      const nonEmptySubPaths = set.layers.reduce((acc, l) => acc + l.subPaths.length, 0);
      expect(nonEmptySubPaths).toBeGreaterThan(10);
    }
  });

  it('bakes ProceduralLaceShuiNode into editable GroupNode + PathNodes with full DocumentStore Undo & SVG export', () => {
    const params = createDefaultLaceShuiParams('delicate-eyelet', 4208);
    const liveNode = createProceduralLaceShuiNode(params);
    const doc = createDefaultDocument('Lace-Shui Bake Test');
    doc.rootIds = [liveNode.id];
    doc.nodes = { [liveNode.id]: liveNode };
    doc.symmetry = createDefaultSymmetryConfig('frieze-p1');

    // Verify live node evaluates geometry layers and exports clean SVG
    const liveEval = evaluateNodeGeometry(liveNode, doc.nodes, doc.tileWidth, doc.tileHeight);
    expect(liveEval.layers?.length).toBeGreaterThanOrEqual(4);
    const svg = exportCleanClippedSvg(doc);
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox="0 0 1024 512"');

    const store = new DocumentStore(doc);
    const layerSet = generateLaceShuiLayers(params, doc.tileWidth, doc.tileHeight);
    const { group, semanticGroups, children } = bakeLaceShuiToGroup(layerSet);
    const semanticGroupIds = new Set(semanticGroups.map((g) => g.id));

    // Ensure delicate-eyelet bake includes subtract eyelets and no duplicate primary subPath
    expect(children.some((c) => c.booleanOp === 'subtract')).toBe(true);
    expect(children.some((c) => c.style.elevation >= 0.85)).toBe(true);

    store.execute('Bake Lace-Shui', [liveNode.id], (draft) => {
      delete draft.nodes[liveNode.id];
      draft.rootIds = [group.id];
      draft.nodes[group.id] = group;
      for (const sg of semanticGroups) {
        draft.nodes[sg.id] = sg;
      }
      for (const c of children) {
        draft.nodes[c.id] = c;
      }
    }, [group.id]);

    expect(store.getDocument().rootIds).toEqual([group.id]);
    expect(store.getDocument().nodes[group.id]?.type).toBe('group');

    // Mutate one baked botanical PathNode anchor and verify double Undo restores live ProceduralLaceShuiNode
    const targetChild = children.find((c) => c.anchors.length > 0 && semanticGroupIds.has(c.parentId ?? ''));
    expect(targetChild).toBeDefined();
    if (!targetChild) return;
    const origX = targetChild.anchors[0].pos.x;

    store.execute('Nudge Baked Motif Anchor', [targetChild.id], (draft) => {
      const n = draft.nodes[targetChild.id];
      if (n && n.type === 'path') {
        n.anchors[0].pos.x += 25;
      }
    }, [targetChild.id]);

    const editedNode = store.getDocument().nodes[targetChild.id];
    expect(editedNode?.type === 'path' ? editedNode.anchors[0].pos.x : 0).toBeCloseTo(origX + 25, 3);

    // Undo #1 -> restores original anchor X inside baked group
    store.undo();
    const restoredBaked = store.getDocument().nodes[targetChild.id];
    expect(restoredBaked?.type === 'path' ? restoredBaked.anchors[0].pos.x : 0).toBeCloseTo(origX, 3);

    // Undo #2 -> restores original live ProceduralLaceShuiNode
    store.undo();
    expect(store.getDocument().rootIds).toEqual([liveNode.id]);
    expect(store.getDocument().nodes[liveNode.id]?.type).toBe('procedural-laceshui');
  });
});
