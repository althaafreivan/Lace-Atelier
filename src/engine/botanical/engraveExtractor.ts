import { createNodeId, type Vec2 } from '../document/schema';
import type { SubPathData } from '../geometry/bezierMath';
import type { GeneratedSubLayer } from '../procedural/laceShui/grammarTypes';
import type {
  BotanicalExtractOptions,
  BotanicalExtractResult,
  CleanedScanResult,
} from './botanicalTypes';
import {
  computePolygonSignedArea,
  fitClosedPolygonToBezierSubPath,
  polylineToBezierSubPath,
  serializeEngraveSvg,
  simplifyClosedPolygonRDP,
  traceIsoContours,
} from './contourVectorizer';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = Math.max(1e-5, edge1 - edge0);
  const t = clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

function bilinearSample(
  buf: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const cx = clamp(x, 0, width - 1);
  const cy = clamp(y, 0, height - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;
  const i00 = y0 * width + x0;
  const i10 = y0 * width + x1;
  const i01 = y1 * width + x0;
  const i11 = y1 * width + x1;
  return (
    buf[i00] * (1 - tx) * (1 - ty) +
    buf[i10] * tx * (1 - ty) +
    buf[i01] * (1 - tx) * ty +
    buf[i11] * tx * ty
  );
}

function buildGaussianKernel1D(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 2.5));
  const len = radius * 2 + 1;
  const k = new Float32Array(len);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-(i * i) * inv2s2);
    k[i + radius] = w;
    sum += w;
  }
  for (let i = 0; i < len; i++) k[i] /= sum;
  return k;
}

function convolveSeparable(
  src: Float32Array,
  width: number,
  height: number,
  kernel: Float32Array,
): Float32Array {
  const radius = (kernel.length - 1) >> 1;
  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = clamp(x + k, 0, width - 1);
        acc += src[row + nx] * kernel[k + radius];
      }
      tmp[row + x] = acc;
    }
  }

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const ny = clamp(y + k, 0, height - 1);
        acc += tmp[ny * width + x] * kernel[k + radius];
      }
      dst[row + x] = acc;
    }
  }
  return dst;
}

// ============================================================================
// Structure Tensor & Tangent Flow Field
// ============================================================================

interface FlowFieldResult {
  tx: Float32Array;
  ty: Float32Array;
  coherence: Float32Array;
}

function computeStructureTensorFlow(
  lNorm: Float32Array,
  width: number,
  height: number,
): FlowFieldResult {
  const n = width * height;
  const jxx = new Float32Array(n);
  const jxy = new Float32Array(n);
  const jyy = new Float32Array(n);

  for (let y = 1; y < height - 1; y++) {
    const r0 = (y - 1) * width;
    const r1 = y * width;
    const r2 = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const ix =
        -lNorm[r0 + x - 1] +
        lNorm[r0 + x + 1] -
        2 * lNorm[r1 + x - 1] +
        2 * lNorm[r1 + x + 1] -
        lNorm[r2 + x - 1] +
        lNorm[r2 + x + 1];
      const iy =
        -lNorm[r0 + x - 1] -
        2 * lNorm[r0 + x] -
        lNorm[r0 + x + 1] +
        lNorm[r2 + x - 1] +
        2 * lNorm[r2 + x] +
        lNorm[r2 + x + 1];
      const idx = r1 + x;
      jxx[idx] = ix * ix;
      jxy[idx] = ix * iy;
      jyy[idx] = iy * iy;
    }
  }

  const kernel = buildGaussianKernel1D(2.5);
  const sxx = convolveSeparable(jxx, width, height, kernel);
  const sxy = convolveSeparable(jxy, width, height, kernel);
  const syy = convolveSeparable(jyy, width, height, kernel);

  const tx = new Float32Array(n);
  const ty = new Float32Array(n);
  const coherence = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const a = sxx[i];
    const b = sxy[i];
    const c = syy[i];
    const diff = a - c;
    const disc = Math.sqrt(diff * diff + 4 * b * b);
    const trace = a + c;
    coherence[i] = trace > 1e-6 ? clamp(disc / (trace + 1e-6), 0, 1) : 0;

    // Minor eigenvector (tangent along ridges/veins)
    if (disc < 1e-7) {
      tx[i] = 1;
      ty[i] = 0;
    } else {
      // Major eigenvector is (2*b, disc - diff) or (diff + disc, 2*b)
      let gx: number;
      let gy: number;
      if (diff >= 0) {
        gx = diff + disc;
        gy = 2 * b;
      } else {
        gx = 2 * b;
        gy = disc - diff;
      }
      const gLen = Math.hypot(gx, gy) || 1;
      // Rotate 90 deg for tangent
      tx[i] = -gy / gLen;
      ty[i] = gx / gLen;
    }
  }

  return { tx, ty, coherence };
}

