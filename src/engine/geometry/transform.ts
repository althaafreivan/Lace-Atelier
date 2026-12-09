import type { BezierAnchor, PathNode, SceneNode, Transform2D, Vec2 } from '../document/schema';

/**
 * 2D affine matrix in column-major Canvas2D layout:
 * [a, b, c, d, tx, ty]
 * | a  c  tx |
 * | b  d  ty |
 * | 0  0   1 |
 */
export type Mat2D = readonly [number, number, number, number, number, number];

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const IDENTITY_MATRIX: Mat2D = [1, 0, 0, 1, 0, 0];

export function identityMatrix(): Mat2D {
  return [1, 0, 0, 1, 0, 0];
}

export function translateMatrix(tx: number, ty: number): Mat2D {
  return [1, 0, 0, 1, tx, ty];
}

export function scaleMatrix(sx: number, sy: number): Mat2D {
  return [sx, 0, 0, sy, 0, 0];
}

function cleanZero(n: number): number {
  return n === 0 ? 0 : n;
}

export function rotateMatrix(rad: number): Mat2D {
  const cos = cleanZero(Math.cos(rad));
  const sin = cleanZero(Math.sin(rad));
  return [cos, sin, cleanZero(-sin), cos, 0, 0];
}

/** Multiplies m1 * m2 (applies m2 first, then m1). */
export function multiplyMatrix(m1: Mat2D, m2: Mat2D): Mat2D {
  const [a1, b1, c1, d1, tx1, ty1] = m1;
  const [a2, b2, c2, d2, tx2, ty2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * tx2 + c1 * ty2 + tx1,
    b1 * tx2 + d1 * ty2 + ty1,
  ];
}

export function invertMatrix(m: Mat2D): Mat2D | null {
  const [a, b, c, d, tx, ty] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-10) return null;
  const invDet = 1 / det;
  return [
    d * invDet,
    -b * invDet,
    -c * invDet,
    a * invDet,
    (c * ty - d * tx) * invDet,
    (b * tx - a * ty) * invDet,
  ];
}

export function applyMatrixToPoint(m: Mat2D, p: Vec2): Vec2 {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  };
}

export function applyMatrixToVector(m: Mat2D, v: Vec2): Vec2 {
  return {
    x: m[0] * v.x + m[2] * v.y,
    y: m[1] * v.x + m[3] * v.y,
  };
}

export function transform2DToMatrix(t: Transform2D): Mat2D {
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  return [
    cleanZero(cos * t.scaleX),
    cleanZero(sin * t.scaleX),
    cleanZero(-sin * t.scaleY),
    cleanZero(cos * t.scaleY),
    cleanZero(t.x),
    cleanZero(t.y),
  ];
}

export function getNodeWorldMatrix(
  node: SceneNode,
  nodes: Record<string, SceneNode>,
): Mat2D {
  let m = transform2DToMatrix(node.transform);
  let currentParentId = node.parentId;
  const visited = new Set<string>([node.id]);

  while (currentParentId && !visited.has(currentParentId)) {
    visited.add(currentParentId);
    const parent = nodes[currentParentId];
    if (!parent) break;
    m = multiplyMatrix(transform2DToMatrix(parent.transform), m);
    currentParentId = parent.parentId;
  }

  return m;
}

export function isEmptyBBox(bbox: BBox): boolean {
  return bbox.minX > bbox.maxX || bbox.minY > bbox.maxY;
}

export function emptyBBox(): BBox {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
}

export function expandBBoxPoint(bbox: BBox, p: Vec2): BBox {
  return {
    minX: Math.min(bbox.minX, p.x),
    minY: Math.min(bbox.minY, p.y),
    maxX: Math.max(bbox.maxX, p.x),
    maxY: Math.max(bbox.maxY, p.y),
  };
}

export function padBBox(bbox: BBox, pad: number): BBox {
  if (isEmptyBBox(bbox)) return bbox;
  return {
    minX: bbox.minX - pad,
    minY: bbox.minY - pad,
    maxX: bbox.maxX + pad,
    maxY: bbox.maxY + pad,
  };
}

export function bboxesIntersect(a: BBox, b: BBox): boolean {
  if (isEmptyBBox(a) || isEmptyBBox(b)) return false;
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function unionBBox(a: BBox, b: BBox): BBox {
  if (isEmptyBBox(a)) return b;
  if (isEmptyBBox(b)) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function translateBBox(bbox: BBox, dx: number, dy: number): BBox {
  if (isEmptyBBox(bbox)) return bbox;
  return {
    minX: bbox.minX + dx,
    minY: bbox.minY + dy,
    maxX: bbox.maxX + dx,
    maxY: bbox.maxY + dy,
  };
}

export function transformBBox(bbox: BBox, m: Mat2D): BBox {
  if (isEmptyBBox(bbox)) return bbox;
  const corners: Vec2[] = [
    applyMatrixToPoint(m, { x: bbox.minX, y: bbox.minY }),
    applyMatrixToPoint(m, { x: bbox.maxX, y: bbox.minY }),
    applyMatrixToPoint(m, { x: bbox.maxX, y: bbox.maxY }),
    applyMatrixToPoint(m, { x: bbox.minX, y: bbox.maxY }),
  ];
  let out = emptyBBox();
  for (const c of corners) {
    out = expandBBoxPoint(out, c);
  }
  return out;
}

function expandBBoxByAnchors(bbox: BBox, anchors: BezierAnchor[]): BBox {
  let out = bbox;
  for (const a of anchors) {
    out = expandBBoxPoint(out, a.pos);
    out = expandBBoxPoint(out, { x: a.pos.x + a.handleIn.x, y: a.pos.y + a.handleIn.y });
    out = expandBBoxPoint(out, { x: a.pos.x + a.handleOut.x, y: a.pos.y + a.handleOut.y });
  }
  return out;
}

export function computePathLocalBBox(node: PathNode): BBox {
  let bbox = expandBBoxByAnchors(emptyBBox(), node.anchors);
  if (node.subPaths) {
    for (const sp of node.subPaths) {
      bbox = expandBBoxByAnchors(bbox, sp.anchors);
    }
  }
  const strokePad = node.style.strokeEnabled ? node.style.strokeWidth * 0.5 : 0;
  return padBBox(bbox, strokePad);
}
