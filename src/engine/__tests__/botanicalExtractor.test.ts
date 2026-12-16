import { describe, expect, it } from 'vitest';
import { createDefaultImageToLaceParams } from '../botanical/botanicalTypes';
import { encodeEngravePng } from '../botanical/contourVectorizer';
import { extractBotanicalMotif } from '../botanical/engraveExtractor';
import { synthesizeBotanicalLaceScene } from '../botanical/imageToLace';
import { createSampleBotanicalPlate } from '../botanical/samplePlates';
import { cleanBotanicalScan, paintTouchUpDisk } from '../botanical/scanCleaner';
import { migrateDocumentState } from '../document/persistence';
import {
  createDefaultBotanicalExtractionParams,
  createDefaultDocument,
  type BotanicalMotifNode,
} from '../document/schema';
import { bakeTopDownKnockout } from '../geometry/booleanSolver';
import { exportCleanClippedSvg } from '../../export/svgExporter';
import { documentStore, useAppStore } from '../../store/useAppStore';

describe('SPEC V6: Botanical Engrave / Inkwash & Image-to-Lace', () => {
  it('scanCleaner normalizes aged paper, removes foxing speckles, and prunes bottom Latin caption while keeping flowers', () => {
    const w = 360;
    const h = 460;
    const plate = createSampleBotanicalPlate('orchid-lithograph', w, h);

    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.45,
      foxingRemoval: 0.5,
      autoRemoveCaption: true,
    });

    expect(cleaned.prunedSpeckleCount).toBeGreaterThanOrEqual(1);
    expect(cleaned.prunedCaptionCount).toBeGreaterThanOrEqual(1);

    // Corner paper background must be normalized to pure white (L* > 0.96)
    expect(cleaned.lNorm[2 * w + 2]).toBeGreaterThan(0.96);
    expect(cleaned.foregroundMask[2 * w + 2]).toBe(0);

    // Bottom caption band (y ~ 0.925 * h) must be cleaned to pure white (L* > 0.96)
    const capY = Math.round(h * 0.925);
    let captionForegroundCount = 0;
    for (let x = Math.round(w * 0.2); x < Math.round(w * 0.8); x++) {
      const idx = capY * w + x;
      expect(cleaned.lNorm[idx]).toBeGreaterThan(0.96);
      if (cleaned.foregroundMask[idx] > 0) captionForegroundCount++;
    }
    expect(captionForegroundCount).toBe(0);

    // Top orchid flower center (~50% x, 28% y) must remain intact
    const flowerCx = Math.round(w * 0.5);
    const flowerCy = Math.round(h * 0.28);
    let flowerFg = 0;
    for (let dy = -12; dy <= 12; dy++) {
      for (let dx = -12; dx <= 12; dx++) {
        if (cleaned.foregroundMask[(flowerCy + dy) * w + (flowerCx + dx)] === 255) {
          flowerFg++;
        }
      }
    }
    expect(flowerFg).toBeGreaterThan(100);

    // Manual non-destructive touch-up delta mask overrides Keep (+) / Erase (-)
    const delta = new Int8Array(w * h);
    paintTouchUpDisk(delta, w, h, 20, 20, 4, 'keep');
    paintTouchUpDisk(delta, w, h, flowerCx, flowerCy, 4, 'erase');
    const touched = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.45,
      foxingRemoval: 0.5,
      autoRemoveCaption: true,
      manualDeltaMask: delta,
    });
    expect(touched.foregroundMask[20 * w + 20]).toBe(255);
    expect(touched.foregroundMask[flowerCy * w + flowerCx]).toBe(0);
  });

  it('engraveExtractor is deterministic, zero-NaN, encodes 8/16-bit PNGs, and outputs closed knockout silhouette + 3-tier elevation', () => {
    const plate = createSampleBotanicalPlate('orchid-lithograph', 240, 300);
    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.45,
      foxingRemoval: 0.5,
      autoRemoveCaption: true,
    });

    const bwOpts = {
      extractionMode: 'engrave-bw' as const,
      inkThreshold: 0.52,
      lineCrispness: 0.7,
      inkwashDepth: 1.15,
      threadPitchPx: 5,
      cordonnetWidthPx: 3.5,
      transparentBg: true,
    };
    const bw1 = extractBotanicalMotif(cleaned, bwOpts);
    const bw2 = extractBotanicalMotif(cleaned, bwOpts);

    expect(bw1.inkDensity).toEqual(bw2.inkDensity);
    expect(bw1.svgMarkup).toBe(bw2.svgMarkup);
    expect(bw1.svgMarkup).toContain('<svg');
    expect(bw1.svgMarkup).toContain('<path');

    for (let i = 0; i < bw1.inkDensity.length; i++) {
      expect(Number.isFinite(bw1.inkDensity[i])).toBe(true);
    }

    const png8 = encodeEngravePng(
      { width: bw1.width, height: bw1.height, data: bw1.colorRgba },
      8,
    );
    const png16 = encodeEngravePng(
      { width: bw1.width, height: bw1.height, data: bw1.colorRgba },
      16,
    );
    expect(Array.from(png8.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(Array.from(png16.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const laceRes = extractBotanicalMotif(cleaned, {
      ...bwOpts,
      extractionMode: 'lace-thread',
    });

    const silLayer = laceRes.vectorLayers.find((l) => l.knockoutBelow === true);
    expect(silLayer).toBeDefined();
    expect(silLayer?.semanticRole).toBe('motif');
    expect(silLayer?.subPaths[0]?.closed).toBe(true);
    expect(silLayer?.subPaths[0]?.anchors.length ?? 0).toBeGreaterThanOrEqual(4);

    const elevations = laceRes.vectorLayers.map((l) => l.elevation);
    expect(elevations.some((e) => Math.abs(e - 0.55) < 0.05)).toBe(true);
    expect(elevations.some((e) => Math.abs(e - 1.0) < 0.05)).toBe(true);

    for (const layer of laceRes.vectorLayers) {
      for (const sp of layer.subPaths) {
        for (const a of sp.anchors) {
          expect(Number.isFinite(a.pos.x)).toBe(true);
          expect(Number.isFinite(a.pos.y)).toBe(true);
        }
      }
    }
  });

  it('imageToLace synthesizes periodic Scalloped Trim, symmetric Insertion Band, and 2D All-Over Lace', () => {
    const plate = createSampleBotanicalPlate('orchid-lithograph', 240, 300);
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

    // 1. Scalloped Edge Trim
    const scallopScene = synthesizeBotanicalLaceScene(extracted, {
      ...createDefaultImageToLaceParams(),
      architecture: 'scalloped-trim',
      repeatCount: 3,
    });
    expect(scallopScene.patternDomain).toBe('trim-1d');
    expect(scallopScene.tileWidth).toBe(1024);
    expect(scallopScene.tileHeight).toBe(512);
    expect(scallopScene.scallopEnvelopeY).toBeDefined();

    // Check periodic continuity: Outer Cordonnet Scallop start y === end y (< 1e-4)
    const railGroup = Object.values(scallopScene.nodes).find(
      (n) => n.type === 'group' && n.name === '[Motif] Scallop & Rails',
    );
    expect(railGroup && railGroup.type === 'group').toBe(true);
    const outerScallopNode = Object.values(scallopScene.nodes).find(
      (n) => n.type === 'path' && n.name === 'Outer Cordonnet Scallop',
    );
    expect(outerScallopNode && outerScallopNode.type === 'path').toBe(true);
    if (outerScallopNode && outerScallopNode.type === 'path') {
      const firstA = outerScallopNode.anchors[0];
      const lastA = outerScallopNode.anchors[outerScallopNode.anchors.length - 1];
      expect(Math.abs(firstA.pos.x - 0)).toBeLessThan(1e-4);
      expect(Math.abs(lastA.pos.x - 1024)).toBeLessThan(1e-4);
      expect(Math.abs(firstA.pos.y - lastA.pos.y)).toBeLessThan(1e-4);
    }

    // 2. Insertion / Galloon Band
    const insertionScene = synthesizeBotanicalLaceScene(extracted, {
      ...createDefaultImageToLaceParams(),
      architecture: 'insertion-band',
      borderRailStyle: 'fan-shell',
      fillerTendrils: 0.75,
    });
    expect(insertionScene.patternDomain).toBe('trim-1d');
    const symRails = Object.values(insertionScene.nodes).find(
      (n) => n.type === 'path' && n.name === 'Symmetric Top & Bottom Cordonnet Rails',
    );
    expect(symRails && symRails.type === 'path').toBe(true);
    if (symRails && symRails.type === 'path') {
      const allSps = [{ closed: symRails.closed, anchors: symRails.anchors }, ...(symRails.subPaths ?? [])];
      let minY = Infinity;
      let maxY = -Infinity;
      for (const sp of allSps) {
        for (const a of sp.anchors) {
          if (a.pos.y < minY) minY = a.pos.y;
          if (a.pos.y > maxY) maxY = a.pos.y;
        }
      }
      // Symmetric around tileHeight / 2 = 256
      expect(Math.abs(minY + maxY - 512)).toBeLessThan(1e-3);
    }

    // 3. 2D All-Over Botanical Lace
    const allOverScene = synthesizeBotanicalLaceScene(extracted, {
      ...createDefaultImageToLaceParams(),
      architecture: 'allover-2d',
    });
    expect(allOverScene.patternDomain).toBe('pattern-2d');
    expect(allOverScene.tileWidth).toBe(1024);
    expect(allOverScene.tileHeight).toBe(1024);
    expect(allOverScene.rootIds.length).toBeGreaterThanOrEqual(2);
  });

  it('migrates BotanicalMotifNode, bakes Top-Down Knockout + Clean SVG, and supports Undo/Redo', () => {
    const plate = createSampleBotanicalPlate('rose-fern-study', 180, 220);
    const cleaned = cleanBotanicalScan(plate, {
      paperNormalize: true,
      denoiseStrength: 0.4,
      foxingRemoval: 0.45,
      autoRemoveCaption: true,
    });
    const extracted = extractBotanicalMotif(cleaned, {
      extractionMode: 'lace-thread',
      inkThreshold: 0.5,
      lineCrispness: 0.7,
      inkwashDepth: 1.1,
      threadPitchPx: 5,
      cordonnetWidthPx: 3,
      transparentBg: true,
    });

    const baseDoc = createDefaultDocument();
    const bNode: BotanicalMotifNode = {
      id: 'botanical_test_1',
      type: 'botanical-motif',
      name: 'Rose Study',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      layerRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 2,
      punchThroughFond: false,
      transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
      style: { ...Object.values(baseDoc.nodes)[0].style },
      sourceDataUrl: '',
      extraction: createDefaultBotanicalExtractionParams({ extractionMode: 'lace-thread' }),
      cachedSilhouettePolygon: extracted.silhouettePolygons,
      cachedVectorLayers: extracted.vectorLayers,
      width: extracted.width,
      height: extracted.height,
    };
    baseDoc.nodes[bNode.id] = bNode;
    baseDoc.rootIds.push(bNode.id);

    const migrated = migrateDocumentState(baseDoc);
    expect(migrated?.nodes[bNode.id]?.type).toBe('botanical-motif');

    const rootNodes = migrated!.rootIds
      .map((id) => migrated!.nodes[id])
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    const baked = bakeTopDownKnockout({
      nodes: rootNodes,
      allNodes: migrated!.nodes,
      tileWidth: migrated!.tileWidth,
      tileHeight: migrated!.tileHeight,
      symmetryMode: migrated!.symmetry.mode,
      computeCombined: false,
    });
    expect(baked.layers.length).toBeGreaterThan(0);

    const svg = exportCleanClippedSvg(migrated!);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path');

    // Store Undo / Redo round-trip
    documentStore.replaceDocument(createDefaultDocument());
    const rootCountBefore = documentStore.getDocument().rootIds.length;
    const insertedId = useAppStore.getState().insertBotanicalMotif({
      name: 'Rose Test',
      sourceDataUrl: '',
      width: extracted.width,
      height: extracted.height,
      extraction: createDefaultBotanicalExtractionParams({ extractionMode: 'lace-thread' }),
      silhouettePolygons: extracted.silhouettePolygons,
      vectorLayers: extracted.vectorLayers,
    });
    expect(documentStore.getDocument().rootIds.length).toBe(rootCountBefore + 1);
    expect(documentStore.getDocument().nodes[insertedId]?.type).toBe('botanical-motif');

    useAppStore.getState().bakeSelectedBotanicalMotifNode(insertedId);
    expect(documentStore.getDocument().nodes[insertedId]).toBeUndefined();

    useAppStore.getState().undo();
    expect(documentStore.getDocument().nodes[insertedId]?.type).toBe('botanical-motif');

    useAppStore.getState().undo();
    expect(documentStore.getDocument().rootIds.length).toBe(rootCountBefore);

    useAppStore.getState().redo();
    expect(documentStore.getDocument().nodes[insertedId]?.type).toBe('botanical-motif');
  });
});
