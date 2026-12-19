import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type GroupNode,
  type PathNode,
  type ProceduralLaceShuiNode,
  type SymbolDef,
} from '../../document/schema';
import { createPRNG } from './prng';
import { createPeriodicNoise } from './periodicNoise';
import type { GeneratedLayerSet, GeneratedSubLayer, LaceShuiParams } from './grammarTypes';
import { generateSkeletonLayer } from './skeletonGen';
import { generateScrollsLayer } from './scrollGen';
import { generateBotanicalLayer } from './botanicalGen';
import { generateBridgeLayer, type BridgeEndpointSample } from './bridgeGen';
import { generateMeshPicotLayers } from './meshPicotGen';
import { getArchetypePreset } from './presets';
import { generateTrim1DLayers, isTrim1DPresetId } from '../trim1d';
import { generatePattern2DLayers, isPattern2DPresetId } from '../pattern2d';
import { createFreeformRecipe, encodeFreeformDNA, generateFreeformLace } from '../freeform';

const CACHE_LIMIT = 24;
const layerSetCache = new Map<string, GeneratedLayerSet>();

function cacheKey(params: LaceShuiParams, tileWidth: number, tileHeight: number): string {
  return [
    params.archetype,
    params.seed,
    params.archCount,
    params.archPointiness.toFixed(3),
    params.floralDensity.toFixed(3),
    params.vineComplexity.toFixed(3),
    params.bridgeTulleMix.toFixed(3),
    params.threadWeight.toFixed(3),
    (params.organicImperfection ?? 0.45).toFixed(3),
    (params.fondMeshScale ?? 24).toFixed(1),
    (params.knockoutGapPx ?? 1.5).toFixed(2),
    params.flowAlignedHatch ?? true ? 1 : 0,
    params.openworkHoles ?? true ? 1 : 0,
    params.freeformRecipe ? encodeFreeformDNA(params.freeformRecipe) : '',
    tileWidth,
    tileHeight,
  ].join('|');
}

/**
 * Master Lace-Shui procedural composition pipeline:
 * Dispatches V7 1D (`trim1d/`), V7 2D (`pattern2d/`), or legacy V4 L1..L5 sub-layers.
 * Memoized by canonical parameters for real-time interactive sliders and live scrubbing.
 */
