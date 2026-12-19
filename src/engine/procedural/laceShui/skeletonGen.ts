import type { BezierAnchor, Vec2 } from '../../document/schema';
import type {
  FanGroupSpec,
  FanPetalSpec,
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import type { PeriodicNoiseField } from './periodicNoise';
import { createDeterministicIdGen } from './prng';
import { normalizeArchetypeId } from './presets';

export function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polygonSignedArea(poly: Vec2[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j].x * poly[i].y - poly[i].x * poly[j].y;
  }
  return sum * 0.5;
}

function buildLinearPolygonAnchors(
  pts: Vec2[],
  nextId: (prefix?: string) => string,
  closed = true,
): BezierAnchor[] {
  void closed;
  return pts.map((p) => ({
    id: nextId('sk'),
    pos: { x: p.x, y: p.y },
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner' as const,
  }));
}

/**
 * Direct analytical Cubic Bezier builder for an obovate lotus / floral fan petal or leaf.
 * Zero expensive iterative curve fitting -> <0.02ms per petal with crisp G1/C1 contours.
 */
export function buildPetalBezierAnchors(
  spec: Pick<FanPetalSpec, 'origin' | 'angleRad' | 'length' | 'width' | 'kind'>,
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const cos = Math.cos(spec.angleRad);
  const sin = Math.sin(spec.angleRad);
  const nx = -sin;
  const ny = cos;

  const toWorld = (fwd: number, side: number): Vec2 => ({
    x: spec.origin.x + cos * fwd + nx * side,
    y: spec.origin.y + sin * fwd + ny * side,
  });
  const toVec = (fwd: number, side: number): Vec2 => ({
    x: cos * fwd + nx * side,
    y: sin * fwd + ny * side,
  });

  const L = spec.length;
  const hw = spec.width * 0.5;

  if (spec.kind === 'leaf') {
    // Pointed openwork leaf: narrow stem base, widest belly at 0.42L, crisp tip at L
    const bellyF = L * 0.42;
    return [
      {
        id: nextId('pt'),
        pos: toWorld(0, 0),
        handleIn: toVec(L * 0.16, -hw * 0.45),
        handleOut: toVec(L * 0.16, hw * 0.45),
        mode: 'corner',
      },
      {
        id: nextId('pt'),
        pos: toWorld(bellyF, hw),
        handleIn: toVec(-L * 0.14, 0),
        handleOut: toVec(L * 0.24, -hw * 0.14),
        mode: 'asymmetric',
      },
      {
        id: nextId('pt'),
        pos: toWorld(L, 0),
        handleIn: toVec(-L * 0.16, hw * 0.36),
        handleOut: toVec(-L * 0.16, -hw * 0.36),
        mode: 'corner',
      },
      {
        id: nextId('pt'),
        pos: toWorld(bellyF, -hw),
        handleIn: toVec(L * 0.24, hw * 0.14),
        handleOut: toVec(-L * 0.14, 0),
        mode: 'asymmetric',
      },
    ];
  }

  // Broad obovate lotus / rose petal: widest shoulder near 0.72L with rounded slightly fluted crown
  const shoulderF = spec.kind === 'rose' ? L * 0.64 : L * 0.72;
  const crownSag = spec.kind === 'lotus' ? L * 0.96 : L;
  const tipH = hw * (spec.kind === 'lotus' ? 0.54 : 0.46);

  return [
    {
      id: nextId('pt'),
      pos: toWorld(0, 0),
      handleIn: toVec(L * 0.2, -hw * 0.48),
      handleOut: toVec(L * 0.2, hw * 0.48),
      mode: 'corner',
    },
    {
      id: nextId('pt'),
      pos: toWorld(shoulderF, hw),
      handleIn: toVec(-L * 0.24, -hw * 0.08),
      handleOut: toVec(L * 0.22, -hw * 0.18),
      mode: 'asymmetric',
    },
    {
      id: nextId('pt'),
      pos: toWorld(crownSag, 0),
      handleIn: toVec(L * 0.04, tipH),
      handleOut: toVec(L * 0.04, -tipH),
      mode: 'mirrored',
    },
    {
      id: nextId('pt'),
      pos: toWorld(shoulderF, -hw),
      handleIn: toVec(L * 0.22, hw * 0.18),
      handleOut: toVec(-L * 0.24, hw * 0.08),
      mode: 'asymmetric',
    },
  ];
}

