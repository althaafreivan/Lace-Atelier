import type { BezierAnchor, Vec2 } from '../../document/schema';
import { createDeterministicIdGen } from './prng';
import type { PeriodicNoiseField } from './periodicNoise';
import type {
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { fitClosedPolyToBeziers } from './organicStroke';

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
): BezierAnchor[] {
  return pts.map((p) => ({
    id: nextId('sk'),
    pos: { x: p.x, y: p.y },
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    mode: 'corner' as const,
  }));
}

/**
 * Evaluate harmonic scallop silhouette edge:
 * y_edge(u) = y_base + A1 * |sin(pi * k * u)|^alpha + A2 * cos(2 * pi * k * u)
 * Strictly periodic so y_edge(0) === y_edge(1).
 */
export function evaluateScallopEdgeY(
  u: number,
  k: number,
  alpha: number,
  yBase: number,
  a1: number,
  a2: number,
  noise?: PeriodicNoiseField,
  noiseScale = 0,
): number {
  const wrapU = u - Math.floor(u);
  const sinTerm = Math.abs(Math.sin(Math.PI * k * wrapU));
  const cosTerm = Math.cos(2 * Math.PI * k * wrapU);
  const baseY = yBase + a1 * Math.pow(sinTerm, alpha) + a2 * cosTerm;
  if (!noise || noiseScale <= 0) return baseY;
  // Attenuate perturbation smoothly near arch cusps so sharp ogives stay crisp
  return baseY + noiseScale * Math.sin(Math.PI * k * wrapU) * noise.periodic1D(wrapU, 1.8);
}

/**
 * Create a closed cordonnet ribbon along an open periodic edge polyline,
 * keeping left/right ends flush at x=0 and x=tileWidth for zero-seam tiling.
 */
function buildPeriodicRibbonAnchors(
  edgePts: Vec2[],
  offsetNormal: number,
  halfWidth: number,
  tileWidth: number,
  fitTol: number,
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const n = edgePts.length;
  if (n < 3) return [];

  const topPts: Vec2[] = [];
  const botPts: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const p = edgePts[i];
    const prev = i === 0
      ? { x: edgePts[n - 2].x - tileWidth, y: edgePts[n - 2].y }
      : edgePts[i - 1];
    const next = i === n - 1
      ? { x: edgePts[1].x + tileWidth, y: edgePts[1].y }
      : edgePts[i + 1];

    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;

    // Outward normal pointing downward along left-to-right curve
    const nx = -ty;
    const ny = tx;

    const cx = i === 0 ? 0 : i === n - 1 ? tileWidth : p.x + nx * offsetNormal;
    const cy = p.y + ny * offsetNormal;

    const dxTop = i === 0 || i === n - 1 ? cx : cx + nx * halfWidth;
    const dyTop = cy + ny * halfWidth;
    const dxBot = i === 0 || i === n - 1 ? cx : cx - nx * halfWidth;
    const dyBot = cy - ny * halfWidth;

    topPts.push({ x: dxTop, y: dyTop });
    botPts.push({ x: dxBot, y: dyBot });
  }

  const closedPoly = [...topPts, ...botPts.reverse()];
  const fitted = fitClosedPolyToBeziers(closedPoly, fitTol, 52);
  return fitted.map((a) => ({ ...a, id: nextId('rib') }));
}

function buildRingSubPaths(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  segments: number,
  nextId: (prefix?: string) => string,
): Array<{ closed: boolean; anchors: BezierAnchor[] }> {
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    outer.push({ x: cx + Math.cos(theta) * rOuter, y: cy + Math.sin(theta) * rOuter });
    const rev = ((segments - 1 - i) / segments) * Math.PI * 2;
    inner.push({ x: cx + Math.cos(rev) * rInner, y: cy + Math.sin(rev) * rInner });
  }
  return [
    {
      closed: true,
      anchors: fitClosedPolyToBeziers(outer, 0.85, 75).map((a) => ({ ...a, id: nextId('mo') })),
    },
    {
      closed: true,
      anchors: fitClosedPolyToBeziers(inner, 0.85, 75).map((a) => ({ ...a, id: nextId('mi') })),
    },
  ];
}

