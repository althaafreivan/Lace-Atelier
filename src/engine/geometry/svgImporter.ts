import {
  createDefaultStyle,
  createIdentityTransform,
  createNodeId,
  type BezierAnchor,
  type GroupNode,
  type NodeStyle,
  type PathNode,
  type Vec2,
} from '../document/schema';
import { type SubPathData, vecAdd, vecSub } from './bezierMath';
import {
  applyMatrixToPoint,
  emptyBBox,
  expandBBoxPoint,
  identityMatrix,
  isEmptyBBox,
  multiplyMatrix,
  rotateMatrix,
  scaleMatrix,
  translateMatrix,
  type BBox,
  type Mat2D,
} from './transform';

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return attrs;
}

function parseXmlElements(svgText: string): XmlNode | null {
  const cleaned = svgText
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const tagRe = /<\/?([a-zA-Z_:][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>/g;

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(cleaned)) !== null) {
    const full = m[0];
    const tag = m[1].toLowerCase();
    const attrRaw = m[2] ?? '';
    const selfClose = m[3] === '/';

    if (full.startsWith('</')) {
      if (stack.length > 0 && stack[stack.length - 1].tag === tag) {
        stack.pop();
      }
      continue;
    }

    const node: XmlNode = {
      tag,
      attrs: parseAttributes(attrRaw),
      children: [],
    };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (!root || tag === 'svg') {
      root = node;
    }

    if (!selfClose) {
      stack.push(node);
    }
  }

  return root;
}

