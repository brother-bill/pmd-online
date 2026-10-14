import type { ZoneRegistryEntry, ZoneTag } from '../../../../../shared/lib/zones/zone-contract';
import type { ZoneAmbienceBiome } from '../../../../../shared/lib/zones/zone-ambience-contract';

export type BiomeEffect = ZoneAmbienceBiome | 'relic' | 'sea' | 'sky';
export type MoteKind = 'dust' | 'embers' | 'sparkles' | 'bubbles' | 'fireflies';
export interface BiomeSelection {
    readonly effect: BiomeEffect;
    readonly sheets: readonly string[];
    readonly motes?: MoteKind;
    readonly surface?: 'caustics' | 'pulse';
}
const effects: Readonly<Record<BiomeEffect, BiomeSelection>> = {
    forest: { effect: 'forest', sheets: ['Leaf_Storm.1', 'Petal_Blizzard.1'] },
    volcano: { effect: 'volcano', sheets: ['Heat_Wave.1'], motes: 'embers' },
    ice: { effect: 'ice', sheets: ['Snow.16'] },
    desert: { effect: 'desert', sheets: ['Sandstorm.1'] },
    cave: { effect: 'cave', sheets: [], motes: 'dust' },
    relic: { effect: 'relic', sheets: [], motes: 'sparkles' },
    sea: { effect: 'sea', sheets: [], motes: 'bubbles', surface: 'caustics' },
    sky: { effect: 'sky', sheets: ['Clouds_Overhead.1'] },
    plains: { effect: 'plains', sheets: [], motes: 'fireflies' },
    swamp: { effect: 'swamp', sheets: [], motes: 'fireflies' },
    beach: { effect: 'beach', sheets: [] },
};
/** Every Rescue Team group in zone-contract and the registry, including deliberate omissions. */
export const BIOME_GROUPS: Readonly<Record<string, BiomeEffect | null>> = {
    Plains: 'plains', 'South Plains': 'plains', Badlands: null, Ponds: 'plains',
    'Eastern Ponds': 'plains', 'Western Forest': 'forest', Jungle: 'forest',
    'Eastern Forest': 'forest', Volcanoes: 'volcano', Relics: 'relic', Desert: 'desert',
    'Eastern Lakes': null, 'Northern Lakes': null, River: null, 'Mountain Range': null,
    Marsh: null, Caves: 'cave', Ruins: 'relic', Beach: null, Glacier: 'ice',
    'Northern Isles': null, 'Southern Isles': null, 'Western Isles': null, 'Southwest Isles': null,
    'Southern Sea': 'sea', 'Northern Sea': 'sea', Sky: 'sky', 'Boss arenas': null,
};
const tags: Partial<Record<ZoneTag, BiomeEffect>> = {
    forest: 'forest', volcano: 'volcano', ice: 'ice', desert: 'desert', cave: 'cave',
    ruins: 'relic', sea: 'sea', sky: 'sky', plains: 'plains', pond: 'plains', swamp: 'swamp', beach: 'beach',
};
export function selectBiome(row: Pick<ZoneRegistryEntry, 'source' | 'group' | 'tags' | 'slug'>,
    override?: ZoneAmbienceBiome | false): BiomeSelection | null {
    if (override === false) return null;
    if (override) return effects[override];
    const effect = row.source === 'rescue-team' && row.group !== undefined
        ? Object.prototype.hasOwnProperty.call(BIOME_GROUPS, row.group) ? BIOME_GROUPS[row.group] : null : row.tags.map(tag => tags[tag]).find(value => value !== undefined);
    if (!effect) return null;
    return row.slug === 'seafloor-cave-glowing' ? { ...effects[effect], surface: 'pulse' } : effects[effect];
}
