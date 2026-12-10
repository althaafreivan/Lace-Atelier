import type { BezierAnchor, Vec2 } from '../../document/schema';
import type { SeededPRNG } from './prng';
import { createDeterministicIdGen } from './prng';
import type {
  BudAnchor,
  GeneratedSubLayer,
  LaceShuiParams,
  SilhouetteFrame,
} from './grammarTypes';
import { fitClosedPolyToBeziers } from './organicStroke';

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
    const t = (spec.m * theta) * 0.25;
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

function buildTeardropPetalPolygon(
  cx: number,
  cy: number,
  length: number,
  width: number,
  angleRad: number,
): Vec2[] {
  // Asymmetric superformula leaf / petal pointed outward along angleRad
  return sampleSuperformulaPolygon(
    cx + Math.cos(angleRad) * (length * 0.45),
    cy + Math.sin(angleRad) * (length * 0.45),
    length * 0.54,
    width * 0.5,
    angleRad,
    { m: 2, n1: 1.8, n2: 3.4, n3: 1.6 },
    28,
  );
}

export interface BotanicalComponentHull {
  center: Vec2;
  radius: number;
  componentId: string;
}

export interface BotanicalOutput {
  outerLayer: GeneratedSubLayer;
  crownLayer: GeneratedSubLayer;
  botanicalSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }>;
  hulls: BotanicalComponentHull[];
}

/**
 * L3: Botanical Motifs & Phyllotaxis Rosettes (elevation: 0.88 outer .. 1.00 center crown)
 */
