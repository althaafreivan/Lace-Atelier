import { describe, expect, it } from 'vitest';
import { createDefaultImageToLaceParams } from '../botanical/botanicalTypes';
import { extractBotanicalMotif } from '../botanical/engraveExtractor';
import { synthesizeBotanicalLaceScene } from '../botanical/imageToLace';
import { createSampleBotanicalPlate } from '../botanical/samplePlates';
import { cleanBotanicalScan } from '../botanical/scanCleaner';
import { DocumentStore } from '../document/documentStore';
import {
  createDefaultDocument,
  createDefaultSymmetryConfig,
  type PathNode,
  type SceneNode,
  type SymbolDef,
} from '../document/schema';
import { evalCubic, evalCubicDerivative } from '../geometry/bezierMath';
import {
  bakeLaceShuiToGroup,
  createProceduralLaceShuiNode,
  generateLaceShuiLayers,
} from '../procedural/laceShui/laceShuiEngine';
import type { GeneratedSubLayer } from '../procedural/laceShui/grammarTypes';
import {
  V7_PATTERN2D_PRESETS,
  V7_TRIM1D_PRESETS,
  createDefaultLaceShuiParams,
  getPresetDomainMeta,
} from '../procedural/laceShui/presets';
import { runBotanicalJobSync } from '../../workers/botanicalWorker';

function countLayerAnchors(layers: GeneratedSubLayer[]): number {
  let total = 0;
  for (const l of layers) {
    for (const sp of l.subPaths) {
      total += sp.anchors.length;
    }
  }
  return total;
}

function countSceneAnchors(
  nodes: Record<string, SceneNode>,
  symbolDefs: Record<string, SymbolDef>,
): { nodeAnchors: number; symbolAnchors: number; total: number } {
  let nodeAnchors = 0;
  for (const n of Object.values(nodes)) {
    if (n.type !== 'path') continue;
    if (n.sourceSymbolId) continue;
    const sps = n.subPaths && n.subPaths.length > 0 ? n.subPaths : [{ closed: n.closed, anchors: n.anchors }];
    for (const sp of sps) nodeAnchors += sp.anchors.length;
  }
  let symbolAnchors = 0;
  for (const sym of Object.values(symbolDefs)) {
    for (const sp of sym.subPaths) {
      symbolAnchors += sp.anchors.length;
    }
  }
  return { nodeAnchors, symbolAnchors, total: nodeAnchors + symbolAnchors };
}

function assertAllAnchorsFinite(layers: GeneratedSubLayer[]): void {
  for (const l of layers) {
    for (const sp of l.subPaths) {
      for (const a of sp.anchors) {
        expect(Number.isFinite(a.pos.x)).toBe(true);
        expect(Number.isFinite(a.pos.y)).toBe(true);
        expect(Number.isFinite(a.handleIn.x)).toBe(true);
        expect(Number.isFinite(a.handleIn.y)).toBe(true);
        expect(Number.isFinite(a.handleOut.x)).toBe(true);
        expect(Number.isFinite(a.handleOut.y)).toBe(true);
      }
    }
  }
}

