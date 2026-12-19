import type { PatternDomain, SymmetryMode } from '../../document/schema';
import type { ArchetypePreset, LaceShuiArchetypeId, LaceShuiParams } from './grammarTypes';

export type CanonicalV7Trim1DId =
  | 'trim-spoked-wheel'
  | 'trim-scalloped-shell'
  | 'trim-double-rail-vine'
  | 'trim-venetian-scroll'
  | 'trim-raschel-lotus';

export type CanonicalV7Pattern2DId =
  | 'pat2d-chantilly-ogee'
  | 'pat2d-guipure-lotus'
  | 'pat2d-baroque-damask'
  | 'pat2d-swiss-eyelet';

export type CanonicalLaceShuiArchetypeId =
  | 'freeform-trim-1d'
  | 'freeform-pattern-2d'
  | CanonicalV7Trim1DId
  | CanonicalV7Pattern2DId
  | 'raschel-floral-lotus'
  | 'chantilly-sheer-blossom'
  | 'venise-guipure-relief'
  | 'gothic-rose-tracery'
  | 'broderie-anglaise-eyelet';

export interface PresetDomainMeta {
  domain: PatternDomain;
  tileWidth: number;
  tileHeight: number;
  defaultSymmetryMode: SymmetryMode;
  name: string;
  subtitle: string;
  isV7: boolean;
}

const ARCHETYPE_ALIASES: Record<LaceShuiArchetypeId, CanonicalLaceShuiArchetypeId> = {
  'freeform-trim-1d': 'freeform-trim-1d',
  'freeform-pattern-2d': 'freeform-pattern-2d',
  'trim-spoked-wheel': 'trim-spoked-wheel',
  'trim-scalloped-shell': 'trim-scalloped-shell',
  'trim-double-rail-vine': 'trim-double-rail-vine',
  'trim-venetian-scroll': 'trim-venetian-scroll',
  'trim-raschel-lotus': 'trim-raschel-lotus',
  'pat2d-chantilly-ogee': 'pat2d-chantilly-ogee',
  'pat2d-guipure-lotus': 'pat2d-guipure-lotus',
  'pat2d-baroque-damask': 'pat2d-baroque-damask',
  'pat2d-swiss-eyelet': 'pat2d-swiss-eyelet',
  'raschel-floral-lotus': 'raschel-floral-lotus',
  'chantilly-sheer-blossom': 'chantilly-sheer-blossom',
  'venise-guipure-relief': 'venise-guipure-relief',
  'gothic-rose-tracery': 'gothic-rose-tracery',
  'broderie-anglaise-eyelet': 'broderie-anglaise-eyelet',
  'victorian-floral': 'raschel-floral-lotus',
  'baroque-rinceaux': 'chantilly-sheer-blossom',
  'venise-guipure': 'venise-guipure-relief',
  'gothic-cathedral': 'gothic-rose-tracery',
  'delicate-eyelet': 'broderie-anglaise-eyelet',
};

export function normalizeArchetypeId(
  id: string | undefined | null,
): CanonicalLaceShuiArchetypeId {
  if (!id) return 'raschel-floral-lotus';
  return ARCHETYPE_ALIASES[id as LaceShuiArchetypeId] ?? 'raschel-floral-lotus';
}

