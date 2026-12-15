import type { RawRgbaImage } from './botanicalTypes';

export type BotanicalSampleId = 'orchid-lithograph' | 'rose-fern-study';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blendPixel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (x < 0 || x >= width || y < 0 || y >= height || alpha <= 0) return;
  const idx = (y * width + x) * 4;
  const a = Math.min(1, Math.max(0, alpha));
  const inv = 1 - a;
  data[idx] = Math.round(data[idx] * inv + r * a);
  data[idx + 1] = Math.round(data[idx + 1] * inv + g * a);
  data[idx + 2] = Math.round(data[idx + 2] * inv + b * a);
  data[idx + 3] = 255;
}

function drawSoftDisk(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  alpha = 1,
): void {
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius + 1));
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius) {
        const edge = Math.min(1, radius - dist + 0.5);
        blendPixel(data, width, height, x, y, r, g, b, alpha * edge);
      }
    }
  }
}

function drawTaperedCurve(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  r0: number,
  r1: number,
  color: [number, number, number],
  steps = 90,
): void {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const it = 1 - t;
    const x = it * it * p0[0] + 2 * it * t * p1[0] + t * t * p2[0];
    const y = it * it * p0[1] + 2 * it * t * p1[1] + t * t * p2[1];
    const rad = r0 + (r1 - r0) * t;
    drawSoftDisk(data, width, height, x, y, rad, color[0], color[1], color[2], 0.96);
  }
}

function drawBotanicalPetal(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  ox: number,
  oy: number,
  angleRad: number,
  length: number,
  maxWidth: number,
  baseRgb: [number, number, number],
  edgeRgb: [number, number, number],
  veinRgb: [number, number, number],
): void {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const steps = Math.ceil(length * 1.4);
  const wSteps = Math.ceil(maxWidth * 1.5);

  for (let i = 0; i <= steps; i++) {
    const u = i / steps; // 0..1 along petal axis
    const halfW = maxWidth * Math.sin(Math.pow(u, 0.72) * Math.PI) * (1 - 0.12 * u);
    for (let j = -wSteps; j <= wSteps; j++) {
      const v = j / Math.max(1, wSteps); // -1..1 across petal
      const localW = v * halfW;
      const px = Math.round(ox + cos * (u * length) - sin * localW);
      const py = Math.round(oy + sin * (u * length) + cos * localW);
      const radial = Math.abs(v);
      const veinWave = 0.5 + 0.5 * Math.cos(v * 18 + u * 6);
      const tEdge = Math.pow(radial, 1.3);
      let r = baseRgb[0] * (1 - tEdge) + edgeRgb[0] * tEdge;
      let g = baseRgb[1] * (1 - tEdge) + edgeRgb[1] * tEdge;
      let b = baseRgb[2] * (1 - tEdge) + edgeRgb[2] * tEdge;
      if (veinWave > 0.78 || radial > 0.86) {
        r = r * 0.58 + veinRgb[0] * 0.42;
        g = g * 0.58 + veinRgb[1] * 0.42;
        b = b * 0.58 + veinRgb[2] * 0.42;
      }
      blendPixel(data, width, height, px, py, r, g, b, 0.94);
    }
  }
}

function drawCaptionTextRow(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  yCenter: number,
  textHeight: number,
  glyphCount: number,
  rgb: [number, number, number],
): void {
  const totalW = Math.round(width * 0.52);
  const startX = Math.round((width - totalW) * 0.5);
  const stepX = totalW / glyphCount;
  const hHalf = Math.max(2, Math.floor(textHeight * 0.5));
  for (let i = 0; i < glyphCount; i++) {
    if (i === 10 || i === 22) continue; // spaces between words
    const gx = Math.round(startX + i * stepX);
    const gw = Math.max(2, Math.round(stepX * 0.58));
    for (let dy = -hHalf; dy <= hHalf; dy++) {
      for (let dx = 0; dx < gw; dx++) {
        // Draw crisp small glyph stroke bars
        if (dx === 0 || dx === gw - 1 || dy === 0 || dy === -hHalf || (i % 2 === 0 && dy === hHalf)) {
          blendPixel(data, width, height, gx + dx, yCenter + dy, rgb[0], rgb[1], rgb[2], 0.92);
        }
      }
    }
  }
}

/**
 * Generates deterministic high-detail offline botanical plates for instant 1-click Studio testing
 * and repeatable unit tests without external network dependencies.
 */