// ============================================================================
// Morphological Closing & Interior Hole Fill for Outer Knockout Silhouette
// ============================================================================

function computeClosedOuterSilhouette(
  fgMask: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const n = width * height;
  const r = Math.max(2, Math.min(6, Math.round(radius)));
  const dil = new Uint8Array(n);
  const closed = new Uint8Array(n);

  // Separable-style box-circle dilation
  const tmpDil = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let on = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let xx = x0; xx <= x1; xx++) {
        if (fgMask[row + xx] > 0) {
          on = 255;
          break;
        }
      }
      tmpDil[row + x] = on;
    }
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      let on = 0;
      for (let yy = y0; yy <= y1; yy++) {
        if (tmpDil[yy * width + x] > 0) {
          on = 255;
          break;
        }
      }
      dil[row + x] = on;
    }
  }

  // Erosion back to true outer boundary
  const tmpEr = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let allOn = 255;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let xx = x0; xx <= x1; xx++) {
        if (dil[row + xx] === 0) {
          allOn = 0;
          break;
        }
      }
      tmpEr[row + x] = allOn;
    }
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      let allOn = 255;
      for (let yy = y0; yy <= y1; yy++) {
        if (tmpEr[yy * width + x] === 0) {
          allOn = 0;
          break;
        }
      }
      closed[row + x] = allOn || fgMask[row + x];
    }
  }

  // Flood-fill exterior 0s from image edges to fill interior holes cleanly
  const exterior = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;

  const tryPush = (idx: number) => {
    if (closed[idx] === 0 && exterior[idx] === 0) {
      exterior[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x);
    tryPush((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryPush(y * width);
    tryPush(y * width + width - 1);
  }

  while (qHead < qTail) {
    const p = queue[qHead++];
    const px = p % width;
    const py = (p - px) / width;
    if (px > 0) tryPush(p - 1);
    if (px < width - 1) tryPush(p + 1);
    if (py > 0) tryPush(p - width);
    if (py < height - 1) tryPush(p + width);
  }

  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    solid[i] = exterior[i] === 0 ? 255 : 0;
  }
  return solid;
}

// ============================================================================
// Flow-Guided Directional Thread Hatching Streamlines (Mode B)
// ============================================================================

function generateDirectionalThreadHatching(
  silhouetteMask: Uint8Array,
  openworkMask: Uint8Array,
  lNorm: Float32Array,
  tx: Float32Array,
  ty: Float32Array,
  width: number,
  height: number,
  threadPitchPx: number,
): SubPathData[] {
  const pitch = clamp(threadPitchPx, 3, 12);
  const cell = Math.max(2, Math.round(pitch));
  const gw = Math.ceil(width / cell);
  const gh = Math.ceil(height / cell);
  const occ = new Uint8Array(gw * gh);
  const streamlines: SubPathData[] = [];

  const isInside = (x: number, y: number): boolean => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return false;
    const idx = iy * width + ix;
    return silhouetteMask[idx] > 0 && openworkMask[idx] === 0;
  };

  const stepGrid = Math.max(2, Math.round(pitch * 0.85));
  const stepLen = 2.0;

  for (let sy = stepGrid; sy < height - stepGrid; sy += stepGrid) {
    for (let sx = stepGrid; sx < width - stepGrid; sx += stepGrid) {
      const sIdx = sy * width + sx;
      if (silhouetteMask[sIdx] === 0 || openworkMask[sIdx] > 0) continue;

      // Tone modulates stitch density: brighter petal tips get sparser threads, shaded zones get rich fill
      const darkness = 1 - lNorm[sIdx];
      const gx = Math.floor(sx / cell);
      const gy = Math.floor(sy / cell);
      if (occ[gy * gw + gx] > 0) continue;
      if (darkness < 0.08 && ((sx + sy) % (stepGrid * 2) !== 0)) continue;

      const traceDir = (dir: number): Vec2[] => {
        const pts: Vec2[] = [];
        let cx = sx;
        let cy = sy;
        let prevVx = tx[sIdx] * dir;
        let prevVy = ty[sIdx] * dir;
        const maxSteps = Math.round(28 + darkness * 34);

        for (let st = 0; st < maxSteps; st++) {
          let vx = bilinearSample(tx, width, height, cx, cy);
          let vy = bilinearSample(ty, width, height, cx, cy);
          const vLen = Math.hypot(vx, vy);
          if (vLen < 1e-4) break;
          vx /= vLen;
          vy /= vLen;
          if (vx * prevVx + vy * prevVy < 0) {
            vx = -vx;
            vy = -vy;
          }
          prevVx = vx;
          prevVy = vy;

          const nx = cx + vx * stepLen;
          const ny = cy + vy * stepLen;
          if (!isInside(nx, ny)) break;
          const ngx = Math.floor(nx / cell);
          const ngy = Math.floor(ny / cell);
          if (st > 2 && (ngx !== gx || ngy !== gy) && occ[ngy * gw + ngx] > 0) {
            break;
          }
          pts.push({ x: nx, y: ny });
          cx = nx;
          cy = ny;
        }
        return pts;
      };

      const fwd = traceDir(1);
      const bwd = traceDir(-1);
      bwd.reverse();
      const combined = [...bwd, { x: sx, y: sy }, ...fwd];
      if (combined.length < 4) continue;

      // Mark occupancy along streamline
      for (const p of combined) {
        const ox = Math.max(0, Math.min(gw - 1, Math.floor(p.x / cell)));
        const oy = Math.max(0, Math.min(gh - 1, Math.floor(p.y / cell)));
        occ[oy * gw + ox] = 1;
      }

      // Downsample slightly for clean Bezier anchors
      const sampled: Vec2[] = [];
      const stride = Math.max(2, Math.floor(combined.length / 8));
      for (let i = 0; i < combined.length; i += stride) {
        sampled.push(combined[i]);
      }
      if (sampled[sampled.length - 1] !== combined[combined.length - 1]) {
        sampled.push(combined[combined.length - 1]);
      }
      streamlines.push(polylineToBezierSubPath(sampled, false, 0.25));
    }
  }

  return streamlines;
}

