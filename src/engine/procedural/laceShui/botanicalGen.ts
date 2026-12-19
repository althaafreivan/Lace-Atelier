import type { BezierAnchor, Vec2 } from '../../document/schema';
import type {
  BudAnchor,
  FanPetalSpec,
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import type { SeededPRNG } from './prng';
import { createDeterministicIdGen } from './prng';
import { normalizeArchetypeId } from './presets';
import { buildPetalBezierAnchors } from './skeletonGen';

const GOLDEN_ANGLE_RAD = (137.507764 * Math.PI) / 180;

export interface SuperformulaSpec {
  m: number;
  n1: number;
  n2: number;
  n3: number;
  a?: number;
  b?: number;
}

/**
 * Evaluate Gielis Superformula closed radial curve:
 * r(theta) = (|cos(m*theta/4)/a|^n2 + |sin(m*theta/4)/b|^n3)^(-1/n1)
 */
export function sampleSuperformulaPolygon(
  cx: number,
  cy: number,
  scaleX: number,
  scaleY: number,
  rotationRad: number,
  spec: SuperformulaSpec,
  samples = 72,
): Vec2[] {
  const a = spec.a ?? 1;
  const b = spec.b ?? 1;
  const rawRadii: number[] = [];
  let maxR = 1e-6;

  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const t = spec.m * theta * 0.25;
    const cTerm = Math.pow(Math.abs(Math.cos(t) / a), spec.n2);
    const sTerm = Math.pow(Math.abs(Math.sin(t) / b), spec.n3);
    const denom = cTerm + sTerm;
    const r = denom > 1e-9 ? Math.pow(denom, -1 / spec.n1) : 1;
    const clampedR = Number.isFinite(r) ? Math.min(4, r) : 1;
    rawRadii.push(clampedR);
    if (clampedR > maxR) maxR = clampedR;
  }

  const cosR = Math.cos(rotationRad);
  const sinR = Math.sin(rotationRad);
  const pts: Vec2[] = [];

  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const normR = rawRadii[i] / maxR;
    const lx = normR * scaleX * Math.cos(theta);
    const ly = normR * scaleY * Math.sin(theta);
    pts.push({
      x: cx + lx * cosR - ly * sinR,
      y: cy + lx * sinR + ly * cosR,
    });
  }

  return pts;
}

function closedPolyToSmoothBeziers(
  poly: Vec2[],
  nextId: (prefix?: string) => string,
): BezierAnchor[] {
  const n = poly.length;
  if (n < 3) return [];
  const tension = 0.22;
  const out: BezierAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const tx = (next.x - prev.x) * tension;
    const ty = (next.y - prev.y) * tension;
    out.push({
      id: nextId('sf'),
      pos: { x: curr.x, y: curr.y },
      handleIn: { x: -tx, y: -ty },
      handleOut: { x: tx, y: ty },
      mode: 'mirrored',
    });
  }
  return out;
}

function buildDirectionalVeinsForPetal(
  spec: FanPetalSpec,
  nextId: (prefix?: string) => string,
): Array<{ closed: boolean; anchors: BezierAnchor[] }> {
  const cos = Math.cos(spec.angleRad);
  const sin = Math.sin(spec.angleRad);
  const nx = -sin;
  const ny = cos;
  const toWorld = (fwd: number, side: number): Vec2 => ({
    x: spec.origin.x + cos * fwd + nx * side,
    y: spec.origin.y + sin * fwd + ny * side,
  });

  const L = spec.length;
  const hw = spec.width * 0.5;
  const veins: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];

  // Central midrib thread
  veins.push({
    closed: false,
    anchors: [
      {
        id: nextId('vn'),
        pos: toWorld(L * 0.06, 0),
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: nextId('vn'),
        pos: toWorld(L * 0.86, 0),
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    ],
  });

  // Flanking directional veins following petal bloom angle
  for (const sign of [-1, 1]) {
    veins.push({
      closed: false,
      anchors: [
        {
          id: nextId('vn'),
          pos: toWorld(L * 0.14, sign * hw * 0.14),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: cos * (L * 0.25) + nx * (sign * hw * 0.35), y: sin * (L * 0.25) + ny * (sign * hw * 0.35) },
          mode: 'corner',
        },
        {
          id: nextId('vn'),
          pos: toWorld(L * 0.78, sign * hw * 0.42),
          handleIn: { x: -cos * (L * 0.2), y: -sin * (L * 0.2) },
          handleOut: { x: 0, y: 0 },
          mode: 'corner',
        },
      ],
    });
  }
  return veins;
}

