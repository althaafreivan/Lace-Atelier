import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type BotanicalMotifNode,
  type DocumentState,
  type PathNode,
  type PathStampNode,
  type ScallopNode,
  type SceneNode,
  type SymbolDef,
  type TulleNode,
  type Vec2,
} from '../document/schema';
import { fitClosedPolygonToBezierSubPath } from '../botanical/contourVectorizer';
import type { GeneratedSubLayer } from '../procedural/laceShui/grammarTypes';
import { generateLaceShuiLayers } from '../procedural/laceShui/laceShuiEngine';
import {
  clamp,
  flattenSubPathToPolyline,
  vecAdd,
  vecScale,
  type SubPathData,
} from './bezierMath';
import { buildArcLengthLUT, sampleUniformBySpacing } from './pathSampler';
import { applyMatrixToPoint, getNodeWorldMatrix, multiplyMatrix } from './transform';
import { expandVariableWidthSubPath } from './widthProfile';

export interface EvaluatedGeometry {
  subPaths: SubPathData[];
  /** When true, only stroke is rendered (e.g., tulle mesh or scallop border-only) */
  strokeOnly?: boolean;
  /** Separate filled body subPaths (e.g., Scallop fillBodyAbove) */
  fillSubPaths?: SubPathData[];
  /** Closed outlines expanded from variable-width stroke spines (rendered with strokeColor fill) */
  variableWidthSubPaths?: SubPathData[];
  /** Custom stroke width override if different from node.style.strokeWidth */
  overrideStrokeWidth?: number;
  /** Multi-layer evaluated output (used by ProceduralLaceShuiNode) */
  layers?: GeneratedSubLayer[];
  /** Optional symbol definitions referenced by instanced GeneratedSubLayers */
  symbolDefs?: Record<string, SymbolDef>;
  /** Optional simplified silhouette polygons used for fast instanced knockout */
  knockoutSilhouettePolys?: Vec2[][];
}

export function flattenEvaluatedSubPaths(geo: EvaluatedGeometry): SubPathData[] {
  const out: SubPathData[] = [
    ...(geo.fillSubPaths ?? []),
    ...(geo.variableWidthSubPaths ?? []),
    ...geo.subPaths,
  ];
  if (geo.layers) {
    for (const layer of geo.layers) {
      if (layer.subPaths.length > 0) {
        out.push(...layer.subPaths);
      } else if (layer.sourceSymbolId && geo.symbolDefs?.[layer.sourceSymbolId]) {
        out.push(...geo.symbolDefs[layer.sourceSymbolId].subPaths);
      }
    }
  }
  return out;
}

function makeCircleAnchors(cx: number, cy: number, r: number): BezierAnchor[] {
  const k = 0.5522847498 * r;
  return [
    {
      id: createNodeId('anc'),
      pos: { x: cx, y: cy - r },
      handleIn: { x: -k, y: 0 },
      handleOut: { x: k, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx + r, y: cy },
      handleIn: { x: 0, y: -k },
      handleOut: { x: 0, y: k },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx, y: cy + r },
      handleIn: { x: k, y: 0 },
      handleOut: { x: -k, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx - r, y: cy },
      handleIn: { x: 0, y: k },
      handleOut: { x: 0, y: -k },
      mode: 'mirrored',
    },
  ];
}

