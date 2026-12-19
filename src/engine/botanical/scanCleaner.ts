import type {
  CleanedScanResult,
  RawRgbaImage,
  ScanCleanerParams,
  TouchUpMode,
} from './botanicalTypes';

// ============================================================================
// Fast sRGB <-> Linear <-> CIELAB (D65) Conversion LUTs
// ============================================================================

const SRGB_TO_LINEAR_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR_LUT[i] =
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const LAB_EPSILON = 216 / 24389; // 0.00885645...
const LAB_KAPPA = 24389 / 27; // 903.296296...
const D65_X = 0.95047;
const D65_Y = 1.0;
const D65_Z = 1.08883;

// Precomputed 4096-entry LUTs for cube-root labF and linear->sRGB to avoid Math.cbrt/pow in pixel loops
const LAB_F_LUT_SIZE = 4096;
const LAB_F_LUT = new Float32Array(LAB_F_LUT_SIZE + 1);
for (let i = 0; i <= LAB_F_LUT_SIZE; i++) {
  const t = i / LAB_F_LUT_SIZE;
  LAB_F_LUT[i] = t > LAB_EPSILON ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116;
}

const LIN_TO_SRGB_LUT_SIZE = 4096;
const LIN_TO_SRGB_LUT = new Uint8Array(LIN_TO_SRGB_LUT_SIZE + 1);
for (let i = 0; i <= LIN_TO_SRGB_LUT_SIZE; i++) {
  const c = i / LIN_TO_SRGB_LUT_SIZE;
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  LIN_TO_SRGB_LUT[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
}

const BILATERAL_RANGE_LUT_SIZE = 256;
const BILATERAL_RANGE_LUT = new Float32Array(BILATERAL_RANGE_LUT_SIZE + 1);
let cachedRangeLutSigma = -1;

function ensureBilateralRangeLut(sigmaR: number): Float32Array {
  if (Math.abs(cachedRangeLutSigma - sigmaR) < 1e-6) return BILATERAL_RANGE_LUT;
  cachedRangeLutSigma = sigmaR;
  const inv2s2 = 1 / (2 * sigmaR * sigmaR);
  // Cover rangeDist2 in [0, 0.25] (distance ~ 0.5 in normalized CIELAB)
  for (let i = 0; i <= BILATERAL_RANGE_LUT_SIZE; i++) {
    const d2 = (i / BILATERAL_RANGE_LUT_SIZE) * 0.25;
    BILATERAL_RANGE_LUT[i] = Math.exp(-d2 * inv2s2);
  }
  return BILATERAL_RANGE_LUT;
}

// Reusable scratch pool grown only when input image exceeds previous capacity
const cleanerScratch = {
  capacity: 0,
  bilTmpL: new Float32Array(0),
  bilTmpA: new Float32Array(0),
  bilTmpB: new Float32Array(0),
  cand: new Uint8Array(0),
  compIds: new Int32Array(0),
  queue: new Int32Array(0),
  ensure(size: number) {
    if (size <= this.capacity) return;
    this.capacity = size;
    this.bilTmpL = new Float32Array(size);
    this.bilTmpA = new Float32Array(size);
    this.bilTmpB = new Float32Array(size);
    this.cand = new Uint8Array(size);
    this.compIds = new Int32Array(size);
    this.queue = new Int32Array(size);
  },
};

function labF(t: number): number {
  if (t <= 0) return LAB_F_LUT[0];
  if (t >= 1) return t > 1.0001 ? Math.cbrt(t) : LAB_F_LUT[LAB_F_LUT_SIZE];
  return LAB_F_LUT[(t * LAB_F_LUT_SIZE + 0.5) | 0];
}

function labFInv(ft: number): number {
  const ft3 = ft * ft * ft;
  return ft3 > LAB_EPSILON ? ft3 : (116 * ft - 16) / LAB_KAPPA;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function linearToSrgbByte(lin: number): number {
  if (lin <= 0) return 0;
  if (lin >= 1) return 255;
  return LIN_TO_SRGB_LUT[(lin * LIN_TO_SRGB_LUT_SIZE + 0.5) | 0];
}

export function rgbBytesToLab(
  rByte: number,
  gByte: number,
  bByte: number,
): [number, number, number] {
  const r = SRGB_TO_LINEAR_LUT[rByte & 255];
  const g = SRGB_TO_LINEAR_LUT[gByte & 255];
  const b = SRGB_TO_LINEAR_LUT[bByte & 255];
  return linearRgbToLab(r, g, b);
}

export function linearRgbToLab(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / D65_X;
  const y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / D65_Y;
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / D65_Z;

  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);

  const l = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bLab = 200 * (fy - fz);
  return [l, a, bLab];
}

export function labToSrgbBytes(
  l: number,
  a: number,
  bLab: number,
): [number, number, number] {
  const fy = (l + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - bLab / 200;

  const xr = labFInv(fx) * D65_X;
  const yr = labFInv(fy) * D65_Y;
  const zr = labFInv(fz) * D65_Z;

  const r = 3.2404542 * xr - 1.5371385 * yr - 0.4985314 * zr;
  const g = -0.9692660 * xr + 1.8760108 * yr + 0.0415560 * zr;
  const b = 0.0556434 * xr - 0.2040259 * yr + 1.0572252 * zr;

  return [linearToSrgbByte(r), linearToSrgbByte(g), linearToSrgbByte(b)];
}

// ============================================================================
// Non-Destructive Touch-Up Delta Mask Helper
// ============================================================================

export function paintTouchUpDisk(
  deltaMask: Int8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radiusPx: number,
  mode: TouchUpMode,
): void {
  const r = Math.max(1, Math.round(radiusPx));
  const r2 = r * r;
  const val = mode === 'keep' ? 1 : -1;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(height - 1, Math.ceil(cy + r));

  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const rowOff = y * width;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        deltaMask[rowOff + x] = val;
      }
    }
  }
}