export function parseSvgTransform(raw?: string): Mat2D {
  if (!raw || !raw.trim()) return identityMatrix();
  let result = identityMatrix();
  const fnRe = /(matrix|translate|scale|rotate|skewx|skewy)\s*\(([^)]*)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = fnRe.exec(raw)) !== null) {
    const fn = m[1].toLowerCase();
    const nums = m[2]
      .trim()
      .split(/[\s,]+/)
      .filter((s) => s.length > 0)
      .map(Number)
      .filter((n) => Number.isFinite(n));

    let mat: Mat2D = identityMatrix();
    if (fn === 'matrix' && nums.length >= 6) {
      mat = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    } else if (fn === 'translate' && nums.length >= 1) {
      mat = translateMatrix(nums[0], nums[1] ?? 0);
    } else if (fn === 'scale' && nums.length >= 1) {
      mat = scaleMatrix(nums[0], nums[1] ?? nums[0]);
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      if (nums.length >= 3) {
        mat = multiplyMatrix(
          translateMatrix(nums[1], nums[2]),
          multiplyMatrix(rotateMatrix(rad), translateMatrix(-nums[1], -nums[2])),
        );
      } else {
        mat = rotateMatrix(rad);
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      mat = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      mat = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    result = multiplyMatrix(result, mat);
  }
  return result;
}

function parseStyleString(styleAttr?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!styleAttr) return out;
  for (const part of styleAttr.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function resolveStyle(attrs: Record<string, string>, inherited: NodeStyle): NodeStyle {
  const css = parseStyleString(attrs.style);
  const fill = css.fill ?? attrs.fill;
  const stroke = css.stroke ?? attrs.stroke;
  const strokeWidthRaw = css['stroke-width'] ?? attrs['stroke-width'];
  const opacityRaw = css.opacity ?? attrs.opacity;

  const next: NodeStyle = { ...inherited };
  if (fill !== undefined) {
    if (fill === 'none' || fill === 'transparent') {
      next.fillEnabled = false;
    } else if (!fill.startsWith('url(')) {
      next.fillEnabled = true;
      next.fillColor = fill;
    }
  }
  if (stroke !== undefined) {
    if (stroke === 'none' || stroke === 'transparent') {
      next.strokeEnabled = false;
    } else if (!stroke.startsWith('url(')) {
      next.strokeEnabled = true;
      next.strokeColor = stroke;
    }
  }
  if (strokeWidthRaw !== undefined) {
    const w = parseFloat(strokeWidthRaw);
    if (Number.isFinite(w) && w >= 0) {
      next.strokeWidth = w;
    }
  }
  if (opacityRaw !== undefined) {
    const o = parseFloat(opacityRaw);
    if (Number.isFinite(o)) {
      next.opacity = Math.max(0, Math.min(1, o));
    }
  }
  return next;
}

/**
 * W3C SVG 1.1 Implementation Notes F.6.5 / F.6.6:
 * Converts an Elliptical Arc segment (rx, ry, phiDeg, largeArc, sweep) from p0 to p1
 * into 1..4 Cubic Bezier curve segments [c1, c2, end].
 */
export function svgArcToCubicSegments(
  p0: Vec2,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: boolean,
  sweepFlag: boolean,
  p1: Vec2,
): Array<{ c1: Vec2; c2: Vec2; end: Vec2 }> {
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-9) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-9 || ry < 1e-9) {
    return [{ c1: p0, c2: p1, end: p1 }];
  }

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  // Step 1: Compute (x1', y1')
  const dx2 = (p0.x - p1.x) * 0.5;
  const dy2 = (p0.y - p1.y) * 0.5;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  // Ensure radii are large enough
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  // Step 2: Compute (cx', cy')
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2);
  const den = rx2 * y1p2 + ry2 * x1p2;
  const factor = den < 1e-12 ? 0 : Math.sqrt(num / den) * (largeArcFlag === sweepFlag ? -1 : 1);
  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);

  // Step 3: Compute center (cx, cy)
  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) * 0.5;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) * 0.5;

  const vectorAngle = (ux: number, uy: number, vx: number, vy: number): number => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const cosA = Math.max(-1, Math.min(1, dot / Math.max(1e-12, len)));
    return sign * Math.acos(cosA);
  };

  // Step 4: Compute theta1 and dTheta
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vectorAngle(1, 0, ux, uy);
  let dTheta = vectorAngle(ux, uy, vx, vy);
  if (!sweepFlag && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag && dTheta < 0) dTheta += Math.PI * 2;

  const segmentsCount = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI * 0.5)));
  const delta = dTheta / segmentsCount;
  const alpha = (4 / 3) * Math.tan(delta * 0.25);

  const out: Array<{ c1: Vec2; c2: Vec2; end: Vec2 }> = [];
  for (let i = 0; i < segmentsCount; i++) {
    const t1 = theta1 + i * delta;
    const t2 = t1 + delta;

    const cos1 = Math.cos(t1);
    const sin1 = Math.sin(t1);
    const cos2 = Math.cos(t2);
    const sin2 = Math.sin(t2);

    const e1x = cos1 - alpha * sin1;
    const e1y = sin1 + alpha * cos1;
    const e2x = cos2 + alpha * sin2;
    const e2y = sin2 - alpha * cos2;

    const mapUnit = (uxVal: number, uyVal: number): Vec2 => {
      const ex = rx * uxVal;
      const ey = ry * uyVal;
      return {
        x: cosPhi * ex - sinPhi * ey + cx,
        y: sinPhi * ex + cosPhi * ey + cy,
      };
    };

    out.push({
      c1: mapUnit(e1x, e1y),
      c2: mapUnit(e2x, e2y),
      end: i === segmentsCount - 1 ? p1 : mapUnit(cos2, sin2),
    });
  }
  return out;
}