export interface SkeletonOutput {
  frame: SilhouetteFrame;
  layer: GeneratedSubLayer;
  skeletonSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }>;
}

/**
 * L1: Architectural Skeleton (elevation: 0.85)
 * Generates heading band, periodic scallop/ogive edge silhouette, double cordonnet border,
 * and subtle medallion frames that unify L2-L5.
 */
export function generateSkeletonLayer(
  params: LaceShuiParams,
  tileWidth: number,
  tileHeight: number,
  noise: PeriodicNoiseField,
): SkeletonOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l1');
  const k = Math.max(1, Math.min(8, Math.round(params.archCount)));
  const alpha = Math.max(0.4, Math.min(1.65, params.archPointiness));
  const wScale = params.threadWeight;

  const yHeadingTop = Math.round(tileHeight * 0.035); // ~18px
  const headingThickness = Math.max(10, Math.round(13 * wScale));
  const yHeadingBottom = yHeadingTop + headingThickness;

  // Balance scallop baseline and depth so lower picots always clear bottom tile edge
  const yBaseline = tileHeight * (params.archetype === 'delicate-eyelet' ? 0.56 : 0.47);
  const maxAllowedBottom = tileHeight - 28;
  const rawDepth =
    params.archetype === 'delicate-eyelet'
      ? tileHeight * 0.19
      : tileHeight * (0.33 - Math.max(0, k - 2) * 0.015);
  const a1 = Math.max(58, Math.min(rawDepth, maxAllowedBottom - yBaseline - 14));
  const a2 = -a1 * (params.archetype === 'gothic-cathedral' ? 0.18 : 0.11);

  const sampleCount = Math.max(96, k * 28);
  const edgePolyline: Vec2[] = [];
  const noiseAmp = params.archetype === 'baroque-rinceaux' ? 2.2 : 1.1;

  for (let i = 0; i <= sampleCount; i++) {
    const u = i / sampleCount;
    const x = u * tileWidth;
    const y = evaluateScallopEdgeY(u, k, alpha, yBaseline, a1, a2, noise, noiseAmp);
    edgePolyline.push({ x, y });
  }
  // Ensure strict endpoint coincidence at u=0 and u=1
  edgePolyline[sampleCount] = { x: tileWidth, y: edgePolyline[0].y };

  // Build closed interior silhouette polygon (inset cleanly inside heading & scallop border)
  const borderHalf = Math.max(3.2, 5.2 * wScale);
  const silTop = yHeadingBottom - 1;
  const silhouettePoly: Vec2[] = [
    { x: 0, y: silTop },
    { x: tileWidth, y: silTop },
  ];
  for (let i = edgePolyline.length - 1; i >= 0; i--) {
    silhouettePoly.push({
      x: edgePolyline[i].x,
      y: edgePolyline[i].y - Math.max(borderHalf + 2, 5),
    });
  }

  const archWidth = tileWidth / k;
  const peakY = yBaseline + a1 - a2;
  const medallionCenters: Vec2[] = [];
  for (let i = 0; i < k; i++) {
    const cx = (i + 0.5) * archWidth;
    const cy = yHeadingBottom + (peakY - yHeadingBottom) * (params.archetype === 'delicate-eyelet' ? 0.54 : 0.50);
    medallionCenters.push({ x: cx, y: cy });
  }

  const subPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];

  // 1a. Top Heading Belt + delicate inner corded rail
  const headingPoly: Vec2[] = [
    { x: 0, y: yHeadingTop },
    { x: tileWidth, y: yHeadingTop },
    { x: tileWidth, y: yHeadingBottom },
    { x: 0, y: yHeadingBottom },
  ];
  subPaths.push({ closed: true, anchors: buildLinearPolygonAnchors(headingPoly, nextId) });

  const railOffset = yHeadingBottom + 9 * wScale;
  const railHalf = Math.max(1.5, 2.2 * wScale);
  subPaths.push({
    closed: true,
    anchors: buildLinearPolygonAnchors(
      [
        { x: 0, y: railOffset - railHalf },
        { x: tileWidth, y: railOffset - railHalf },
        { x: tileWidth, y: railOffset + railHalf },
        { x: 0, y: railOffset + railHalf },
      ],
      nextId,
    ),
  });

  // 1b. Outer Scallop Cordonnet Border + Inner Echo Border (double border)
  const outerBorderAnchors = buildPeriodicRibbonAnchors(
    edgePolyline,
    0,
    borderHalf,
    tileWidth,
    1.15,
    nextId,
  );
  if (outerBorderAnchors.length >= 3) {
    subPaths.push({ closed: true, anchors: outerBorderAnchors });
  }

  const innerOffset = -(borderHalf * 2 + 8.5 * wScale);
  const innerHalf = Math.max(1.8, 2.7 * wScale);
  const innerBorderAnchors = buildPeriodicRibbonAnchors(
    edgePolyline,
    innerOffset,
    innerHalf,
    tileWidth,
    1.25,
    nextId,
  );
  if (innerBorderAnchors.length >= 3) {
    subPaths.push({ closed: true, anchors: innerBorderAnchors });
  }

  // 1c. Arch structural framing rings around central medallions (when Gothic/Victorian/Venise)
  if (params.archetype !== 'delicate-eyelet' && params.floralDensity > 0.2) {
    const ringRadius = Math.min(archWidth * 0.27, (peakY - yHeadingBottom) * 0.34);
    const ringThickness = Math.max(2.6, 3.6 * wScale);
    for (let i = 0; i < medallionCenters.length; i++) {
      const mc = medallionCenters[i];
      if (params.archetype === 'gothic-cathedral') {
        const rings = buildRingSubPaths(mc.x, mc.y, ringRadius * 1.06, ringRadius * 1.06 - ringThickness, 28, nextId);
        subPaths.push(...rings);
      } else if (params.archetype === 'victorian-floral' || params.archetype === 'venise-guipure') {
        const rings = buildRingSubPaths(mc.x, mc.y, ringRadius * 0.92, ringRadius * 0.92 - ringThickness * 0.85, 24, nextId);
        subPaths.push(...rings);
      }
    }
  }

  // Collect attachment sample points along L1 heading rail and inner scallop border for L4 Guipure bridges
  const skeletonSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }> = [];
  const bridgeStep = Math.max(4, Math.floor(sampleCount / (k * 6)));
  for (let i = 0; i < sampleCount; i += bridgeStep) {
    const p = edgePolyline[i];
    skeletonSamples.push({
      pos: { x: p.x, y: p.y + innerOffset },
      normal: { x: 0, y: -1 },
      componentId: 'skeleton-scallop',
    });
  }
  const headingSamples = Math.max(6, k * 4);
  for (let i = 0; i < headingSamples; i++) {
    const hx = ((i + 0.5) / headingSamples) * tileWidth;
    skeletonSamples.push({
      pos: { x: hx, y: railOffset + railHalf },
      normal: { x: 0, y: 1 },
      componentId: 'skeleton-heading',
    });
  }

  return {
    frame: {
      silhouettePoly,
      edgePolyline,
      yHeadingTop,
      yHeadingBottom,
      yBaseline,
      archDepth: a1,
      archWidth,
      medallionCenters,
    },
    layer: {
      id: nextId('layer'),
      name: 'L1: Architectural Skeleton',
      role: 'skeleton',
      booleanOp: 'add',
      elevation: 0.85,
      threadRoundness: 0.92,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      strokeEnabled: false,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      opacity: 1,
      subPaths,
    },
    skeletonSamples,
  };
}
