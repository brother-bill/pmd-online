import type { ZoneRegistryEntry, ZoneTag } from '../../../../../shared/config/zones/zone-contract';
import type { ZoneAmbienceBiome } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';

/**
 * What a biome draws. `ZoneAmbienceBiome` is what a sidecar may name; the
 * rest are chosen by group only (`BIOME_GROUPS`) and are not part of the
 * sidecar contract, so no sidecar or boss arena can select them.
 */
export type BiomeEffect = ZoneAmbienceBiome | 'sea' | 'badlands' | 'mountain' | 'isle';
export type MoteKind = 'dust' | 'sand' | 'embers' | 'sparkles' | 'bubbles' | 'fireflies';
/** Motes that GIVE light: drawn over the night's light map (`DISTRICT_LIGHTING_DEPTHS.emissive`). */
export const EMISSIVE_MOTES: readonly MoteKind[] = ['embers', 'fireflies'];
/** Motes that only show from dusk on (`LightingFrame.emissiveStrength`). */
export const NOCTURNAL_MOTES: readonly MoteKind[] = ['fireflies'];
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
    // Sand blown along the shore; the water renderer already carries the surf.
    beach: { effect: 'beach', sheets: [], motes: 'sand' },
    // Dry, broken ground: grit on the wind. Not Sandstorm.1, which buries a painting that is not a desert.
    badlands: { effect: 'badlands', sheets: [], motes: 'sand' },
    // Cloud shadow crossing the slopes; the peaks are high, not snowbound (Mt. Deepgreen, Rainbow Peak).
    mountain: { effect: 'mountain', sheets: ['Clouds_Overhead.1'] },
    // Blossom on the sea wind by day, fireflies from dusk.
    isle: { effect: 'isle', sheets: ['Petal_Blizzard.1'], motes: 'fireflies' },
};
/**
 * Every Rescue Team group in zone-contract and the registry. `null` is a
 * deliberate omission: Boss arenas draw only what their sidecar names, so a
 * missing or broken sidecar never invents a boss floor's weather.
 */
export const BIOME_GROUPS: Readonly<Record<string, BiomeEffect | null>> = {
    Plains: 'plains', 'South Plains': 'plains', Badlands: 'badlands', Ponds: 'plains',
    'Eastern Ponds': 'plains', 'Western Forest': 'forest', Jungle: 'forest',
    'Eastern Forest': 'forest', Volcanoes: 'volcano', Relics: 'relic', Desert: 'desert',
    // Still and running water: fireflies over the banks at dusk, as on the ponds.
    'Eastern Lakes': 'plains', 'Northern Lakes': 'plains', River: 'plains', 'Mountain Range': 'mountain',
    Marsh: 'swamp', Caves: 'cave', Ruins: 'relic', Beach: 'beach', Glacier: 'ice',
    'Northern Isles': 'isle', 'Southern Isles': 'isle', 'Western Isles': 'isle', 'Southwest Isles': 'isle',
    'Southern Sea': 'sea', 'Northern Sea': 'sea', Sky: 'sky', 'Boss arenas': null,
};
/** A zone its group misdescribes. Ice Floe Beach is a frozen shore: snow, not blown sand. */
export const BIOME_SLUGS: Readonly<Record<string, BiomeEffect>> = {
    'ice-floe-beach': 'ice',
};
const tags: Partial<Record<ZoneTag, BiomeEffect>> = {
    forest: 'forest', volcano: 'volcano', ice: 'ice', desert: 'desert', cave: 'cave',
    ruins: 'relic', sea: 'sea', sky: 'sky', plains: 'plains', pond: 'plains', swamp: 'swamp', beach: 'beach',
};
const own = (table: object, key: string): boolean => Object.prototype.hasOwnProperty.call(table, key);
function groupEffect(row: Pick<ZoneRegistryEntry, 'group' | 'slug'>): BiomeEffect | null {
    if (row.group === undefined || !own(BIOME_GROUPS, row.group)) return null;
    const effect = BIOME_GROUPS[row.group];
    return effect && own(BIOME_SLUGS, row.slug) ? BIOME_SLUGS[row.slug] : effect;
}
export function selectBiome(row: Pick<ZoneRegistryEntry, 'source' | 'group' | 'tags' | 'slug'>,
    override?: ZoneAmbienceBiome | false): BiomeSelection | null {
    if (override === false) return null;
    if (override) return effects[override];
    const effect = row.source === 'rescue-team' && row.group !== undefined
        ? groupEffect(row) : row.tags.map(tag => tags[tag]).find(value => value !== undefined);
    if (!effect) return null;
    return row.slug === 'seafloor-cave-glowing' ? { ...effects[effect], surface: 'pulse' } : effects[effect];
}