export function generateBotanicalLayer(
  params: LaceShuiParams,
  frame: SilhouetteFrame,
  budAnchors: BudAnchor[],
  rng: SeededPRNG,
): BotanicalOutput {
  const nextId = createDeterministicIdGen(params.seed, 'l3');
  const outerSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const crownSubPaths: Array<{ closed: boolean; anchors: BezierAnchor[] }> = [];
  const botanicalSamples: Array<{ pos: Vec2; normal: Vec2; componentId: string }> = [];
  const hulls: BotanicalComponentHull[] = [];

  const density = Math.max(0.1, Math.min(1, params.floralDensity));
  const wScale = params.threadWeight;
  const maxAvailableRadius = Math.min(frame.archWidth * 0.30, frame.archDepth * 0.38);
  const rosetteRadius = maxAvailableRadius * (0.48 + density * 0.45);

  const pickMainSpec = (): SuperformulaSpec => {
    switch (params.archetype) {
      case 'gothic-cathedral':
        return { m: 8, n1: 0.75, n2: 1.5, n3: 1.5 }; // 8-symmetry rose tracery star
      case 'venise-guipure':
        return { m: 6, n1: 1.6, n2: 2.8, n3: 2.8 }; // Bold embossed hex blossom
      case 'baroque-rinceaux':
        return { m: 5, n1: 1.2, n2: 1.9, n3: 1.9 }; // Rich 5-lobe Baroque corolla
      case 'delicate-eyelet':
        return { m: 4, n1: 2.2, n2: 3.2, n3: 3.2 }; // Soft 4-petal quatrefoil
      case 'victorian-floral':
      default:
        return { m: 5, n1: 1.7, n2: 2.6, n3: 2.6 }; // Classic scalloped wild rose
    }
  };

  const mainSpec = pickMainSpec();

  for (let i = 0; i < frame.medallionCenters.length; i++) {
    const mc = frame.medallionCenters[i];
    const rotBase = rng.range(-0.12, 0.12) + (i % 2 === 0 ? 0 : Math.PI / mainSpec.m);
    const compId = `botanical-medallion-${i}`;

    // Outer Gielis Superformula Corolla (elevation 0.88)
    const outerPoly = sampleSuperformulaPolygon(
      mc.x,
      mc.y,
      rosetteRadius,
      rosetteRadius,
      rotBase,
      mainSpec,
      72,
    );
    outerSubPaths.push({
      closed: true,
      anchors: fitClosedPolyToBeziers(outerPoly, 1.15, 58).map((a) => ({ ...a, id: nextId('petal') })),
    });

    // Collect contour sample points for Guipure Bridges
    const ringStep = Math.max(8, Math.floor(outerPoly.length / 8));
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
    hulls.push({ center: mc, radius: rosetteRadius * 0.94, componentId: compId });

    // Middle & Inner Phyllotaxis Golden Angle Petal Rings (137.508 deg)
    const phylloCount = params.archetype === 'delicate-eyelet'
      ? 6
      : Math.round(9 + density * 9);
    const cScale = (rosetteRadius * 0.72) / Math.sqrt(Math.max(1, phylloCount));

    for (let k = 1; k <= phylloCount; k++) {
      const theta = k * GOLDEN_ANGLE_RAD + rotBase;
      const r = cScale * Math.sqrt(k);
      const petalLen = Math.max(8, rosetteRadius * (0.31 - 0.11 * (k / phylloCount))) * (0.85 + wScale * 0.12);
      const petalWid = petalLen * 0.36;
      const px = mc.x + Math.cos(theta) * (r * 0.42);
      const py = mc.y + Math.sin(theta) * (r * 0.42);

      const leafPoly = buildTeardropPetalPolygon(px, py, petalLen, petalWid, theta);
      crownSubPaths.push({
        closed: true,
        anchors: fitClosedPolyToBeziers(leafPoly, 1.0, 62).map((a) => ({ ...a, id: nextId('phy') })),
      });
    }

    // Center Rosette Stamen Crown / Superformula Gem (elevation 1.00)
    const coreRadius = Math.max(5.5, rosetteRadius * 0.22);
    const corePoly = sampleSuperformulaPolygon(
      mc.x,
      mc.y,
      coreRadius,
      coreRadius,
      rotBase + Math.PI / 8,
      { m: 6, n1: 3.0, n2: 3.5, n3: 3.5 },
      32,
    );
    crownSubPaths.push({
      closed: true,
      anchors: fitClosedPolyToBeziers(corePoly, 0.9, 65).map((a) => ({ ...a, id: nextId('core') })),
    });
  }

  // Secondary Leaves & Buds along L2 Clothoid Bud Anchors
  const leafBudget = Math.max(0, Math.round(budAnchors.length * (0.35 + density * 0.65)));
  for (let b = 0; b < leafBudget; b++) {
    const bud = budAnchors[b];
    const leafLen = (11 + bud.weight * 10) * (0.75 + wScale * 0.25);
    const leafWid = leafLen * 0.54;
    const baseAngle = Math.atan2(bud.tangent.y, bud.tangent.x);

    const leafPoly = buildTeardropPetalPolygon(
      bud.pos.x,
      bud.pos.y,
      leafLen,
      leafWid,
      baseAngle,
    );
    const compId = `botanical-bud-${b}`;
    outerSubPaths.push({
      closed: true,
      anchors: fitClosedPolyToBeziers(leafPoly, 1.1, 60).map((a) => ({ ...a, id: nextId('leaf') })),
    });

    // Paired twin leaflet on weighty Baroque/Venise tips
    if (bud.weight > 0.7 && params.archetype !== 'delicate-eyelet') {
      const sidePoly = buildTeardropPetalPolygon(
        bud.pos.x,
        bud.pos.y,
        leafLen * 0.76,
        leafWid * 0.76,
        baseAngle + 0.68,
      );
      outerSubPaths.push({
        closed: true,
        anchors: fitClosedPolyToBeziers(sidePoly, 1.1, 60).map((a) => ({ ...a, id: nextId('leaf2') })),
      });
    }

    const tipPt = {
      x: bud.pos.x + Math.cos(baseAngle) * (leafLen * 0.85),
      y: bud.pos.y + Math.sin(baseAngle) * (leafLen * 0.85),
    };
    botanicalSamples.push({
      pos: tipPt,
      normal: { x: Math.cos(baseAngle), y: Math.sin(baseAngle) },
      componentId: compId,
    });
    hulls.push({
      center: {
        x: bud.pos.x + Math.cos(baseAngle) * (leafLen * 0.45),
        y: bud.pos.y + Math.sin(baseAngle) * (leafLen * 0.45),
      },
      radius: leafWid * 0.45,
      componentId: compId,
    });
  }

  return {
    outerLayer: {
      id: nextId('layerOut'),
      name: 'L3a: Botanical Petals & Leaves',
      role: 'botanical',
      booleanOp: 'add',
      elevation: 0.88,
      threadRoundness: 0.94,
      fillEnabled: true,
      fillColor: '#EDE6D8',
      strokeEnabled: true,
      strokeColor: '#C9BFA9',
      strokeWidth: 0.9,
      opacity: 1,
      subPaths: outerSubPaths,
    },
    crownLayer: {
      id: nextId('layerCrown'),
      name: 'L3b: Phyllotaxis Rosette Crowns',
      role: 'botanical',
      booleanOp: 'add',
      elevation: 1.0,
      threadRoundness: 0.98,
      fillEnabled: true,
      fillColor: '#FCF8F0',
      strokeEnabled: true,
      strokeColor: '#CFC5B2',
      strokeWidth: 0.8,
      opacity: 1,
      subPaths: crownSubPaths,
    },
    botanicalSamples,
    hulls,
  };
}
