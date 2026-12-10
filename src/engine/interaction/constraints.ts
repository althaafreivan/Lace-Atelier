import {
  createNodeId,
  type BezierAnchor,
  type SymmetryMode,
  type Vec2,
} from '../document/schema';

export interface ModifierState {
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  meta: boolean;
  space: boolean;
}

export function createEmptyModifiers(): ModifierState {
  return {
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    space: false,
  };
}

function getExactCosSin(normDeg: number): { cos: number; sin: number } {
  switch (normDeg) {
    case 0:
      return { cos: 1, sin: 0 };
    case 45:
      return { cos: Math.SQRT1_2, sin: Math.SQRT1_2 };
    case 90:
      return { cos: 0, sin: 1 };
    case 135:
      return { cos: -Math.SQRT1_2, sin: Math.SQRT1_2 };
    case 180:
      return { cos: -1, sin: 0 };
    case 225:
      return { cos: -Math.SQRT1_2, sin: -Math.SQRT1_2 };
    case 270:
      return { cos: 0, sin: -1 };
    case 315:
      return { cos: Math.SQRT1_2, sin: -Math.SQRT1_2 };
    default: {
      const rad = (normDeg * Math.PI) / 180;
      return { cos: Math.cos(rad), sin: Math.sin(rad) };
    }
  }
}

/**
 * Universal Directional & Angle Lock formula (SPEC_V2_OVERHAUL.md §A.1.1):
 *   theta = atan2(y - y0, x - x0)
 *   theta_s = round(theta / deltaTheta) * deltaTheta
 *   r = (x - x0) * cos(theta_s) + (y - y0) * sin(theta_s)
 *   p_locked = (x0 + r * cos(theta_s), y0 + r * sin(theta_s))
 */
export function projectDirectionalLock(
  origin: Vec2,
  target: Vec2,
  stepDeg: number,
): { point: Vec2; angleDeg: number } {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { point: { x: origin.x, y: origin.y }, angleDeg: 0 };
  }

  const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedDeg = Math.round(rawDeg / stepDeg) * stepDeg;
  const normDeg = ((snappedDeg % 360) + 360) % 360;
  const { cos, sin } = getExactCosSin(normDeg);
  const r = dx * cos + dy * sin;

  return {
    point: {
      x: origin.x + r * cos,
      y: origin.y + r * sin,
    },
    angleDeg: normDeg,
  };
}

/** Locks target relative to origin to exact 45 deg increments (0/45/90/...). */
export function constrainAngle45(
  origin: Vec2,
  target: Vec2,
): { point: Vec2; angleDeg: number } {
  return projectDirectionalLock(origin, target, 45);
}

/** Locks target relative to origin to exact 15 deg increments (rotation & fine angle). */
export function constrainAngle15(
  origin: Vec2,
  target: Vec2,
): { point: Vec2; angleDeg: number } {
  return projectDirectionalLock(origin, target, 15);
}

/** Locks a translation delta strictly onto 0/45/90/135 deg axes via Shift projection. */
export function constrainMove45(delta: Vec2): Vec2 {
  return projectDirectionalLock({ x: 0, y: 0 }, delta, 45).point;
}

/** Locks a translation delta strictly to horizontal (dy === 0) or vertical (dx === 0). */
export function constrainAxisMove(delta: Vec2): Vec2 {
  if (Math.abs(delta.x) >= Math.abs(delta.y)) {
    return { x: delta.x, y: 0 };
  }
  return { x: 0, y: delta.y };
}

export interface SymmetryTangentLockResult {
  handle: Vec2;
  locked: boolean;
  axisKind: 'vertical-mirror' | 'horizontal-mirror' | null;
}

/**
 * Symmetry Tangent Lock (SPEC_V2_OVERHAUL.md §A.1.4):
 * When an anchor lies within < 1px of a symmetry mirror axis / seam border and
 * the handle vector is within +-10 deg of perpendicular to that axis, snap
 * handle.y = 0 (or handle.x = 0) so mirror joins stay G1 smooth without cusps.
 */
export function applySymmetryTangentLock(
  anchorPos: Vec2,
  handle: Vec2,
  symmetryMode: SymmetryMode,
  tileWidth: number,
  tileHeight: number,
): SymmetryTangentLockResult {
  const len = Math.hypot(handle.x, handle.y);
  if (len < 1e-4) {
    return { handle: { ...handle }, locked: false, axisKind: null };
  }

  const maxSin10Deg = Math.sin((10 * Math.PI) / 180);

  const verticalAxes: number[] = [];
  if (symmetryMode !== 'none') {
    verticalAxes.push(0, tileWidth);
  }
  if (
    symmetryMode === 'frieze-p1m1' ||
    symmetryMode === 'wall-p2mm' ||
    symmetryMode === 'wall-p4m'
  ) {
    verticalAxes.push(tileWidth * 0.5);
  }

  const nearVerticalAxis = verticalAxes.some((ax) => Math.abs(anchorPos.x - ax) < 1.0);
  if (nearVerticalAxis && Math.abs(handle.y) / len <= maxSin10Deg) {
    return {
      handle: { x: handle.x, y: 0 },
      locked: true,
      axisKind: 'vertical-mirror',
    };
  }

  const horizontalAxes: number[] = [];
  if (symmetryMode === 'wall-p2mm' || symmetryMode === 'wall-p4m') {
    horizontalAxes.push(tileHeight * 0.5);
  }
  if (symmetryMode.startsWith('wall-')) {
    horizontalAxes.push(0, tileHeight);
  }

  const nearHorizontalAxis = horizontalAxes.some((ay) => Math.abs(anchorPos.y - ay) < 1.0);
  if (nearHorizontalAxis && Math.abs(handle.x) / len <= maxSin10Deg) {
    return {
      handle: { x: 0, y: handle.y },
      locked: true,
      axisKind: 'horizontal-mirror',
    };
  }

  return { handle: { ...handle }, locked: false, axisKind: null };
}

