import { rectClipLinesD, type PathD, type PathsD, type RectD } from 'clipper2-ts';
import type { DocumentState, SceneNode } from '../engine/document/schema';
import { flattenSubPathToPolyline } from '../engine/geometry/bezierMath';
import { expandOutlineToPath } from '../engine/geometry/offsetPath';
import {
  Clipper2BooleanSolver,
  subPathsToClipperPaths,
  type IBooleanSolver,
} from '../engine/geometry/booleanSolver';
import {
  evaluateNodeGeometry,
  flattenEvaluatedSubPaths,
} from '../engine/geometry/procedural';
import { getSymmetryMatrices, getWrapOffsets } from '../engine/geometry/symmetry';
import {
  applyMatrixToPoint,
  emptyBBox,
  expandBBoxPoint,
  getNodeWorldMatrix,
  identityMatrix,
  multiplyMatrix,
  transformBBox,
  translateMatrix,
  type BBox,
  type Mat2D,
} from '../engine/geometry/transform';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function pathsDToSvgD(paths: PathsD, closed: boolean): string {
  const parts: string[] = [];
  for (const poly of paths) {
    if (poly.length < 2) continue;
    parts.push(`M ${poly[0].x.toFixed(2)} ${poly[0].y.toFixed(2)}`);
    for (let i = 1; i < poly.length; i++) {
      parts.push(`L ${poly[i].x.toFixed(2)} ${poly[i].y.toFixed(2)}`);
    }
    if (closed) parts.push('Z');
  }
  return parts.join(' ');
}

function collectLeafNodes(doc: DocumentState): SceneNode[] {
  const leaves: SceneNode[] = [];
  const visit = (id: string) => {
    const n = doc.nodes[id];
    if (!n || !n.visible) return;
    if (n.type === 'group') {
      for (const cid of n.childIds) visit(cid);
    } else {
      leaves.push(n);
    }
  };
  for (const rid of doc.rootIds) visit(rid);
  return leaves;
}

/**
 * Flattens all symmetry matrices, 9-cell wrap-around offsets, procedural lace
 * generators, and Clipper2 Boolean operations, then clips everything cleanly to
 * Master Tile [0, 0, tileWidth, tileHeight] (SPEC.md Milestone 4).
 */
