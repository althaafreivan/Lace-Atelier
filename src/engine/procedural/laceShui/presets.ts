import type { ArchetypePreset, LaceShuiArchetypeId, LaceShuiParams } from './grammarTypes';

export const LACE_SHUI_ARCHETYPES: ArchetypePreset[] = [
  {
    id: 'victorian-floral',
    name: 'Victorian Floral Scallop',
    subtitle: 'Round scallop α=1.0, clothoid vines, superformula roses & fine tulle',
    defaults: {
      archetype: 'victorian-floral',
      archCount: 4,
      archPointiness: 1.0,
      floralDensity: 0.72,
      vineComplexity: 0.68,
      bridgeTulleMix: 0.62,
      threadWeight: 1.0,
    },
  },
  {
    id: 'gothic-cathedral',
    name: 'Gothic Cathedral Arch',
    subtitle: 'Pointed ogive α=0.55, 8-fold rose tracery & tall lancet eyelets',
    defaults: {
      archetype: 'gothic-cathedral',
      archCount: 4,
      archPointiness: 0.55,
      floralDensity: 0.78,
      vineComplexity: 0.45,
      bridgeTulleMix: 0.48,
      threadWeight: 1.05,
    },
  },
  {
    id: 'venise-guipure',
    name: 'Venise Guipure Relief',
    subtitle: 'Zero tulle, high-relief embroidery, dense knotted Guipure bridges',
    defaults: {
      archetype: 'venise-guipure',
      archCount: 3,
      archPointiness: 0.92,
      floralDensity: 0.85,
      vineComplexity: 0.74,
      bridgeTulleMix: 0.0,
      threadWeight: 1.25,
    },
  },
  {
    id: 'baroque-rinceaux',
    name: 'Baroque Rinceaux Border',
    subtitle: 'Sweeping S-scrolls, variable-width acanthus fronds & rich double rail',
    defaults: {
      archetype: 'baroque-rinceaux',
      archCount: 2,
      archPointiness: 1.32,
      floralDensity: 0.64,
      vineComplexity: 0.92,
      bridgeTulleMix: 0.52,
      threadWeight: 1.15,
    },
  },
  {
    id: 'delicate-eyelet',
    name: 'Delicate Eyelet Trim',
    subtitle: 'Shallow scalloped broderie anglaise with crisp satin-bound cutouts',
    defaults: {
      archetype: 'delicate-eyelet',
      archCount: 6,
      archPointiness: 1.05,
      floralDensity: 0.48,
      vineComplexity: 0.25,
      bridgeTulleMix: 0.04,
      threadWeight: 0.92,
    },
  },
];

export function getArchetypePreset(id: LaceShuiArchetypeId): ArchetypePreset {
  return LACE_SHUI_ARCHETYPES.find((p) => p.id === id) ?? LACE_SHUI_ARCHETYPES[0];
}

export function createDefaultLaceShuiParams(
  archetype: LaceShuiArchetypeId = 'victorian-floral',
  seed = 4208,
): LaceShuiParams {
  const preset = getArchetypePreset(archetype);
  return {
    ...preset.defaults,
    seed,
  };
}