export interface PrimitiveBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * Computes exact axis-aligned primitive bounds from drag start & current cursor,
 * supporting Shift (square/circle: width === height) and Alt (draw from center).
 */
export function computePrimitiveBounds(
  start: Vec2,
  current: Vec2,
  shiftKey: boolean,
  altKey: boolean,
): PrimitiveBounds {
  let dx = current.x - start.x;
  let dy = current.y - start.y;

  if (shiftKey) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx >= 0 ? 1 : -1) * side;
    dy = (dy >= 0 ? 1 : -1) * side;
  }

  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;

  if (altKey) {
    x0 = start.x - dx;
    y0 = start.y - dy;
    x1 = start.x + dx;
    y1 = start.y + dy;
  } else {
    x0 = start.x;
    y0 = start.y;
    x1 = start.x + dx;
    y1 = start.y + dy;
  }

  const minX = Math.min(x0, x1);
  const minY = Math.min(y0, y1);
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  const rx = width * 0.5;
  const ry = height * 0.5;
  return {
    x: minX,
    y: minY,
    width,
    height,
    cx: minX + rx,
    cy: minY + ry,
    rx,
    ry,
  };
}

export function buildLineAnchors(a: Vec2, b: Vec2): BezierAnchor[] {
  return [
    {
      id: createNodeId('anc'),
      pos: { x: a.x, y: a.y },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    },
    {
      id: createNodeId('anc'),
      pos: { x: b.x, y: b.y },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    },
  ];
}

export function buildRectAnchors(
  x: number,
  y: number,
  w: number,
  h: number,
  cornerRadius = 0,
): BezierAnchor[] {
  const r = Math.max(0, Math.min(cornerRadius, w * 0.5, h * 0.5));
  if (r < 0.5) {
    return [
      {
        id: createNodeId('anc'),
        pos: { x, y },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: { x: x + w, y },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: { x: x + w, y: y + h },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
      {
        id: createNodeId('anc'),
        pos: { x, y: y + h },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      },
    ];
  }

  const k = 0.5522847498 * r;
  return [
    {
      id: createNodeId('anc'),
      pos: { x: x + r, y },
      handleIn: { x: -k, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + w - r, y },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: k, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + w, y: y + r },
      handleIn: { x: 0, y: -k },
      handleOut: { x: 0, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + w, y: y + h - r },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: k },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + w - r, y: y + h },
      handleIn: { x: k, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + r, y: y + h },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: -k, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x, y: y + h - r },
      handleIn: { x: 0, y: k },
      handleOut: { x: 0, y: 0 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x, y: y + r },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: -k },
      mode: 'asymmetric',
    },
  ];
}

export function buildEllipseAnchors(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): BezierAnchor[] {
  const k = 0.5522847498;
  return [
    {
      id: createNodeId('anc'),
      pos: { x: cx, y: cy - ry },
      handleIn: { x: -rx * k, y: 0 },
      handleOut: { x: rx * k, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx + rx, y: cy },
      handleIn: { x: 0, y: -ry * k },
      handleOut: { x: 0, y: ry * k },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx, y: cy + ry },
      handleIn: { x: rx * k, y: 0 },
      handleOut: { x: -rx * k, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx - rx, y: cy },
      handleIn: { x: 0, y: ry * k },
      handleOut: { x: 0, y: -ry * k },
      mode: 'mirrored',
    },
  ];
}

/**
 * Generates a symmetric 4-anchor Bezier lace petal / teardrop inside `bounds`:
 * sharp cusp base at bottom (cx, y + h), smooth rounded crown at top (cx, y).
 */
export function buildPetalAnchors(
  x: number,
  y: number,
  w: number,
  h: number,
): BezierAnchor[] {
  const cx = x + w * 0.5;
  const rx = w * 0.5;
  const bellyY = y + h * 0.4;
  return [
    {
      id: createNodeId('anc'),
      pos: { x: cx, y },
      handleIn: { x: -rx * 0.62, y: 0 },
      handleOut: { x: rx * 0.62, y: 0 },
      mode: 'mirrored',
    },
    {
      id: createNodeId('anc'),
      pos: { x: x + w, y: bellyY },
      handleIn: { x: 0, y: -h * 0.24 },
      handleOut: { x: 0, y: h * 0.28 },
      mode: 'asymmetric',
    },
    {
      id: createNodeId('anc'),
      pos: { x: cx, y: y + h },
      handleIn: { x: rx * 0.32, y: -h * 0.14 },
      handleOut: { x: -rx * 0.32, y: -h * 0.14 },
      mode: 'corner',
    },
    {
      id: createNodeId('anc'),
      pos: { x, y: bellyY },
      handleIn: { x: 0, y: h * 0.28 },
      handleOut: { x: 0, y: -h * 0.24 },
      mode: 'asymmetric',
    },
  ];
}