// ============================================================================
// 1.1 Flat-Field Paper Normalization (Border Sampling + 16x16 Bilinear Grid)
// ============================================================================

const GRID_SIZE = 16;

interface BorderSample {
  l: number;
  a: number;
  b: number;
  lr: number;
  lg: number;
  lb: number;
}

function estimateBasePaper(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { lab: [number, number, number]; rgb: [number, number, number] } {
  const borderPx = Math.max(2, Math.min(16, Math.floor(Math.min(width, height) * 0.08)));
  const samples: BorderSample[] = [];
  const step = Math.max(1, Math.floor(Math.max(width, height) / 64));

  for (let y = 0; y < height; y += step) {
    const isTopOrBot = y < borderPx || y >= height - borderPx;
    for (let x = 0; x < width; x += step) {
      if (!isTopOrBot && x >= borderPx && x < width - borderPx) continue;
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 16) continue;
      const lr = SRGB_TO_LINEAR_LUT[data[idx]];
      const lg = SRGB_TO_LINEAR_LUT[data[idx + 1]];
      const lb = SRGB_TO_LINEAR_LUT[data[idx + 2]];
      const [l, a, b] = linearRgbToLab(lr, lg, lb);
      samples.push({ l, a, b, lr, lg, lb });
    }
  }

  if (samples.length === 0) {
    return { lab: [100, 0, 0], rgb: [1, 1, 1] };
  }

  samples.sort((p, q) => p.l - q.l);
  const start = Math.floor(samples.length * 0.4);
  const end = Math.max(start + 1, Math.floor(samples.length * 0.85));

  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let sumR = 0;
  let sumG = 0;
  let sumBl = 0;
  const count = end - start;
  for (let i = start; i < end; i++) {
    const s = samples[i];
    sumL += s.l;
    sumA += s.a;
    sumB += s.b;
    sumR += s.lr;
    sumG += s.lg;
    sumBl += s.lb;
  }

  return {
    lab: [sumL / count, sumA / count, sumB / count],
    rgb: [
      Math.max(0.08, sumR / count),
      Math.max(0.08, sumG / count),
      Math.max(0.08, sumBl / count),
    ],
  };
}

