import type { KeeperSceneSpec } from '../../dungeon/scenes/keeper-scene';
import {
    CORSOLA_BOUND,
    JIRACHI_DREAMING,
    PACHIRISU_BOUND,
    WINGULL_BOUND,
} from '../../dungeon/scenes/keeper-scenes.act3';
import { CHIME_LOST_AND_FOUND, DARKRAI_MOUTH } from '../../dungeon/scenes/keeper-scenes.act4';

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
 * (`party-story.ts`); the staging is `features/dungeon/scenes/floor-encounter.ts`.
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

/**
 * Every story object a floor needs for the plot (R81, owner: "we should make
 * sure these story elements are easily findable"), the A1-5 graypatch room
 * and the encounters above. Each one stands in the room of the floor's real
 * exit, so a player heading down is guaranteed to come across it, and when
 * the stairs share the spawn room it stands in that shared room
 * (`storyObjectRoom` / `storyObjectTiles`, `features/dungeon/lib/
 * story-floor-placement.ts`). A beat whose home is a floor and that is not
 * listed here fails `story-floor-encounters.config.spec.ts`.
 */
export interface StoryFloorObject {
    beat: string;
    /** `patch-room` is the graypatch: a whole room, not a body on a tile. */
    kind: 'patch-room' | FloorEncounterDef['kind'];
    placement: 'stairs-room';
}

export const STORY_FLOOR_OBJECTS: readonly StoryFloorObject[] = [
    { beat: 'act1.first-graypatch', kind: 'patch-room', placement: 'stairs-room' },
    ...FLOOR_ENCOUNTERS.map(def => ({ beat: def.beat, kind: def.kind, placement: 'stairs-room' as const })),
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
