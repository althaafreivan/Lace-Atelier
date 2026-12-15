import type { Vec2 } from '../document/schema';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toroidalDelta(a: number, b: number, period: number): number {
  let d = a - b;
  const half = period * 0.5;
  if (d > half) d -= period;
  else if (d < -half) d += period;
  return d;
}

export function toroidalDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  width: number,
  height: number,
): number {
  const dx = toroidalDelta(ax, bx, width);
  const dy = toroidalDelta(ay, by, height);
  return Math.hypot(dx, dy);
}

export function getToroidal9CellOffsets(width: number, height: number): Vec2[] {
  const out: Vec2[] = [];
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      out.push({ x: ox * width, y: oy * height });
    }
  }
  return out;
}

/**
 * Deterministic Bridson Toroidal Poisson-Disk sampler on [0, width) x [0, height).
 */
export function sampleToroidalPoissonDisk(
  width: number,
  height: number,
  minDist: number,
  seed: number,
  maxCandidates = 30,
): Vec2[] {
  const rand = mulberry32(seed);
  const r = Math.max(16, minDist);
  const cellSize = r / Math.SQRT2;
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(height / cellSize));
  const grid = new Int32Array(cols * rows).fill(-1);

  const points: Vec2[] = [];
  const active: number[] = [];

  const insertPoint = (pt: Vec2) => {
    const idx = points.length;
    points.push(pt);
    active.push(idx);
    const gx = Math.floor((((pt.x % width) + width) % width) / cellSize) % cols;
    const gy = Math.floor((((pt.y % height) + height) % height) / cellSize) % rows;
    grid[gy * cols + gx] = idx;
  };

  insertPoint({ x: rand() * width, y: rand() * height });

  const r2 = r * r;
  while (active.length > 0) {
    const aPos = Math.floor(rand() * active.length);
    const pIdx = active[aPos];
    const p = points[pIdx];
    let found = false;

    for (let k = 0; k < maxCandidates; k++) {
      const ang = rand() * Math.PI * 2;
      const dist = r * (1 + rand());
      const nx = (((p.x + Math.cos(ang) * dist) % width) + width) % width;
      const ny = (((p.y + Math.sin(ang) * dist) % height) + height) % height;

      const gx = Math.floor(nx / cellSize) % cols;
      const gy = Math.floor(ny / cellSize) % rows;
      let ok = true;

      for (let dy = -2; dy <= 2 && ok; dy++) {
        const ry = ((gy + dy) % rows + rows) % rows;
        for (let dx = -2; dx <= 2; dx++) {
          const rx = ((gx + dx) % cols + cols) % cols;
          const nIdx = grid[ry * cols + rx];
          if (nIdx !== -1) {
            const q = points[nIdx];
            const ddx = toroidalDelta(nx, q.x, width);
            const ddy = toroidalDelta(ny, q.y, height);
            if (ddx * ddx + ddy * ddy < r2) {
              ok = false;
              break;
            }
          }
        }
      }

      if (ok) {
        insertPoint({ x: nx, y: ny });
        found = true;
        break;
      }
    }

    if (!found) {
      active.splice(aPos, 1);
    }
  }

  return points;
}

function pointInPolygon(x: number, y: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface DistanceGrid {
  cols: number;
  rows: number;
  step: number;
  dist: Float32Array;
}

/**
 * Computes an approximate toroidal Euclidean distance field from placed polygons
 * on a coarse grid (e.g. step = 8 px) for fast gap-filling tendril placement.
 */
export function computeToroidalDistanceGrid(
  width: number,
  height: number,
  polygons: Vec2[][],
  step = 8,
  wrapVertical = false,
): DistanceGrid {
  const cols = Math.max(8, Math.round(width / step));
  const rows = Math.max(8, Math.round(height / step));
  const n = cols * rows;
  const dist = new Float32Array(n).fill(1e6);

  // Rasterize polygon interiors and edges onto coarse grid
  for (let gy = 0; gy < rows; gy++) {
    const py = (gy + 0.5) * step;
    for (let gx = 0; gx < cols; gx++) {
      const px = (gx + 0.5) * step;
      for (const poly of polygons) {
        if (poly.length < 3) continue;
        if (pointInPolygon(px, py, poly)) {
          dist[gy * cols + gx] = 0;
          break;
        }
      }
    }
  }

  // Mark polygon boundary vertices as 0 too (handles thin polygons)
  for (const poly of polygons) {
    for (const p of poly) {
      const gx = (((Math.floor(p.x / step)) % cols) + cols) % cols;
      const gy = wrapVertical
        ? (((Math.floor(p.y / step)) % rows) + rows) % rows
        : Math.max(0, Math.min(rows - 1, Math.floor(p.y / step)));
      dist[gy * cols + gx] = 0;
    }
  }

  const dDiag = step * Math.SQRT2;
  // Two-pass Chamfer distance transform with horizontal (and optional vertical) wrap
  for (let pass = 0; pass < 2; pass++) {
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gy * cols + gx;
        let d = dist[idx];
        const lx = (gx - 1 + cols) % cols;
        d = Math.min(d, dist[gy * cols + lx] + step);
        if (gy > 0 || wrapVertical) {
          const uy = (gy - 1 + rows) % rows;
          d = Math.min(d, dist[uy * cols + gx] + step);
          d = Math.min(d, dist[uy * cols + lx] + dDiag);
          const rx = (gx + 1) % cols;
          d = Math.min(d, dist[uy * cols + rx] + dDiag);
        }
        dist[idx] = d;
      }
    }
    for (let gy = rows - 1; gy >= 0; gy--) {
      for (let gx = cols - 1; gx >= 0; gx--) {
        const idx = gy * cols + gx;
        let d = dist[idx];
        const rx = (gx + 1) % cols;
        d = Math.min(d, dist[gy * cols + rx] + step);
        if (gy < rows - 1 || wrapVertical) {
          const dy = (gy + 1) % rows;
          d = Math.min(d, dist[dy * cols + gx] + step);
          d = Math.min(d, dist[dy * cols + rx] + dDiag);
          const lx = (gx - 1 + cols) % cols;
          d = Math.min(d, dist[dy * cols + lx] + dDiag);
        }
        dist[idx] = d;
      }
    }
  }

  return { cols, rows, step, dist };
}