function buildIlluminationGrid(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  baseLab: [number, number, number],
  baseRgb: [number, number, number],
): { gridR: Float32Array; gridG: Float32Array; gridB: Float32Array } {
  const nCells = GRID_SIZE * GRID_SIZE;
  const gridR = new Float32Array(nCells);
  const gridG = new Float32Array(nCells);
  const gridB = new Float32Array(nCells);
  const valid = new Uint8Array(nCells);

  const cellW = width / GRID_SIZE;
  const cellH = height / GRID_SIZE;
  const minPaperL = baseLab[0] * 0.72;

  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(height, Math.ceil((gy + 1) * cellH));
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(width, Math.ceil((gx + 1) * cellW));
      const stride = Math.max(1, Math.floor(((x1 - x0) * (y1 - y0)) / 96));

      const blockSamples: { l: number; r: number; g: number; b: number }[] = [];
      let k = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (k++ % stride !== 0) continue;
          const idx = (y * width + x) * 4;
          if (data[idx + 3] < 16) continue;
          const r = SRGB_TO_LINEAR_LUT[data[idx]];
          const g = SRGB_TO_LINEAR_LUT[data[idx + 1]];
          const b = SRGB_TO_LINEAR_LUT[data[idx + 2]];
          const [l, a, bLab] = linearRgbToLab(r, g, b);
          const chromaDist = Math.hypot(a - baseLab[1], bLab - baseLab[2]);
          if (l >= minPaperL && chromaDist < 28) {
            blockSamples.push({ l, r, g, b });
          }
        }
      }

      const cIdx = gy * GRID_SIZE + gx;
      if (blockSamples.length >= 4) {
        blockSamples.sort((p, q) => p.l - q.l);
        const s0 = Math.floor(blockSamples.length * 0.65);
        const s1 = Math.max(s0 + 1, Math.floor(blockSamples.length * 0.92));
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const cnt = s1 - s0;
        for (let i = s0; i < s1; i++) {
          sr += blockSamples[i].r;
          sg += blockSamples[i].g;
          sb += blockSamples[i].b;
        }
        gridR[cIdx] = Math.max(0.08, sr / cnt);
        gridG[cIdx] = Math.max(0.08, sg / cnt);
        gridB[cIdx] = Math.max(0.08, sb / cnt);
        valid[cIdx] = 1;
      } else {
        gridR[cIdx] = baseRgb[0];
        gridG[cIdx] = baseRgb[1];
        gridB[cIdx] = baseRgb[2];
      }
    }
  }

  // Iterative neighbor fill for blocks covered completely by dark foliage
  for (let pass = 0; pass < 4; pass++) {
    for (let gy = 0; gy < GRID_SIZE; gy++) {
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        const cIdx = gy * GRID_SIZE + gx;
        if (valid[cIdx]) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            const ny = gy + dy;
            if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
            const nIdx = ny * GRID_SIZE + nx;
            if (valid[nIdx]) {
              sr += gridR[nIdx];
              sg += gridG[nIdx];
              sb += gridB[nIdx];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          gridR[cIdx] = sr / cnt;
          gridG[cIdx] = sg / cnt;
          gridB[cIdx] = sb / cnt;
          valid[cIdx] = 1;
        }
      }
    }
  }

  // 3x3 Gaussian smooth over the 16x16 grid
  const smoothR = new Float32Array(nCells);
  const smoothG = new Float32Array(nCells);
  const smoothB = new Float32Array(nCells);
  const k3 = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let wSum = 0;
      let ki = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(GRID_SIZE - 1, gy + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(GRID_SIZE - 1, gx + dx));
          const w = k3[ki++];
          const nIdx = ny * GRID_SIZE + nx;
          sr += gridR[nIdx] * w;
          sg += gridG[nIdx] * w;
          sb += gridB[nIdx] * w;
          wSum += w;
        }
      }
      const cIdx = gy * GRID_SIZE + gx;
      smoothR[cIdx] = sr / wSum;
      smoothG[cIdx] = sg / wSum;
      smoothB[cIdx] = sb / wSum;
    }
  }

  return { gridR: smoothR, gridG: smoothG, gridB: smoothB };
}

// ============================================================================
// Main Scan Cleaner Pipeline
// ============================================================================