export function createSampleBotanicalPlate(
  sampleId: BotanicalSampleId,
  width = 480,
  height = 600,
): RawRgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  const rand = mulberry32(sampleId === 'orchid-lithograph' ? 189401 : 189402);

  // 1. Aged cream paper / archival background with gutter shadow & paper grain
  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const idx = (y * width + x) * 4;
      const gutter = nx < 0.08 ? (0.08 - nx) * 260 : 0;
      const vignette = Math.hypot(nx - 0.5, ny - 0.5) * 26;
      const grain = (rand() - 0.5) * 6;
      if (sampleId === 'orchid-lithograph') {
        data[idx] = Math.max(140, Math.min(255, Math.round(238 - gutter - vignette * 0.7 + grain)));
        data[idx + 1] = Math.max(130, Math.min(255, Math.round(226 - gutter - vignette * 0.8 + grain)));
        data[idx + 2] = Math.max(105, Math.min(255, Math.round(196 - gutter - vignette + grain)));
      } else {
        data[idx] = Math.max(170, Math.min(255, Math.round(244 - gutter * 0.6 - vignette * 0.4 + grain)));
        data[idx + 1] = Math.max(170, Math.min(255, Math.round(242 - gutter * 0.6 - vignette * 0.4 + grain)));
        data[idx + 2] = Math.max(165, Math.min(255, Math.round(236 - gutter * 0.6 - vignette * 0.5 + grain)));
      }
      data[idx + 3] = 255;
    }
  }

  // 2. Scattered foxing spots (to verify scanCleaner removes them)
  for (let i = 0; i < 28; i++) {
    const fx = Math.round((0.1 + 0.8 * rand()) * width);
    const fy = Math.round((0.06 + 0.82 * rand()) * height);
    const fr = 1.1 + rand() * 1.9;
    drawSoftDisk(data, width, height, fx, fy, fr, 178, 138, 92, 0.52);
  }

  const cx = width * 0.52;
  const stemBaseY = height * 0.74;
  const stemTopY = height * 0.24;

  if (sampleId === 'orchid-lithograph') {
    // 3. Dendrobium Orchid Stem & Lanceolate Leaves
    drawTaperedCurve(
      data,
      width,
      height,
      [cx - width * 0.05, stemBaseY],
      [cx + width * 0.04, height * 0.5],
      [cx - width * 0.02, stemTopY],
      width * 0.015,
      width * 0.008,
      [68, 108, 52],
    );

    // Leaves
    drawBotanicalPetal(
      data,
      width,
      height,
      cx - width * 0.04,
      height * 0.66,
      -Math.PI * 0.78,
      width * 0.28,
      width * 0.055,
      [78, 128, 58],
      [42, 82, 34],
      [26, 52, 22],
    );
    drawBotanicalPetal(
      data,
      width,
      height,
      cx + width * 0.01,
      height * 0.58,
      -Math.PI * 0.22,
      width * 0.26,
      width * 0.052,
      [84, 134, 64],
      [44, 86, 36],
      [28, 56, 22],
    );

    // 3 Orchid Blossoms
    const blooms: Array<[number, number, number]> = [
      [cx - width * 0.02, height * 0.28, width * 0.16],
      [cx - width * 0.11, height * 0.44, width * 0.14],
      [cx + width * 0.10, height * 0.41, width * 0.135],
    ];
    for (const [bx, by, len] of blooms) {
      for (let p = 0; p < 5; p++) {
        const ang = -Math.PI / 2 + (p * Math.PI * 2) / 5;
        drawBotanicalPetal(
          data,
          width,
          height,
          bx,
          by,
          ang,
          len,
          len * 0.34,
          [242, 184, 204],
          [194, 72, 118],
          [122, 28, 66],
        );
      }
      // Deep crimson/gold throat
      drawSoftDisk(data, width, height, bx, by, len * 0.18, 118, 24, 58, 0.96);
      drawSoftDisk(data, width, height, bx, by, len * 0.08, 228, 192, 72, 0.95);
    }
  } else {
    // B&W Rose & Fern Study
    drawTaperedCurve(
      data,
      width,
      height,
      [cx - width * 0.04, stemBaseY],
      [cx + width * 0.03, height * 0.52],
      [cx, height * 0.28],
      width * 0.013,
      width * 0.007,
      [34, 34, 34],
    );
    // Rose layered petals
    for (let ring = 0; ring < 2; ring++) {
      const nPetals = ring === 0 ? 7 : 5;
      const len = ring === 0 ? width * 0.18 : width * 0.11;
      for (let p = 0; p < nPetals; p++) {
        const ang = (p * Math.PI * 2) / nPetals + ring * 0.4;
        drawBotanicalPetal(
          data,
          width,
          height,
          cx,
          height * 0.32,
          ang,
          len,
          len * 0.48,
          [192, 190, 184],
          [48, 48, 46],
          [20, 20, 20],
        );
      }
    }
    // Fern frond side leaflets
    for (let f = 0; f < 6; f++) {
      const fy = height * (0.48 + f * 0.042);
      const side = f % 2 === 0 ? -1 : 1;
      drawBotanicalPetal(
        data,
        width,
        height,
        cx,
        fy,
        side > 0 ? -0.35 : Math.PI + 0.35,
        width * 0.16,
        width * 0.032,
        [142, 142, 138],
        [44, 44, 44],
        [18, 18, 18],
      );
    }
  }

  // 4. Bottom Latin Botanical Caption (separated > 24 px below stem, height ~ 2.5% H)
  const captionY = Math.round(height * 0.925);
  const captionH = Math.max(6, Math.round(height * 0.022));
  drawCaptionTextRow(data, width, height, captionY, captionH, 29, [48, 42, 36]);

  return { width, height, data };
}