export function parseSvgPathData(d: string): SubPathData[] {
  const tokens: string[] = [];
  const tokenRe = /([a-zA-Z])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(d)) !== null) {
    tokens.push(m[0]);
  }

  const subPaths: SubPathData[] = [];
  let current: SubPathData | null = null;
  let cursor: Vec2 = { x: 0, y: 0 };
  let startPt: Vec2 = { x: 0, y: 0 };
  let lastCmd = '';
  let lastCubicCtrl: Vec2 | null = null;
  let lastQuadCtrl: Vec2 | null = null;
  let idx = 0;

  const hasNum = () => idx < tokens.length && !/^[a-zA-Z]$/.test(tokens[idx]);
  const nextNum = (): number => parseFloat(tokens[idx++]);
  const nextFlag = (): boolean => {
    const tok = tokens[idx];
    if (tok === '0' || tok === '1') {
      idx++;
      return tok === '1';
    }
    return nextNum() !== 0;
  };

  const ensureSubPath = (pt: Vec2) => {
    current = {
      closed: false,
      anchors: [
        {
          id: createNodeId('anc'),
          pos: { ...pt },
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
          mode: 'corner',
        },
      ],
    };
    subPaths.push(current);
  };

  const pushCubic = (c1: Vec2, c2: Vec2, end: Vec2) => {
    if (!current) ensureSubPath(cursor);
    const sp = current!;
    const prev = sp.anchors[sp.anchors.length - 1];
    prev.handleOut = vecSub(c1, prev.pos);
    sp.anchors.push({
      id: createNodeId('anc'),
      pos: { ...end },
      handleIn: vecSub(c2, end),
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    });
    cursor = { ...end };
  };

  const pushLine = (end: Vec2) => {
    if (!current) ensureSubPath(cursor);
    const sp = current!;
    sp.anchors.push({
      id: createNodeId('anc'),
      pos: { ...end },
      handleIn: { x: 0, y: 0 },
      handleOut: { x: 0, y: 0 },
      mode: 'corner',
    });
    cursor = { ...end };
  };

  while (idx < tokens.length) {
    let cmd = tokens[idx];
    if (/^[a-zA-Z]$/.test(cmd)) {
      idx++;
    } else {
      cmd = lastCmd === 'M' ? 'L' : lastCmd === 'm' ? 'l' : lastCmd;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      if (current && (current as SubPathData).anchors.length > 0) {
        const sp = current as SubPathData;
        const first = sp.anchors[0];
        const last = sp.anchors[sp.anchors.length - 1];
        // Collapse duplicate closing anchor if identical to start
        if (
          sp.anchors.length > 1 &&
          Math.hypot(last.pos.x - first.pos.x, last.pos.y - first.pos.y) < 1e-4
        ) {
          first.handleIn = last.handleIn;
          sp.anchors.pop();
        }
        sp.closed = true;
      }
      cursor = { ...startPt };
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      lastCmd = cmd;
      continue;
    }

    let firstInCmd = true;
    while (hasNum()) {
      let effUpper = upper;
      if (upper === 'M' && !firstInCmd) {
        effUpper = 'L';
      }
      firstInCmd = false;

      if (effUpper === 'M') {
        const x = nextNum() + (isRel ? cursor.x : 0);
        const y = nextNum() + (isRel ? cursor.y : 0);
        cursor = { x, y };
        startPt = { x, y };
        ensureSubPath(cursor);
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (effUpper === 'L') {
        const x = nextNum() + (isRel ? cursor.x : 0);
        const y = nextNum() + (isRel ? cursor.y : 0);
        pushLine({ x, y });
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (effUpper === 'H') {
        const x = nextNum() + (isRel ? cursor.x : 0);
        pushLine({ x, y: cursor.y });
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (effUpper === 'V') {
        const y = nextNum() + (isRel ? cursor.y : 0);
        pushLine({ x: cursor.x, y });
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (effUpper === 'C') {
        const c1 = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const c2 = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const end = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        pushCubic(c1, c2, end);
        lastCubicCtrl = c2;
        lastQuadCtrl = null;
      } else if (effUpper === 'S') {
        const c1 =
          lastCubicCtrl && (lastCmd.toUpperCase() === 'C' || lastCmd.toUpperCase() === 'S')
            ? { x: 2 * cursor.x - lastCubicCtrl.x, y: 2 * cursor.y - lastCubicCtrl.y }
            : { ...cursor };
        const c2 = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const end = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        pushCubic(c1, c2, end);
        lastCubicCtrl = c2;
        lastQuadCtrl = null;
      } else if (effUpper === 'Q') {
        const q1 = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const end = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const c1 = {
          x: cursor.x + (2 / 3) * (q1.x - cursor.x),
          y: cursor.y + (2 / 3) * (q1.y - cursor.y),
        };
        const c2 = {
          x: end.x + (2 / 3) * (q1.x - end.x),
          y: end.y + (2 / 3) * (q1.y - end.y),
        };
        pushCubic(c1, c2, end);
        lastQuadCtrl = q1;
        lastCubicCtrl = null;
      } else if (effUpper === 'T') {
        const q1: Vec2 =
          lastQuadCtrl && (lastCmd.toUpperCase() === 'Q' || lastCmd.toUpperCase() === 'T')
            ? { x: 2 * cursor.x - lastQuadCtrl.x, y: 2 * cursor.y - lastQuadCtrl.y }
            : { ...cursor };
        const end = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const c1 = {
          x: cursor.x + (2 / 3) * (q1.x - cursor.x),
          y: cursor.y + (2 / 3) * (q1.y - cursor.y),
        };
        const c2 = {
          x: end.x + (2 / 3) * (q1.x - end.x),
          y: end.y + (2 / 3) * (q1.y - end.y),
        };
        pushCubic(c1, c2, end);
        lastQuadCtrl = q1;
        lastCubicCtrl = null;
      } else if (effUpper === 'A') {
        const rx = nextNum();
        const ry = nextNum();
        const rot = nextNum();
        const largeArc = nextFlag();
        const sweep = nextFlag();
        const end = { x: nextNum() + (isRel ? cursor.x : 0), y: nextNum() + (isRel ? cursor.y : 0) };
        const segs = svgArcToCubicSegments(cursor, rx, ry, rot, largeArc, sweep, end);
        for (const s of segs) {
          pushCubic(s.c1, s.c2, s.end);
        }
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else {
        break;
      }
      lastCmd = cmd;
    }
    lastCmd = cmd;
  }

  return subPaths;
}

function shapeElementToSubPaths(node: XmlNode): SubPathData[] {
  const num = (k: string, def = 0): number => {
    const v = parseFloat(node.attrs[k] ?? '');
    return Number.isFinite(v) ? v : def;
  };

  if (node.tag === 'path') {
    return parseSvgPathData(node.attrs.d ?? '');
  }

  if (node.tag === 'rect') {
    const x = num('x');
    const y = num('y');
    const w = num('width');
    const h = num('height');
    if (w <= 0 || h <= 0) return [];
    let rx = num('rx');
    let ry = num('ry');
    if (rx === 0 && ry > 0) rx = ry;
    if (ry === 0 && rx > 0) ry = rx;
    rx = Math.min(rx, w * 0.5);
    ry = Math.min(ry, h * 0.5);
    if (rx <= 1e-4 || ry <= 1e-4) {
      return parseSvgPathData(`M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`);
    }
    const d = [
      `M ${x + rx} ${y}`,
      `H ${x + w - rx}`,
      `A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry}`,
      `V ${y + h - ry}`,
      `A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}`,
      `H ${x + rx}`,
      `A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry}`,
      `V ${y + ry}`,
      `A ${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`,
    ].join(' ');
    return parseSvgPathData(d);
  }

  if (node.tag === 'circle' || node.tag === 'ellipse') {
    const cx = num('cx');
    const cy = num('cy');
    const rx = node.tag === 'circle' ? num('r') : num('rx');
    const ry = node.tag === 'circle' ? num('r') : num('ry');
    if (rx <= 0 || ry <= 0) return [];
    const k = 0.5522847498;
    return [
      {
        closed: true,
        anchors: [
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
        ],
      },
    ];
  }

  if (node.tag === 'line') {
    const x1 = num('x1');
    const y1 = num('y1');
    const x2 = num('x2');
    const y2 = num('y2');
    return parseSvgPathData(`M ${x1} ${y1} L ${x2} ${y2}`);
  }

  if (node.tag === 'polyline' || node.tag === 'polygon') {
    const rawPts = (node.attrs.points ?? '')
      .trim()
      .split(/[\s,]+/)
      .filter((s) => s.length > 0)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    if (rawPts.length < 4) return [];
    const anchors: BezierAnchor[] = [];
    for (let i = 0; i + 1 < rawPts.length; i += 2) {
      anchors.push({
        id: createNodeId('anc'),
        pos: { x: rawPts[i], y: rawPts[i + 1] },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        mode: 'corner',
      });
    }
    return [{ closed: node.tag === 'polygon', anchors }];
  }

  return [];
}

function transformSubPaths(subPaths: SubPathData[], mat: Mat2D): SubPathData[] {
  return subPaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => {
      const pos = applyMatrixToPoint(mat, a.pos);
      const hInAbs = applyMatrixToPoint(mat, vecAdd(a.pos, a.handleIn));
      const hOutAbs = applyMatrixToPoint(mat, vecAdd(a.pos, a.handleOut));
      return {
        ...a,
        pos,
        handleIn: vecSub(hInAbs, pos),
        handleOut: vecSub(hOutAbs, pos),
      };
    }),
  }));
}

