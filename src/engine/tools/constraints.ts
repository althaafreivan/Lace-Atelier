import { createNodeId, type BezierAnchor, type Vec2 } from '../document/schema';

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

/**
 * Locks target relative to origin to exact multiples of 45 degrees:
 * - 0 / 180 deg -> exact dy === 0
 * - 90 / 270 deg -> exact dx === 0
 * - +-45 / +-135 deg -> exact |dx| === |dy|
 */
export function constrainAngle45(
  origin: Vec2,
  target: Vec2,
): { point: Vec2; angleDeg: number } {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { point: { x: origin.x, y: origin.y }, angleDeg: 0 };
  }

  const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedDeg = Math.round(rawDeg / 45) * 45;
  const normDeg = ((snappedDeg % 360) + 360) % 360;

  if (normDeg === 0 || normDeg === 180) {
    return {
      point: { x: origin.x + (normDeg === 0 ? dist : -dist), y: origin.y },
      angleDeg: normDeg,
    };
  }
  if (normDeg === 90 || normDeg === 270) {
    return {
      point: { x: origin.x, y: origin.y + (normDeg === 90 ? dist : -dist) },
      angleDeg: normDeg,
    };
  }

  // Exact 45 deg diagonal: |dx| === |dy|
  const diag = dist * Math.SQRT1_2;
  const sx = normDeg === 45 || normDeg === 315 ? 1 : -1;
  const sy = normDeg === 45 || normDeg === 135 ? 1 : -1;
  return {
    point: { x: origin.x + sx * diag, y: origin.y + sy * diag },
    angleDeg: normDeg,
  };
}

/**
 * Locks target relative to origin to exact multiples of 15 degrees
 * while preserving exact axis/diagonal coordinates at 0/45/90/etc.
 */
export function constrainAngle15(
  origin: Vec2,
  target: Vec2,
): { point: Vec2; angleDeg: number } {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { point: { x: origin.x, y: origin.y }, angleDeg: 0 };
  }
  const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedDeg = Math.round(rawDeg / 15) * 15;
  const normDeg = ((snappedDeg % 360) + 360) % 360;
  if (normDeg % 45 === 0) {
    if (normDeg === 0 || normDeg === 180) {
      return {
        point: { x: origin.x + (normDeg === 0 ? dist : -dist), y: origin.y },
        angleDeg: normDeg,
      };
    }
    if (normDeg === 90 || normDeg === 270) {
      return {
        point: { x: origin.x, y: origin.y + (normDeg === 90 ? dist : -dist) },
        angleDeg: normDeg,
      };
    }
    const diag = dist * Math.SQRT1_2;
    const sx = normDeg === 45 || normDeg === 315 ? 1 : -1;
    const sy = normDeg === 45 || normDeg === 135 ? 1 : -1;
    return {
      point: { x: origin.x + sx * diag, y: origin.y + sy * diag },
      angleDeg: normDeg,
    };
  }
  const rad = (normDeg * Math.PI) / 180;
  return {
    point: { x: origin.x + dist * Math.cos(rad), y: origin.y + dist * Math.sin(rad) },
    angleDeg: normDeg,
  };
}

/** Locks a translation delta strictly to horizontal (dy===0) or vertical (dx===0). */
export function constrainAxisMove(delta: Vec2): Vec2 {
  if (Math.abs(delta.x) >= Math.abs(delta.y)) {
    return { x: delta.x, y: 0 };
  }
  return { x: 0, y: delta.y };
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

export function buildRectAnchors(x: number, y: number, w: number, h: number): BezierAnchor[] {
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