function makeLineSubPath(a: Vec2, b: Vec2): SubPathData {
  return {
    closed: false,
    anchors: [
      {
        id: createNodeId('anc'),
        pos: a,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: b,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    ],
  };
}

function buildScallopArchRow(
  archCount: number,
  tileWidth: number,
  yBaseline: number,
  archDepth: number,
  cuspSharpness: number,
): BezierAnchor[] {
  const count = Math.max(1, Math.min(16, Math.round(archCount)));
  const archW = tileWidth / count;
  const sharpness = clamp(cuspSharpness, 0, 1);

  const anchors: BezierAnchor[] = [];
  for (let i = 0; i <= count; i++) {
    const x = i * archW;
    // Cusp handle leans vertical as sharpness -> 1, horizontal as sharpness -> 0
    const horizOut = (1 - sharpness) * archW * 0.24;
    const vertOut = (0.35 + 0.55 * sharpness) * archDepth;
    anchors.push({
      id: createNodeId('anc'),
      pos: { x, y: yBaseline },
      handleIn: i === 0 ? { x: 0, y: 0 } : { x: -horizOut, y: vertOut },
      handleOut: i === count ? { x: 0, y: 0 } : { x: horizOut, y: vertOut },
      mode: 'corner',
    });

    if (i < count) {
      const peakX = (i + 0.5) * archW;
      const peakY = yBaseline + archDepth;
      const peakHandle = archW * (0.28 - 0.06 * sharpness);
      anchors.push({
        id: createNodeId('anc'),
        pos: { x: peakX, y: peakY },
        handleIn: { x: -peakHandle, y: 0 },
        handleOut: { x: peakHandle, y: 0 },
        mode: 'mirrored',
      });
    }
  }
  return anchors;
}

export function generateScallopGeometry(
  node: ScallopNode,
  tileWidth: number,
): EvaluatedGeometry {
  const {
    archCount,
    yBaseline,
    archDepth,
    cuspSharpness,
    borderWidth,
    doubleBorder,
    doubleBorderGap,
    fillBodyAbove,
  } = node.params;

  const mainArch = buildScallopArchRow(
    archCount,
    tileWidth,
    yBaseline,
    archDepth,
    cuspSharpness,
  );
  const subPaths: SubPathData[] = [{ closed: false, anchors: mainArch }];

  if (doubleBorder && doubleBorderGap > 0) {
    const innerDepth = Math.max(4, archDepth - doubleBorderGap);
    const innerBaseline = yBaseline - doubleBorderGap * 0.65;
    const innerArch = buildScallopArchRow(
      archCount,
      tileWidth,
      innerBaseline,
      innerDepth,
      cuspSharpness,
    );
    subPaths.push({ closed: false, anchors: innerArch });
  }

  const fillSubPaths: SubPathData[] = [];
  if (fillBodyAbove) {
    const bodyAnchors = mainArch.map((a) => ({
      ...a,
      id: createNodeId('anc'),
      pos: { ...a.pos },
      handleIn: { ...a.handleIn },
      handleOut: { ...a.handleOut },
    }));
    bodyAnchors.push(
      {
        id: createNodeId('anc'),
        pos: { x: tileWidth, y: 0 },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: { x: 0, y: 0 },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    );
    fillSubPaths.push({ closed: true, anchors: bodyAnchors });
  }

  return {
    subPaths,
    fillSubPaths: fillSubPaths.length > 0 ? fillSubPaths : undefined,
    strokeOnly: !fillBodyAbove,
    overrideStrokeWidth: borderWidth,
  };
}

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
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

/**
 * Exact line-segment vs polygon interior clipper.
 * Computes all intersection parameters t in [0, 1] with polygon edges,
 * sorts them, and keeps only sub-segments whose midpoint is strictly inside.
 */
export function clipSegmentExactToPolygon(
  a: Vec2,
  b: Vec2,
  poly: Vec2[] | null,
): Array<[Vec2, Vec2]> {
  if (!poly || poly.length < 3) return [[a, b]];

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ts: number[] = [0, 1];

  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p1 = poly[j];
    const p2 = poly[i];
    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;

    const qpx = p1.x - a.x;
    const qpy = p1.y - a.y;
    const t = (qpx * ey - qpy * ex) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
      ts.push(t);
    }
  }

  ts.sort((x, y) => x - y);
  const out: Array<[Vec2, Vec2]> = [];
  for (let k = 0; k < ts.length - 1; k++) {
    const t0 = ts[k];
    const t1 = ts[k + 1];
    if (t1 - t0 < 1e-5) continue;
    const tMid = (t0 + t1) * 0.5;
    const mid = { x: a.x + dx * tMid, y: a.y + dy * tMid };
    if (pointInPolygon(mid, poly)) {
      out.push([
        { x: a.x + dx * t0, y: a.y + dy * t0 },
        { x: a.x + dx * t1, y: a.y + dy * t1 },
      ]);
    }
  }
  return out;
}