export function generateLaceShuiLayers(
  params: LaceShuiParams,
  tileWidth = 1024,
  tileHeight = 512,
): GeneratedLayerSet {
  const key = cacheKey(params, tileWidth, tileHeight);
  const hit = layerSetCache.get(key);
  if (hit) return hit;

  if (params.archetype === 'freeform-trim-1d' || params.archetype === 'freeform-pattern-2d') {
    const domain = params.archetype === 'freeform-pattern-2d' ? 'pattern-2d' : 'trim-1d';
    const recipe =
      params.freeformRecipe && params.freeformRecipe.domain === domain
        ? params.freeformRecipe
        : createFreeformRecipe(params.seed, domain, {
            density: params.floralDensity,
            organicImperfection: params.organicImperfection ?? 0.45,
            complexity: params.vineComplexity,
            openworkRatio: params.openworkHoles === false ? 0.1 : 0.5,
          });
    const result = generateFreeformLace(recipe, params, tileWidth, tileHeight);
    if (layerSetCache.size >= CACHE_LIMIT) {
      const oldest = layerSetCache.keys().next().value;
      if (oldest !== undefined) layerSetCache.delete(oldest);
    }
    layerSetCache.set(key, result);
    return result;
  }

  if (isTrim1DPresetId(params.archetype)) {
    const result = generateTrim1DLayers(params, tileWidth, tileHeight);
    if (layerSetCache.size >= CACHE_LIMIT) {
      const oldest = layerSetCache.keys().next().value;
      if (oldest !== undefined) layerSetCache.delete(oldest);
    }
    layerSetCache.set(key, result);
    return result;
  }

  if (isPattern2DPresetId(params.archetype)) {
    const result = generatePattern2DLayers(params, tileWidth, tileHeight);
    if (layerSetCache.size >= CACHE_LIMIT) {
      const oldest = layerSetCache.keys().next().value;
      if (oldest !== undefined) layerSetCache.delete(oldest);
    }
    layerSetCache.set(key, result);
    return result;
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rng = createPRNG(params.seed);
  const noise = createPeriodicNoise(params.seed);

  // L1: Architectural Skeleton (0.85)
  const skel = generateSkeletonLayer(params, tileWidth, tileHeight, noise);

  // L2: Euler Clothoid Scrolls & Bud Anchors (0.70)
  const scrolls = generateScrollsLayer(
    params,
    skel.frame,
    tileWidth,
    tileHeight,
    rng.fork('scrolls'),
    noise,
  );

  // L3: Gielis Superformula Petals & Phyllotaxis Rosettes (0.88 .. 1.00)
  const botanical = generateBotanicalLayer(
    params,
    skel.frame,
    scrolls.budAnchors,
    rng.fork('botanical'),
  );

  // L4: Structural Guipure Bridges (0.45)
  const allSamples: BridgeEndpointSample[] = [
    ...skel.skeletonSamples,
    ...scrolls.scrollSamples,
    ...botanical.botanicalSamples,
  ];
  const bridges = generateBridgeLayer(
    params,
    skel.frame,
    allSamples,
    botanical.hulls,
    tileWidth,
    tileHeight,
  );

  // L5: Clipped Hex Tulle (0.20), Edge Picots (0.75), Eyelet Cutouts (subtract) & Rings (0.86)
  const meshPicots = generateMeshPicotLayers(params, skel.frame, tileWidth, tileHeight);

  // Ordered bottom-to-top by Tier 3 (Honeycomb 0.25) -> Tier 2 (Gauze 0.45) -> Tier 1 (Cordonnet 1.0)
  const layers: GeneratedSubLayer[] = [];
  if (meshPicots.tulleLayer) layers.push(meshPicots.tulleLayer);
  if (bridges.layer.subPaths.length > 0) layers.push(bridges.layer);
  if (botanical.outerLayer.subPaths.length > 0) layers.push(botanical.outerLayer);
  if (botanical.veinLayer.subPaths.length > 0) layers.push(botanical.veinLayer);
  if (scrolls.layer.subPaths.length > 0) layers.push(scrolls.layer);
  if (botanical.crownLayer.subPaths.length > 0) layers.push(botanical.crownLayer);
  if (meshPicots.picotLayer.subPaths.length > 0) layers.push(meshPicots.picotLayer);
  if (botanical.cordonnetLayer.subPaths.length > 0) layers.push(botanical.cordonnetLayer);
  layers.push(skel.layer);
  if (meshPicots.eyeletCutLayer) layers.push(meshPicots.eyeletCutLayer);
  if (meshPicots.eyeletRingLayer) layers.push(meshPicots.eyeletRingLayer);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const result: GeneratedLayerSet = {
    params: { ...params },
    tileWidth,
    tileHeight,
    frame: skel.frame,
    layers,
    stats: {
      generationMs: Math.max(0, t1 - t0),
      bridgeCount: bridges.segments.length,
      scrollCount: scrolls.scrollSpines.length,
      botanicalCount: botanical.outerLayer.subPaths.length + botanical.crownLayer.subPaths.length,
      eyeletCount: meshPicots.eyeletCount,
    },
  };

  if (layerSetCache.size >= CACHE_LIMIT) {
    const oldest = layerSetCache.keys().next().value;
    if (oldest !== undefined) layerSetCache.delete(oldest);
  }
  layerSetCache.set(key, result);
  return result;
}

export function createProceduralLaceShuiNode(
  params: LaceShuiParams,
  name?: string,
): ProceduralLaceShuiNode {
  const preset = getArchetypePreset(params.archetype);
  return {
    id: createNodeId('laceshui'),
    type: 'procedural-laceshui',
    name: name ?? preset.name,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: 2,
      elevation: 0.85,
      threadRoundness: 0.92,
    }),
    params: { ...params },
  };
}

/**
 * Convert a GeneratedLayerSet into an editable root GroupNode containing 4 semantic sub-groups
 * (`[Fond] Ground Net`, `[Motif] Scrolls & Borders`, `[Motif] Primary Florals`, `[Hole] Openwork Cutouts`)
 * with explicit layerRole, knockoutBelow, knockoutGapPx, and punchThroughFond preserved on every PathNode.
 */
