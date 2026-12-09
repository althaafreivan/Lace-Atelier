import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { createDefaultDocument, type PathNode } from '../document/schema';
import {
  composeProceduralLace,
  createMulberry32,
  generatePresetThumbnailSvg,
  getPresetRecipe,
  mutateRecipe,
  PROCEDURAL_PRESETS,
  randomizeRecipe,
} from '../procedural/laceComposer';

function assertFinitePathNodes(nodes: Record<string, PathNode | unknown>, rootIds: string[]) {
  expect(rootIds.length).toBeGreaterThanOrEqual(3);
  for (const id of rootIds) {
    const node = nodes[id] as PathNode;
    expect(node).toBeDefined();
    expect(node.type).toBe('path');
    expect(node.anchors.length).toBeGreaterThanOrEqual(2);
    for (const a of node.anchors) {
      expect(Number.isFinite(a.pos.x)).toBe(true);
      expect(Number.isFinite(a.pos.y)).toBe(true);
      expect(Number.isFinite(a.handleIn.x)).toBe(true);
      expect(Number.isFinite(a.handleIn.y)).toBe(true);
      expect(Number.isFinite(a.handleOut.x)).toBe(true);
      expect(Number.isFinite(a.handleOut.y)).toBe(true);
    }
    for (const sp of node.subPaths ?? []) {
      expect(sp.anchors.length).toBeGreaterThanOrEqual(2);
      for (const a of sp.anchors) {
        expect(Number.isFinite(a.pos.x)).toBe(true);
        expect(Number.isFinite(a.pos.y)).toBe(true);
      }
    }
  }
}

describe('laceComposer (Full Procedural Lace Mode)', () => {
  it('produces deterministic Mulberry32 sequences and identical geometry per seed', () => {
    const r1 = createMulberry32(1847);
    const r2 = createMulberry32(1847);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);

    const recipe = getPresetRecipe('victorian-rose');
    const a = composeProceduralLace(recipe);
    const b = composeProceduralLace(recipe);
    expect(a.rootIds).toHaveLength(b.rootIds.length);
    for (let i = 0; i < a.rootIds.length; i++) {
      const na = a.nodes[a.rootIds[i]] as PathNode;
      const nb = b.nodes[b.rootIds[i]] as PathNode;
      expect(na.name).toBe(nb.name);
      expect(na.anchors.map((x) => x.pos)).toEqual(nb.anchors.map((x) => x.pos));
    }
  });

  it('generates valid 5-layer geometry and SVG thumbnails for all 6 presets', () => {
    for (const preset of PROCEDURAL_PRESETS) {
      const composed = composeProceduralLace(preset.recipe);
      assertFinitePathNodes(composed.nodes, composed.rootIds);
      const svg = generatePresetThumbnailSvg(preset.recipe);
      expect(svg).toContain('<svg');
      expect(svg).toContain('<path');
    }
  });

  it('survives 50 random seeds across all presets and extreme min/max slider settings', () => {
    for (let i = 0; i < 50; i++) {
      const base = PROCEDURAL_PRESETS[i % PROCEDURAL_PRESETS.length].recipe;
      const recipe = {
        ...base,
        seed: 1000 + i * 7919,
        complexity: i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : (i % 10) / 10,
        openness: i % 4 === 0 ? 0 : i % 4 === 1 ? 1 : 0.5,
        archDensity: i % 2 === 0 ? 0 : 1,
        threadWeight: i % 2 === 0 ? 0.1 : 1,
      };
      const composed = composeProceduralLace(recipe);
      assertFinitePathNodes(composed.nodes, composed.rootIds);
    }
  });

  it('preserves locked layers during randomizeRecipe and mutateRecipe', () => {
    const recipe = getPresetRecipe('gothic-chantilly');
    recipe.locks.silhouette = true;
    recipe.locks.tulle = true;

    const randomized = randomizeRecipe(recipe);
    expect(randomized.silhouette).toBe(recipe.silhouette);
    expect(randomized.archDensity).toBe(recipe.archDensity);
    expect(randomized.tullePattern).toBe(recipe.tullePattern);
    expect(randomized.openness).toBe(recipe.openness);

    const mutated = mutateRecipe(recipe, 0.2);
    expect(mutated.openness).toBe(recipe.openness);
    expect(mutated.archDensity).toBe(recipe.archDensity);
  });

  it('round-trips Bake Procedural -> Edit Manual -> Undo -> Redo cleanly', () => {
    const baseDoc = createDefaultDocument('Init');
    const store = new DocumentStore(baseDoc);

    const recipe = getPresetRecipe('royal-lolita');
    const composed = composeProceduralLace(recipe);

    store.execute(
      'Bake Procedural Lace',
      [],
      (draft) => {
        draft.rootIds = composed.rootIds;
        draft.nodes = composed.nodes;
      },
      [composed.rootIds[0]],
    );

    const targetId = composed.rootIds[0];
    const origX = store.getDocument().nodes[targetId].transform.x;

    store.execute(
      'Move Baked Layer',
      [targetId],
      (draft) => {
        draft.nodes[targetId].transform.x = origX + 120;
      },
      [targetId],
    );

    expect(store.getDocument().nodes[targetId].transform.x).toBe(origX + 120);
    store.undo();
    expect(store.getDocument().nodes[targetId].transform.x).toBe(origX);
    store.undo();
    expect(store.getDocument().name).toBe('Init');
    store.redo();
    store.redo();
    expect(store.getDocument().nodes[targetId].transform.x).toBe(origX + 120);
  });
});
