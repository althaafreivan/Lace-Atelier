import { describe, expect, it } from 'vitest';
import { createDefaultStyle, createIdentityTransform, type PathNode } from '../document/schema';
import {
  applyMatrixToPoint,
  computePathLocalBBox,
  getNodeWorldMatrix,
  identityMatrix,
  invertMatrix,
  multiplyMatrix,
  rotateMatrix,
  scaleMatrix,
  transform2DToMatrix,
  transformBBox,
  translateMatrix,
} from '../geometry/transform';

describe('transform', () => {
  it('composes and inverts affine matrices accurately', () => {
    const m = multiplyMatrix(
      translateMatrix(120, -45),
      multiplyMatrix(rotateMatrix(Math.PI / 3), scaleMatrix(2, 0.5)),
    );
    const inv = invertMatrix(m);
    expect(inv).not.toBeNull();

    const p = { x: 37.5, y: -19.25 };
    const mapped = applyMatrixToPoint(m, p);
    const roundTrip = applyMatrixToPoint(inv!, mapped);
    expect(roundTrip.x).toBeCloseTo(p.x, 8);
    expect(roundTrip.y).toBeCloseTo(p.y, 8);
  });

  it('returns null when inverting singular matrix', () => {
    expect(invertMatrix(scaleMatrix(0, 1))).toBeNull();
    expect(invertMatrix([1, 2, 2, 4, 0, 0])).toBeNull();
  });

  it('resolves parent-child Transform2D hierarchy', () => {
    const parent = {
      id: 'grp_1',
      type: 'group' as const,
      name: 'Group',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add' as const,
      transform: { x: 100, y: 50, rotation: Math.PI / 2, scaleX: 1, scaleY: 1 },
      style: createDefaultStyle(),
      childIds: ['path_1'],
      expanded: true,
    };

    const child: PathNode = {
      id: 'path_1',
      type: 'path',
      name: 'Child',
      parentId: 'grp_1',
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(20, 0),
      style: createDefaultStyle(),
      closed: false,
      anchors: [],
    };

    const worldMat = getNodeWorldMatrix(child, { grp_1: parent, path_1: child });
    const originWorld = applyMatrixToPoint(worldMat, { x: 0, y: 0 });
    // Local (20, 0) rotated +90 deg -> (0, 20) + (100, 50) = (100, 70)
    expect(originWorld.x).toBeCloseTo(100, 6);
    expect(originWorld.y).toBeCloseTo(70, 6);

    expect(transform2DToMatrix(createIdentityTransform())).toEqual(identityMatrix());
  });

  it('computes path local bounding box including control handles and stroke pad', () => {
    const node: PathNode = {
      id: 'p1',
      type: 'path',
      name: 'P',
      parentId: null,
      visible: true,
      locked: false,
      booleanOp: 'add',
      transform: createIdentityTransform(),
      style: createDefaultStyle({ strokeEnabled: true, strokeWidth: 10 }),
      closed: false,
      anchors: [
        {
          id: 'a1',
          pos: { x: 0, y: 0 },
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 20, y: -30 },
          mode: 'corner',
        },
        {
          id: 'a2',
          pos: { x: 100, y: 40 },
          handleIn: { x: -10, y: 10 },
          handleOut: { x: 0, y: 0 },
          mode: 'corner',
        },
      ],
    };

    const bbox = computePathLocalBBox(node);
    expect(bbox.minX).toBe(-5);
    expect(bbox.minY).toBe(-35);
    expect(bbox.maxX).toBe(105);
    expect(bbox.maxY).toBe(55);

    const shifted = transformBBox(bbox, translateMatrix(10, 20));
    expect(shifted).toEqual({ minX: 5, minY: -15, maxX: 115, maxY: 75 });
  });
});
