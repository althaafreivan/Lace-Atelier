import type { Vec2 } from '../document/schema';
import type { GeneratedSubLayer } from '../procedural/laceShui/grammarTypes';

export interface RawRgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type TouchUpMode = 'keep' | 'erase';

export interface ScanCleanerParams {
  paperNormalize: boolean;
  denoiseStrength: number; // 0..1
  foxingRemoval: number; // 0..1
  autoRemoveCaption: boolean;
  minSpeckleAreaRatio?: number; // default 0.0003 (0.03%)
  manualDeltaMask?: Int8Array; // 1 = force keep, -1 = force erase, 0 = auto
  quality?: 'preview' | 'full';
}

export interface CleanedScanResult {
  width: number;
  height: number;
  cleanedRgba: Uint8ClampedArray;
  lNorm: Float32Array;
  aNorm: Float32Array;
  bNorm: Float32Array;
  foregroundScore: Float32Array;
  foregroundMask: Uint8Array;
  paperBaseLab: [number, number, number];
  prunedSpeckleCount: number;
  prunedCaptionCount: number;
}

export type BotanicalExtractionMode = 'engrave-bw' | 'lace-thread';

export interface BotanicalExtractOptions {
  extractionMode: BotanicalExtractionMode;
  inkThreshold: number; // 0..1
  lineCrispness: number; // 0..1
  inkwashDepth: number; // 0.3..2.5
  threadPitchPx: number; // 3..12
  cordonnetWidthPx: number; // 0..10
  transparentBg: boolean;
  opaquePaperBacking?: boolean;
  threadColor?: string;
  /** 'preview' uses faster coarse contour simplification for interactive slider scrubs. */
  quality?: 'preview' | 'full';
}

export interface BotanicalExtractResult {
  width: number;
  height: number;
  extractionMode: BotanicalExtractionMode;
  colorRgba: Uint8ClampedArray;
  elevationBuffer: Uint8Array;
  inkDensity: Float32Array;
  silhouetteMask: Uint8Array;
  silhouettePolygons: Vec2[][];
  vectorLayers: GeneratedSubLayer[];
  svgMarkup: string;
}

export type ImageToLaceArchitecture =
  | 'none'
  | 'scalloped-trim'
  | 'insertion-band'
  | 'allover-2d';

export type BorderRailStyle = 'fan-shell' | 'diamond-chevron' | 'scalloped-picot';

export type GroundNetPattern =
  | 'hex-tulle'
  | 'spiderweb'
  | 'diamond-bobbinet'
  | 'hex-honeycomb'
  | 'point-de-paris'
  | 'spiderweb-guipure';

export interface ImageToLaceParams {
  architecture: ImageToLaceArchitecture;
  repeatCount: number; // 1..4
  symmetryStyle: 'p111' | 'p1m1';
  stemTiltDeg: number; // -35..35
  scallopMarginPx: number; // 12..64
  borderRailStyle: BorderRailStyle;
  fillerTendrils: number; // 0..1
  groundNetScale: number; // 14..48
  groundNetPattern: GroundNetPattern;
  knockoutGapPx: number; // 0..12
  seed: number;
}

export function createDefaultImageToLaceParams(): ImageToLaceParams {
  return {
    architecture: 'scalloped-trim',
    repeatCount: 3,
    symmetryStyle: 'p1m1',
    stemTiltDeg: 10,
    scallopMarginPx: 26,
    borderRailStyle: 'fan-shell',
    fillerTendrils: 0.65,
    groundNetScale: 24,
    groundNetPattern: 'hex-tulle',
    knockoutGapPx: 2.5,
    seed: 1894,
  };
}