export function exportCleanClippedSvg(
  doc: DocumentState,
  solver: IBooleanSolver = new Clipper2BooleanSolver(),
): string {
  const W = doc.tileWidth;
  const H = doc.tileHeight;
  const tileBox: BBox = { minX: 0, minY: 0, maxX: W, maxY: H };
  const tileRectD: RectD = { left: 0, top: 0, right: W, bottom: H };
  const symMatrices = getSymmetryMatrices(doc.symmetry.mode, W, H);
  const leaves = collectLeafNodes(doc);

  let filledAccum: PathsD = [];
  let primaryFillColor = doc.pbr.baseColorHex || '#F5F0E6';
  const strokeElements: string[] = [];

  for (const node of leaves) {
    const geo = evaluateNodeGeometry(node, doc.nodes, W, H);
    const nodeWorld =
      node.type === 'procedural-stamp'
        ? identityMatrix()
        : getNodeWorldMatrix(node, doc.nodes);

    const strokeWidth = geo.overrideStrokeWidth ?? node.style.strokeWidth;
    const allSubPaths = flattenEvaluatedSubPaths(geo);
    let localBox = emptyBBox();
    for (const sp of allSubPaths) {
      for (const a of sp.anchors) {
        localBox = expandBBoxPoint(localBox, a.pos);
      }
    }

    if (geo.layers && geo.layers.length > 0) {
      for (const subLayer of geo.layers) {
        if (subLayer.subPaths.length === 0) continue;
        const effectiveOp =
          node.booleanOp === 'subtract' ? 'subtract' : subLayer.booleanOp;
        const layerFilled: PathsD = [];
        const layerOpenStrokes: PathsD = [];

        for (const symM of symMatrices) {
          const combined = multiplyMatrix(symM, nodeWorld);
          const symBox = transformBBox(localBox, combined);
          const wraps = getWrapOffsets(symBox, doc.symmetry.mode, W, H);
          for (const wOff of wraps) {
            const finalMat: Mat2D = multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined);
            for (const sp of subLayer.subPaths) {
              if (sp.closed && subLayer.fillEnabled) {
                layerFilled.push(...subPathsToClipperPaths([sp], finalMat, 0.4));
              } else if (subLayer.strokeEnabled && subLayer.strokeWidth > 0) {
                const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.4);
                if (pts.length >= 2) {
                  const mapped: PathD = pts.map((p) => applyMatrixToPoint(finalMat, p));
                  if (sp.closed) mapped.push({ ...mapped[0] });
                  layerOpenStrokes.push(mapped);
                }
              }
            }
          }
        }

        if (layerFilled.length > 0) {
          if (effectiveOp === 'add' && filledAccum.length === 0) {
            primaryFillColor = subLayer.fillColor;
          }
          filledAccum = solver.booleanOp(filledAccum, layerFilled, effectiveOp);
        }

        if (layerOpenStrokes.length > 0 && effectiveOp !== 'subtract') {
          const clippedLines = rectClipLinesD(tileRectD, layerOpenStrokes, 3);
          if (clippedLines.length > 0) {
            const d = pathsDToSvgD(clippedLines, false);
            if (d) {
              strokeElements.push(
                `  <path d="${d}" fill="none" stroke="${escapeXml(subLayer.strokeColor)}" stroke-width="${subLayer.strokeWidth.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${(subLayer.opacity * node.style.opacity).toFixed(2)}" />`,
              );
            }
          }
        }
      }
      continue;
    }

    const instanceFilled: PathsD = [];
    const instanceOpenStrokes: PathsD = [];

    for (const symM of symMatrices) {
      const combined = multiplyMatrix(symM, nodeWorld);
      const symBox = transformBBox(localBox, combined);
      const wraps = getWrapOffsets(symBox, doc.symmetry.mode, W, H);

      for (const wOff of wraps) {
        const finalMat: Mat2D = multiplyMatrix(translateMatrix(wOff.x, wOff.y), combined);

        if (geo.fillSubPaths && geo.fillSubPaths.length > 0 && node.style.fillEnabled) {
          instanceFilled.push(...subPathsToClipperPaths(geo.fillSubPaths, finalMat, 0.4));
        }

        if (geo.variableWidthSubPaths && geo.variableWidthSubPaths.length > 0) {
          instanceFilled.push(
            ...subPathsToClipperPaths(geo.variableWidthSubPaths, finalMat, 0.4),
          );
        }

        for (const sp of geo.subPaths) {
          if (sp.closed && node.style.fillEnabled && !geo.strokeOnly) {
            instanceFilled.push(...subPathsToClipperPaths([sp], finalMat, 0.4));
          }
          if (
            node.style.strokeEnabled &&
            strokeWidth > 0 &&
            !(sp.closed && (node.style.strokeAlign === 'outside' || node.style.strokeAlign === 'inside' || node.style.doubleOutline))
          ) {
            const pts = flattenSubPathToPolyline(sp.anchors, sp.closed, 0.4);
            if (pts.length >= 2) {
              const mapped: PathD = pts.map((p) => applyMatrixToPoint(finalMat, p));
              if (sp.closed) mapped.push({ ...mapped[0] });
              instanceOpenStrokes.push(mapped);
            }
          }
        }

        // If closed stroke uses inside/outside align or doubleOutline, convert stroke contour via expandOutlineToPath
        if (
          node.style.strokeEnabled &&
          strokeWidth > 0 &&
          (node.style.strokeAlign === 'outside' ||
            node.style.strokeAlign === 'inside' ||
            node.style.doubleOutline) &&
          node.booleanOp !== 'subtract'
        ) {
          const outlineNode = expandOutlineToPath(node, doc.nodes, W, H);
          if (outlineNode) {
            const outlineSp = [{ closed: outlineNode.closed, anchors: outlineNode.anchors }, ...(outlineNode.subPaths ?? [])];
            const symOffset = multiplyMatrix(translateMatrix(wOff.x, wOff.y), symM);
            instanceFilled.push(...subPathsToClipperPaths(outlineSp, symOffset, 0.4));
          }
        }
      }
    }

    if (instanceFilled.length > 0) {
      if (node.booleanOp === 'add' && filledAccum.length === 0) {
        primaryFillColor = node.style.fillColor;
      }
      filledAccum = solver.booleanOp(filledAccum, instanceFilled, node.booleanOp);
    }

    if (instanceOpenStrokes.length > 0 && node.booleanOp !== 'subtract') {
      const clippedLines = rectClipLinesD(tileRectD, instanceOpenStrokes, 3);
      if (clippedLines.length > 0) {
        const d = pathsDToSvgD(clippedLines, false);
        if (d) {
          strokeElements.push(
            `  <path d="${d}" fill="none" stroke="${escapeXml(node.style.strokeColor)}" stroke-width="${strokeWidth.toFixed(2)}" stroke-linecap="${node.style.strokeCap}" stroke-linejoin="${node.style.strokeJoin}" opacity="${node.style.opacity.toFixed(2)}" />`,
          );
        }
      }
    }
  }

  const clippedFill = solver.clipToRect(filledAccum, tileBox);
  const fillElements: string[] = [];
  if (clippedFill.length > 0) {
    const d = pathsDToSvgD(clippedFill, true);
    if (d) {
      fillElements.push(
        `  <path d="${d}" fill="${escapeXml(primaryFillColor)}" fill-rule="evenodd" />`,
      );
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `  <title>${escapeXml(doc.name)}</title>`,
    ...fillElements,
    ...strokeElements,
    `</svg>`,
  ].join('\n');
}
