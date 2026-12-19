import type { GeneratedLayerSet, LaceShuiParams } from '../laceShui/grammarTypes';
import { V7_PATTERN2D_PRESETS } from '../laceShui/presets';
import { generateBaroqueDamaskLayers } from './baroqueDamask';
import { generateChantillyOgeeLayers } from './chantillyOgee';
import { generateGuipureLotusLayers } from './guipureLotus';
import { generateSwissEyeletLayers } from './swissEyelet';
import type { Pattern2DPresetId } from './types';

export const PATTERN_2D_PRESETS = V7_PATTERN2D_PRESETS;

const PATTERN_2D_SET = new Set<string>([
  'pat2d-chantilly-ogee',
  'pat2d-guipure-lotus',
  'pat2d-baroque-damask',
  'pat2d-swiss-eyelet',
]);

export function isPattern2DPresetId(id: string): id is Pattern2DPresetId {
  return PATTERN_2D_SET.has(id);
}

export function generatePattern2DLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
): GeneratedLayerSet {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let layers;
  switch (params.archetype) {
    case 'pat2d-chantilly-ogee':
      layers = generateChantillyOgeeLayers(params, tileWidth, tileHeight);
      break;
    case 'pat2d-guipure-lotus':
      layers = generateGuipureLotusLayers(params, tileWidth, tileHeight);
      break;
    case 'pat2d-baroque-damask':
      layers = generateBaroqueDamaskLayers(params, tileWidth, tileHeight);
      break;
    case 'pat2d-swiss-eyelet':
    default:
      layers = generateSwissEyeletLayers(params, tileWidth, tileHeight);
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
        { x: 0, y: tileHeight },
        { x: tileWidth, y: tileHeight },
      ],
      yHeadingTop: 0,
      yHeadingBottom: 0,
      yBaseline: tileHeight,
      archDepth: 0,
      archWidth: tileWidth,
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
