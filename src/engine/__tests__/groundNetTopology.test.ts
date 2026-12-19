import { describe, expect, it } from 'vitest';
import { createDefaultImageToLaceParams } from '../botanical/botanicalTypes';
import { extractBotanicalMotif } from '../botanical/engraveExtractor';
import { synthesizeBotanicalLaceScene } from '../botanical/imageToLace';
import { createSampleBotanicalPlate } from '../botanical/samplePlates';
import { cleanBotanicalScan } from '../botanical/scanCleaner';
import type { DocumentState, PathNode } from '../document/schema';
import {
  generateGroundNet,
  type CanonicalGroundNetPattern,
} from '../procedural/shared/groundNetGen';
import type { SubPathData } from '../geometry/bezierMath';

function quantKey(x: number, y: number, step = 0.1): string {
  return `${Math.round(x / step)},${Math.round(y / step)}`;
}

function measureInteriorVertexDegrees(
  lines: SubPathData[],
  tileWidth: number,
  tileHeight: number,
  margin = 4,
  isInteriorFn?: (x: number, y: number) => boolean,
): { minInteriorDeg: number; interiorCount: number; danglingCount: number; minSegLen: number } {
  const degrees = new Map<string, { x: number; y: number; deg: number }>();
  let minSegLen = Infinity;

  const bump = (x: number, y: number) => {
    const k = quantKey(x, y, 0.1);
    const existing = degrees.get(k);
    if (existing) {
      existing.deg += 1;
    } else {
      degrees.set(k, { x, y, deg: 1 });
    }
  };

  for (const sp of lines) {
    if (sp.anchors.length < 2) continue;
    for (let i = 0; i < sp.anchors.length - 1; i++) {
      const a = sp.anchors[i].pos;
      const b = sp.anchors[i + 1].pos;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < minSegLen) minSegLen = len;
      bump(a.x, a.y);
      bump(b.x, b.y);
    }
  }

  let minInteriorDeg = Infinity;
  let interiorCount = 0;
  let danglingCount = 0;

  for (const v of degrees.values()) {
    const isInterior = isInteriorFn
      ? isInteriorFn(v.x, v.y)
      : v.x > margin &&
        v.x < tileWidth - margin &&
        v.y > margin &&
        v.y < tileHeight - margin;
    if (!isInterior) continue;
    interiorCount++;
    if (v.deg < minInteriorDeg) minInteriorDeg = v.deg;
    if (v.deg < 2) danglingCount++;
  }

  return {
    minInteriorDeg: interiorCount > 0 ? minInteriorDeg : 0,
    interiorCount,
    danglingCount,
    minSegLen,
  };
}

function countSceneAnchors(scene: Pick<DocumentState, 'nodes' | 'symbolDefs'>): {
  nodeAnchors: number;
  symbolAnchors: number;
  totalAnchors: number;
} {
  let nodeAnchors = 0;
  for (const n of Object.values(scene.nodes)) {
    if (n.type !== 'path') continue;
    nodeAnchors += n.anchors.length;
    for (const sp of n.subPaths ?? []) {
      nodeAnchors += sp.anchors.length;
    }
  }
  let symbolAnchors = 0;
  for (const sym of Object.values(scene.symbolDefs ?? {})) {
    for (const sp of sym.subPaths) {
      symbolAnchors += sp.anchors.length;
    }
  }
  return { nodeAnchors, symbolAnchors, totalAnchors: nodeAnchors + symbolAnchors };
}