export interface BotanicalComponentHull {
  center: Vec2;
  radius: number;
  componentId: string;
}

export interface BotanicalOutput {
  outerLayer: GeneratedSubLayer;
  crownLayer: GeneratedSubLayer;
  veinLayer: GeneratedSubLayer;
  cordonnetLayer: GeneratedSubLayer;
  botanicalSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }>;
  hulls: BotanicalComponentHull[];
}

/**
 * L3: Tier-2 Directional Gauze Petals & Openwork Leaves (elevation 0.45, gauze-hatch 65%)
 *     + Tier-1 Satin Cordonnet Outlines & Midribs (elevation 1.0, fillOpacity 0)
 *     + Upper Phyllotaxis Rosette Crowns bridging to Top Selvedge
 */
export function generateBotanicalLayer(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  budAnchors: BudAnchor[],
  rng: SeededPRNG,
): BotanicalOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l3');
  const archetype = normalizeArchetypeId(params.archetype);
  const wScale = params.threadWeight;
  const density = Math.max(0.15, Math.min(1, params.floralDensity));

  const gauzeSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const crownSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const veinSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const cordonnetSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const botanicalSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }> = [];
  const hulls: BotanicalComponentHull[] = [];

  // 1. Render Contour-Driven Floral Fans from SilhouetteFrame into Tier 2 Gauze + Tier 1 Cordonnet
  const fanGroups = frame.fanGroups ?? [];
  for (const group of fanGroups) {
    const isPrimary = group.kind === 'primary-lotus';
    for (let pIdx = 0; pIdx < group.petals.length; pIdx++) {
      const petal = group.petals[pIdx];
      const anchors = buildPetalBezierAnchors(petal, nextId);
      gauzeSubPaths.push({ closed: true, anchors });
      cordonnetSubPaths.push({
        closed: true,
        anchors: anchors.map((a) => ({
          ...a,
          id: nextId('co'),
          pos: { ...a.pos },
          handleIn: { ...a.handleIn },
          handleOut: { ...a.handleOut },
        })),
      });

      if (isPrimary) {
        // Directional veins radiating inside each gauze petal
        veinSubPaths.push(...buildDirectionalVeinsForPetal(petal, nextId));

        // Tier-2 nested inner petal echo for multi-layered Raschel/Lotus richness
        if (pIdx % 2 === 0 || archetype === 'raschel-floral-lotus') {
          const innerAnchors = buildPetalBezierAnchors(
            {
              ...petal,
              origin: {
                x: petal.origin.x + Math.cos(petal.angleRad) * (petal.length * 0.08),
                y: petal.origin.y + Math.sin(petal.angleRad) * (petal.length * 0.08),
              },
              length: petal.length * 0.64,
              width: petal.width * 0.56,
            },
            nextId,
          );
          cordonnetSubPaths.push({ closed: true, anchors: innerAnchors });
        }
      } else {
        // Central stem midrib for secondary leaves
        const cos = Math.cos(petal.angleRad);
        const sin = Math.sin(petal.angleRad);
        veinSubPaths.push({
          closed: false,
          anchors: [
            {
              id: nextId('lvn'),
              pos: { x: petal.origin.x + cos * 6, y: petal.origin.y + sin * 6 },
              handleIn: { x: 0, y: 0 },
              handleOut: { x: 0, y: 0 },
              mode: 'corner',
            },
            {
              id: nextId('lvn'),
              pos: {
                x: petal.origin.x + cos * (petal.length * 0.85),
                y: petal.origin.y + sin * (petal.length * 0.85),
              },
              handleIn: { x: 0, y: 0 },
              handleOut: { x: 0, y: 0 },
              mode: 'corner',
            },
          ],
        });
      }
    }

    // Inner calyx stamen sunburst fan nestled at the base of each Primary Lotus
    if (isPrimary) {
      const innerCount = archetype === 'chantilly-sheer-blossom' ? 5 : 3;
      const spread = 52 * (Math.PI / 180);
      for (let m = 0; m < innerCount; m++) {
        const t = (m / (innerCount - 1)) * 2 - 1;
        const ang = Math.PI * 0.5 + t * spread;
        const calyxAnchors = buildPetalBezierAnchors(
          {
            origin: group.center,
            angleRad: ang,
            length: 42 * (0.85 + density * 0.2),
            width: 24,
            kind: 'rose',
          },
          nextId,
        );
        crownSubPaths.push({ closed: true, anchors: calyxAnchors });
        cordonnetSubPaths.push({
          closed: true,
          anchors: calyxAnchors.map((a) => ({ ...a, id: nextId('cc') })),
        });
      }
    }
  }

  // 2. Upper Connecting Floral Medallions & Rosette Crowns between Top Selvedge and Fan Calyxes
  const maxMedR = Math.min(frame.archWidth * 0.16, Math.max(26, (frame.yBaseline - frame.yHeadingBottom) * 0.34));
  const rosetteR = maxMedR * (0.62 + density * 0.32);

  const pickSpec = (): SuperformulaSpec => {
    switch (archetype) {
      case 'gothic-rose-tracery':
        return { m: 8, n1: 0.9, n2: 1.7, n3: 1.7 };
      case 'venise-guipure-relief':
        return { m: 6, n1: 1.6, n2: 2.8, n3: 2.8 };
      case 'chantilly-sheer-blossom':
        return { m: 6, n1: 1.4, n2: 2.2, n3: 2.2 };
      case 'broderie-anglaise-eyelet':
        return { m: 4, n1: 2.2, n2: 3.0, n3: 3.0 };
      case 'raschel-floral-lotus':
      default:
        return { m: 5, n1: 1.7, n2: 2.5, n3: 2.5 };
    }
  };
  const mainSpec = pickSpec();

  for (let i = 0; i < frame.medallionCenters.length; i++) {
    const mc = frame.medallionCenters[i];
    const compId = `botanical-medallion-${i}`;
    const rotBase = rng.range(-0.1, 0.1) + (i % 2 === 0 ? 0 : Math.PI / mainSpec.m);

    const sampleCount = Math.max(64, Math.ceil(mainSpec.m * 12));
    const outerPoly = sampleSuperformulaPolygon(mc.x, mc.y, rosetteR, rosetteR, rotBase, mainSpec, sampleCount);
    const outerAnc = closedPolyToSmoothBeziers(outerPoly, nextId);
    gauzeSubPaths.push({ closed: true, anchors: outerAnc });
    cordonnetSubPaths.push({
      closed: true,
      anchors: outerAnc.map((a) => ({ ...a, id: nextId('mc') })),
    });

    const ringStep = Math.max(3, Math.floor(outerPoly.length / 8));
    for (let s = 0; s < outerPoly.length; s += ringStep) {
      const pt = outerPoly[s];
      const dx = pt.x - mc.x;
      const dy = pt.y - mc.y;
      const d = Math.hypot(dx, dy) || 1;
      botanicalSamples.push({
        pos: pt,
        normal: { x: dx / d, y: dy / d },
        componentId: compId,
      });
    }
    hulls.push({ center: mc, radius: rosetteR * 0.9, componentId: compId });

    // Golden-angle inner rosette petals (Tier 1/2 accent crown)
    const phylloCount = archetype === 'broderie-anglaise-eyelet' ? 4 : 6;
    for (let k = 1; k <= phylloCount; k++) {
      const theta = k * GOLDEN_ANGLE_RAD + rotBase;
      const pAnc = buildPetalBezierAnchors(
        {
          origin: mc,
          angleRad: theta,
          length: rosetteR * 0.56,
          width: rosetteR * 0.28,
          kind: 'leaf',
        },
        nextId,
      );
      crownSubPaths.push({ closed: true, anchors: pAnc });
    }
  }

  // 3. Delicate Secondary Bud Leaves along Scroll Tendrils (bounded inside silhouette)
  const budLimit = Math.min(12, Math.max(0, Math.round(budAnchors.length * (0.4 + density * 0.45))));
  for (let b = 0; b < budLimit; b++) {
    const bud = budAnchors[b];
    const leafLen = (14 + bud.weight * 8) * (0.8 + wScale * 0.2);
    const baseAngle = Math.atan2(bud.tangent.y, bud.tangent.x);
    const anc = buildPetalBezierAnchors(
      {
        origin: bud.pos,
        angleRad: baseAngle,
        length: leafLen,
        width: leafLen * 0.48,
        kind: 'leaf',
      },
      nextId,
    );
    const compId = `botanical-bud-${b}`;
    gauzeSubPaths.push({ closed: true, anchors: anc });
    cordonnetSubPaths.push({
      closed: true,
      anchors: anc.map((a) => ({ ...a, id: nextId('bc') })),
    });
    botanicalSamples.push({
      pos: {
        x: bud.pos.x + Math.cos(baseAngle) * (leafLen * 0.8),
        y: bud.pos.y + Math.sin(baseAngle) * (leafLen * 0.8),
      },
      normal: { x: Math.cos(baseAngle), y: Math.sin(baseAngle) },
      componentId: compId,
    });
  }

  return {
    outerLayer: {
      id: nextId('layerOut'),
      name: 'L3a: Veined Gauze Petals',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      knockoutGapPx: 1.5,
      elevation: 0.45,
      threadRoundness: 0.72,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillPattern: 'gauze-hatch',
      fillHatchSpacing: archetype === 'chantilly-sheer-blossom' ? 4.2 : 5.0,
      fillHatchAngleDeg: 45,
      fillOpacity: archetype === 'venise-guipure-relief' ? 0.78 : 0.65,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: gauzeSubPaths,
    },
    crownLayer: {
      id: nextId('layerCrown'),
      name: 'L3b: Calyx & Rosette Crowns',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.86,
      threadRoundness: 0.94,
      fillEnabled: true,
      fillColor: '#FAF6EE',
      fillPattern: archetype === 'venise-guipure-relief' ? 'solid' : 'gauze-hatch',
      fillHatchSpacing: 4,
      fillHatchAngleDeg: -35,
      fillOpacity: 0.75,
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: Math.max(2.2, 3.0 * wScale),
      opacity: 1,
      subPaths: crownSubPaths,
    },
    veinLayer: {
      id: nextId('layerVein'),
      name: 'L3c: Petal Radial Veins & Midribs',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.72,
      threadRoundness: 0.88,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: Math.max(1.6, 2.2 * wScale),
      opacity: 0.95,
      subPaths: veinSubPaths,
    },
    cordonnetLayer: {
      id: nextId('layerCord'),
      name: 'L3d: Bold Satin Cordonnet Frames',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.96,
      fillEnabled: false,
      fillColor: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#FFFFFF',
      strokeWidth: Math.max(3.6, (archetype === 'venise-guipure-relief' ? 5.6 : 4.6) * wScale),
      strokeAlign: 'center',
      opacity: 1,
      subPaths: cordonnetSubPaths,
    },
    botanicalSamples,
    hulls,
  };
}
