import { type PathsD } from 'clipper2-ts';
import type { DocumentState, SceneNode } from '../engine/document/schema';
import {
  bakeTopDownKnockout,
  Clipper2BooleanSolver,
  type IBooleanSolver,
} from '../engine/geometry/booleanSolver';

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

/**
 * Flattens symmetry matrices, wrap-around offsets, procedural generators, and
 * Top-Down Cumulative Semantic Knockout (`Fond` -> `Motif` -> `Hole`), then
 * clips every vector contour cleanly to Master Tile `[0, 0, tileWidth, tileHeight]`.
 */
export function exportCleanClippedSvg(
  doc: DocumentState,
  solver: IBooleanSolver = new Clipper2BooleanSolver(),
): string {
  const W = doc.tileWidth;
  const H = doc.tileHeight;
  const rootNodes: SceneNode[] = doc.rootIds
    .map((id) => doc.nodes[id])
    .filter((n): n is SceneNode => Boolean(n && n.visible));

  const baked = bakeTopDownKnockout({
    nodes: rootNodes,
    allNodes: doc.nodes,
    symbolDefs: doc.symbolDefs,
    tileWidth: W,
    tileHeight: H,
    symmetryMode: doc.symmetry.mode,
    applySymmetryWrap: true,
    clipToTile: true,
    computeCombined: false,
    solver,
  });

  const fillElements: string[] = [];
  for (const layer of baked.layers) {
    if (layer.paths.length === 0) continue;
    const d = pathsDToSvgD(layer.paths, true);
    if (!d) continue;
    const color = layer.color || doc.pbr.baseColorHex || '#F5F0E6';
    const opAttr = layer.opacity < 0.995 ? ` opacity="${layer.opacity.toFixed(2)}"` : '';
    fillElements.push(
      `  <path data-role="${layer.role}" d="${d}" fill="${escapeXml(color)}" fill-rule="evenodd"${opAttr} />`,
    );
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `  <title>${escapeXml(doc.name)}</title>`,
    ...fillElements,
    `</svg>`,
  ].join('\n');
}
