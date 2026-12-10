import type { ArchetypePreset, LaceShuiArchetypeId, LaceShuiParams } from './grammarTypes';

export type CanonicalLaceShuiArchetypeId =
  | 'raschel-floral-lotus'
  | 'chantilly-sheer-blossom'
  | 'venise-guipure-relief'
  | 'gothic-rose-tracery'
  | 'broderie-anglaise-eyelet';

const ARCHETYPE_ALIASES: Record<LaceShuiArchetypeId, CanonicalLaceShuiArchetypeId> = {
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

export function getArchetypePreset(id: LaceShuiArchetypeId): ArchetypePreset {
  const canonical = normalizeArchetypeId(id);
  return LACE_SHUI_ARCHETYPES.find((p) => p.id === canonical) ?? LACE_SHUI_ARCHETYPES[0];
}

export function createDefaultLaceShuiParams(
  archetype: LaceShuiArchetypeId = 'raschel-floral-lotus',
  seed = 4208,
): LaceShuiParams {
  const preset = getArchetypePreset(archetype);
  return {
    ...preset.defaults,
    seed,
  };
}
