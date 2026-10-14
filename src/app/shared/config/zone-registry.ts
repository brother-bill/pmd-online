import type { ZoneKind } from '../lib/zones/zone-manifest';

export type ZoneSource = 'rescue-team' | 'explorers';
export type ZoneTag =
    | 'beach' | 'camp' | 'forest' | 'cave' | 'plains' | 'arena'
    | 'badlands' | 'pond' | 'volcano' | 'ruins' | 'desert' | 'lake'
    | 'river' | 'mountain' | 'swamp' | 'ice' | 'island' | 'sea' | 'sky'
    | 'day' | 'evening' | 'night';

/** Native-size frames extracted by the art pipeline; Reduce motion uses frame 0. */
export interface ZoneFrames {
    readonly sheet: string;
    readonly frameW: number;
    readonly frameH: number;
    readonly count: number;
    readonly fps: number;
}

/** Source-independent identity and art for a zone; slugs also become home terrain ids. */
export interface ZoneRegistryEntry {
    readonly slug: string;
    readonly source: ZoneSource;
    /** Original source file/capture id, never a slug invented by the game. */
    readonly sourceId: string;
    /** Shared by variants of the same place. */
    readonly placeId: string;
    readonly tags: readonly ZoneTag[];
    /** Still CDN key; animated variants use frames.sheet instead. */
    readonly image: string;
    readonly frames?: ZoneFrames;
    /** Only named rows may appear in player-facing lists. */
    readonly nameKey?: string;
    /** Catalogue metadata retained for provenance, not player-facing copy. */
    readonly name?: string;
    readonly group?: string;
    readonly kind?: ZoneKind;
}

/** World maps, pickers and the Register share this presentation gate. */
export function isPresentable(row: ZoneRegistryEntry): row is ZoneRegistryEntry & { readonly nameKey: string } {
    return typeof row.nameKey === 'string' && row.nameKey.trim().length > 0;
}