export function generateTulleGeometry(
  node: TulleNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
): EvaluatedGeometry {
  const { pattern, cellSize, threadWidth, rotationDeg, clipPathId } = node.params;
  const size = clamp(cellSize, 8, 128);
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = tileWidth * 0.5;
  const cy = tileHeight * 0.5;

  const rotatePt = (p: Vec2): Vec2 => {
    if (Math.abs(rad) < 1e-6) return p;
    const dx = p.x - cx;
    const dy = p.y - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  };

  let clipPoly: Vec2[] | null = null;
  if (clipPathId) {
    const clipNode = allNodes[clipPathId];
    if (clipNode && clipNode.type === 'path' && clipNode.anchors.length >= 3) {
      const worldMat = getNodeWorldMatrix(clipNode, allNodes);
      const localPoly = flattenSubPathToPolyline(clipNode.anchors, clipNode.closed, 1.5);
      clipPoly = localPoly.map((p) => applyMatrixToPoint(worldMat, p));
    }
  }

  const subPaths: SubPathData[] = [];
  const pad = Math.max(tileWidth, tileHeight) * 0.35;
  const minX = -pad;
  const maxX = tileWidth + pad;
  const minY = -pad;
  const maxY = tileHeight + pad;

  const pushSeg = (pA: Vec2, pB: Vec2) => {
    const ra = rotatePt(pA);
    const rb = rotatePt(pB);
    const segments = clipSegmentExactToPolygon(ra, rb, clipPoly);
    for (const [sa, sb] of segments) {
      subPaths.push(makeLineSubPath(sa, sb));
    }
  };

  if (pattern === 'square') {
    for (let x = minX; x <= maxX; x += size) {
      for (let y = minY; y < maxY; y += size) {
        pushSeg({ x, y }, { x, y: y + size });
      }
    }
    for (let y = minY; y <= maxY; y += size) {
      for (let x = minX; x < maxX; x += size) {
        pushSeg({ x, y }, { x: x + size, y });
      }
    }
  } else if (pattern === 'diamond') {
    const stepX = size;
    const stepY = size * 0.65;
    const cols = Math.ceil((maxX - minX) / stepX);
    const rows = Math.ceil((maxY - minY) / stepY);
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = minX + c * stepX;
        const y = minY + r * stepY;
        pushSeg({ x, y }, { x: x + stepX, y: y + stepY });
        pushSeg({ x: x + stepX, y }, { x, y: y + stepY });
      }
    }
  } else {
    // 'hex' honeycomb lattice
    const r = size * 0.5;
    const dx = 1.5 * r;
    const dy = Math.sqrt(3) * r;
    const cols = Math.ceil((maxX - minX) / dx) + 2;
    const rows = Math.ceil((maxY - minY) / dy) + 2;

    for (let col = -1; col <= cols; col++) {
      const centerX = minX + col * dx;
      const yOffset = (col & 1) !== 0 ? dy * 0.5 : 0;
      for (let row = -1; row <= rows; row++) {
        const centerY = minY + row * dy + yOffset;
        const v0 = { x: centerX + r, y: centerY };
        const v1 = { x: centerX + r * 0.5, y: centerY + dy * 0.5 };
        const v2 = { x: centerX - r * 0.5, y: centerY + dy * 0.5 };
        const v3 = { x: centerX - r, y: centerY };
        // Emit 3 unique edges per hex cell to avoid double-drawing shared struts
        pushSeg(v0, v1);
        pushSeg(v1, v2);
        pushSeg(v2, v3);
      }
    }
  }

  return {
    subPaths,
    strokeOnly: true,
    overrideStrokeWidth: threadWidth,
  };
}