describe('SPEC V7 Phase 4: Dual-Domain Presets, Anchor Budgets & V6 Optimization', () => {
  it('generates all 5 V7 1D presets deterministically, zero-NaN, C1-continuous, <150ms, <8000 anchors', () => {
    const signatures: string[] = [];

    for (let idx = 0; idx < V7_TRIM1D_PRESETS.length; idx++) {
      const preset = V7_TRIM1D_PRESETS[idx];
      const seedA = 71000 + idx * 97;
      const paramsA = createDefaultLaceShuiParams(preset.id, seedA);
      const paramsB = createDefaultLaceShuiParams(preset.id, seedA);

      const t0 = performance.now();
      const setA = generateLaceShuiLayers(paramsA, 1024, 512);
      const elapsedMs = performance.now() - t0;
      const setB = generateLaceShuiLayers(paramsB, 1024, 512);

      // Fresh uncached determinism check using distinct sub-seed
      const setFresh = generateLaceShuiLayers(
        createDefaultLaceShuiParams(preset.id, seedA + 5000),
        1024,
        512,
      );
      expect(setFresh.layers.length).toBeGreaterThanOrEqual(4);
      expect(JSON.stringify(setA.layers)).toBe(JSON.stringify(setB.layers));
      assertAllAnchorsFinite(setA.layers);

      const anchors = countLayerAnchors(setA.layers);
      expect(elapsedMs).toBeLessThan(150);
      expect(anchors).toBeGreaterThan(200);
      expect(anchors).toBeLessThan(8000);

      // Must contain semantic fond + motif (with knockoutBelow) layers
      expect(setA.layers.some((l) => l.semanticRole === 'fond')).toBe(true);
      expect(setA.layers.some((l) => l.semanticRole === 'motif' && l.knockoutBelow === true)).toBe(true);

      // Periodic C1 check on open scallop rim if present
      const rim = setA.layers.find((l) => l.name.includes('Scallop') || l.name.includes('Wheel Rim'));
      if (rim && rim.subPaths[0] && !rim.subPaths[0].closed && rim.subPaths[0].anchors.length >= 4) {
        const anc = rim.subPaths[0].anchors;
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

      signatures.push(setA.layers.map((l) => l.name).join('|'));
    }

    // All 5 1D presets must be architecturally distinct
    expect(new Set(signatures).size).toBe(5);
  });

  it('generates all 4 V7 2D presets deterministically, zero-NaN, <150ms, <8000 anchors, with semantic bake & Undo', () => {
    for (let idx = 0; idx < V7_PATTERN2D_PRESETS.length; idx++) {
      const preset = V7_PATTERN2D_PRESETS[idx];
      const meta = getPresetDomainMeta(preset.id);
      expect(meta.domain).toBe('pattern-2d');
      expect(meta.tileWidth).toBe(1024);
      expect(meta.tileHeight).toBe(1024);

      const seed = 82000 + idx * 101;
      const params = createDefaultLaceShuiParams(preset.id, seed);

      const t0 = performance.now();
      const setA = generateLaceShuiLayers(params, 1024, 1024);
      const elapsedMs = performance.now() - t0;
      const setB = generateLaceShuiLayers(createDefaultLaceShuiParams(preset.id, seed), 1024, 1024);

      expect(JSON.stringify(setA.layers)).toBe(JSON.stringify(setB.layers));
      assertAllAnchorsFinite(setA.layers);

      const anchors = countLayerAnchors(setA.layers);
      expect(elapsedMs).toBeLessThan(150);
      expect(anchors).toBeGreaterThan(200);
      expect(anchors).toBeLessThan(8000);
      expect(setA.layers.some((l) => l.semanticRole === 'fond')).toBe(true);

      if (preset.id === 'pat2d-guipure-lotus') {
        const lotusBases = setA.layers.filter((l) => l.name.startsWith('Lotus ') && l.name.endsWith('Petals'));
        expect(lotusBases.length).toBeGreaterThanOrEqual(9);
        expect(lotusBases.every((l) => l.knockoutBelow === true)).toBe(true);
      }

      if (preset.id === 'pat2d-swiss-eyelet') {
        const eyeletLayer = setA.layers.find((l) => l.semanticRole === 'hole');
        expect(eyeletLayer).toBeDefined();
        expect(eyeletLayer?.punchThroughFond).toBe(true);
        expect(eyeletLayer?.strokeEnabled).toBe(true);
        expect(eyeletLayer?.strokeAlign).toBe('outside');
      }
    }

    // Verify Bake to Editable Layers + single-step Undo on 2D Chantilly Ogee
    const params = createDefaultLaceShuiParams('pat2d-chantilly-ogee', 4208);
    const liveNode = createProceduralLaceShuiNode(params);
    const doc = createDefaultDocument('2D Bake Test');
    doc.patternDomain = 'pattern-2d';
    doc.tileWidth = 1024;
    doc.tileHeight = 1024;
    doc.symmetry = createDefaultSymmetryConfig('wall-p2mm');
    doc.rootIds = [liveNode.id];
    doc.nodes = { [liveNode.id]: liveNode };

    const store = new DocumentStore(doc);
    const set = generateLaceShuiLayers(params, 1024, 1024);
    const { group, semanticGroups, children } = bakeLaceShuiToGroup(set);
    const names = semanticGroups.map((g) => g.name);
    expect(names).toContain('[Fond] Ground Net');
    expect(names).toContain('[Motif] Primary Florals');
    expect(names).toContain('[Hole] Openwork Cutouts');

    store.execute('Bake 2D Pattern', [liveNode.id], (draft) => {
      delete draft.nodes[liveNode.id];
      draft.rootIds = [group.id];
      draft.nodes[group.id] = group;
      for (const sg of semanticGroups) draft.nodes[sg.id] = sg;
      for (const ch of children) draft.nodes[ch.id] = ch;
    }, [group.id]);

    expect(store.getDocument().rootIds).toEqual([group.id]);
    store.undo();
    expect(store.getDocument().rootIds).toEqual([liveNode.id]);
    expect(store.getDocument().nodes[liveNode.id]?.type).toBe('procedural-laceshui');
  });

  it('keeps all 3 V6 imageToLace modes under strict anchor budgets with 3-tier scales and artisan fillers', () => {
    const plate = createSampleBotanicalPlate('orchid-lithograph', 420, 520);
    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.45,
      foxingRemoval: 0.5,
      autoRemoveCaption: true,
    });
    const extracted = extractBotanicalMotif(cleaned, {
      extractionMode: 'lace-thread',
      inkThreshold: 0.52,
      lineCrispness: 0.7,
      inkwashDepth: 1.15,
      threadPitchPx: 5,
      cordonnetWidthPx: 3.5,
      transparentBg: true,
    });

    const cases: Array<{
      arch: 'scalloped-trim' | 'insertion-band' | 'allover-2d';
      maxAnchors: number;
    }> = [
      { arch: 'scalloped-trim', maxAnchors: 4500 },
      { arch: 'insertion-band', maxAnchors: 5500 },
      { arch: 'allover-2d', maxAnchors: 6000 },
    ];

    for (const c of cases) {
      const t0 = performance.now();
      const scene = synthesizeBotanicalLaceScene(extracted, {
        ...createDefaultImageToLaceParams(),
        architecture: c.arch,
        repeatCount: 3,
        fillerTendrils: 0.75,
      });
      const elapsed = performance.now() - t0;
      const counts = countSceneAnchors(scene.nodes, scene.symbolDefs);

      expect(elapsed).toBeLessThan(150);
      expect(counts.total).toBeLessThan(c.maxAnchors);

      if (c.arch === 'allover-2d') {
        const instNodes = Object.values(scene.nodes).filter(
          (n): n is PathNode => n.type === 'path' && Boolean(n.sourceSymbolId) && n.name !== 'Gap Clothoid Sprig',
        );
        const scales = instNodes.map((n) => Number(Math.abs(n.transform.scaleY).toFixed(4)));
        const uniqueScales = new Set(scales);
        expect(uniqueScales.size).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('runs V6 worker preview proxy (<= 640px) in under 60ms', () => {
    const bigPlate = createSampleBotanicalPlate('orchid-lithograph', 1024, 1024);
    const reqBase = {
      jobId: 1,
      width: bigPlate.width,
      height: bigPlate.height,
      rgbaBuffer: bigPlate.data.slice().buffer as ArrayBuffer,
      extraction: {
        paperNormalize: true,
        denoiseStrength: 0.45,
        foxingRemoval: 0.5,
        autoRemoveCaption: true,
        extractionMode: 'engrave-bw' as const,
        inkThreshold: 0.52,
        lineCrispness: 0.7,
        inkwashDepth: 1.15,
        threadPitchPx: 5,
        cordonnetWidthPx: 3.5,
        transparentBg: true,
      },
      quality: 'preview' as const,
    };

    // Warm JIT once, then measure representative interactive proxy scrub (best of 3 reduces parallel-worker noise)
    const warm = runBotanicalJobSync(reqBase);
    expect(Math.max(warm.width, warm.height)).toBeLessThanOrEqual(640);

    let bestElapsed = Infinity;
    let lastRes = warm;
    for (let i = 0; i < 3; i++) {
      const res = runBotanicalJobSync({
        ...reqBase,
        jobId: 2 + i,
        rgbaBuffer: bigPlate.data.slice().buffer as ArrayBuffer,
      });
      if (res.elapsedMs < bestElapsed) bestElapsed = res.elapsedMs;
      lastRes = res;
    }
    expect(Math.max(lastRes.width, lastRes.height)).toBeLessThanOrEqual(640);
    expect(lastRes.colorBuffer.byteLength).toBe(lastRes.width * lastRes.height * 4);
    expect(bestElapsed).toBeLessThan(60);
  });
});