export function bakeLaceShuiToGroup(
  layerSet: GeneratedLayerSet,
  baseTransform = createIdentityTransform(0, 0),
  groupName?: string,
): { group: GroupNode; semanticGroups: GroupNode[]; children: PathNode[]; symbolDefs: Record<string, SymbolDef> } {
  const preset = getArchetypePreset(layerSet.params.archetype);
  const groupId = createNodeId('grp');
  const children: PathNode[] = [];
  const bakedSymbolDefs: Record<string, SymbolDef> = {};

  const makeSemanticGroup = (
    name: string,
    layerRole: 'fond' | 'motif' | 'hole',
    knockoutBelow: boolean,
    punchThroughFond: boolean,
  ): GroupNode => ({
    id: createNodeId('grp'),
    type: 'group',
    name,
    parentId: groupId,
    visible: true,
    locked: false,
    booleanOp: layerRole === 'hole' ? 'subtract' : 'add',
    layerRole,
    knockoutBelow,
    knockoutGapPx: 0,
    punchThroughFond,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({ elevation: layerRole === 'fond' ? 0.25 : 0.85 }),
    childIds: [],
    expanded: true,
  });

  const fondGroup = makeSemanticGroup('[Fond] Ground Net', 'fond', false, false);
  const scrollsBordersGroup = makeSemanticGroup('[Motif] Scrolls & Borders', 'motif', false, false);
  const floralsGroup = makeSemanticGroup('[Motif] Primary Florals', 'motif', false, false);
  const holeGroup = makeSemanticGroup('[Hole] Openwork Cutouts', 'hole', false, true);

  const cloneAnchors = (anchors: PathNode['anchors']): PathNode['anchors'] =>
    anchors.map((a) => ({
      ...a,
      id: createNodeId('anc'),
      pos: { ...a.pos },
      handleIn: { ...a.handleIn },
      handleOut: { ...a.handleOut },
    }));

  for (const sub of layerSet.layers) {
    // Handle symbol-instanced Freeform layers
    if (sub.sourceSymbolId && sub.symbolInstances && sub.symbolInstances.length > 0 && layerSet.symbolDefs?.[sub.sourceSymbolId]) {
      const sym = layerSet.symbolDefs[sub.sourceSymbolId];
      bakedSymbolDefs[sub.sourceSymbolId] = sym;
      const layerRole: 'fond' | 'motif' | 'hole' =
        sub.semanticRole ?? (sub.booleanOp === 'subtract' ? 'hole' : 'motif');
      const knockoutBelow = layerRole === 'motif' ? sub.knockoutBelow === true : false;
      const knockoutGapPx = typeof sub.knockoutGapPx === 'number' ? sub.knockoutGapPx : 0;
      const punchThroughFond =
        layerRole === 'hole'
          ? typeof sub.punchThroughFond === 'boolean'
            ? sub.punchThroughFond
            : true
          : false;
      const targetGroup =
        layerRole === 'fond'
          ? fondGroup
          : layerRole === 'hole'
            ? holeGroup
            : sub.role === 'botanical'
              ? floralsGroup
              : scrollsBordersGroup;

      sub.symbolInstances.forEach((inst, idx) => {
        const pid = createNodeId('path');
        children.push({
          id: pid,
          type: 'path',
          name: `${sub.name} ${idx + 1}`,
          parentId: targetGroup.id,
          visible: true,
          locked: false,
          booleanOp: sub.booleanOp,
          layerRole,
          knockoutBelow,
          knockoutGapPx,
          punchThroughFond,
          transform: {
            x: inst.x,
            y: inst.y,
            rotation: inst.rotation,
            scaleX: inst.scaleX,
            scaleY: inst.scaleY,
          },
          style: createDefaultStyle({
            fillEnabled: sub.fillEnabled,
            fillColor: sub.fillColor,
            fillPattern: sub.fillPattern ?? 'solid',
            fillHatchSpacing: sub.fillHatchSpacing ?? 5,
            fillHatchAngleDeg: sub.fillHatchAngleDeg ?? 45,
            fillOpacity: sub.fillOpacity ?? 1,
            strokeEnabled: sub.strokeEnabled,
            strokeColor: sub.strokeColor,
            strokeWidth: sub.strokeWidth,
            strokeAlign: sub.strokeAlign ?? 'center',
            doubleOutline: sub.doubleOutline ?? false,
            doubleOutlineGap: sub.doubleOutlineGap ?? 6,
            doubleOutlineWidth: sub.doubleOutlineWidth ?? 2.5,
            opacity: sub.opacity,
            elevation: sub.elevation,
            threadRoundness: sub.threadRoundness,
          }),
          closed: true,
          anchors: [],
          sourceSymbolId: sub.sourceSymbolId,
        });
        targetGroup.childIds.push(pid);
      });
      continue;
    }

    if (sub.subPaths.length === 0) continue;

    const layerRole: 'fond' | 'motif' | 'hole' =
      sub.semanticRole ??
      (sub.booleanOp === 'subtract'
        ? 'hole'
        : sub.role === 'mesh-picots' && sub.elevation < 0.35
          ? 'fond'
          : 'motif');
    const knockoutBelow = layerRole === 'motif' ? sub.knockoutBelow === true : false;
    const knockoutGapPx = typeof sub.knockoutGapPx === 'number' ? sub.knockoutGapPx : 0;
    const punchThroughFond =
      layerRole === 'hole'
        ? typeof sub.punchThroughFond === 'boolean'
          ? sub.punchThroughFond
          : true
        : false;

    const targetGroup =
      layerRole === 'fond'
        ? fondGroup
        : layerRole === 'hole'
          ? holeGroup
          : sub.role === 'botanical'
            ? floralsGroup
            : scrollsBordersGroup;

    // Emit individual PathNodes for scrolls, primary botanical petals/leaves, and subtract eyelets
    // so users can select and edit single petals, curls, or holes directly with Select / Node Edit.
    // Always split legacy V4 `L3a` primary petals; cap dense V7 scroll/hole layers to keep the Layer Panel responsive.
    const splitPerMotif =
      sub.name.startsWith('L3a') ||
      (sub.subPaths.length <= 36 &&
        (sub.role === 'scrolls' || sub.booleanOp === 'subtract'));

    if (splitPerMotif) {
      const baseLabel =
        sub.role === 'scrolls'
          ? 'Scroll Vine'
          : sub.booleanOp === 'subtract'
            ? 'Eyelet Cutout'
            : 'Botanical Motif';
      sub.subPaths.forEach((sp, idx) => {
        const pid = createNodeId('path');
        children.push({
          id: pid,
          type: 'path',
          name: `${baseLabel} ${idx + 1}`,
          parentId: targetGroup.id,
          visible: true,
          locked: false,
          booleanOp: sub.booleanOp,
          layerRole,
          knockoutBelow,
          knockoutGapPx,
          punchThroughFond,
          transform: createIdentityTransform(0, 0),
          style: createDefaultStyle({
            fillEnabled: sub.fillEnabled,
            fillColor: sub.fillColor,
            fillPattern: sub.fillPattern ?? 'solid',
            fillHatchSpacing: sub.fillHatchSpacing ?? 5,
            fillHatchAngleDeg: sub.fillHatchAngleDeg ?? 45,
            fillOpacity: sub.fillOpacity ?? 1,
            strokeEnabled: sub.strokeEnabled,
            strokeColor: sub.strokeColor,
            strokeWidth: sub.strokeWidth,
            strokeAlign: sub.strokeAlign ?? 'center',
            doubleOutline: sub.doubleOutline ?? false,
            doubleOutlineGap: sub.doubleOutlineGap ?? 6,
            doubleOutlineWidth: sub.doubleOutlineWidth ?? 2.5,
            opacity: sub.opacity,
            elevation: sub.elevation,
            threadRoundness: sub.threadRoundness,
          }),
          closed: sp.closed,
          anchors: cloneAnchors(sp.anchors),
        });
        targetGroup.childIds.push(pid);
      });
      continue;
    }

    const [primary, ...rest] = sub.subPaths;
    const pid = createNodeId('path');
    const pathNode: PathNode = {
      id: pid,
      type: 'path',
      name: sub.name,
      parentId: targetGroup.id,
      visible: true,
      locked: false,
      booleanOp: sub.booleanOp,
      layerRole,
      knockoutBelow,
      knockoutGapPx,
      punchThroughFond,
      transform: createIdentityTransform(0, 0),
      style: createDefaultStyle({
        fillEnabled: sub.fillEnabled,
        fillColor: sub.fillColor,
        fillPattern: sub.fillPattern ?? 'solid',
        fillHatchSpacing: sub.fillHatchSpacing ?? 5,
        fillHatchAngleDeg: sub.fillHatchAngleDeg ?? 45,
        fillOpacity: sub.fillOpacity ?? 1,
        strokeEnabled: sub.strokeEnabled,
        strokeColor: sub.strokeColor,
        strokeWidth: sub.strokeWidth,
        strokeAlign: sub.strokeAlign ?? 'center',
        doubleOutline: sub.doubleOutline ?? false,
        doubleOutlineGap: sub.doubleOutlineGap ?? 6,
        doubleOutlineWidth: sub.doubleOutlineWidth ?? 2.5,
        opacity: sub.opacity,
        elevation: sub.elevation,
        threadRoundness: sub.threadRoundness,
      }),
      closed: primary.closed,
      anchors: cloneAnchors(primary.anchors),
      subPaths:
        rest.length > 0
          ? rest.map((sp) => ({
              closed: sp.closed,
              anchors: cloneAnchors(sp.anchors),
            }))
          : undefined,
    };
    children.push(pathNode);
    targetGroup.childIds.push(pid);
  }

  const semanticGroups = [fondGroup, scrollsBordersGroup, floralsGroup, holeGroup].filter(
    (g) => g.childIds.length > 0,
  );

  const group: GroupNode = {
    id: groupId,
    type: 'group',
    name: groupName ?? `${preset.name} (Baked)`,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: false,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: { ...baseTransform },
    style: createDefaultStyle({ elevation: 0.85 }),
    childIds: semanticGroups.map((g) => g.id),
    expanded: true,
  };

  return { group, semanticGroups, children, symbolDefs: bakedSymbolDefs };
}
