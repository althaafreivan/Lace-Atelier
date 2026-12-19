import { describe, expect, it } from 'vitest';
import { createDefaultImageToLaceParams } from '../botanical/botanicalTypes';
import { extractBotanicalMotif } from '../botanical/engraveExtractor';
import { synthesizeBotanicalLaceScene } from '../botanical/imageToLace';
import { createSampleBotanicalPlate } from '../botanical/samplePlates';
import { cleanBotanicalScan } from '../botanical/scanCleaner';
import {
  createDefaultStyle,
  createIdentityTransform,
  resolveNodeSemantics,
  type PathNode,
} from '../document/schema';
import { bakeTopDownKnockout } from '../geometry/booleanSolver';
import {
  composeProceduralLace,
  getPresetRecipe,
  PROCEDURAL_PRESETS,
} from '../procedural/laceComposer';
import { generateBotanicalLayer } from '../procedural/laceShui/botanicalGen';
import {
  bakeLaceShuiToGroup,
  generateLaceShuiLayers,
} from '../procedural/laceShui/laceShuiEngine';
import { expandSpineToOrganicBezier } from '../procedural/laceShui/organicStroke';
import { createPeriodicNoise } from '../procedural/laceShui/periodicNoise';
import { createDefaultLaceShuiParams } from '../procedural/laceShui/presets';
import { createPRNG, nextDeterministicSeed } from '../procedural/shared/prng';
import { generateScrollsLayer } from '../procedural/laceShui/scrollGen';
import { generateSkeletonLayer } from '../procedural/laceShui/skeletonGen';
import { documentStore, useAppStore } from '../../store/useAppStore';

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function makeRectNode(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  overrides: Partial<PathNode> = {},
): PathNode {
  return {
    id,
    type: 'path',
    name: id,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      fillColor: '#FF0000',
      strokeEnabled: false,
    }),
    closed: true,
    anchors: [
      { id: `${id}_0`, pos: { x, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_1`, pos: { x: x + w, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_2`, pos: { x: x + w, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_3`, pos: { x, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ],
    ...overrides,
  };
}

describe('V7 Fase 1: 4-Way Parity, Semantic Bake, Polarity, & Geometry Fixes', () => {
  it('bakeLaceShuiToGroup organizes into 4 semantic groups and preserves explicit roles (B-05, B-07)', () => {
    const params = createDefaultLaceShuiParams('broderie-anglaise-eyelet', 4208);
    const layerSet = generateLaceShuiLayers(params, 1024, 512);
    const { group, semanticGroups, children } = bakeLaceShuiToGroup(layerSet);

    expect(group.childIds).toHaveLength(semanticGroups.length);
    const groupNames = semanticGroups.map((g) => g.name);
    expect(groupNames).toContain('[Fond] Ground Net');
    expect(groupNames).toContain('[Motif] Scrolls & Borders');
    expect(groupNames).toContain('[Motif] Primary Florals');
    expect(groupNames).toContain('[Hole] Openwork Cutouts');

    const fondNodes = children.filter((c) => c.layerRole === 'fond');
    expect(fondNodes.length).toBeGreaterThan(0);
    for (const fn of fondNodes) {
      expect(resolveNodeSemantics(fn).layerRole).toBe('fond');
      expect(fn.knockoutBelow).toBe(false);
    }

    const l3aNodes = children.filter((c) => c.name.startsWith('Botanical Motif'));
    expect(l3aNodes.length).toBeGreaterThan(0);
    for (const n of l3aNodes) {
      expect(n.layerRole).toBe('motif');
      expect(n.knockoutBelow).toBe(true);
      expect(n.knockoutGapPx).toBe(1.5);
    }

    const scrollNodes = children.filter((c) => c.name.startsWith('Scroll Vine'));
    expect(scrollNodes.length).toBeGreaterThan(0);
    for (const n of scrollNodes) {
      expect(n.layerRole).toBe('motif');
      expect(n.knockoutBelow).toBe(true);
    }

    const overlayNodes = children.filter(
      (c) => c.name.startsWith('L3b') || c.name.startsWith('L3c') || c.name.startsWith('L3d'),
    );
    expect(overlayNodes.length).toBeGreaterThan(0);
    for (const n of overlayNodes) {
      expect(n.knockoutBelow).toBe(false);
    }

    const holeNodes = children.filter((c) => c.layerRole === 'hole');
    expect(holeNodes.length).toBeGreaterThan(0);
    for (const hn of holeNodes) {
      expect(hn.punchThroughFond).toBe(true);
      expect(hn.booleanOp).toBe('subtract');
    }
  });

  it('laceComposer sets explicit layerRole/knockout and spreads non-mirror eyelets across [0.1W..0.9W] (B-06)', () => {
    for (const preset of PROCEDURAL_PRESETS) {
      const composed = composeProceduralLace(preset.recipe);
      const nodes = Object.values(composed.nodes) as PathNode[];
      const tulle = nodes.find((n) => n.name.includes('Clipped Tulle Netting'));
      if (tulle) {
        expect(tulle.layerRole).toBe('fond');
        expect(tulle.knockoutBelow).toBe(false);
      }
      const hero = nodes.find((n) => n.name.includes('Hero Ornate Motif'));
      if (hero) {
        expect(hero.layerRole).toBe('motif');
        expect(hero.knockoutBelow).toBe(true);
      }
      const holes = nodes.filter((n) => n.booleanOp === 'subtract');
      for (const h of holes) {
        expect(h.layerRole).toBe('hole');
        expect(h.punchThroughFond).toBe(true);
      }
    }

    const nonMirror = getPresetRecipe('victorian-rose');
    nonMirror.symmetryMode = 'frieze-p1';
    nonMirror.openness = 0.95;
    const composedNM = composeProceduralLace(nonMirror);
    const holeNode = (Object.values(composedNM.nodes) as PathNode[]).find((n) =>
      n.name.includes('Micro Eyelets'),
    );
    expect(holeNode).toBeDefined();
    if (holeNode) {
      const allSps = [
        { closed: holeNode.closed, anchors: holeNode.anchors },
        ...(holeNode.subPaths ?? []),
      ];
      const maxX = Math.max(...allSps.flatMap((sp) => sp.anchors.map((a) => a.pos.x)));
      expect(maxX).toBeGreaterThan(composedNM.tileWidth * 0.5);
    }
  });

  it('eyeletBorderRing renders in Pass C topmost order matching SemanticCompositor (B-12)', () => {
    const holeWithRing = makeRectNode('hole_ring', 100, 100, 60, 60, {
      booleanOp: 'subtract',
      layerRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      style: createDefaultStyle({
        fillEnabled: true,
        fillColor: '#000000',
        strokeEnabled: true,
        strokeColor: '#00FF00',
        strokeWidth: 8,
        strokeAlign: 'outside',
      }),
    });
    const coveringMotif = makeRectNode('cover', 80, 80, 120, 120, {
      style: createDefaultStyle({
        fillEnabled: true,
        fillColor: '#FF0000',
        strokeEnabled: false,
      }),
    });

    const result = bakeTopDownKnockout({
      nodes: [holeWithRing, coveringMotif],
      allNodes: { [holeWithRing.id]: holeWithRing, [coveringMotif.id]: coveringMotif },
      tileWidth: 256,
      tileHeight: 256,
      applySymmetryWrap: false,
      clipToTile: false,
      includeStrokes: true,
    });

    expect(result.layers.length).toBeGreaterThanOrEqual(2);
    const lastLayer = result.layers[result.layers.length - 1];
    expect(lastLayer.role).toBe('motif');
    expect(lastLayer.color).toBe('#00FF00');
  });

  it('engrave-bw separates Print B&W export vs dark-canvas ivory linework (B-02)', () => {
    const plate = createSampleBotanicalPlate('orchid-lithograph', 200, 260);
    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.4,
      foxingRemoval: 0.45,
      autoRemoveCaption: true,
    });

    const transparentRes = extractBotanicalMotif(cleaned, {
      extractionMode: 'engrave-bw',
      inkThreshold: 0.52,
      lineCrispness: 0.7,
      inkwashDepth: 1.15,
      threadPitchPx: 5,
      cordonnetWidthPx: 3.5,
      transparentBg: true,
    });
    expect(transparentRes.svgMarkup).toContain('#141414');
    expect(transparentRes.vectorLayers.length).toBeGreaterThanOrEqual(1);
    for (const layer of transparentRes.vectorLayers) {
      expect(layer.knockoutBelow).toBe(false);
      expect(hexLuminance(layer.fillColor)).toBeGreaterThan(0.7);
    }

    const paperRes = extractBotanicalMotif(cleaned, {
      extractionMode: 'engrave-bw',
      inkThreshold: 0.52,
      lineCrispness: 0.7,
      inkwashDepth: 1.15,
      threadPitchPx: 5,
      cordonnetWidthPx: 3.5,
      transparentBg: false,
    });
    const silLayer = paperRes.vectorLayers.find((l) => l.name === 'Engrave Silhouette');
    const inkLayer = paperRes.vectorLayers.find((l) => l.name === 'Engrave Ink Linework');
    expect(silLayer?.knockoutBelow).toBe(true);
    expect(silLayer?.fillColor).toBe('#FFFFFF');
    expect(inkLayer?.fillColor).toBe('#141414');
  });

  it('selectLaceShuiArchetype replaces cleanly and setPatternDomain swaps pure presets (B-04, B-17)', () => {
    const plate = createSampleBotanicalPlate('orchid-lithograph', 180, 220);
    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.4,
      foxingRemoval: 0.45,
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

    const scene2D = synthesizeBotanicalLaceScene(extracted, {
      ...createDefaultImageToLaceParams(),
      architecture: 'allover-2d',
    });
    useAppStore.getState().applySynthesizedBotanicalLace(scene2D);
    expect(documentStore.getDocument().tileHeight).toBe(1024);
    expect(Object.keys(documentStore.getDocument().symbolDefs ?? {}).length).toBeGreaterThan(0);

    // Replace mode clears old V6 nodes & symbolDefs and resets tileHeight to 512
    useAppStore.getState().selectLaceShuiArchetype('chantilly-sheer-blossom', 'replace');
    const afterReplace = documentStore.getDocument();
    expect(afterReplace.rootIds.length).toBe(1);
    expect(afterReplace.patternDomain).toBe('trim-1d');
    expect(afterReplace.tileWidth).toBe(1024);
    expect(afterReplace.tileHeight).toBe(512);
    expect(Object.keys(afterReplace.symbolDefs ?? {}).length).toBe(0);

    // Pure procedural domain switch to 2D swaps to baroque-brocade 1024x1024
    useAppStore.getState().setPatternDomain('pattern-2d');
    const after2D = documentStore.getDocument();
    expect(after2D.patternDomain).toBe('pattern-2d');
    expect(after2D.tileWidth).toBe(1024);
    expect(after2D.tileHeight).toBe(1024);
    expect(after2D.symmetry.mode).toBe('wall-p2mm');
    expect(after2D.name).toBe('Baroque Damask Brocade');

    // Pure procedural domain switch back to 1D restores LaceShui 1024x512
    useAppStore.getState().setPatternDomain('trim-1d');
    const after1D = documentStore.getDocument();
    expect(after1D.patternDomain).toBe('trim-1d');
    expect(after1D.tileHeight).toBe(512);
    expect(after1D.nodes[after1D.rootIds[0]]?.type).toBe('procedural-laceshui');
  });

  it('guarantees periodic C^1 tangent continuity, gothic superformula resolution, fitTolerancePx sensitivity, and deterministic seed stepper (B-13, B-15, B-18, B-20)', () => {
    const params = createDefaultLaceShuiParams('gothic-rose-tracery', 4208);
    const noise = createPeriodicNoise(params.seed);
    const rng = createPRNG(params.seed);
    const skel = generateSkeletonLayer(params, 1024, 512, noise);
    const outerScallop = skel.layer.subPaths.find((sp) => sp.anchors.length > 50);
    expect(outerScallop).toBeDefined();
    if (outerScallop) {
      const a0 = outerScallop.anchors[0];
      const aN = outerScallop.anchors[outerScallop.anchors.length - 1];
      expect(a0.pos.y).toBeCloseTo(aN.pos.y, 4);
      expect(a0.handleOut.x).toBeCloseTo(aN.handleOut.x, 4);
      expect(a0.handleOut.y).toBeCloseTo(aN.handleOut.y, 4);
      expect(a0.mode).toBe('mirrored');
      expect(aN.mode).toBe('mirrored');
    }

    const scrolls = generateScrollsLayer(params, skel.frame, 1024, 512, rng.fork('scrolls'), noise);
    const bot = generateBotanicalLayer(params, skel.frame, scrolls.budAnchors, rng.fork('botanical'));
    const maxMedallionAnchors = Math.max(...bot.outerLayer.subPaths.map((sp) => sp.anchors.length));
    expect(maxMedallionAnchors).toBeGreaterThanOrEqual(96);

    // fitTolerancePx affects output anchor count in expandSpineToOrganicBezier
    const spine = Array.from({ length: 80 }, (_, i) => {
      const t = i / 79;
      return { x: t * 200, y: Math.sin(t * Math.PI * 3) * 35 };
    });
    const fine = expandSpineToOrganicBezier(spine, { minWidth: 2, maxWidth: 8, fitTolerancePx: 0.4 });
    const coarse = expandSpineToOrganicBezier(spine, { minWidth: 2, maxWidth: 8, fitTolerancePx: 3.5 });
    expect(fine.length).toBeGreaterThan(coarse.length);

    // Deterministic seed stepper replaces unseeded RNG
    const s1 = nextDeterministicSeed(4208);
    const s2 = nextDeterministicSeed(4208);
    expect(s1).toBe(s2);
    expect(s1).not.toBe(4208);
  });
});
