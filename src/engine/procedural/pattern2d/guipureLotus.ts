import { sampleToroidalPoissonDisk } from '../../botanical/torusPoisson';
import {
  buildAcanthusLeaf,
  buildClothoidSprig,
  buildLayeredBlossom,
  buildLotusCluster,
} from '../artisan';
import type { GeneratedSubLayer, LaceShuiParams } from '../laceShui/grammarTypes';
import { createPeriodicNoise } from '../laceShui/periodicNoise';
import { generateGroundNet } from '../shared/groundNetGen';
import { createDeterministicIdGen } from '../shared/prng';
import { clamp2D, resolve2DArtisanOpts } from './types';

/**
 * 2D Preset 2: Guipure Overlapping Lotus (default symmetry: wall-p1)
 * 1024x1024 seamless toroidal tile rendered in 3 depth waves back-to-front
 * with full auto-knockout between overlapping leaves, asters, and primary lotuses.
 * SemanticCompositor handles toroidal edge wrapping automatically per subLayer
 * (zero 9-cell subPath duplication!).
 */
export function generateGuipureLotusLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 1024,
): GeneratedSubLayer[] {
  const art = resolve2DArtisanOpts(params);
  const noise = createPeriodicNoise(params.seed);
  const idGen = createDeterministicIdGen(params.seed, 'p2gl');

  // Fond: spiderweb-guipure or hex-honeycomb when airy
  const net = generateGroundNet({
    pattern: art.bridgeTulleMix > 0.72 ? 'hex-honeycomb' : 'spiderweb-guipure',
    tileWidth,
    tileHeight,
    cellScale: clamp2D(art.fondMeshScale * 1.45, 34, 56),
    periodicY: true,
    seed: params.seed,
    minSegmentLengthPx: 1.5,
    idGen,
  });

  // 3 toroidal Poisson-disk waves (back -> mid -> front)
  const wave1Pts = sampleToroidalPoissonDisk(tileWidth, tileHeight, 360, params.seed + 101).slice(0, 4);
  const wave2Pts = sampleToroidalPoissonDisk(tileWidth, tileHeight, 420, params.seed + 202).slice(0, 3);
  const wave3Pts = sampleToroidalPoissonDisk(tileWidth, tileHeight, 470, params.seed + 303).slice(0, 3);

  const layers: GeneratedSubLayer[] = [];

  if (net.lines.length > 0) {
    layers.push({
      id: idGen('glFond'),
      name: 'Spiderweb Guipure Fond',
      role: 'mesh-picots',
      booleanOp: 'add',
      semanticRole: 'fond',
      knockoutBelow: false,
      elevation: 0.25,
      threadRoundness: 0.65,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      fillOpacity: 0,
      strokeEnabled: true,
      strokeColor: '#EFE9DC',
      strokeWidth: 1.6,
      opacity: 0.74,
      subPaths: net.lines,
    });
  }

  // Wave 1 (Back): Acanthus leaves & clothoid sprigs
  for (let i = 0; i < wave1Pts.length; i++) {
    const pt = wave1Pts[i];
    const rot = noise.periodic2D(pt.x / tileWidth, pt.y / tileHeight, 1.3, 1.3) * Math.PI;
    if (i % 2 === 0) {
      const leaf = buildAcanthusLeaf({
        center: pt,
        radius: 56 * (0.85 + art.floralDensity * 0.16),
        lobeCount: 3,
        rotationRad: rot,
        seed: params.seed + 1000 + i * 17,
        organicImperfection: art.imperfection,
        threadWeight: art.threadWeight * 0.88,
        hatchPitchPx: 9.5,
        enableHatch: false,
        enableHoles: art.openworkHoles,
        knockoutGapPx: art.knockoutGapPx,
        idGen,
      });
      layers.push(...leaf.layers);
    } else {
      const sprig = buildClothoidSprig({
        center: pt,
        radius: 44,
        rotationRad: rot,
        curlStrength: 1.15,
        budCount: 4,
        seed: params.seed + 1500 + i * 19,
        organicImperfection: art.imperfection,
        threadWeight: art.threadWeight * 0.86,
        enableHatch: art.flowAlignedHatch,
        enableHoles: art.openworkHoles,
        knockoutGapPx: art.knockoutGapPx,
        idGen,
      });
      layers.push(...sprig.layers);
    }
  }

  // Wave 2 (Mid): 7-petal aster blossoms with stamen centers
  for (let i = 0; i < wave2Pts.length; i++) {
    const pt = wave2Pts[i];
    const rot = noise.periodic2D(pt.x / tileWidth + 0.3, pt.y / tileHeight + 0.2, 1.4, 1.4) * Math.PI;
    const aster = buildLayeredBlossom({
      center: pt,
      radius: 62 * (0.85 + art.floralDensity * 0.18),
        petalCount: 5,
        centerStyle: 'stamen',
      rotationRad: rot,
      seed: params.seed + 2000 + i * 23,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight * 0.92,
      hatchPitchPx: 9.5,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    layers.push(...aster.layers);
  }

  // Wave 3 (Front): Hero overlapping lotus blooms (cordonnet 1.0, hatch ~0.55)
  for (let i = 0; i < wave3Pts.length; i++) {
    const pt = wave3Pts[i];
    const rot = noise.periodic2D(pt.x / tileWidth + 0.6, pt.y / tileHeight + 0.5, 1.1, 1.1) * 0.8;
    const lotus = buildLotusCluster({
      center: pt,
      radius: 96 * (0.86 + art.floralDensity * 0.18),
      backPetalCount: 5,
      rotationRad: rot,
      seed: params.seed + 3000 + i * 29,
      organicImperfection: art.imperfection,
      threadWeight: art.threadWeight * 1.04,
      hatchPitchPx: 9.2,
      enableHatch: art.flowAlignedHatch,
      enableHoles: art.openworkHoles,
      knockoutGapPx: art.knockoutGapPx,
      idGen,
    });
    layers.push(...lotus.layers);
  }

  return layers;
}
