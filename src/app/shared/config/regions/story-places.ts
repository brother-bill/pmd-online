/**
 * Places a player can walk that are not `REGIONS` rows: a story's own town,
 * with no dungeons and no postings, but a map, a presence `placeKey` and a
 * Zosma room (`region:<id>`) like a region map's, and a button at the end of
 * the gate's region strip that is shut until its gate opens and then holds
 * only Visit (owner 2026-12-16). Named here, in the platform, so the party card, the world roster and
 * the loading curtain name them without reaching into the town feature.
 *
 * Evensong (doc 71 A4-7c, §15 item 14) is the one: the Partner's town after
 * the epilogue, `EVENSONG_MAP` in `features/town/scenes/region/region-maps.ts`.
 * Its id is in the world contract's `WORLD_REGION_IDS` (pmd-contracts
 * `world.ts`), so its room is a region room.
 */

import { evaluateGate, type Gate, type GateSnapshot } from '../../lib/progression-gate/gate';
import { Scenes } from '../../enums/scenes';

/** Evensong's id: its presence `placeKey`, and its room's after `region:`. */
export const EVENSONG_PLACE_ID = 'evensong';

/** Each story place's name, by its id: an i18n key in all three packs. */
export const STORY_PLACE_NAME_KEYS: Readonly<Record<string, string>> = {
    [EVENSONG_PLACE_ID]: 'story.region.evensong.name',
};

/** Every story place's id, in the order the gate's region strip lists them after the regions. */
export const STORY_PLACE_IDS: readonly string[] = Object.keys(STORY_PLACE_NAME_KEYS);

/** Whether an id is a story place's (not a region's, and not an inherited key). */
export function isStoryPlace(id: string | null | undefined): id is string {
    return !!id && Object.hasOwn(STORY_PLACE_NAME_KEYS, id);
}

/** The scene that walks each story place's map: the gate's Visit closes with it. */
export const STORY_PLACE_SCENE_KEYS: Readonly<Record<string, string>> = {
    [EVENSONG_PLACE_ID]: Scenes.RegionEvensong,
};

/** The name key of a story place, or undefined for an id that is not one. */
export function storyPlaceNameKey(id: string | undefined): string | undefined {
    return id !== undefined && Object.hasOwn(STORY_PLACE_NAME_KEYS, id) ? STORY_PLACE_NAME_KEYS[id] : undefined;
}

/**
 * When a story place opens to a player (doc 71 §16.1: "a player who has not
 * reached them sees the gate locked, as with any region"). Evensong opens on
 * `epilogue.evensong`, the walk in at dusk (A4-7c): there is no Evensong on
 * the map before it.
 */
export const STORY_PLACE_GATES: Readonly<Record<string, Gate>> = {
    [EVENSONG_PLACE_ID]: { kind: 'beat', beat: 'epilogue.evensong' },
};

/** Why a story place is still locked, in words: an i18n key in all three packs. */
export const STORY_PLACE_LOCKED_KEYS: Readonly<Record<string, string>> = {
    [EVENSONG_PLACE_ID]: 'story.region.evensong.locked',
};

/**
 * Whether a story place is open on this save, read through `evaluateGate`.
 * An id that is not a story place is never open.
 */
export function storyPlaceOpen(id: string, snapshot: GateSnapshot): boolean {
    return Object.hasOwn(STORY_PLACE_GATES, id) && evaluateGate(STORY_PLACE_GATES[id], snapshot);
}