// ============================================================================
// Main Dual-Mode Botanical Extractor
// ============================================================================

export function extractBotanicalMotif(
  cleaned: CleanedScanResult,
  options: BotanicalExtractOptions,
): BotanicalExtractResult {
  const { width, height, lNorm, foregroundMask } = cleaned;
  const totalPixels = width * height;

  // 2.1.1 Structure Tensor & Tangent Flow Field
  const { tx, ty } = computeStructureTensorFlow(lNorm, width, height);

  // 2.1.2 Flow-Guided XDoG (LIC along tangent flow + orthogonal DoG)
  const lic = new Float32Array(totalPixels);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const vx = tx[idx];
      const vy = ty[idx];
      let sum = lNorm[idx] * 2;
      let wSum = 2;
      for (let s = -3; s <= 3; s++) {
        if (s === 0) continue;
        const w = 1 - Math.abs(s) / 4;
        sum += bilinearSample(lNorm, width, height, x + vx * s, y + vy * s) * w;
        wSum += w;
      }
      lic[idx] = sum / wSum;
    }
  }

  const sigma = 1.0;
  const kSigma = 1.6;
  const pWeight = 2.0 + 12.0 * clamp(options.lineCrispness, 0, 1);
  const g1 = new Float32Array(7);
  const g2 = new Float32Array(7);
  let s1 = 0;
  let s2 = 0;
  for (let i = -3; i <= 3; i++) {
    g1[i + 3] = Math.exp(-(i * i) / (2 * sigma * sigma));
    g2[i + 3] = Math.exp(-(i * i) / (2 * kSigma * kSigma));
    s1 += g1[i + 3];
    s2 += g2[i + 3];
  }
  for (let i = 0; i < 7; i++) {
    g1[i] /= s1;
    g2[i] /= s2;
  }

  const xdog = new Float32Array(totalPixels);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      // Orthogonal normal n = (-ty, tx)
      const nx = -ty[idx];
      const ny = tx[idx];
      let v1 = 0;
      let v2 = 0;
      for (let k = -3; k <= 3; k++) {
        const sample = bilinearSample(lic, width, height, x + nx * k, y + ny * k);
        v1 += sample * g1[k + 3];
        v2 += sample * g2[k + 3];
      }
      xdog[idx] = (1 + pWeight) * v1 - pWeight * v2;
    }
  }

  // 2.1.3 Inkwash Shadow Core & Tonal Curve -> inkDensity [0..1]
  const inkDensity = new Float32Array(totalPixels);
  const gammaInk = clamp(options.inkwashDepth, 0.3, 2.5);
  const thresh = clamp(options.inkThreshold, 0.05, 0.95);
  const tauLow = Math.max(0.02, thresh - 0.16);
  const tauHigh = Math.min(0.99, thresh + 0.16);

  for (let i = 0; i < totalPixels; i++) {
    if (foregroundMask[i] === 0) {
      inkDensity[i] = 0;
      continue;
    }
    const tonal = Math.pow(clamp(lNorm[i], 0, 1), gammaInk);
    const eClamped = clamp(xdog[i], 0, 1);
    const lMod = clamp(tonal * (0.45 + 0.55 * eClamped), 0, 1);
    const ink = 1 - smoothstep(tauLow, tauHigh, lMod);
    // Keep crisp edge strokes from strong negative XDoG edges
    const edgeBoost = xdog[i] < 0.72 ? clamp((0.72 - xdog[i]) * 1.4, 0, 1) : 0;
    inkDensity[i] = clamp(Math.max(ink, edgeBoost * 0.85), 0, 1);
  }

  // Closed outer silhouette (shared by Mode A knockout & Mode B)
  const closingR = clamp(Math.round(options.cordonnetWidthPx + 2), 3, 6);
  const silhouetteMask = computeClosedOuterSilhouette(
    foregroundMask,
    width,
    height,
    closingR,
  );
  const rawSilhouetteLoops = traceIsoContours(silhouetteMask, width, height, 128);
  const silhouettePolygons: Vec2[][] = [];
  const silhouetteSubPaths: SubPathData[] = [];

  for (const loop of rawSilhouetteLoops) {
    const simplified = simplifyClosedPolygonRDP(loop, 1.35);
    if (simplified.length >= 3 && Math.abs(computePolygonSignedArea(simplified)) >= 20) {
      silhouettePolygons.push(simplified);
      silhouetteSubPaths.push(fitClosedPolygonToBezierSubPath(simplified, 0.22));
    }
  }

  if (options.extractionMode === 'engrave-bw') {
    const colorRgba = new Uint8ClampedArray(totalPixels * 4);
    const elevationBuffer = new Uint8Array(totalPixels);

    for (let i = 0; i < totalPixels; i++) {
      const ink = inkDensity[i];
      const cIdx = i * 4;
      elevationBuffer[i] = Math.round(ink * 255);
      if (options.transparentBg) {
        colorRgba[cIdx] = 20;
        colorRgba[cIdx + 1] = 20;
        colorRgba[cIdx + 2] = 20;
        colorRgba[cIdx + 3] = Math.round(ink * 255);
      } else {
        const v = Math.round((1 - ink) * 255);
        colorRgba[cIdx] = v;
        colorRgba[cIdx + 1] = v;
        colorRgba[cIdx + 2] = v;
        colorRgba[cIdx + 3] = 255;
      }
    }

    // Vectorize crisp dark ink regions (Marching Squares + RDP + Cubic Bezier)
    const inkLoops = traceIsoContours(inkDensity, width, height, 0.42);
    const inkSubPaths: SubPathData[] = [];
    for (const loop of inkLoops) {
      const simp = simplifyClosedPolygonRDP(loop, 1.1);
      if (simp.length >= 3) {
        inkSubPaths.push(fitClosedPolygonToBezierSubPath(simp, 0.2));
      }
    }

    const svgMarkup = serializeEngraveSvg(
      width,
      height,
      inkSubPaths.length > 0 ? inkSubPaths : silhouetteSubPaths,
      options.transparentBg,
    );

    // Separate Print B&W output (colorRgba & svgMarkup stay black ink on white/transparent)
    // vs Insert Into Lace Canvas vectorLayers (ivory thread on dark canvas unless opaque paper backing).
    const hasPaperBacking = options.opaquePaperBacking ?? !options.transparentBg;
    const canvasThreadColor = options.threadColor ?? '#F5F0E6';
    const vectorLayers: GeneratedSubLayer[] = [];

    if (hasPaperBacking) {
      if (silhouetteSubPaths.length > 0) {
        vectorLayers.push({
          id: createNodeId('sub'),
          name: 'Engrave Silhouette',
          role: 'botanical',
          booleanOp: 'add',
          semanticRole: 'motif',
          knockoutBelow: true,
          elevation: 0.35,
          threadRoundness: 0.5,
          fillEnabled: true,
          fillColor: '#FFFFFF',
          fillOpacity: 1,
          strokeEnabled: false,
          strokeColor: '#141414',
          strokeWidth: 0,
          opacity: 1,
          subPaths: silhouetteSubPaths,
        });
      }
      if (inkSubPaths.length > 0) {
        vectorLayers.push({
          id: createNodeId('sub'),
          name: 'Engrave Ink Linework',
          role: 'botanical',
          booleanOp: 'add',
          semanticRole: 'motif',
          knockoutBelow: false,
          elevation: 0.85,
          threadRoundness: 0.75,
          fillEnabled: true,
          fillColor: '#141414',
          fillOpacity: 1,
          strokeEnabled: false,
          strokeColor: '#141414',
          strokeWidth: 0,
          opacity: 1,
          subPaths: inkSubPaths,
        });
      }
    } else {
      const darkCanvasLinework = inkSubPaths.length > 0 ? inkSubPaths : silhouetteSubPaths;
      if (darkCanvasLinework.length > 0) {
        vectorLayers.push({
          id: createNodeId('sub'),
          name: 'Engrave Ink Linework',
          role: 'botanical',
          booleanOp: 'add',
          semanticRole: 'motif',
          knockoutBelow: false,
          elevation: 0.85,
          threadRoundness: 0.75,
          fillEnabled: true,
          fillColor: canvasThreadColor,
          fillOpacity: 1,
          strokeEnabled: false,
          strokeColor: canvasThreadColor,
          strokeWidth: 0,
          opacity: 1,
          subPaths: darkCanvasLinework,
        });
      }
    }

    return {
      width,
      height,
      extractionMode: 'engrave-bw',
      colorRgba,
      elevationBuffer,
      inkDensity,
      silhouetteMask,
      silhouettePolygons,
      vectorLayers,
      svgMarkup,
    };
  }

  // ==========================================================================
  // Mode B: Lace Thread Engraving & 4-Layer Semantic Decomposition
  // ==========================================================================

  // Internal Openwork Veins / Bright Center Eyelets inside closed silhouette
  const openworkMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    if (silhouetteMask[i] > 0 && foregroundMask[i] === 0) {
      openworkMask[i] = 255;
    }
  }
  const holeLoops = traceIsoContours(openworkMask, width, height, 128);
  const holeSubPaths: SubPathData[] = [];
  for (const loop of holeLoops) {
    if (Math.abs(computePolygonSignedArea(loop)) < 16) continue;
    const simp = simplifyClosedPolygonRDP(loop, 1.2);
    if (simp.length >= 3) {
      holeSubPaths.push(fitClosedPolygonToBezierSubPath(simp, 0.22));
    }
  }

  // Directional Thread Hatching (elevation: 0.55)
  const hatchSubPaths = generateDirectionalThreadHatching(
    silhouetteMask,
    openworkMask,
    lNorm,
    tx,
    ty,
    width,
    height,
    options.threadPitchPx,
  );

  // Internal petal ridge curves from strong XDoG lines (elevation: 1.0)
  const ridgeMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    if (silhouetteMask[i] > 0 && openworkMask[i] === 0 && inkDensity[i] > 0.62) {
      ridgeMask[i] = 255;
    }
  }
  const ridgeLoops = traceIsoContours(ridgeMask, width, height, 128);
  const ridgeSubPaths: SubPathData[] = [];
  for (const loop of ridgeLoops) {
    if (Math.abs(computePolygonSignedArea(loop)) < 12) continue;
    const simp = simplifyClosedPolygonRDP(loop, 1.3);
    if (simp.length >= 3) {
      ridgeSubPaths.push(fitClosedPolygonToBezierSubPath(simp, 0.22));
    }
  }

  const cordonnetW = clamp(options.cordonnetWidthPx, 0, 10);
  const pitch = clamp(options.threadPitchPx, 3, 12);

  const vectorLayers: GeneratedSubLayer[] = [];

  // Layer 1: Closed Outer Knockout Silhouette
  if (silhouetteSubPaths.length > 0) {
    vectorLayers.push({
      id: createNodeId('sub'),
      name: 'Botanical Knockout Silhouette',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: true,
      elevation: 0.35,
      threadRoundness: 0.45,
      fillEnabled: true,
      fillColor: '#F5F0E6',
      fillPattern: 'fine-mesh',
      fillHatchSpacing: pitch,
      fillHatchAngleDeg: 45,
      fillOpacity: 0.16,
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: silhouetteSubPaths,
    });
  }

  // Layer 2: Directional Thread Hatching (elevation: 0.55)
  if (hatchSubPaths.length > 0) {
    vectorLayers.push({
      id: createNodeId('sub'),
      name: 'Directional Thread Hatching',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 0.55,
      threadRoundness: 0.78,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#F5F0E6',
      strokeWidth: Math.max(1.1, pitch * 0.34),
      opacity: 0.94,
      subPaths: hatchSubPaths,
    });
  }

  // Layer 3: Cordonnet Raised Border & Petal Ridges (elevation: 1.0)
  if (cordonnetW > 0 && (silhouetteSubPaths.length > 0 || ridgeSubPaths.length > 0)) {
    vectorLayers.push({
      id: createNodeId('sub'),
      name: 'Cordonnet Raised Border',
      role: 'botanical',
      booleanOp: 'add',
      semanticRole: 'motif',
      knockoutBelow: false,
      elevation: 1.0,
      threadRoundness: 0.95,
      fillEnabled: false,
      fillColor: '#F5F0E6',
      strokeEnabled: true,
      strokeColor: '#FAF6EE',
      strokeWidth: cordonnetW,
      strokeAlign: 'center',
      opacity: 1,
      subPaths: [...silhouetteSubPaths, ...ridgeSubPaths.slice(0, 60)],
    });
  }

  // Layer 4: Internal Openwork Veins (layerRole: 'hole', punchThroughFond: true)
  if (holeSubPaths.length > 0) {
    vectorLayers.push({
      id: createNodeId('sub'),
      name: 'Internal Openwork Veins',
      role: 'botanical',
      booleanOp: 'subtract',
      semanticRole: 'hole',
      knockoutBelow: false,
      punchThroughFond: true,
      elevation: 0,
      threadRoundness: 0,
      fillEnabled: true,
      fillColor: '#000000',
      strokeEnabled: false,
      strokeColor: '#F5F0E6',
      strokeWidth: 0,
      opacity: 1,
      subPaths: holeSubPaths,
    });
  }

  // Build 3-tier raster elevationBuffer & preview RGBA for fast UI & unit verification
  const colorRgba = new Uint8ClampedArray(totalPixels * 4);
  const elevationBuffer = new Uint8Array(totalPixels);
  const cordRadius = Math.max(1, Math.round(cordonnetW * 0.5));

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const cIdx = i * 4;
      if (silhouetteMask[i] === 0 || openworkMask[i] > 0) {
        elevationBuffer[i] = 0;
        if (!options.transparentBg) {
          colorRgba[cIdx] = 255;
          colorRgba[cIdx + 1] = 255;
          colorRgba[cIdx + 2] = 255;
          colorRgba[cIdx + 3] = 255;
        }
        continue;
      }

      // Check if pixel is on outer cordonnet border ring
      let isBorder = false;
      for (let dy = -cordRadius; dy <= cordRadius && !isBorder; dy += Math.max(1, cordRadius)) {
        const ny = clamp(y + dy, 0, height - 1);
        for (let dx = -cordRadius; dx <= cordRadius; dx += Math.max(1, cordRadius)) {
          const nx = clamp(x + dx, 0, width - 1);
          if (silhouetteMask[ny * width + nx] === 0) {
            isBorder = true;
            break;
          }
        }
      }

      if (isBorder || inkDensity[i] > 0.72) {
        elevationBuffer[i] = 255; // 1.0 Cordonnet
        colorRgba[cIdx] = 250;
        colorRgba[cIdx + 1] = 246;
        colorRgba[cIdx + 2] = 238;
        colorRgba[cIdx + 3] = 255;
      } else {
        // Directional hatch stripe modulation
        const phase = Math.sin(((x * tx[i] - y * ty[i]) * Math.PI * 2) / Math.max(3, pitch));
        if (phase > -0.15) {
          elevationBuffer[i] = Math.round(0.55 * 255); // 0.55 Directional Hatch
          colorRgba[cIdx] = 240;
          colorRgba[cIdx + 1] = 235;
          colorRgba[cIdx + 2] = 224;
          colorRgba[cIdx + 3] = 235;
        } else {
          elevationBuffer[i] = Math.round(0.22 * 255); // 0.22 Fine backing
          colorRgba[cIdx] = 228;
          colorRgba[cIdx + 1] = 222;
          colorRgba[cIdx + 2] = 212;
          colorRgba[cIdx + 3] = 90;
        }
      }
    }
  }

  const svgMarkup = serializeEngraveSvg(
    width,
    height,
    silhouetteSubPaths,
    options.transparentBg,
    '#F5F0E6',
  );

  return {
    width,
    height,
    extractionMode: 'lace-thread',
    colorRgba,
    elevationBuffer,
    inkDensity,
    silhouetteMask,
    silhouettePolygons,
    vectorLayers,
    svgMarkup,
  };
}