export const V7_TRIM1D_PRESETS: ArchetypePreset[] = [
  {
    id: 'trim-spoked-wheel',
    name: 'Spoked Wheel Medallion',
    subtitle: 'Double heading rail, radial tapered spokes, concentric arcs & double-dot picots',
    defaults: {
      archetype: 'trim-spoked-wheel',
      archCount: 4,
      archPointiness: 1.0,
      floralDensity: 0.78,
      vineComplexity: 0.55,
      bridgeTulleMix: 0.62,
      threadWeight: 1.0,
      organicImperfection: 0.35,
      fondMeshScale: 24,
      knockoutGapPx: 1.4,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'trim-scalloped-shell',
    name: 'Scalloped Shell & Fond',
    subtitle: 'Hex honeycomb ground, 7-lobe radiating shells with curvilinear hatch & valley pearls',
    defaults: {
      archetype: 'trim-scalloped-shell',
      archCount: 3,
      archPointiness: 0.95,
      floralDensity: 0.84,
      vineComplexity: 0.5,
      bridgeTulleMix: 0.85,
      threadWeight: 0.95,
      organicImperfection: 0.42,
      fondMeshScale: 22,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'trim-double-rail-vine',
    name: 'Double-Rail Floral Vine',
    subtitle: 'Parallel eyelet borders, intertwined sine vines, 5-petal blossoms & clothoid sprigs',
    defaults: {
      archetype: 'trim-double-rail-vine',
      archCount: 4,
      archPointiness: 1.0,
      floralDensity: 0.76,
      vineComplexity: 0.72,
      bridgeTulleMix: 0.76,
      threadWeight: 0.98,
      organicImperfection: 0.48,
      fondMeshScale: 24,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'trim-venetian-scroll',
    name: 'Venetian Scroll & Picot',
    subtitle: 'Sculpted tapered C/S-scrolls, tangential picot brides & dense honeycomb fond',
    defaults: {
      archetype: 'trim-venetian-scroll',
      archCount: 3,
      archPointiness: 1.05,
      floralDensity: 0.82,
      vineComplexity: 0.86,
      bridgeTulleMix: 0.42,
      threadWeight: 1.12,
      organicImperfection: 0.5,
      fondMeshScale: 20,
      knockoutGapPx: 2.0,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'trim-raschel-lotus',
    name: 'Artisan Raschel Lotus',
    subtitle: 'Multi-tier lotus fans, veined acanthus leaves, C1 contour scallop & honeycomb net',
    defaults: {
      archetype: 'trim-raschel-lotus',
      archCount: 3,
      archPointiness: 1.0,
      floralDensity: 0.86,
      vineComplexity: 0.74,
      bridgeTulleMix: 0.8,
      threadWeight: 1.0,
      organicImperfection: 0.45,
      fondMeshScale: 22,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
];

export const V7_PATTERN2D_PRESETS: ArchetypePreset[] = [
  {
    id: 'pat2d-chantilly-ogee',
    name: 'Chantilly Ogee Botanical',
    subtitle: 'Bobbinet tulle ground, S-curve ogee trellis & 3-scale blossoms, bellflowers & leaves',
    defaults: {
      archetype: 'pat2d-chantilly-ogee',
      archCount: 2,
      archPointiness: 1.0,
      floralDensity: 0.8,
      vineComplexity: 0.72,
      bridgeTulleMix: 0.9,
      threadWeight: 0.94,
      organicImperfection: 0.45,
      fondMeshScale: 24,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'pat2d-guipure-lotus',
    name: 'Guipure Overlapping Lotus',
    subtitle: '3-wave depth Poisson blooms with full auto-knockout over spiderweb guipure net',
    defaults: {
      archetype: 'pat2d-guipure-lotus',
      archCount: 2,
      archPointiness: 1.0,
      floralDensity: 0.82,
      vineComplexity: 0.68,
      bridgeTulleMix: 0.55,
      threadWeight: 1.05,
      organicImperfection: 0.52,
      fondMeshScale: 28,
      knockoutGapPx: 1.6,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'pat2d-baroque-damask',
    name: 'Baroque Damask Brocade',
    subtitle: 'Symmetrical acanthus medallions & double ogee frame for Opaque Brocade or Sheer Lace',
    defaults: {
      archetype: 'pat2d-baroque-damask',
      archCount: 2,
      archPointiness: 0.95,
      floralDensity: 0.88,
      vineComplexity: 0.76,
      bridgeTulleMix: 0.7,
      threadWeight: 1.08,
      organicImperfection: 0.25,
      fondMeshScale: 24,
      knockoutGapPx: 1.6,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'pat2d-swiss-eyelet',
    name: 'Swiss Dot & Eyelet Tulle',
    subtitle: 'Half-drop ultra-fine hex tulle with raised Swiss dots & Broderie Anglaise eyelets',
    defaults: {
      archetype: 'pat2d-swiss-eyelet',
      archCount: 3,
      archPointiness: 1.0,
      floralDensity: 0.75,
      vineComplexity: 0.35,
      bridgeTulleMix: 0.95,
      threadWeight: 0.96,
      organicImperfection: 0.35,
      fondMeshScale: 22,
      knockoutGapPx: 1.4,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
];

export const LACE_SHUI_ARCHETYPES: ArchetypePreset[] = [
  {
    id: 'raschel-floral-lotus',
    name: 'Raschel Floral Lotus',
    subtitle: 'Sawtooth selvedge, 5-petal gauze lotus fans, openwork leaves & honeycomb net',
    defaults: {
      archetype: 'raschel-floral-lotus',
      archCount: 2,
      archPointiness: 1.0,
      floralDensity: 0.84,
      vineComplexity: 0.72,
      bridgeTulleMix: 0.78,
      threadWeight: 1.0,
    },
  },
  {
    id: 'chantilly-sheer-blossom',
    name: 'Chantilly Sheer Blossom',
    subtitle: 'Ultra-fine hex tulle ground, layered sheer blossoms & delicate eyelash edge',
    defaults: {
      archetype: 'chantilly-sheer-blossom',
      archCount: 3,
      archPointiness: 1.15,
      floralDensity: 0.74,
      vineComplexity: 0.82,
      bridgeTulleMix: 0.92,
      threadWeight: 0.86,
    },
  },
  {
    id: 'venise-guipure-relief',
    name: 'Venise Guipure Relief',
    subtitle: 'Bold sculpted cordonnet petals, veined gauze relief & dense picot brides',
    defaults: {
      archetype: 'venise-guipure-relief',
      archCount: 2,
      archPointiness: 0.94,
      floralDensity: 0.88,
      vineComplexity: 0.76,
      bridgeTulleMix: 0.34,
      threadWeight: 1.24,
    },
  },
  {
    id: 'gothic-rose-tracery',
    name: 'Gothic Rose & Tracery',
    subtitle: 'Lancet pointed fans, 8-fold rose tracery medallions & honeycomb ground',
    defaults: {
      archetype: 'gothic-rose-tracery',
      archCount: 3,
      archPointiness: 0.62,
      floralDensity: 0.80,
      vineComplexity: 0.56,
      bridgeTulleMix: 0.68,
      threadWeight: 1.04,
    },
  },
  {
    id: 'broderie-anglaise-eyelet',
    name: 'Broderie Anglaise Eyelet',
    subtitle: 'Multi-lobed eyelet fans bound in crisp satin cordonnet & veined leaves',
    defaults: {
      archetype: 'broderie-anglaise-eyelet',
      archCount: 4,
      archPointiness: 1.04,
      floralDensity: 0.68,
      vineComplexity: 0.44,
      bridgeTulleMix: 0.58,
      threadWeight: 0.96,
    },
  },
];

const FREEFORM_PRESETS: ArchetypePreset[] = [
  {
    id: 'freeform-trim-1d',
    name: 'Freeform 1D Trim',
    subtitle: 'Seed-driven 7-gene scalloped lace trim with parametric species',
    defaults: {
      archetype: 'freeform-trim-1d',
      archCount: 3,
      archPointiness: 1.0,
      floralDensity: 0.55,
      vineComplexity: 0.6,
      bridgeTulleMix: 0.65,
      threadWeight: 1.0,
      organicImperfection: 0.45,
      fondMeshScale: 24,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
  {
    id: 'freeform-pattern-2d',
    name: 'Freeform 2D All-Over',
    subtitle: 'Seed-driven 7-gene seamless 2D pattern with symbol instancing',
    defaults: {
      archetype: 'freeform-pattern-2d',
      archCount: 2,
      archPointiness: 1.0,
      floralDensity: 0.55,
      vineComplexity: 0.6,
      bridgeTulleMix: 0.72,
      threadWeight: 1.0,
      organicImperfection: 0.45,
      fondMeshScale: 26,
      knockoutGapPx: 1.5,
      flowAlignedHatch: true,
      openworkHoles: true,
    },
  },
];

const ALL_PRESETS: ArchetypePreset[] = [
  ...FREEFORM_PRESETS,
  ...V7_TRIM1D_PRESETS,
  ...V7_PATTERN2D_PRESETS,
  ...LACE_SHUI_ARCHETYPES,
];

export function getPresetDomainMeta(id: LaceShuiArchetypeId): PresetDomainMeta {
  const canonical = normalizeArchetypeId(id);
  const preset = ALL_PRESETS.find((p) => p.id === canonical) ?? V7_TRIM1D_PRESETS[4];
  switch (canonical) {
    case 'freeform-trim-1d':
      return {
        domain: 'trim-1d',
        tileWidth: 1024,
        tileHeight: 512,
        defaultSymmetryMode: 'frieze-p1',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'freeform-pattern-2d':
      return {
        domain: 'pattern-2d',
        tileWidth: 1024,
        tileHeight: 1024,
        defaultSymmetryMode: 'wall-p2mm',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'pat2d-chantilly-ogee':
      return {
        domain: 'pattern-2d',
        tileWidth: 1024,
        tileHeight: 1024,
        defaultSymmetryMode: 'wall-p2mm',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'pat2d-guipure-lotus':
      return {
        domain: 'pattern-2d',
        tileWidth: 1024,
        tileHeight: 1024,
        defaultSymmetryMode: 'wall-p1',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'pat2d-baroque-damask':
      return {
        domain: 'pattern-2d',
        tileWidth: 1024,
        tileHeight: 1024,
        defaultSymmetryMode: 'wall-p2mm',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'pat2d-swiss-eyelet':
      return {
        domain: 'pattern-2d',
        tileWidth: 1024,
        tileHeight: 1024,
        defaultSymmetryMode: 'wall-halfdrop',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    case 'trim-spoked-wheel':
    case 'trim-scalloped-shell':
    case 'trim-double-rail-vine':
    case 'trim-venetian-scroll':
    case 'trim-raschel-lotus':
      return {
        domain: 'trim-1d',
        tileWidth: 1024,
        tileHeight: 512,
        defaultSymmetryMode: 'frieze-p1',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: true,
      };
    default:
      return {
        domain: 'trim-1d',
        tileWidth: 1024,
        tileHeight: 512,
        defaultSymmetryMode: 'frieze-p1',
        name: preset.name,
        subtitle: preset.subtitle,
        isV7: false,
      };
  }
}

export function getArchetypePreset(id: LaceShuiArchetypeId): ArchetypePreset {
  const canonical = normalizeArchetypeId(id);
  return ALL_PRESETS.find((p) => p.id === canonical) ?? LACE_SHUI_ARCHETYPES[0];
}

export function createDefaultLaceShuiParams(
  archetype: LaceShuiArchetypeId = 'raschel-floral-lotus',
  seed = 4208,
): LaceShuiParams {
  const preset = getArchetypePreset(archetype);
  return {
    organicImperfection: 0.45,
    fondMeshScale: 24,
    knockoutGapPx: 1.5,
    flowAlignedHatch: true,
    openworkHoles: true,
    ...preset.defaults,
    seed,
  };
}
