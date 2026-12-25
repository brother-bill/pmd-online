import { speciesByName } from '@singularity/pmd-contracts';
import { BATTLE_SFX_KEYS } from '../../../shared/config/battle-sfx-keys';
import { KNOWN_PORTRAIT_EMOTIONS } from '../../../shared/config/emotes/emote-registry';
import { mapStageAnchorNames } from '../../../shared/config/maps/map-stage-anchors';
import { MAP_STAGE_ENTRIES, mapPreviewEntry, mapStageOf, RETIRED_MAP_STAGE_IDS } from '../../../shared/config/maps/map-preview-registry';
import { catalogTrack } from '../../../shared/config/music-catalog';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { LEGEND_RING_LOOKS } from '../../../shared/lib/cutscene-stage/legend-rings';
import { PORTRAIT_EMOTION_ALIASES } from '../../../shared/lib/portraits/portrait-face';
import { STORY_BACKDROPS, STORY_PROPS } from '../../story/scenes/story-backdrops';
import type { ScenePackKeyMove, ScenePackRegistries } from './validate-pack';

/**
 * The game's registries as the scene-pack validator reads them (doc 90 §7
 * step 5; `validate-pack.ts`). Every name here is one the game already
 * draws, plays or says; a pack may name nothing else.
 */

/**
 * The one-shot animations a Keeper scene plays (`{ anim }`, every one
 * `keeperSceneAnimations` declares across the 156 scenes). A pack plays
 * these and the cutscene walk set, and no others: the player declares a
 * scoped sprite set and never loads a full one (doc 90 §2), and these are
 * the names the story's own scenes have proved. `pack-registries.spec.ts`
 * holds the list equal to the Keeper tables, so a Keeper scene with a new
 * one-shot fails it until the name is added here.
 */
export const KEEPER_ONE_SHOT_ANIMATIONS: readonly string[] = ['Hop', 'Hurt', 'Idle', 'Nod', 'Pose', 'Sleep'];

/** The animations a pack's `{ anim }` may name: the Keeper one-shots and the walk set. */
export const SCENE_PACK_ANIMATIONS: readonly string[] = [...new Set([...CUTSCENE_WALK_ANIMATIONS, ...KEEPER_ONE_SHOT_ANIMATIONS])].sort();

/**
 * A portrait emotion a line may ask for: one of the sixteen standard faces,
 * or a feeling the portrait lookup maps onto them (`Thinking`, `Doubtful`
 * …, `PORTRAIT_EMOTION_ALIASES`, matched as the lookup matches them, by
 * lower case).
 */
export function isScenePackEmotion(name: string): boolean {
    return KNOWN_PORTRAIT_EMOTIONS.includes(name) || Object.hasOwn(PORTRAIT_EMOTION_ALIASES, name.toLowerCase());
}

/**
 * Whether `key` names one of our lines in a parsed language pack: a dotted
 * path to a string, never to a namespace. Own properties only, so
 * `__proto__` or `constructor` reach nothing.
 */
export function packHasKey(pack: unknown, key: string): boolean {
    let node: unknown = pack;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null || Array.isArray(node) || !Object.hasOwn(node, part)) return false;
        node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string';
}

export interface GameScenePackRegistriesInput {
    /** The parsed English pack (`public/i18n/en.json`), which every key must be in. */
    readonly english: unknown;
    /** The key-moves map (doc 90 §13.4, `i18n/key-moves.json` from PS-13); none until then. */
    readonly keyMoves?: readonly ScenePackKeyMove[];
}

const SETS = {
    backdrops: new Set(Object.keys(STORY_BACKDROPS)),
    props: new Set(Object.keys(STORY_PROPS)),
    sounds: new Set(BATTLE_SFX_KEYS),
    animations: new Set(SCENE_PACK_ANIMATIONS),
    ringLooks: new Set<string>(LEGEND_RING_LOOKS),
    // The outdoor maps whose anchors this build publishes (doc 90 §1.4, PS-6).
    maps: new Set([...MAP_STAGE_ENTRIES.map(entry => entry.id), ...RETIRED_MAP_STAGE_IDS]),
} as const;

/**
 * The anchors map stage `id` publishes (`mapStageOf`), or none. A removed
 * camp keeps its own names, so a story written on it still passes; one its
 * new camp lacks stands at `spawn` (`mapPlacePoint`).
 */
export function mapStageAnchorsOf(id: string): readonly string[] {
    if (RETIRED_MAP_STAGE_IDS.includes(id)) return mapStageAnchorNames(id.slice('camps:'.length));
    const entry = mapPreviewEntry(id);
    return (entry && mapStageOf(entry)?.anchors) ?? [];
}

/** The registries the game checks a pack against, over the English pack it has loaded. */
export function gameScenePackRegistries(input: GameScenePackRegistriesInput): ScenePackRegistries {
    return {
        ...SETS,
        isSpecies: name => speciesByName(name) !== undefined,
        track: id => {
            const row = catalogTrack(id);
            if (!row) return 'unknown';
            return row.retired ? 'retired' : 'ok';
        },
        isEmotion: isScenePackEmotion,
        mapAnchors: mapStageAnchorsOf,
        hasKey: key => packHasKey(input.english, key),
        keyMoves: input.keyMoves ?? [],
    };
}
