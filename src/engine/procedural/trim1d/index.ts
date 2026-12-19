import type { GeneratedLayerSet, LaceShuiParams } from '../laceShui/grammarTypes';
import { V7_TRIM1D_PRESETS } from '../laceShui/presets';
import { generateDoubleRailVineLayers } from './doubleRailVine';
import { generateRaschelLotusLayers } from './raschelLotus';
import { generateScallopedShellLayers } from './scallopedShell';
import { generateSpokedWheelLayers } from './spokedWheel';
import type { Trim1DPresetId } from './types';
import { generateVenetianScrollLayers } from './venetianScroll';

export const TRIM_1D_PRESETS = V7_TRIM1D_PRESETS;

const TRIM_1D_SET = new Set<string>([
  'trim-spoked-wheel',
  'trim-scalloped-shell',
  'trim-double-rail-vine',
  'trim-venetian-scroll',
  'trim-raschel-lotus',
]);

export function isTrim1DPresetId(id: string): id is Trim1DPresetId {
  return TRIM_1D_SET.has(id);
}

export function generateTrim1DLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedLayerSet {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let layers;
  switch (params.archetype) {
    case 'trim-spoked-wheel':
      layers = generateSpokedWheelLayers(params, tileWidth, tileHeight);
      break;
    case 'trim-scalloped-shell':
      layers = generateScallopedShellLayers(params, tileWidth, tileHeight);
      break;
    case 'trim-double-rail-vine':
      layers = generateDoubleRailVineLayers(params, tileWidth, tileHeight);
      break;
    case 'trim-venetian-scroll':
      layers = generateVenetianScrollLayers(params, tileWidth, tileHeight);
      break;
    case 'trim-raschel-lotus':
    default:
      layers = generateRaschelLotusLayers(params, tileWidth, tileHeight);
      break;
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const scrollCount = layers.filter((l) => l.role === 'scrolls').reduce((a, l) => a + l.subPaths.length, 0);
  const botanicalCount = layers.filter((l) => l.role === 'botanical').reduce((a, l) => a + l.subPaths.length, 0);
  const bridgeCount = layers.filter((l) => l.role === 'bridges').reduce((a, l) => a + l.subPaths.length, 0);
  const eyeletCount = layers.filter((l) => l.semanticRole === 'hole' || l.booleanOp === 'subtract').reduce((a, l) => a + l.subPaths.length, 0);

  return {
    params: { ...params },
    tileWidth,
    tileHeight,
    frame: {
      silhouettePoly: [
        { x: 0, y: 0 },
        { x: tileWidth, y: 0 },
        { x: tileWidth, y: tileHeight },
        { x: 0, y: tileHeight },
      ],
      edgePolyline: [
        { x: 0, y: tileHeight * 0.85 },
        { x: tileWidth, y: tileHeight * 0.85 },
      ],
      yHeadingTop: 24,
      yHeadingBottom: 56,
      yBaseline: tileHeight * 0.78,
      archDepth: tileHeight * 0.25,
      archWidth: tileWidth / Math.max(1, params.archCount),
      medallionCenters: [],
    },
    layers,
    stats: {
      generationMs: Math.max(0, t1 - t0),
      bridgeCount,
      scrollCount,
      botanicalCount,
      eyeletCount,
    },
  };
}
