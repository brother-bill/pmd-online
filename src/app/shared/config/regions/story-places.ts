/**
 * Places a player can walk that are not `REGIONS` rows: a story's own town,
 * with no dungeons, no postings and no spot on the gate's region strip, but
 * a map, a presence `placeKey` and a Zosma room (`region:<id>`) like a region
 * map's. Named here, in the platform, so the party card, the world roster and
 * the loading curtain name them without reaching into the town feature.
 *
 * Evensong (doc 71 A4-7c, §15 item 14) is the one: the Partner's town after
 * the epilogue, `EVENSONG_MAP` in `features/town/scenes/region/region-maps.ts`.
 * Its id is in the world contract's `WORLD_REGION_IDS` (pmd-contracts
 * `world.ts`), so its room is a region room.
 */

/** Evensong's id: its presence `placeKey`, and its room's after `region:`. */
export const EVENSONG_PLACE_ID = 'evensong';

/** Each story place's name, by its id: an i18n key in all three packs. */
export const STORY_PLACE_NAME_KEYS: Readonly<Record<string, string>> = {
    [EVENSONG_PLACE_ID]: 'story.region.evensong.name',
};

/** The name key of a story place, or undefined for an id that is not one. */
export function storyPlaceNameKey(id: string | undefined): string | undefined {
    return id !== undefined && Object.hasOwn(STORY_PLACE_NAME_KEYS, id) ? STORY_PLACE_NAME_KEYS[id] : undefined;
}
