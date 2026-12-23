/**
 * What a cast into a dungeon's water can land (doc 27 §2.3, "The pools").
 */
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import {
    fishOpen,
    type FishPoolEntry,
    type FishTier,
} from '../../../shared/config/fishing/fishing.config';
import { FISHING_POOLS, FISHING_THEME_POOLS } from '../config/fishing-pools.generated';

/**
 * The union of the dungeon's `themeTags` pools, each species once and in the
 * pond's own order, so the order of the tags does not change a seeded roll.
 *
 * The whole pond pool instead when that union holds no common species open at
 * progress level 0, and for a dungeon the registry does not know. `rollBite`
 * needs that species: it is what gives some tier weight for a player who has
 * cleared nothing. Water-only dungeons fall back too, because the `water` tag
 * names no second type.
 */
export function dungeonFishingPools(
    def: Pick<DungeonDef, 'themeTags'> | undefined,
): Record<FishTier, readonly FishPoolEntry[]> {
    if (!def) return FISHING_POOLS;
    const themed = {
        common: themedTier(def, 'common'),
        uncommon: themedTier(def, 'uncommon'),
        rare: themedTier(def, 'rare'),
        veryRare: themedTier(def, 'veryRare'),
    };
    return themed.common.some(entry => fishOpen(entry, 0)) ? themed : FISHING_POOLS;
}

function themedTier(
    def: Pick<DungeonDef, 'themeTags'>,
    tier: FishTier,
): readonly FishPoolEntry[] {
    const species = new Set(
        def.themeTags.flatMap(tag => FISHING_THEME_POOLS[tag][tier].map(entry => entry.species)),
    );
    return FISHING_POOLS[tier].filter(entry => species.has(entry.species));
}