function buildStampGlyph(
  kind: PathStampNode['params']['stampKind'],
  size: number,
  customPaths?: SubPathData[],
): SubPathData[] {
  const half = size * 0.5;
  if (kind === 'custom-svg' && customPaths && customPaths.length > 0) {
    return customPaths.map((sp) => ({
      closed: sp.closed,
      anchors: sp.anchors.map((a) => ({
        ...a,
        id: createNodeId('anc'),
        pos: vecScale(a.pos, size * 0.05),
        handleIn: vecScale(a.handleIn, size * 0.05),
        handleOut: vecScale(a.handleOut, size * 0.05),
      })),
    }));
  }

  if (kind === 'pearl') {
    return [{ closed: true, anchors: makeCircleAnchors(0, 0, half) }];
  }

  if (kind === 'eyelet') {
    const outer = makeCircleAnchors(0, 0, half);
    const inner = makeCircleAnchors(0, 0, half * 0.45).reverse();
    return [
      { closed: true, anchors: outer },
      { closed: true, anchors: inner },
    ];
  }

  // 'picot' teardrop loop pointing along +Y normal
  return [
    {
      closed: true,
      anchors: [
        {
          id: createNodeId('anc'),
          pos: { x: -half * 0.45, y: 0 },
          handleIn: { x: 0, y: 0 },
          handleOut: { x: -half * 0.45, y: size * 0.85 },
          mode: 'corner',
        },
        {
          id: createNodeId('anc'),
          pos: { x: 0, y: size },
          handleIn: { x: -half * 0.5, y: 0 },
          handleOut: { x: half * 0.5, y: 0 },
          mode: 'mirrored',
        },
        {
          id: createNodeId('anc'),
          pos: { x: half * 0.45, y: 0 },
          handleIn: { x: half * 0.45, y: size * 0.85 },
          handleOut: { x: 0, y: 0 },
          mode: 'corner',
        },
      ],
    },
  ];
}

export function generatePathStampGeometry(
  node: PathStampNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
): EvaluatedGeometry {
  const target = allNodes[node.params.targetPathId];
  if (!target) {
    return { subPaths: [] };
  }

  let targetSubPaths: SubPathData[] = [];
  if (target.type === 'path') {
    targetSubPaths = [{ closed: target.closed, anchors: target.anchors }, ...(target.subPaths ?? [])];
  } else if (target.type === 'procedural-scallop') {
    const outer = generateScallopGeometry(target, tileWidth).subPaths[0];
    targetSubPaths = outer ? [outer] : [];
  } else {
    return { subPaths: [] };
  }

  const targetWorldMat = getNodeWorldMatrix(target, allNodes);
  const {
    spacing,
    stampSize,
    normalOffset,
    alignToTangent,
    scaleTaperEnds,
    alternateFlip,
    stampKind,
    customStampPaths,
  } = node.params;

  const safeSpacing = Math.max(4, spacing);
  const subPaths: SubPathData[] = [];
  const baseGlyph = buildStampGlyph(stampKind, stampSize, customStampPaths);

  for (const sp of targetSubPaths) {
    if (sp.anchors.length < 2) continue;
    // Transform target anchors into tile space
    const transformedAnchors: BezierAnchor[] = sp.anchors.map((a) => {
      const pos = applyMatrixToPoint(targetWorldMat, a.pos);
      const hInAbs = applyMatrixToPoint(targetWorldMat, vecAdd(a.pos, a.handleIn));
      const hOutAbs = applyMatrixToPoint(targetWorldMat, vecAdd(a.pos, a.handleOut));
      return {
        ...a,
        pos,
        handleIn: { x: hInAbs.x - pos.x, y: hInAbs.y - pos.y },
        handleOut: { x: hOutAbs.x - pos.x, y: hOutAbs.y - pos.y },
      };
    });

    const lut = buildArcLengthLUT(transformedAnchors, sp.closed, 32);
    const samples = sampleUniformBySpacing(lut, safeSpacing, true);
    const totalLen = Math.max(1e-5, lut.totalLength);

    samples.forEach((sample, idx) => {
      const normU = sample.arcLength / totalLen;
      const edgeDist = Math.min(normU, 1 - normU) * 2; // 0 at ends, 1 at center
      const taper = sp.closed
        ? 1
        : 1 - clamp(scaleTaperEnds, 0, 1) * (1 - edgeDist);
      const flip = alternateFlip && idx % 2 === 1 ? -1 : 1;

      const angle = alignToTangent
        ? Math.atan2(sample.tangent.y, sample.tangent.x)
        : 0;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const cx = sample.pos.x + sample.normal.x * normalOffset * flip;
      const cy = sample.pos.y + sample.normal.y * normalOffset * flip;

      // Local glyph transform matrix: translate(cx, cy) * rotate(angle) * scale(taper, taper * flip)
      const m = multiplyMatrix(
        [1, 0, 0, 1, cx, cy],
        [
          cos * taper,
          sin * taper,
          -sin * taper * flip,
          cos * taper * flip,
          0,
          0,
        ],
      );

      for (const glyphSp of baseGlyph) {
        const mappedAnchors: BezierAnchor[] = glyphSp.anchors.map((ga) => {
          const p = applyMatrixToPoint(m, ga.pos);
          const inPt = applyMatrixToPoint(m, vecAdd(ga.pos, ga.handleIn));
          const outPt = applyMatrixToPoint(m, vecAdd(ga.pos, ga.handleOut));
          return {
            ...ga,
            id: createNodeId('anc'),
            pos: p,
            handleIn: { x: inPt.x - p.x, y: inPt.y - p.y },
            handleOut: { x: outPt.x - p.x, y: outPt.y - p.y },
          };
        });
        subPaths.push({ closed: glyphSp.closed, anchors: mappedAnchors });
      }
    });
  }

  void tileHeight;
  return { subPaths };
}

