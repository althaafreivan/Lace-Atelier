export {
  generateCurvilinearHatch,
  insetContourPolygon,
  clipPolylineToPolygons,
  pointInPolygonStrict,
  type CurvilinearHatchMode,
  type CurvilinearHatchOptions,
  type CurvilinearHatchResult,
} from './curvilinearHatch';

export {
  computeSpineCurvature,
  evaluateCalligraphicWidth,
  expandCalligraphicRibbon,
  type CalligraphicRibbonOptions,
  type CalligraphicRibbonResult,
  type SpineCurvatureData,
} from './calligraphicRibbon';

export {
  generateOrganicBride,
  buildPeriodicC1Scallop,
  type OrganicBrideOptions,
  type OrganicBrideResult,
  type PeriodicScallopResult,
} from './organicBridges';

export {
  jitterScalar,
  jitterPetalParams,
  breakMirrorSymmetry,
  type PetalJitterResult,
  type BreakMirrorOptions,
} from './microAsymmetry';

export {
  buildLayeredBlossom,
  buildLotusCluster,
  buildBellflower,
  buildAcanthusLeaf,
  buildClothoidSprig,
  type BaseMotifOptions,
  type MotifBuildResult,
  type LayeredBlossomOptions,
  type LotusClusterOptions,
  type BellflowerOptions,
  type AcanthusLeafOptions,
  type ClothoidSprigOptions,
} from './botanicalMotifs';
