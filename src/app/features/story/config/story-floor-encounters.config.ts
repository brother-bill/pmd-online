import type { KeeperSceneSpec } from '../../../core/scenes/dungeon/keeper-scene';
import {
    CORSOLA_BOUND,
    JIRACHI_DREAMING,
    PACHIRISU_BOUND,
    WINGULL_BOUND,
} from '../../../core/scenes/dungeon/keeper-scenes.act3';
import { CHIME_LOST_AND_FOUND, DARKRAI_MOUTH } from '../../../core/scenes/dungeon/keeper-scenes.act4';

/**
 * Mid-run story encounters (doc 70 §8.1 and A3-5c, the dungeon+floor
 * injection hook of doc 70 §14 item 10): a story beat whose home is ONE floor
 * of a dungeon run (`StoryBeatDef.home.kind === 'floor'`), staged on that
 * floor when the beat is due, and on no other floor and no other run.
 *
 * Two kinds:
 * - `bound`: a mochi-bound townsperson, fought as a mini-boss in the stairs'
 *   room. Beating it frees it (the beat plays).
 * - `sleeper`: display only, no turn-system entity (Jirachi dreaming, A3-5c).
 *   Waving at it is the beat.
 * - `scene`: display only, and reaching it is the beat: the scene is said
 *   (its lines may read the save, `KeeperVariant`) and the beat plays. Act
 *   4's Chasm floors: Darkrai at the mouth (A4-5a, B1F) and the Lost and
 *   Found (A4-5b, B20F, the descent's halfway floor).
 *
 * The beat ids and their floors live on the campaign (`act3.campaign.ts`);
 * this table only says who stands there and what they say. Which floor
 * stages what, solo and in a party, is `floorEncounterBeat`
 * (`party-story.ts`); the staging is `core/scenes/dungeon/floor-encounter.ts`.
 */
export interface FloorEncounterDef {
    beat: string;
    kind: 'bound' | 'sleeper' | 'scene';
    species: string;
    dexNo: number;
    /** `intro` in the room, `outro` once freed (or waved at). */
    scene: KeeperSceneSpec;
}

export const FLOOR_ENCOUNTERS: readonly FloorEncounterDef[] = [
    { beat: 'act3.corsola-bound', kind: 'bound', species: 'Corsola', dexNo: 222, scene: CORSOLA_BOUND },
    { beat: 'act3.star-dreaming', kind: 'sleeper', species: 'Jirachi', dexNo: 385, scene: JIRACHI_DREAMING },
    { beat: 'act3.wingull-bound', kind: 'bound', species: 'Wingull', dexNo: 278, scene: WINGULL_BOUND },
    { beat: 'act3.pachirisu-bound', kind: 'bound', species: 'Pachirisu', dexNo: 417, scene: PACHIRISU_BOUND },
    { beat: 'act4.mouth', kind: 'scene', species: 'Darkrai', dexNo: 491, scene: DARKRAI_MOUTH },
    { beat: 'act4.lost-and-found', kind: 'scene', species: 'Chimecho', dexNo: 358, scene: CHIME_LOST_AND_FOUND },
];

const BY_BEAT = new Map(FLOOR_ENCOUNTERS.map(def => [def.beat, def]));

/** The encounter a beat stages, or undefined for any other beat. */
export function floorEncounterDef(beatId: string | null | undefined): FloorEncounterDef | undefined {
    return beatId ? BY_BEAT.get(beatId) : undefined;
}

/**
 * The mini-boss's entity id. `boss-` is a replicated enemy prefix
 * (`REPLICATED_ENEMY_ID_PREFIXES`), so a teammate's kill reaches every
 * screen; the id is the same on every client, so a same-floor rebuild adopts
 * the carried body instead of standing up a second one.
 */
export function floorEncounterEnemyId(beatId: string): string {
    return `boss-story-${beatId.replace(/^[^.]*\./, '')}`;
}