// Rescue Team captures from #2031's staged manifest. sourceId preserves its imgur
// capture id; original game file ids were not recorded by that import. Catalogue
// names remain provenance until translated nameKey rows are supplied.
const ZONE_ROWS = [
    { slug: 'beau-plains', source: 'rescue-team', sourceId: 'H4qKBL2', placeId: 'beau-plains', tags: ['plains'], image: 'feature/zone/beau-plains.png', name: 'Beau Plains', group: 'Plains', kind: 'friend-area' },
    { slug: 'sky-blue-plains', source: 'rescue-team', sourceId: 'eD2mUhn', placeId: 'sky-blue-plains', tags: ['plains'], image: 'feature/zone/sky-blue-plains.png', name: 'Sky Blue Plains', group: 'Plains', kind: 'friend-area' },
    { slug: 'sacred-field', source: 'rescue-team', sourceId: 'YCl4ZgP', placeId: 'sacred-field', tags: ['plains'], image: 'feature/zone/sacred-field.png', name: 'Sacred Field', group: 'Plains', kind: 'friend-area' },
    { slug: 'safari', source: 'rescue-team', sourceId: 'yBTCiuW', placeId: 'safari', tags: ['plains'], image: 'feature/zone/safari.png', name: 'Safari', group: 'South Plains', kind: 'friend-area' },
    { slug: 'wild-plains', source: 'rescue-team', sourceId: '1N6X7zl', placeId: 'wild-plains', tags: ['plains'], image: 'feature/zone/wild-plains.png', name: 'Wild Plains', group: 'South Plains', kind: 'friend-area' },
    { slug: 'ravaged-field', source: 'rescue-team', sourceId: 'ayiAVsH', placeId: 'ravaged-field', tags: ['badlands'], image: 'feature/zone/ravaged-field.png', name: 'Ravaged Field', group: 'Badlands', kind: 'friend-area' },
    { slug: 'magnetic-quarry', source: 'rescue-team', sourceId: 'kPG7UbY', placeId: 'magnetic-quarry', tags: ['badlands'], image: 'feature/zone/magnetic-quarry.png', name: 'Magnetic Quarry', group: 'Badlands', kind: 'friend-area' },
    { slug: 'thunder-meadow', source: 'rescue-team', sourceId: 'H2nchMb', placeId: 'thunder-meadow', tags: ['badlands'], image: 'feature/zone/thunder-meadow.png', name: 'Thunder Meadow', group: 'Badlands', kind: 'friend-area' },
    { slug: 'turtleshell-pond', source: 'rescue-team', sourceId: 'kBj8nTQ', placeId: 'turtleshell-pond', tags: ['pond'], image: 'feature/zone/turtleshell-pond.png', name: 'Turtleshell Pond', group: 'Ponds', kind: 'friend-area' },
    { slug: 'tadpole-pond', source: 'rescue-team', sourceId: 'dSnlU3r', placeId: 'tadpole-pond', tags: ['pond'], image: 'feature/zone/tadpole-pond.png', name: 'Tadpole Pond', group: 'Eastern Ponds', kind: 'friend-area' },
    { slug: 'healing-forest', source: 'rescue-team', sourceId: 'laGc15Y', placeId: 'healing-forest', tags: ['forest'], image: 'feature/zone/healing-forest.png', name: 'Healing Forest', group: 'Western Forest', kind: 'friend-area' },
    { slug: 'mushroom-forest', source: 'rescue-team', sourceId: '58wo9Bn', placeId: 'mushroom-forest', tags: ['forest'], image: 'feature/zone/mushroom-forest.png', name: 'Mushroom Forest', group: 'Western Forest', kind: 'friend-area' },
    { slug: 'transform-forest', source: 'rescue-team', sourceId: 'ZdWFl9z', placeId: 'transform-forest', tags: ['forest'], image: 'feature/zone/transform-forest.png', name: 'Transform Forest', group: 'Western Forest', kind: 'friend-area' },
    { slug: 'secretive-forest', source: 'rescue-team', sourceId: 'S9nQPfF', placeId: 'secretive-forest', tags: ['forest'], image: 'feature/zone/secretive-forest.png', name: 'Secretive Forest', group: 'Western Forest', kind: 'friend-area' },
    { slug: 'jungle', source: 'rescue-team', sourceId: 'wkAwxXR', placeId: 'jungle', tags: ['forest'], image: 'feature/zone/jungle.png', name: 'Jungle', group: 'Jungle', kind: 'friend-area' },
    { slug: 'mist-rise-forest', source: 'rescue-team', sourceId: 'JBTrx6G', placeId: 'mist-rise-forest', tags: ['forest'], image: 'feature/zone/mist-rise-forest.png', name: 'Mist-Rise Forest', group: 'Eastern Forest', kind: 'friend-area' },
    { slug: 'flyaway-forest', source: 'rescue-team', sourceId: 'JkmFSTp', placeId: 'flyaway-forest', tags: ['forest'], image: 'feature/zone/flyaway-forest.png', name: 'Flyaway Forest', group: 'Eastern Forest', kind: 'friend-area' },
    { slug: 'overgrown-forest', source: 'rescue-team', sourceId: 'rVZ7nOy', placeId: 'overgrown-forest', tags: ['forest'], image: 'feature/zone/overgrown-forest.png', name: 'Overgrown Forest', group: 'Eastern Forest', kind: 'friend-area' },
    { slug: 'energetic-forest', source: 'rescue-team', sourceId: '9yEeRyU', placeId: 'energetic-forest', tags: ['forest'], image: 'feature/zone/energetic-forest.png', name: 'Energetic Forest', group: 'Eastern Forest', kind: 'friend-area' },
    { slug: 'scorched-plains', source: 'rescue-team', sourceId: 'Lc3LBXb', placeId: 'scorched-plains', tags: ['volcano'], image: 'feature/zone/scorched-plains.png', name: 'Scorched Plains', group: 'Volcanoes', kind: 'friend-area' },
    { slug: 'crater', source: 'rescue-team', sourceId: 'FLJd76g', placeId: 'crater', tags: ['volcano'], image: 'feature/zone/crater.png', name: 'Crater', group: 'Volcanoes', kind: 'friend-area' },
    { slug: 'volcanic-pit', source: 'rescue-team', sourceId: 'bfWsL0a', placeId: 'volcanic-pit', tags: ['volcano'], image: 'feature/zone/volcanic-pit.png', name: 'Volcanic Pit', group: 'Volcanoes', kind: 'friend-area' },
    { slug: 'ancient-ruins', source: 'rescue-team', sourceId: 'AMJD2F6', placeId: 'ancient-ruins', tags: ['ruins'], image: 'feature/zone/ancient-ruins.png', name: 'Ancient Ruins', group: 'Relics', kind: 'friend-area' },
    { slug: 'aged-chamber-an', source: 'rescue-team', sourceId: 'PU5Q14T', placeId: 'aged-chamber-an', tags: ['ruins'], image: 'feature/zone/aged-chamber-an.png', name: 'Aged Chamber AN', group: 'Relics', kind: 'friend-area' },
    { slug: 'aged-chamber-o', source: 'rescue-team', sourceId: 'Mt0AMKR', placeId: 'aged-chamber-o', tags: ['ruins'], image: 'feature/zone/aged-chamber-o.png', name: 'Aged Chamber O?', group: 'Relics', kind: 'friend-area' },
    { slug: 'furnace-desert', source: 'rescue-team', sourceId: 's3Bb797', placeId: 'furnace-desert', tags: ['desert'], image: 'feature/zone/furnace-desert.png', name: 'Furnace Desert', group: 'Desert', kind: 'friend-area' },
    { slug: 'waterfall-lake', source: 'rescue-team', sourceId: 'Bo2Rrca', placeId: 'waterfall-lake', tags: ['lake'], image: 'feature/zone/waterfall-lake.png', name: 'Waterfall Lake', group: 'Eastern Lakes', kind: 'friend-area' },
    { slug: 'mystic-lake', source: 'rescue-team', sourceId: 'f9iWaen', placeId: 'mystic-lake', tags: ['lake'], image: 'feature/zone/mystic-lake.png', name: 'Mystic Lake', group: 'Northern Lakes', kind: 'friend-area' },
    { slug: 'rub-a-dub-river', source: 'rescue-team', sourceId: 'q14gNas', placeId: 'rub-a-dub-river', tags: ['river'], image: 'feature/zone/rub-a-dub-river.png', name: 'Rub-a-Dub River', group: 'River', kind: 'friend-area' },
    { slug: 'mt-deepgreen', source: 'rescue-team', sourceId: 'LW7AUF9', placeId: 'mt-deepgreen', tags: ['mountain'], image: 'feature/zone/mt-deepgreen.png', name: 'Mt. Deepgreen', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'mt-cleft', source: 'rescue-team', sourceId: 'cCmaDuL', placeId: 'mt-cleft', tags: ['mountain'], image: 'feature/zone/mt-cleft.png', name: 'Mt. Cleft', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'mt-moonview', source: 'rescue-team', sourceId: '0oiwpYA', placeId: 'mt-moonview', tags: ['mountain'], image: 'feature/zone/mt-moonview.png', name: 'Mt. Moonview', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'mt-discipline', source: 'rescue-team', sourceId: 'zXsdgqu', placeId: 'mt-discipline', tags: ['mountain'], image: 'feature/zone/mt-discipline.png', name: 'Mt. Discipline', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'darkness-ridge', source: 'rescue-team', sourceId: 'Wzl23hS', placeId: 'darkness-ridge', tags: ['mountain'], image: 'feature/zone/darkness-ridge.png', name: 'Darkness Ridge', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'rainbow-peak', source: 'rescue-team', sourceId: 'CeqqZLk', placeId: 'rainbow-peak', tags: ['mountain'], image: 'feature/zone/rainbow-peak.png', name: 'Rainbow Peak', group: 'Mountain Range', kind: 'friend-area' },
    { slug: 'peanut-swamp', source: 'rescue-team', sourceId: 'PURJ83s', placeId: 'peanut-swamp', tags: ['swamp'], image: 'feature/zone/peanut-swamp.png', name: 'Peanut Swamp', group: 'Marsh', kind: 'friend-area' },
    { slug: 'poison-swamp', source: 'rescue-team', sourceId: 'BzsNeF4', placeId: 'poison-swamp', tags: ['swamp'], image: 'feature/zone/poison-swamp.png', name: 'Poison Swamp', group: 'Marsh', kind: 'friend-area' },
    { slug: 'echo-cave', source: 'rescue-team', sourceId: 'vhaZ7zn', placeId: 'echo-cave', tags: ['cave'], image: 'feature/zone/echo-cave.png', name: 'Echo Cave', group: 'Caves', kind: 'friend-area' },
    { slug: 'dragon-cave', source: 'rescue-team', sourceId: 'CkDrGaf', placeId: 'dragon-cave', tags: ['cave'], image: 'feature/zone/dragon-cave.png', name: 'Dragon Cave', group: 'Caves', kind: 'friend-area' },
    { slug: 'boulder-cave', source: 'rescue-team', sourceId: '5kAxmyj', placeId: 'boulder-cave', tags: ['cave'], image: 'feature/zone/boulder-cave.png', name: 'Boulder Cave', group: 'Caves', kind: 'friend-area' },
    { slug: 'cryptic-cave', source: 'rescue-team', sourceId: '05wDQO8', placeId: 'cryptic-cave', tags: ['cave'], image: 'feature/zone/cryptic-cave.png', name: 'Cryptic Cave', group: 'Caves', kind: 'friend-area' },
    { slug: 'decrepit-lab', source: 'rescue-team', sourceId: 'z89ZD1w', placeId: 'decrepit-lab', tags: ['ruins'], image: 'feature/zone/decrepit-lab.png', name: 'Decrepit Lab', group: 'Ruins', kind: 'friend-area' },
    { slug: 'power-plant', source: 'rescue-team', sourceId: '6PsfISy', placeId: 'power-plant', tags: ['ruins'], image: 'feature/zone/power-plant.png', name: 'Power Plant', group: 'Ruins', kind: 'friend-area' },
    { slug: 'shallow-beach', source: 'rescue-team', sourceId: '5M7bujf', placeId: 'shallow-beach', tags: ['beach'], image: 'feature/zone/shallow-beach.png', name: 'Shallow Beach', group: 'Beach', kind: 'friend-area' },
    { slug: 'ice-floe-beach', source: 'rescue-team', sourceId: 'LKctmUK', placeId: 'ice-floe-beach', tags: ['beach'], image: 'feature/zone/ice-floe-beach.png', name: 'Ice Floe Beach', group: 'Beach', kind: 'friend-area' },
    { slug: 'frigid-cavern', source: 'rescue-team', sourceId: 'lDhcaBN', placeId: 'frigid-cavern', tags: ['ice'], image: 'feature/zone/frigid-cavern.png', name: 'Frigid Cavern', group: 'Glacier', kind: 'friend-area' },
    { slug: 'legendary-island', source: 'rescue-team', sourceId: 'La7BIfs', placeId: 'legendary-island', tags: ['island'], image: 'feature/zone/legendary-island.png', name: 'Legendary Island', group: 'Northern Isles', kind: 'friend-area' },
    { slug: 'southern-island', source: 'rescue-team', sourceId: 'h3Jk9DV', placeId: 'southern-island', tags: ['island'], image: 'feature/zone/southern-island.png', name: 'Southern Island', group: 'Southern Isles', kind: 'friend-area' },
    { slug: 'final-island', source: 'rescue-team', sourceId: 'tRlg8il', placeId: 'final-island', tags: ['island'], image: 'feature/zone/final-island.png', name: 'Final Island', group: 'Western Isles', kind: 'friend-area' },
    { slug: 'enclosed-island', source: 'rescue-team', sourceId: 'hO7pP2V', placeId: 'enclosed-island', tags: ['island'], image: 'feature/zone/enclosed-island.png', name: 'Enclosed Island', group: 'Southwest Isles', kind: 'friend-area' },
    { slug: 'treasure-sea', source: 'rescue-team', sourceId: '6d04kYf', placeId: 'treasure-sea', tags: ['sea'], image: 'feature/zone/treasure-sea.png', name: 'Treasure Sea', group: 'Southern Sea', kind: 'friend-area' },
    { slug: 'deep-sea-floor', source: 'rescue-team', sourceId: 'oFJK1g0', placeId: 'deep-sea-floor', tags: ['sea'], image: 'feature/zone/deep-sea-floor.png', name: 'Deep-Sea Floor', group: 'Southern Sea', kind: 'friend-area' },
    { slug: 'seafloor-cave', source: 'rescue-team', sourceId: 'tGqz5jp', placeId: 'seafloor-cave', tags: ['sea'], image: 'feature/zone/seafloor-cave.png', name: 'Seafloor Cave', group: 'Southern Sea', kind: 'friend-area' },
    { slug: 'seafloor-cave-glowing', source: 'rescue-team', sourceId: 'Ajx3aYv', placeId: 'seafloor-cave', tags: ['sea'], image: 'feature/zone/seafloor-cave-glowing.png', name: 'Seafloor Cave (glowing)', group: 'Southern Sea', kind: 'friend-area' },
    { slug: 'bountiful-sea', source: 'rescue-team', sourceId: 'bDNzAvU', placeId: 'bountiful-sea', tags: ['sea'], image: 'feature/zone/bountiful-sea.png', name: 'Bountiful Sea', group: 'Northern Sea', kind: 'friend-area' },
    { slug: 'serene-sea', source: 'rescue-team', sourceId: 'XHGWES9', placeId: 'serene-sea', tags: ['sea'], image: 'feature/zone/serene-sea.png', name: 'Serene Sea', group: 'Northern Sea', kind: 'friend-area' },
    { slug: 'deep-sea-current', source: 'rescue-team', sourceId: '5jgGueo', placeId: 'deep-sea-current', tags: ['sea'], image: 'feature/zone/deep-sea-current.png', name: 'Deep-Sea Current', group: 'Northern Sea', kind: 'friend-area' },
    { slug: 'stratos-lookout', source: 'rescue-team', sourceId: 'nqKuOyH', placeId: 'stratos-lookout', tags: ['sky'], image: 'feature/zone/stratos-lookout.png', name: 'Stratos Lookout', group: 'Sky', kind: 'friend-area' },
    { slug: 'frosty-grotto', source: 'rescue-team', sourceId: 'VYdaFBv', placeId: 'frosty-grotto', tags: ['arena'], image: 'feature/zone/frosty-grotto.png', name: 'Frosty Grotto', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'magma-cavern', source: 'rescue-team', sourceId: 'PhBkTjQ', placeId: 'magma-cavern', tags: ['arena'], image: 'feature/zone/magma-cavern.png', name: 'Magma Cavern', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'mt-blaze', source: 'rescue-team', sourceId: 'iCvsrA3', placeId: 'mt-blaze', tags: ['arena'], image: 'feature/zone/mt-blaze.png', name: 'Mt. Blaze', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'mt-faraway', source: 'rescue-team', sourceId: '5caB5Z4', placeId: 'mt-faraway', tags: ['arena'], image: 'feature/zone/mt-faraway.png', name: 'Mt. Faraway', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'silver-trench', source: 'rescue-team', sourceId: 'Fuaq1p3', placeId: 'silver-trench', tags: ['arena'], image: 'feature/zone/silver-trench.png', name: 'Silver Trench', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'mt-thunder', source: 'rescue-team', sourceId: 'emdblQY', placeId: 'mt-thunder', tags: ['arena'], image: 'feature/zone/mt-thunder.png', name: 'Mt. Thunder', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'northern-range', source: 'rescue-team', sourceId: 'osXiTAt', placeId: 'northern-range', tags: ['arena'], image: 'feature/zone/northern-range.png', name: 'Northern Range', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'mt-steel', source: 'rescue-team', sourceId: 'E8vNkMd', placeId: 'mt-steel', tags: ['arena'], image: 'feature/zone/mt-steel.png', name: 'Mt. Steel', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'stormy-sea', source: 'rescue-team', sourceId: 'oGSEmVL', placeId: 'stormy-sea', tags: ['arena'], image: 'feature/zone/stormy-sea.png', name: 'Stormy Sea', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'sky-tower', source: 'rescue-team', sourceId: 'QZ4Ocfx', placeId: 'sky-tower', tags: ['arena'], image: 'feature/zone/sky-tower.png', name: 'Sky Tower', group: 'Boss arenas', kind: 'boss-arena' },
    { slug: 'sinister-woods', source: 'rescue-team', sourceId: 'pBH1ZFY', placeId: 'sinister-woods', tags: ['arena'], image: 'feature/zone/sinister-woods.png', name: 'Sinister Woods', group: 'Boss arenas', kind: 'boss-arena' },
] as const satisfies readonly ZoneRegistryEntry[];

// Expose the optional fields to consumers while retaining the literal slug union.
export const ZONE_REGISTRY: readonly ZoneRegistryEntry[] = ZONE_ROWS;

export type ZoneSlug = (typeof ZONE_ROWS)[number]['slug'];