function samplePetalEnvelopePolygon(
  spec: Pick<FanPetalSpec, 'origin' | 'angleRad' | 'length' | 'width' | 'kind'>,
  stepsPerSeg = 4,
): { poly: Vec2[]; bbox: { minX: number; minY: number; maxX: number; maxY: number } } {
  const anchors = buildPetalBezierAnchors(spec, (p = 'tmp') => p);
  const poly: Vec2[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < anchors.length; i++) {
    const a0 = anchors[i];
    const a1 = anchors[(i + 1) % anchors.length];
    const c1x = a0.pos.x + a0.handleOut.x;
    const c1y = a0.pos.y + a0.handleOut.y;
    const c2x = a1.pos.x + a1.handleIn.x;
    const c2y = a1.pos.y + a1.handleIn.y;

    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const x =
        mt2 * mt * a0.pos.x +
        3 * mt2 * t * c1x +
        3 * mt * t2 * c2x +
        t2 * t * a1.pos.x;
      const y =
        mt2 * mt * a0.pos.y +
        3 * mt2 * t * c1y +
        3 * mt * t2 * c2y +
        t2 * t * a1.pos.y;
      poly.push({ x, y });
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { poly, bbox: { minX, minY, maxX, maxY } };
}

/**
 * Evaluate smooth Catmull-Rom / polyline Bezier curve through open periodic polyline.
 * When `periodicX` is true, computes wrapped neighbor tangents so dy/dx is C^1 continuous across x=0 <-> x=W.
 */
function openPolylineToSmoothBeziers(
  pts: Vec2[],
  nextId: (prefix?: string) => string,
  closed = false,
  periodicX = false,
  tileWidth?: number,
): BezierAnchor[] {
  const n = pts.length;
  if (n < 2) return [];
  const anchors: BezierAnchor[] = [];
  const tension = 0.2;
  const wrapW = periodicX && n >= 3 ? (tileWidth ?? pts[n - 1].x - pts[0].x) : 0;

  for (let i = 0; i < n; i++) {
    let prev: Vec2;
    let next: Vec2;
    if (periodicX && !closed && n >= 3) {
      prev = i === 0 ? { x: pts[n - 2].x - wrapW, y: pts[n - 2].y } : pts[i - 1];
      next = i === n - 1 ? { x: pts[1].x + wrapW, y: pts[1].y } : pts[i + 1];
    } else {
      prev = i === 0 ? pts[0] : pts[i - 1];
      next = i === n - 1 ? pts[n - 1] : pts[i + 1];
    }
    const tx = (next.x - prev.x) * tension;
    const ty = (next.y - prev.y) * tension;
    const isOpenCorner = !closed && !periodicX && (i === 0 || i === n - 1);
    anchors.push({
      id: nextId('ed'),
      pos: { x: pts[i].x, y: pts[i].y },
      handleIn: i === 0 && isOpenCorner ? { x: 0, y: 0 } : { x: -tx, y: -ty },
      handleOut: i === n - 1 && isOpenCorner ? { x: 0, y: 0 } : { x: tx, y: ty },
      mode: isOpenCorner ? 'corner' : 'mirrored',
    });
  }
  return anchors;
}

export interface SkeletonOutput {
  frame: SilhouetteFrame;
  layer: GeneratedSubLayer;
  skeletonSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }>;
}