export function cleanBotanicalScan(
  image: RawRgbaImage,
  params: ScanCleanerParams,
): CleanedScanResult {
  const { width, height, data } = image;
  const totalPixels = width * height;

  const lBuf = new Float32Array(totalPixels);
  const aBuf = new Float32Array(totalPixels);
  const bBuf = new Float32Array(totalPixels);

  const { lab: paperBaseLab, rgb: baseRgb } = estimateBasePaper(data, width, height);

  if (params.paperNormalize) {
    const { gridR, gridG, gridB } = buildIlluminationGrid(
      data,
      width,
      height,
      paperBaseLab,
      baseRgb,
    );
    const scaleX = (GRID_SIZE - 1) / Math.max(1, width - 1);
    const scaleY = (GRID_SIZE - 1) / Math.max(1, height - 1);

    for (let y = 0; y < height; y++) {
      const fy = y * scaleY;
      const gy0 = Math.min(GRID_SIZE - 1, Math.floor(fy));
      const gy1 = Math.min(GRID_SIZE - 1, gy0 + 1);
      const ty = fy - gy0;
      const rowOff = y * width;

      for (let x = 0; x < width; x++) {
        const fx = x * scaleX;
        const gx0 = Math.min(GRID_SIZE - 1, Math.floor(fx));
        const gx1 = Math.min(GRID_SIZE - 1, gx0 + 1);
        const tx = fx - gx0;

        const i00 = gy0 * GRID_SIZE + gx0;
        const i10 = gy0 * GRID_SIZE + gx1;
        const i01 = gy1 * GRID_SIZE + gx0;
        const i11 = gy1 * GRID_SIZE + gx1;

        const w00 = (1 - tx) * (1 - ty);
        const w10 = tx * (1 - ty);
        const w01 = (1 - tx) * ty;
        const w11 = tx * ty;

        const pr = gridR[i00] * w00 + gridR[i10] * w10 + gridR[i01] * w01 + gridR[i11] * w11;
        const pg = gridG[i00] * w00 + gridG[i10] * w10 + gridG[i01] * w01 + gridG[i11] * w11;
        const pb = gridB[i00] * w00 + gridB[i10] * w10 + gridB[i01] * w01 + gridB[i11] * w11;

        const pIdx = rowOff + x;
        const cIdx = pIdx * 4;
        if (data[cIdx + 3] < 16) {
          lBuf[pIdx] = 1;
          aBuf[pIdx] = 0;
          bBuf[pIdx] = 0;
          continue;
        }
        const nr = clamp01(SRGB_TO_LINEAR_LUT[data[cIdx]] / pr);
        const ng = clamp01(SRGB_TO_LINEAR_LUT[data[cIdx + 1]] / pg);
        const nb = clamp01(SRGB_TO_LINEAR_LUT[data[cIdx + 2]] / pb);
        const lfx = labF((0.4124564 * nr + 0.3575761 * ng + 0.1804375 * nb) / D65_X);
        const lfy = labF((0.2126729 * nr + 0.7151522 * ng + 0.0721750 * nb) / D65_Y);
        const lfz = labF((0.0193339 * nr + 0.1191920 * ng + 0.9503041 * nb) / D65_Z);
        lBuf[pIdx] = (116 * lfy - 16) * 0.01;
        aBuf[pIdx] = 5 * (lfx - lfy);
        bBuf[pIdx] = 2 * (lfy - lfz);
      }
    }
  } else {
    for (let i = 0; i < totalPixels; i++) {
      const cIdx = i * 4;
      if (data[cIdx + 3] < 16) {
        lBuf[i] = 1;
        aBuf[i] = 0;
        bBuf[i] = 0;
        continue;
      }
      const r = SRGB_TO_LINEAR_LUT[data[cIdx]];
      const g = SRGB_TO_LINEAR_LUT[data[cIdx + 1]];
      const b = SRGB_TO_LINEAR_LUT[data[cIdx + 2]];
      const fx = labF((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / D65_X);
      const fy = labF((0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / D65_Y);
      const fz = labF((0.0193339 * r + 0.1191920 * g + 0.0721750 * b) / D65_Z);
      lBuf[i] = (116 * fy - 16) * 0.01;
      aBuf[i] = 5 * (fx - fy);
      bBuf[i] = 2 * (fy - fz);
    }
  }

  // 1.2.1 Edge-Preserving CIELAB Separable 2-Pass Bilateral Filter (LUT accelerated)
  cleanerScratch.ensure(totalPixels);
  const denoiseStrength = clamp01(params.denoiseStrength);
  let lNorm = lBuf;
  let aNorm = aBuf;
  let bNorm = bBuf;

  if (denoiseStrength > 0.02) {
    lNorm = new Float32Array(totalPixels);
    aNorm = new Float32Array(totalPixels);
    bNorm = new Float32Array(totalPixels);
    const tmpL = cleanerScratch.bilTmpL;
    const tmpA = cleanerScratch.bilTmpA;
    const tmpB = cleanerScratch.bilTmpB;

    const sigmaS = 2.0;
    const sigmaR = 0.03 + 0.08 * denoiseStrength;
    const inv2SigmaS2 = 1 / (2 * sigmaS * sigmaS);
    const rangeLut = ensureBilateralRangeLut(sigmaR);
    const radius = params.quality === 'preview' ? 1 : 2;
    const kLen = radius * 2 + 1;
    const spatial1D = new Float32Array(kLen);
    for (let d = -radius; d <= radius; d++) {
      spatial1D[d + radius] = Math.exp(-(d * d) * inv2SigmaS2);
    }
    const lutScale = BILATERAL_RANGE_LUT_SIZE / 0.25;

    // Pass 1: Horizontal 5-tap bilateral (fast-skip pure flat white paper pixels)
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const cIdx = rowOff + x;
        const lc = lBuf[cIdx];
        const ac = aBuf[cIdx];
        const bc = bBuf[cIdx];
        if (lc > 0.96 && ac > -0.02 && ac < 0.02 && bc > -0.02 && bc < 0.02) {
          tmpL[cIdx] = lc;
          tmpA[cIdx] = ac;
          tmpB[cIdx] = bc;
          continue;
        }
        let sumL = 0;
        let sumA = 0;
        let sumB = 0;
        let wSum = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx < 0 ? 0 : x + dx >= width ? width - 1 : x + dx;
          const nIdx = rowOff + nx;
          const dl = lBuf[nIdx] - lc;
          const da = aBuf[nIdx] - ac;
          const db = bBuf[nIdx] - bc;
          const d2 = dl * dl + da * da + db * db;
          const rIdx = d2 >= 0.25 ? BILATERAL_RANGE_LUT_SIZE : ((d2 * lutScale) | 0);
          const w = spatial1D[dx + radius] * rangeLut[rIdx];
          sumL += lBuf[nIdx] * w;
          sumA += aBuf[nIdx] * w;
          sumB += bBuf[nIdx] * w;
          wSum += w;
        }
        const invW = 1 / Math.max(1e-6, wSum);
        tmpL[cIdx] = sumL * invW;
        tmpA[cIdx] = sumA * invW;
        tmpB[cIdx] = sumB * invW;
      }
    }

    // Pass 2: Vertical 5-tap bilateral (fast-skip pure flat white paper pixels)
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const cIdx = rowOff + x;
        const lc = tmpL[cIdx];
        const ac = tmpA[cIdx];
        const bc = tmpB[cIdx];
        if (lc > 0.96 && ac > -0.02 && ac < 0.02 && bc > -0.02 && bc < 0.02) {
          lNorm[cIdx] = lc;
          aNorm[cIdx] = ac;
          bNorm[cIdx] = bc;
          continue;
        }
        let sumL = 0;
        let sumA = 0;
        let sumB = 0;
        let wSum = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const ny = y + dy < 0 ? 0 : y + dy >= height ? height - 1 : y + dy;
          const nIdx = ny * width + x;
          const dl = tmpL[nIdx] - lc;
          const da = tmpA[nIdx] - ac;
          const db = tmpB[nIdx] - bc;
          const d2 = dl * dl + da * da + db * db;
          const rIdx = d2 >= 0.25 ? BILATERAL_RANGE_LUT_SIZE : ((d2 * lutScale) | 0);
          const w = spatial1D[dy + radius] * rangeLut[rIdx];
          sumL += tmpL[nIdx] * w;
          sumA += tmpA[nIdx] * w;
          sumB += tmpB[nIdx] * w;
          wSum += w;
        }
        const invW = 1 / Math.max(1e-6, wSum);
        lNorm[cIdx] = sumL * invW;
        aNorm[cIdx] = sumA * invW;
        bNorm[cIdx] = sumB * invW;
      }
    }
  }

  // 1.2.2 Chroma-Luminance Foreground Score & Foxing Suppression
  const foxing = clamp01(params.foxingRemoval);
  const foregroundScore = new Float32Array(totalPixels);
  const cand = cleanerScratch.cand;
  cand.fill(0, 0, totalPixels);
  const wL = 1.0;
  const wC = 1.35;
  const tauPaper = 0.045 + 0.135 * foxing;

  for (let i = 0; i < totalPixels; i++) {
    const dl = Math.max(0, 1 - lNorm[i]);
    const a = aNorm[i];
    const b = bNorm[i];
    const d = Math.sqrt(wL * dl * dl + wC * (a * a + b * b));
    // Suppress weak warm-brown foxing stains relative to normalized paper
    const isWarmFoxing =
      dl < 0.14 + 0.14 * foxing &&
      b > 0.01 &&
      Math.abs(a) < 0.10 &&
      Math.hypot(a, b) < 0.16 + 0.08 * foxing;
    const score = isWarmFoxing && d < tauPaper * 1.45 ? d * 0.45 : d;
    foregroundScore[i] = score;
    if (score >= tauPaper) {
      cand[i] = 1;
    }
  }

  // 1.2.3 Iterative 8-Connected Component Labeling
  const compIds = cleanerScratch.compIds;
  compIds.fill(0, 0, totalPixels);
  const queue = cleanerScratch.queue;
  interface CompStats {
    id: number;
    area: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    pruned: boolean;
  }
  const comps: CompStats[] = [];
  let nextCompId = 1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const startIdx = rowOff + x;
      if (cand[startIdx] === 0 || compIds[startIdx] !== 0) continue;

      const cid = nextCompId++;
      compIds[startIdx] = cid;
      let qHead = 0;
      let qTail = 0;
      queue[qTail++] = startIdx;

      let area = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (qHead < qTail) {
        const pIdx = queue[qHead++];
        const px = pIdx % width;
        const py = (pIdx - px) / width;
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = nRow + nx;
            if (cand[nIdx] === 1 && compIds[nIdx] === 0) {
              compIds[nIdx] = cid;
              queue[qTail++] = nIdx;
            }
          }
        }
      }

      comps.push({
        id: cid,
        area,
        minX,
        maxX,
        minY,
        maxY,
        pruned: false,
      });
    }
  }

  // Prune small dust & foxing islands
  const minRatio = params.minSpeckleAreaRatio ?? 0.0003;
  const minSpeckleArea = Math.max(
    4,
    Math.round(totalPixels * minRatio * (0.4 + 1.4 * foxing)),
  );
  let prunedSpeckleCount = 0;

  for (const c of comps) {
    if (c.area < minSpeckleArea) {
      c.pruned = true;
      prunedSpeckleCount++;
    }
  }

  // Auto-Remove Botanical Caption Text (bottom 15% flat horizontal text lines)
  let prunedCaptionCount = 0;
  if (params.autoRemoveCaption && comps.length > 0) {
    const bottomThresholdY = Math.floor(height * 0.85);
    const maxLineHeight = Math.max(6, Math.ceil(height * 0.045));
    const largeThreshold = Math.max(minSpeckleArea * 2, Math.round(totalPixels * 0.002));

    let mainMaxY = 0;
    let maxSubjectArea = 0;
    for (const c of comps) {
      if (c.pruned) continue;
      if (c.minY < bottomThresholdY && (c.area >= largeThreshold || c.area > maxSubjectArea)) {
        if (c.area > maxSubjectArea) maxSubjectArea = c.area;
        if (c.maxY > mainMaxY) mainMaxY = c.maxY;
      }
    }

    const minVerticalGap = Math.min(12, Math.max(4, Math.round(height * 0.025)));
    const bottomGlyphs = comps.filter(
      (c) =>
        c.minY >= bottomThresholdY &&
        c.maxY - c.minY + 1 <= maxLineHeight &&
        c.area < totalPixels * 0.03,
    );

    // Group adjacent printed glyph components horizontally into text lines
    const visitedGlyph = new Uint8Array(bottomGlyphs.length);
    const maxHorizGap = Math.max(8, Math.round(width * 0.045));
    const maxVertOffset = Math.max(4, Math.round(height * 0.02));

    for (let i = 0; i < bottomGlyphs.length; i++) {
      if (visitedGlyph[i]) continue;
      visitedGlyph[i] = 1;
      const lineComps: CompStats[] = [bottomGlyphs[i]];
      let lineMinX = bottomGlyphs[i].minX;
      let lineMaxX = bottomGlyphs[i].maxX;
      let lineMinY = bottomGlyphs[i].minY;
      let lineMaxY = bottomGlyphs[i].maxY;

      let expanded = true;
      while (expanded) {
        expanded = false;
        for (let j = 0; j < bottomGlyphs.length; j++) {
          if (visitedGlyph[j]) continue;
          const g = bottomGlyphs[j];
          const horizOverlap =
            g.minX <= lineMaxX + maxHorizGap && g.maxX >= lineMinX - maxHorizGap;
          const vertOverlap =
            g.minY <= lineMaxY + maxVertOffset && g.maxY >= lineMinY - maxVertOffset;
          if (horizOverlap && vertOverlap) {
            visitedGlyph[j] = 1;
            lineComps.push(g);
            if (g.minX < lineMinX) lineMinX = g.minX;
            if (g.maxX > lineMaxX) lineMaxX = g.maxX;
            if (g.minY < lineMinY) lineMinY = g.minY;
            if (g.maxY > lineMaxY) lineMaxY = g.maxY;
            expanded = true;
          }
        }
      }

      const lineW = lineMaxX - lineMinX + 1;
      const lineH = lineMaxY - lineMinY + 1;
      const aspectRatio = lineW / Math.max(1, lineH);
      const separatedFromMain = mainMaxY === 0 || lineMinY - mainMaxY >= minVerticalGap;

      if (
        aspectRatio > 4.0 &&
        lineH <= maxLineHeight &&
        separatedFromMain
      ) {
        for (const g of lineComps) {
          if (!g.pruned) {
            g.pruned = true;
          }
        }
        prunedCaptionCount++;
      }
    }
  }

  // Build final foregroundMask & cleanedRgba (pure #FFFFFF on paper background)
  const prunedLookup = new Uint8Array(nextCompId);
  for (const c of comps) {
    if (c.pruned) prunedLookup[c.id] = 1;
  }

  const foregroundMask = new Uint8Array(totalPixels);
  const cleanedRgba = new Uint8ClampedArray(totalPixels * 4);
  const manualDelta = params.manualDeltaMask;

  for (let i = 0; i < totalPixels; i++) {
    const cid = compIds[i];
    let kept = cid > 0 && prunedLookup[cid] === 0;
    if (manualDelta) {
      if (manualDelta[i] === 1) kept = true;
      else if (manualDelta[i] === -1) kept = false;
    }

    const cIdx = i * 4;
    if (kept) {
      foregroundMask[i] = 255;
      const fy = (lNorm[i] * 100 + 16) / 116;
      const fx = aNorm[i] * 0.2 + fy;
      const fz = fy - bNorm[i] * 0.5;
      const xr = labFInv(fx) * D65_X;
      const yr = labFInv(fy) * D65_Y;
      const zr = labFInv(fz) * D65_Z;
      cleanedRgba[cIdx] = linearToSrgbByte(3.2404542 * xr - 1.5371385 * yr - 0.4985314 * zr);
      cleanedRgba[cIdx + 1] = linearToSrgbByte(-0.9692660 * xr + 1.8760108 * yr + 0.0415560 * zr);
      cleanedRgba[cIdx + 2] = linearToSrgbByte(0.0556434 * xr - 0.2040259 * yr + 1.0572252 * zr);
      cleanedRgba[cIdx + 3] = 255;
    } else {
      foregroundMask[i] = 0;
      lNorm[i] = 1;
      aNorm[i] = 0;
      bNorm[i] = 0;
      cleanedRgba[cIdx] = 255;
      cleanedRgba[cIdx + 1] = 255;
      cleanedRgba[cIdx + 2] = 255;
      cleanedRgba[cIdx + 3] = 255;
    }
  }

  return {
    width,
    height,
    cleanedRgba,
    lNorm,
    aNorm,
    bNorm,
    foregroundScore,
    foregroundMask,
    paperBaseLab,
    prunedSpeckleCount,
    prunedCaptionCount,
  };
}
