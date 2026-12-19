import type { SubPathData } from '../../geometry/bezierMath';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen } from '../shared/prng';
import { make2DCircleSubPath, resolve2DArtisanOpts } from './types';

/**
 * 2D Preset 4: Swiss Dot & Eyelet Tulle (default symmetry: wall-halfdrop)
 * Ultra-fine half-drop periodic hex tulle ground + staggered raised Swiss dots
 * + Broderie Anglaise eyelet medallions with Pass C outside satin border rings.
 */
export function generateSwissEyeletLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
): GeneratedSubLayer[] {
  const art = resolve2DArtisanOpts(params);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 'p2se');

  // Ultra-fine hex-honeycomb periodic in both X and Y with half-drop column parity
  const net = generateGroundNet({
    pattern: 'hex-honeycomb',
    tileWidth,
    tileHeight,
    cellScale: art.fondMeshScale,
    periodicY: true,
    halfDropPeriodic: true,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  const gridCount = Math.max(4, Math.min(8, art.repeat * 2));
  const stepX = tileWidth / gridCount;
  const stepY = tileHeight / gridCount;

  const swissDots: SubPathData[] = [];
  const eyeletHoles: SubPathData[] = [];
  const petalRings: SubPathData[] = [];

  const dotBaseR = Math.max(5.5, 9.2 * art.threadWeight);
  const eyeletR = Math.max(9.5, 14.5 * art.threadWeight);

  for (let row = 0; row < gridCount; row++) {
    const isOdd = (row & 1) === 1;
    const baseY = (row + 0.5) * stepY;

    for (let col = 0; col < gridCount; col++) {
      const baseX = (col + (isOdd ? 0.5 : 0) + 0.25) * stepX;
      const wx = ((baseX % tileWidth) + tileWidth) % tileWidth;
      const wy = ((baseY % tileHeight) + tileHeight) % tileHeight;

      const u = wx / tileWidth;
      const v = wy / tileHeight;
      const jx = art.imperfection * 5.0 * noise.periodic2D(u, v, 1.8, 1.8);
      const jy = art.imperfection * 5.0 * noise.periodic2D(u + 0.41, v + 0.29, 1.8, 1.8);
      const cx = wx + jx;
      const cy = wy + jy;

      const isEyeletCell = ((row + col) & 1) === 0;
      if (isEyeletCell && art.openworkHoles) {
        // Broderie Anglaise eyelet hole with Pass C outside satin border ring
        eyeletHoles.push(make2DCircleSubPath(idGen, cx, cy, eyeletR));
        // Subtle quartet of mini raised dots flanking the eyelet
        const qDist = eyeletR + 13.5 * art.threadWeight;
        for (let q = 0; q < 4; q++) {
          const ang = (q * Math.PI) / 2 + Math.PI / 4;
          petalRings.push(
            make2DCircleSubPath(
              idGen,
              cx + Math.cos(ang) * qDist,
              cy + Math.sin(ang) * qDist,
              Math.max(2.6, 3.8 * art.threadWeight),
            ),
          );
        }
      } else {
        // Raised Swiss embroidered dot + triad accent when dense
        const r = dotBaseR * (1 + 0.1 * art.imperfection * noise.periodic2D(u + 0.15, v + 0.72, 2.0, 2.0));
        swissDots.push(make2DCircleSubPath(idGen, cx, cy, r));
        if (art.floralDensity > 0.55) {
          const satR = Math.max(2.5, r * 0.42);
          const satDist = r + satR + 5.5;
          for (let s = 0; s < 3; s++) {
            const ang = (s * Math.PI * 2) / 3 + (isOdd ? Math.PI / 6 : 0);
            swissDots.push(
              make2DCircleSubPath(
                idGen,
                cx + Math.cos(ang) * satDist,
                cy + Math.sin(ang) * satDist,
                satR,
              ),
            );
          }
        }
      }
    }
  }

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('seFond'),
      name: 'Ultra-Fine Hex Tulle',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.2,
      threadRoundness: 0.65,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 1.4,
      opacity: 0.68,
      subPaths: net.lines,
    });
  }

  if (swissDots.length > 0) {
    layers.push({
      id: idGen('seDots'),
      name: 'Raised Swiss Embroidery Dots',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: art.knockoutGapPx,
      elevation: 1.0,
      threadRoundness: 0.98,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: swissDots,
    });
  }

  if (petalRings.length > 0) {
    layers.push({
      id: idGen('seBeads'),
      name: 'Eyelet Halo Beads',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 1.0,
      elevation: 0.92,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#FFFFFF',
      fillOpacity: 1,
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths: petalRings,
    });
  }

  if (eyeletHoles.length > 0) {
    layers.push({
      id: idGen('seEyelets'),
      name: 'Broderie Anglaise Eyelets',
      role: 'mesh-picots',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0.96,
      threadRoundness: 0.96,
      fillEnabled: true,
      fillColor: '#000000',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: 4.0 * art.threadWeight,
      strokeAlign: 'outside',
      opacity: 1,
      subPaths: eyeletHoles,
    });
  }

  return layers;
}