/**
 * L1: Architectural Selvedge, Interlocking Floral Fan Layout, & Contour-Driven Compound Scallop Lip
 * Tier 1 Bold Satin Cordonnet (elevation: 1.0, fillEnabled: false, strokeWidth: 4.5..5.6px)
 */
export function generateSkeletonLayer(
  params: LaceShuiParams,
  tileWidth: number,
  tileHeight: number,
  noise: PeriodicNoiseField,
): SkeletonOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l1');
  const archetype = normalizeArchetypeId(params.archetype);
  const k = Math.max(1, Math.min(8, Math.round(params.archCount)));
  const alpha = Math.max(0.45, Math.min(1.6, params.archPointiness));
  const wScale = params.threadWeight;
  const density = Math.max(0.15, Math.min(1, params.floralDensity));

  // Top Selvedge (~8.5% height): sawtooth crown + double horizontal cordonnet rails + ladder weave
  const yHeadingTop = Math.round(tileHeight * 0.036); // ~18px
  const yMidRail = Math.round(tileHeight * 0.058); // ~30px
  const yHeadingBottom = Math.round(tileHeight * 0.094); // ~48px
  const archWidth = tileWidth / k;

  // Layout interlocking Primary Lotus Fans + Secondary Valley Openwork Fans + Upper Rosettes
  const fanGroups: FanGroupSpec[] = [];
  const allWrappedPetalEnvelopes: Array<{
    bbox: { minX: number; minY: number; maxX: number; maxY: number };
    poly: Vec2[];
  }> = [];
  const medallionCenters: Vec2[] = [];

  const maxBottomReach = tileHeight - 36;
  const primaryLenBase = Math.min(
    archWidth * (0.44 + density * 0.06),
    (maxBottomReach - tileHeight * 0.34) * (0.86 + (1.15 - alpha) * 0.1),
  );
  const primaryCount =
    archetype === 'raschel-floral-lotus'
      ? 5
      : archetype === 'chantilly-sheer-blossom'
        ? 7
        : archetype === 'gothic-rose-tracery'
          ? 5
          : archetype === 'broderie-anglaise-eyelet'
            ? 5
            : 5;
  const secCount = archetype === 'venise-guipure-relief' ? 3 : 5;

  const pushWrappedEnvelope = (spec: Pick<FanPetalSpec, 'origin' | 'angleRad' | 'length' | 'width' | 'kind'>) => {
    const sampled = samplePetalEnvelopePolygon(spec, 4);
    for (const shiftX of [0, -tileWidth, tileWidth]) {
      if (sampled.bbox.maxX + shiftX < -48 || sampled.bbox.minX + shiftX > tileWidth + 48) {
        continue;
      }
      allWrappedPetalEnvelopes.push({
        bbox: {
          minX: sampled.bbox.minX + shiftX,
          minY: sampled.bbox.minY,
          maxX: sampled.bbox.maxX + shiftX,
          maxY: sampled.bbox.maxY,
        },
        poly: sampled.poly.map((p) => ({ x: p.x + shiftX, y: p.y })),
      });
    }
    return sampled;
  };

  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * archWidth;
    const waveMod = noise.periodic1D((i + 0.5) / k, 1.5) * 6;
    const primaryCalyxY = tileHeight * 0.35 + waveMod * 0.4;
    const primaryKind: FanPetalSpec['kind'] =
      archetype === 'gothic-rose-tracery'
        ? 'leaf'
        : archetype === 'chantilly-sheer-blossom'
          ? 'rose'
          : 'lotus';

    const primaryPetals: FanPetalSpec[] = [];
    const spreadRad = (archetype === 'gothic-rose-tracery' ? 56 : 68) * (Math.PI / 180);

    for (let p = 0; p < primaryCount; p++) {
      const t = (p / (primaryCount - 1)) * 2 - 1; // -1..+1
      const angle = Math.PI * 0.5 + t * spreadRad;
      const falloff = 1 - Math.abs(t) * (0.26 * (1.2 - alpha * 0.2));
      const len = Math.max(52, primaryLenBase * falloff);
      const wid =
        len *
        (primaryKind === 'lotus' ? 0.44 : primaryKind === 'rose' ? 0.48 : 0.34) *
        (0.84 + density * 0.18);

      const petalOrigin = {
        x: cx + Math.sin(t * spreadRad) * 8,
        y: primaryCalyxY + Math.cos(t * spreadRad) * 4,
      };
      const baseSpec = {
        origin: petalOrigin,
        angleRad: angle,
        length: len,
        width: wid,
        kind: primaryKind,
      };
      const env = pushWrappedEnvelope(baseSpec);
      primaryPetals.push({
        ...baseSpec,
        isSecondary: false,
        hasEyelet: archetype === 'broderie-anglaise-eyelet',
        bbox: env.bbox,
        poly: env.poly,
      });
    }

    fanGroups.push({
      center: { x: cx, y: primaryCalyxY },
      kind: 'primary-lotus',
      archIndex: i,
      petals: primaryPetals,
    });

    // Upper Crown / Rosette Medallion anchoring the lotus fan cleanly up to Top Selvedge
    const crownY = yHeadingBottom + (primaryCalyxY - yHeadingBottom) * 0.48;
    medallionCenters.push({ x: cx, y: crownY });

    // Secondary Valley Openwork Leaf / Floral Fan straddling cusp x = i * archWidth
    const secX = i * archWidth;
    const secY = tileHeight * 0.25 - waveMod * 0.3;
    const secPetals: FanPetalSpec[] = [];
    const secLenBase = Math.min(archWidth * 0.29, tileHeight * 0.35) * (0.8 + density * 0.22);
    const secSpread = 56 * (Math.PI / 180);

    for (let p = 0; p < secCount; p++) {
      const t = (p / (secCount - 1)) * 2 - 1;
      const angle = Math.PI * 0.5 + t * secSpread;
      const len = Math.max(40, secLenBase * (1 - Math.abs(t) * 0.22));
      const wid = len * (archetype === 'broderie-anglaise-eyelet' ? 0.46 : 0.36);
      const origin = {
        x: secX + Math.sin(t * secSpread) * 6,
        y: secY + Math.cos(t * secSpread) * 3,
      };
      const baseSpec = {
        origin,
        angleRad: angle,
        length: len,
        width: wid,
        kind: (archetype === 'broderie-anglaise-eyelet' ? 'rose' : 'leaf') as FanPetalSpec['kind'],
      };
      const env = pushWrappedEnvelope(baseSpec);
      secPetals.push({
        ...baseSpec,
        isSecondary: true,
        hasEyelet: true,
        bbox: env.bbox,
        poly: env.poly,
      });
    }

    fanGroups.push({
      center: { x: secX, y: secY },
      kind: 'secondary-valley',
      archIndex: i,
      petals: secPetals,
    });
  }

  // Law 2: Compute Contour-Driven Multi-Lobed Compound Scallop Envelope around outer fan petals
  const envSamples = Math.max(96, k * 40);
  const rawEnvY = new Float64Array(envSamples + 1);
  const minFloorY = tileHeight * 0.44;
  const maxCeilY = tileHeight - 24;
  const lipOffset = 11 * wScale;

  // Baseline smooth arch curve provides fallback valley bridge if two fans are spaced far apart
  for (let i = 0; i <= envSamples; i++) {
    const x = (i / envSamples) * tileWidth;
    let bestY = tileHeight * 0.48 + Math.abs(Math.sin((Math.PI * k * x) / tileWidth)) * (tileHeight * 0.12);

    for (let eIdx = 0; eIdx < allWrappedPetalEnvelopes.length; eIdx++) {
      const env = allWrappedPetalEnvelopes[eIdx];
      if (x < env.bbox.minX - 2 || x > env.bbox.maxX + 2) continue;
      const poly = env.poly;
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const p1 = poly[b];
        const p2 = poly[a];
        if ((p1.x <= x && p2.x >= x) || (p2.x <= x && p1.x >= x)) {
          const dx = p2.x - p1.x;
          if (Math.abs(dx) < 1e-6) {
            const topY = Math.max(p1.y, p2.y);
            if (topY + lipOffset > bestY) bestY = topY + lipOffset;
          } else {
            const t = (x - p1.x) / dx;
            const py = p1.y + (p2.y - p1.y) * t + lipOffset;
            if (py > bestY) bestY = py;
          }
        }
      }
    }
    rawEnvY[i] = Math.max(minFloorY, Math.min(maxCeilY, bestY));
  }
  rawEnvY[envSamples] = rawEnvY[0];

  // Smooth very sharp concave canyons only (keep crisp outer petal lobes intact via asymmetric smoothing)
  const smoothedEnvY = new Float64Array(envSamples + 1);
  for (let i = 0; i <= envSamples; i++) {
    const prev2 = rawEnvY[(i - 2 + envSamples) % envSamples];
    const prev1 = rawEnvY[(i - 1 + envSamples) % envSamples];
    const cur = rawEnvY[i % envSamples];
    const next1 = rawEnvY[(i + 1) % envSamples];
    const next2 = rawEnvY[(i + 2) % envSamples];
    const weighted = prev2 * 0.1 + prev1 * 0.22 + cur * 0.36 + next1 * 0.22 + next2 * 0.1;
    // Keep outer lobe peaks crisp by taking max(cur * 0.65 + weighted * 0.35, weighted)
    smoothedEnvY[i] = Math.min(maxCeilY, Math.max(cur * 0.55 + weighted * 0.45, weighted));
  }
  smoothedEnvY[envSamples] = smoothedEnvY[0];

  const edgePolyline: Vec2[] = [];
  for (let i = 0; i <= envSamples; i++) {
    edgePolyline.push({ x: (i / envSamples) * tileWidth, y: smoothedEnvY[i] });
  }
  edgePolyline[envSamples] = { x: tileWidth, y: edgePolyline[0].y };

  // Interior field polygon strictly bounded between yHeadingBottom and bottom multi-lobed scallop edge
  const silhouettePoly: Vec2[] = [
    { x: 0, y: yHeadingBottom },
    { x: tileWidth, y: yHeadingBottom },
  ];
  for (let i = edgePolyline.length - 1; i >= 0; i--) {
    silhouettePoly.push({
      x: edgePolyline[i].x,
      y: Math.max(yHeadingBottom + 8, edgePolyline[i].y - 3 * wScale),
    });
  }

  const subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];

  // 1a. Top Selvedge Double Rails + Sawtooth Top Teeth + Herringbone Rungs
  subPaths.push({
    closed: false,
    anchors: buildLinearPolygonAnchors(
      [
        { x: 0, y: yMidRail },
        { x: tileWidth, y: yMidRail },
      ],
      nextId,
      false,
    ),
  });
  subPaths.push({
    closed: false,
    anchors: buildLinearPolygonAnchors(
      [
        { x: 0, y: yHeadingBottom },
        { x: tileWidth, y: yHeadingBottom },
      ],
      nextId,
      false,
    ),
  });

  // Top sawtooth teeth along yHeadingTop..yMidRail (crisp Raschel selvedge tooth rhythm)
  const toothCount = Math.max(16, k * 14);
  const sawPts: Vec2[] = [];
  for (let t = 0; t <= toothCount; t++) {
    const x0 = (t / toothCount) * tileWidth;
    sawPts.push({ x: x0, y: t % 2 === 0 ? yMidRail : yHeadingTop });
  }
  subPaths.push({
    closed: false,
    anchors: buildLinearPolygonAnchors(sawPts, nextId, false),
  });

  // Woven ladder rungs connecting yMidRail <-> yHeadingBottom
  const rungPts: Vec2[] = [];
  for (let t = 0; t <= toothCount; t++) {
    const x0 = (t / toothCount) * tileWidth;
    rungPts.push({ x: x0, y: t % 2 === 0 ? yMidRail : yHeadingBottom });
  }
  subPaths.push({
    closed: false,
    anchors: buildLinearPolygonAnchors(rungPts, nextId, false),
  });

  // 1b. Contour-Driven Compound Scallop Outer Satin Cordonnet + Inner Echo Cord (periodic C^1 across x=0 <-> x=W)
  const outerBeziers = openPolylineToSmoothBeziers(edgePolyline, nextId, false, true, tileWidth);
  if (outerBeziers.length >= 3) {
    subPaths.push({ closed: false, anchors: outerBeziers });
  }

  const echoPolyline = edgePolyline.map((p) => ({
    x: p.x,
    y: Math.max(yHeadingBottom + 12, p.y - 8.5 * wScale),
  }));
  const echoBeziers = openPolylineToSmoothBeziers(echoPolyline, nextId, false, true, tileWidth);
  if (echoBeziers.length >= 3) {
    subPaths.push({ closed: false, anchors: echoBeziers });
  }

  // 1c. Calyx Crescent Arches & Structural Ring Bindings uniting upper rosettes and fan heads
  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * archWidth;
    const fy = tileHeight * 0.34;
    const calyxW = Math.min(archWidth * 0.22, 74);
    subPaths.push({
      closed: false,
      anchors: [
        {
          id: nextId('cx'),
          pos: { x: cx - calyxW, y: fy - 12 },
          handleIn: { x: 0, y: 0 },
          handleOut: { x: calyxW * 0.45, y: 26 },
          mode: 'corner',
        },
        {
          id: nextId('cx'),
          pos: { x: cx, y: fy + 16 },
          handleIn: { x: -calyxW * 0.35, y: 0 },
          handleOut: { x: calyxW * 0.35, y: 0 },
          mode: 'mirrored',
        },
        {
          id: nextId('cx'),
          pos: { x: cx + calyxW, y: fy - 12 },
          handleIn: { x: -calyxW * 0.45, y: 26 },
          handleOut: { x: 0, y: 0 },
          mode: 'corner',
        },
      ],
    });
  }

  // Collect structural bridge sample points along Top Selvedge rail & Compound Scallop echo cord
  const skeletonSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }> = [];
  const step = Math.max(3, Math.floor(echoPolyline.length / (k * 8)));
  for (let i = 0; i < echoPolyline.length - 1; i += step) {
    skeletonSamples.push({
      pos: { x: echoPolyline[i].x, y: echoPolyline[i].y - 4 },
      normal: { x: 0, y: -1 },
      componentId: 'skeleton-scallop',
    });
  }
  const topSampleCount = Math.max(8, k * 6);
  for (let i = 0; i < topSampleCount; i++) {
    skeletonSamples.push({
      pos: { x: ((i + 0.5) / topSampleCount) * tileWidth, y: yHeadingBottom + 3 },
      normal: { x: 0, y: 1 },
      componentId: 'skeleton-heading',
    });
  }

  return {
    frame: {
      silhouettePoly,
      edgePolyline,
      edgeYTable: smoothedEnvY,
      yHeadingTop,
      yHeadingBottom,
      yBaseline: tileHeight * 0.48,
      archDepth: tileHeight * 0.36,
      archWidth,
      medallionCenters,
      fanGroups,
      fanPetalPolys: allWrappedPetalEnvelopes,
    },
    layer: {
      id: nextId('layer'),
      name: 'L1: Top Selvedge & Scallop Cordonnet',
      role: 'skeleton',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.94,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: Math.max(3.6, 4.6 * wScale),
      strokeAlign: 'center',
      opacity: 1,
      subPaths,
    },
    skeletonSamples,
  };
}
