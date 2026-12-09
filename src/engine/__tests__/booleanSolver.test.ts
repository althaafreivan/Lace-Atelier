import { describe, expect, it } from 'vitest';
import { areaPathsD } from 'clipper2-ts';
import {
  createDefaultStyle,
  createIdentityTransform,
  type PathNode,
} from '../document/schema';
import {
  Clipper2BooleanSolver,
  flattenBooleanNodes,
  subPathsToClipperPaths,
} from '../geometry/booleanSolver';

function makeRectNode(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  booleanOp: PathNode['booleanOp'] = 'add',
): PathNode {
  return {
    id,
    type: 'path',
    name: id,
    parentId: null,
    visible: true,
    locked: false,
    booleanOp,
    transform: createIdentityTransform(0, 0),
    style: createDefaultStyle(),
    closed: true,
    anchors: [
      { id: `${id}_0`, pos: { x, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_1`, pos: { x: x + w, y }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_2`, pos: { x: x + w, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
      { id: `${id}_3`, pos: { x, y: y + h }, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, mode: 'corner' },
    ],
  };
}

describe('booleanSolver (Clipper2)', () => {
  it('computes exact area for union, difference, intersect, xor, and rectClip', () => {
    const solver = new Clipper2BooleanSolver();
    const boxA = [[
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]];
    const boxB = [[
      { x: 50, y: 25 },
      { x: 150, y: 25 },
      { x: 150, y: 75 },
      { x: 50, y: 75 },
    ]];

    // Overlap is 50 x 50 = 2500. A = 10000, B = 5000
    expect(Math.abs(areaPathsD(solver.booleanOp(boxA, boxB, 'add')))).toBeCloseTo(12500, 1);
    expect(Math.abs(areaPathsD(solver.booleanOp(boxA, boxB, 'subtract')))).toBeCloseTo(7500, 1);
    expect(Math.abs(areaPathsD(solver.booleanOp(boxA, boxB, 'intersect')))).toBeCloseTo(2500, 1);
    expect(Math.abs(areaPathsD(solver.booleanOp(boxA, boxB, 'exclude')))).toBeCloseTo(10000, 1);

    const clipped = solver.clipToRect(boxA, { minX: 10, minY: 10, maxX: 60, maxY: 60 });
    expect(Math.abs(areaPathsD(clipped))).toBeCloseTo(2500, 1);
  });

  it('bakes add + subtract nodes into compound PathNode with cutout hole', () => {
    const outer = makeRectNode('outer', 0, 0, 200, 200, 'add');
    const hole = makeRectNode('hole', 50, 50, 100, 100, 'subtract');
    const baked = flattenBooleanNodes(
      [outer, hole],
      { outer, hole },
      1024,
      512,
    );
    expect(baked).not.toBeNull();
    const bakedSubPaths = [
      { closed: baked!.closed, anchors: baked!.anchors },
      ...(baked!.subPaths ?? []),
    ];
    expect(bakedSubPaths.length).toBe(2); // outer shell + inner hole

    const totalArea = areaPathsD(subPathsToClipperPaths(bakedSubPaths));
    expect(Math.abs(totalArea)).toBeCloseTo(40000 - 10000, 1);
  });
});