describe('groundNetGen & V6 Instanced Anchor Budget (B-01, B-03)', () => {
  const patterns: CanonicalGroundNetPattern[] = [
    'hex-honeycomb',
    'diamond-bobbinet',
    'point-de-paris',
    'spiderweb-guipure',
  ];

  for (const pattern of patterns) {
    it(`${pattern} has closed topology (interior deg >= 2), no tiny segments, and periodic X/Y seams`, () => {
      const W = 1024;
      const H = 512;
      const res1D = generateGroundNet({
        pattern,
        tileWidth: W,
        tileHeight: H,
        cellScale: 24,
        periodicY: false,
        bobbinetDots: pattern === 'diamond-bobbinet',
        seed: 1894,
      });

      expect(res1D.lines.length).toBeGreaterThan(20);
      for (const sp of res1D.lines) {
        for (const a of sp.anchors) {
          expect(Number.isFinite(a.pos.x)).toBe(true);
          expect(Number.isFinite(a.pos.y)).toBe(true);
        }
      }

      const topo1D = measureInteriorVertexDegrees(res1D.lines, W, H, 6);
      expect(topo1D.interiorCount).toBeGreaterThan(10);
      expect(topo1D.danglingCount).toBe(0);
      expect(topo1D.minInteriorDeg).toBeGreaterThanOrEqual(2);
      expect(topo1D.minSegLen).toBeGreaterThanOrEqual(1.5 - 1e-6);

      // Periodic 2D check (1024x1024)
      const H2 = 1024;
      const res2D = generateGroundNet({
        pattern,
        tileWidth: W,
        tileHeight: H2,
        cellScale: 28,
        periodicY: true,
        seed: 1894,
      });
      const topo2D = measureInteriorVertexDegrees(res2D.lines, W, H2, 6);
      expect(topo2D.danglingCount).toBe(0);
      expect(topo2D.minInteriorDeg).toBeGreaterThanOrEqual(2);
      expect(topo2D.minSegLen).toBeGreaterThanOrEqual(1.5 - 1e-6);

      // Boundary X seam continuity: every boundary vertex on x=0 matches a vertex on x=W
      const leftYs: number[] = [];
      const rightYs: number[] = [];
      for (const sp of res2D.lines) {
        for (const a of sp.anchors) {
          if (Math.abs(a.pos.x) < 0.15) leftYs.push(a.pos.y);
          if (Math.abs(a.pos.x - W) < 0.15) rightYs.push(a.pos.y);
        }
      }
      if (pattern !== 'spiderweb-guipure') {
        expect(leftYs.length).toBeGreaterThan(0);
        for (const ly of leftYs) {
          const matched = rightYs.some((ry) => Math.abs(ly - ry) < 0.25);
          expect(matched).toBe(true);
        }
      } else {
        expect(leftYs.length).toBeGreaterThan(0);
        expect(rightYs.length).toBeGreaterThan(0);
      }

      // Boundary Y seam continuity for periodicY: true
      const topXs: number[] = [];
      const botXs: number[] = [];
      for (const sp of res2D.lines) {
        for (const a of sp.anchors) {
          if (Math.abs(a.pos.y) < 0.15) topXs.push(a.pos.x);
          if (Math.abs(a.pos.y - H2) < 0.15) botXs.push(a.pos.x);
        }
      }
      if (pattern !== 'spiderweb-guipure') {
        expect(topXs.length).toBeGreaterThan(0);
        for (const tx of topXs) {
          const matched = botXs.some((bx) => Math.abs(tx - bx) < 0.25);
          expect(matched).toBe(true);
        }
      }

      // Recommended PBR style bounds
      expect(res2D.recommendedStyle.elevation).toBeCloseTo(0.22, 2);
      expect(res2D.recommendedStyle.threadRoundness).toBeCloseTo(0.65, 2);
      expect(res2D.recommendedStyle.fillOpacity).toBe(0);
      expect(res2D.recommendedStyle.strokeOpacity).toBeCloseTo(0.72, 2);
      expect(res2D.recommendedStyle.strokeWidth).toBeGreaterThanOrEqual(1.2);
      expect(res2D.recommendedStyle.strokeWidth).toBeLessThanOrEqual(2.2);
    });
  }

  it('clips ground net cleanly with clipPolygons and excludePolygons without tiny shards', () => {
    const res = generateGroundNet({
      pattern: 'hex-honeycomb',
      tileWidth: 512,
      tileHeight: 512,
      cellScale: 24,
      clipPolygons: [
        [
          { x: 40, y: 40 },
          { x: 472, y: 40 },
          { x: 472, y: 472 },
          { x: 40, y: 472 },
        ],
      ],
      excludePolygons: [
        {
          bbox: { minX: 180, minY: 180, maxX: 332, maxY: 332 },
          poly: [
            { x: 180, y: 180 },
            { x: 332, y: 180 },
            { x: 332, y: 332 },
            { x: 180, y: 332 },
          ],
        },
      ],
      minSegmentLengthPx: 1.5,
    });
    expect(res.lines.length).toBeGreaterThan(20);
    for (const sp of res.lines) {
      const a = sp.anchors[0].pos;
      const b = sp.anchors[1].pos;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(1.5 - 1e-6);
      // Midpoint must not lie inside excluded box
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const insideHole = mx > 180.5 && mx < 331.5 && my > 180.5 && my < 331.5;
      expect(insideHole).toBe(false);
    }
  });

  it('imageToLace produces closed fond nets and stays strictly within V7 anchor budgets', () => {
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

    const budgets: Array<{ arch: 'scalloped-trim' | 'insertion-band' | 'allover-2d'; maxAnchors: number }> = [
      { arch: 'scalloped-trim', maxAnchors: 4500 },
      { arch: 'insertion-band', maxAnchors: 5500 },
      { arch: 'allover-2d', maxAnchors: 6000 },
    ];

    for (const { arch, maxAnchors } of budgets) {
      const scene = synthesizeBotanicalLaceScene(extracted, {
        ...createDefaultImageToLaceParams(),
        architecture: arch,
        groundNetScale: 24,
      });

      const counts = countSceneAnchors(scene);
      expect(Object.keys(scene.symbolDefs).length).toBeGreaterThan(0);
      expect(counts.totalAnchors).toBeLessThan(maxAnchors);

      // Verify ground net inside synthesized scene has closed interior topology (deg >= 2)
      const fondNetNode = Object.values(scene.nodes).find(
        (n): n is PathNode => n.type === 'path' && n.layerRole === 'fond' && n.name.includes('Net'),
      );
      expect(fondNetNode).toBeDefined();
      if (fondNetNode) {
        const netSps: SubPathData[] = [
          { closed: fondNetNode.closed, anchors: fondNetNode.anchors },
          ...(fondNetNode.subPaths ?? []),
        ];
        const env = scene.scallopEnvelopeY;
        const sampleEnv = (x: number): number => {
          if (!env) return scene.tileHeight;
          const n = env.length;
          const wx = ((x % scene.tileWidth) + scene.tileWidth) % scene.tileWidth;
          const f = (wx / scene.tileWidth) * n;
          const i0 = Math.floor(f) % n;
          const i1 = (i0 + 1) % n;
          const t = f - Math.floor(f);
          return env[i0] * (1 - t) + env[i1] * t;
        };
        const isTrueInterior = (x: number, y: number): boolean => {
          if (x <= 12 || x >= scene.tileWidth - 12) return false;
          if (arch === 'scalloped-trim') {
            return y > 62 && y < sampleEnv(x) - 10;
          }
          if (arch === 'insertion-band') {
            return y > 78 && y < scene.tileHeight - 78;
          }
          return y > 12 && y < scene.tileHeight - 12;
        };
        const topo = measureInteriorVertexDegrees(
          netSps,
          scene.tileWidth,
          scene.tileHeight,
          12,
          isTrueInterior,
        );
        expect(topo.interiorCount).toBeGreaterThan(0);
        expect(topo.danglingCount).toBe(0);
        expect(topo.minInteriorDeg).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