export interface ImportedSvgResult {
  group: GroupNode;
  children: PathNode[];
}

/**
 * Parses an SVG string, flattens nested `<g>` transforms, converts shapes and
 * Elliptical Arcs to canonical Cubic Beziers, scales proportionally to 60%
 * of Master Tile centered at (tileWidth/2, tileHeight/2), and wraps in a GroupNode.
 */
export function importSvgString(
  svgText: string,
  tileWidth: number,
  tileHeight: number,
  groupName = 'Imported SVG',
): ImportedSvgResult {
  const root = parseXmlElements(svgText);
  if (!root) {
    throw new Error('Invalid or empty SVG document.');
  }

  const rawPaths: Array<{ name: string; subPaths: SubPathData[]; style: NodeStyle }> = [];
  const defaultSvgStyle = createDefaultStyle({
    fillEnabled: true,
    fillColor: '#F5F0E6',
    strokeEnabled: false,
    strokeWidth: 2,
  });

  const walk = (node: XmlNode, parentMat: Mat2D, parentStyle: NodeStyle) => {
    const localMat = parseSvgTransform(node.attrs.transform);
    const combinedMat = multiplyMatrix(parentMat, localMat);
    const style = resolveStyle(node.attrs, parentStyle);

    if (
      node.tag === 'path' ||
      node.tag === 'rect' ||
      node.tag === 'circle' ||
      node.tag === 'ellipse' ||
      node.tag === 'line' ||
      node.tag === 'polyline' ||
      node.tag === 'polygon'
    ) {
      const rawSubPaths = shapeElementToSubPaths(node);
      if (rawSubPaths.length > 0) {
        const transformed = transformSubPaths(rawSubPaths, combinedMat);
        rawPaths.push({
          name: node.attrs.id || `SVG ${node.tag}`,
          subPaths: transformed,
          style,
        });
      }
      return;
    }

    for (const child of node.children) {
      walk(child, combinedMat, style);
    }
  };

  walk(root, identityMatrix(), defaultSvgStyle);

  // Determine source bounding box from viewBox or geometry bounds
  let srcBox: BBox = emptyBBox();
  if (root.attrs.viewbox) {
    const vb = root.attrs.viewbox
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    if (vb.length >= 4 && vb[2] > 0 && vb[3] > 0) {
      srcBox = { minX: vb[0], minY: vb[1], maxX: vb[0] + vb[2], maxY: vb[1] + vb[3] };
    }
  }
  if (isEmptyBBox(srcBox)) {
    for (const item of rawPaths) {
      for (const sp of item.subPaths) {
        for (const a of sp.anchors) {
          srcBox = expandBBoxPoint(srcBox, a.pos);
        }
      }
    }
  }

  const srcW = isEmptyBBox(srcBox) ? 100 : Math.max(1e-3, srcBox.maxX - srcBox.minX);
  const srcH = isEmptyBBox(srcBox) ? 100 : Math.max(1e-3, srcBox.maxY - srcBox.minY);
  const srcCx = isEmptyBBox(srcBox) ? 50 : (srcBox.minX + srcBox.maxX) * 0.5;
  const srcCy = isEmptyBBox(srcBox) ? 50 : (srcBox.minY + srcBox.maxY) * 0.5;

  const targetScale = Math.min((tileWidth * 0.6) / srcW, (tileHeight * 0.6) / srcH);
  const normalizeMat = multiplyMatrix(
    translateMatrix(tileWidth * 0.5, tileHeight * 0.5),
    multiplyMatrix(
      scaleMatrix(targetScale, targetScale),
      translateMatrix(-srcCx, -srcCy),
    ),
  );

  const groupId = createNodeId('grp');
  const children: PathNode[] = rawPaths.map((item) => {
    const normalized = transformSubPaths(item.subPaths, normalizeMat);
    const [primary, ...rest] = normalized;
    return {
      id: createNodeId('path'),
      type: 'path',
      name: item.name,
      parentId: groupId,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(0, 0),
      style: {
        ...item.style,
        strokeWidth: Math.max(0.5, item.style.strokeWidth * targetScale),
      },
      closed: primary.closed,
      anchors: primary.anchors,
      subPaths: rest.length > 0 ? rest : undefined,
    };
  });

  const group: GroupNode = {
    id: groupId,
    type: 'group',
    name: groupName,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp: 'add',
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle(),
    childIds: children.map((c) => c.id),
    expanded: true,
  };

  return { group, children };
}