export function evaluateNodeGeometry(
  node: SceneNode,
  allNodes: Record<string, SceneNode>,
  tileWidth: number,
  tileHeight: number,
  symbolDefs?: Record<string, SymbolDef>,
): EvaluatedGeometry {
  switch (node.type) {
    case 'path': {
      if (node.sourceSymbolId && symbolDefs && symbolDefs[node.sourceSymbolId]) {
        const sym = symbolDefs[node.sourceSymbolId];
        return {
          subPaths: sym.subPaths,
          knockoutSilhouettePolys: sym.silhouette,
        };
      }
      const baseSubPaths: SubPathData[] = [
        { closed: node.closed, anchors: node.anchors },
        ...(node.subPaths ?? []),
      ];
      if (node.widthProfile && node.widthProfile.length > 0 && node.style.strokeEnabled) {
        const variableWidthSubPaths: SubPathData[] = [];
        for (const sp of baseSubPaths) {
          const expanded = expandVariableWidthSubPath(
            sp,
            node.widthProfile,
            node.style.strokeWidth,
          );
          if (expanded) variableWidthSubPaths.push(expanded);
        }
        return {
          subPaths: baseSubPaths,
          variableWidthSubPaths,
          overrideStrokeWidth: 0,
        };
      }
      return { subPaths: baseSubPaths };
    }
    case 'procedural-scallop':
      return generateScallopGeometry(node, tileWidth);
    case 'procedural-tulle':
      return generateTulleGeometry(node, allNodes, tileWidth, tileHeight);
    case 'procedural-stamp':
      return generatePathStampGeometry(node, allNodes, tileWidth, tileHeight);
    case 'procedural-laceshui': {
      const layerSet = generateLaceShuiLayers(node.params, tileWidth, tileHeight);
      return {
        subPaths: [],
        layers: layerSet.layers,
        symbolDefs: layerSet.symbolDefs,
      };
    }
    case 'botanical-motif': {
      return {
        subPaths: [],
        layers: buildBotanicalMotifSubLayers(node),
      };
    }
    case 'group':
      return { subPaths: [] };
  }
}

function buildBotanicalMotifSubLayers(node: BotanicalMotifNode): GeneratedSubLayer[] {
  if (node.cachedVectorLayers && node.cachedVectorLayers.length > 0) {
    return node.cachedVectorLayers;
  }
  const polys: Vec2[][] =
    node.cachedSilhouettePolygon && node.cachedSilhouettePolygon.length > 0
      ? node.cachedSilhouettePolygon
      : [
          [
            { x: 0, y: 0 },
            { x: node.width, y: 0 },
            { x: node.width, y: node.height },
            { x: 0, y: node.height },
          ],
        ];
  const subPaths = polys.map((p) => fitClosedPolygonToBezierSubPath(p, 0.2));
  return [
    {
      id: `${node.id}_sil`,
      name: `${node.name} Silhouette`,
      role: 'botanical',
      booleanOp: node.booleanOp,
      semanticRole: node.layerRole ?? 'motif',
      knockoutBelow: node.knockoutBelow ?? true,
      knockoutGapPx: node.knockoutGapPx ?? 0,
      punchThroughFond: node.punchThroughFond ?? false,
      elevation: node.style.elevation,
      threadRoundness: node.style.threadRoundness,
      fillEnabled: node.style.fillEnabled,
      fillColor: node.style.fillColor,
      fillOpacity: node.style.fillOpacity,
      strokeEnabled: node.style.strokeEnabled,
      strokeColor: node.style.strokeColor,
      strokeWidth: node.style.strokeWidth,
      opacity: 1,
      subPaths,
    },
  ];
}

export function createDefaultScallopNode(_tileWidth: number, tileHeight: number): ScallopNode {
  return {
    id: createNodeId('scallop'),
    type: 'procedural-scallop',
    name: 'Scallop Trim Arch',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      strokeEnabled: true,
      strokeWidth: 8,
      elevation: 0.85,
    }),
    params: {
      archCount: 4,
      yBaseline: tileHeight * 0.65,
      archDepth: tileHeight * 0.22,
      cuspSharpness: 0.65,
      borderWidth: 10,
      doubleBorder: true,
      doubleBorderGap: 18,
      fillBodyAbove: true,
    },
  };
}

export function createDefaultTulleNode(clipPathId: string | null = null): TulleNode {
  return {
    id: createNodeId('tulle'),
    type: 'procedural-tulle',
    name: 'Hex Tulle Netting',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'fond',
    knockoutBelow: false,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: false,
      strokeEnabled: true,
      strokeWidth: 2.2,
      elevation: 0.35,
      threadRoundness: 0.9,
    }),
    params: {
      pattern: 'hex',
      cellSize: 28,
      threadWidth: 2.2,
      rotationDeg: 0,
      clipPathId,
    },
  };
}

export function createDefaultPathStampNode(targetPathId: string): PathStampNode {
  return {
    id: createNodeId('stamp'),
    type: 'procedural-stamp',
    name: 'Picot Edge Trim',
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    layerRole: 'motif',
    knockoutBelow: true,
    knockoutGapPx: 0,
    punchThroughFond: false,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle({
      fillEnabled: true,
      strokeEnabled: true,
      strokeWidth: 2,
      elevation: 0.8,
    }),
    params: {
      targetPathId,
      stampKind: 'picot',
      spacing: 28,
      stampSize: 16,
      normalOffset: 2,
      alignToTangent: true,
      scaleTaperEnds: 0,
      alternateFlip: false,
    },
  };
}

export function convertProceduralToPathNode(
  node: ScallopNode | TulleNode | PathStampNode,
  doc: DocumentState,
): PathNode {
  const evalGeo = evaluateNodeGeometry(node, doc.nodes, doc.tileWidth, doc.tileHeight, doc.symbolDefs);
  const allSubPaths = [
    ...(evalGeo.fillSubPaths ?? []),
    ...evalGeo.subPaths,
  ];
  const primary = allSubPaths[0] ?? { closed: false, anchors: [] };
  return {
    id: createNodeId('path'),
    type: 'path',
    name: `${node.name} (Baked)`,
    parentId: node.parentId,
    visible: node.visible,
    locked: node.locked,
    booleanOp: node.booleanOp,
    transform: { ...node.transform },
    style: {
      ...node.style,
      fillEnabled: evalGeo.strokeOnly ? false : node.style.fillEnabled,
      strokeWidth: evalGeo.overrideStrokeWidth ?? node.style.strokeWidth,
    },
    closed: primary.closed,
    anchors: primary.anchors,
    subPaths: allSubPaths.length > 1 ? allSubPaths.slice(1) : undefined,
  };
}
