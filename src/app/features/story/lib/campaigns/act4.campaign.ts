/**
 * Act 4, "The Silent Chasm" (doc 71), on the campaign registry.
 *
 * Gated on `act3.complete`. Seven movements (doc 71 §1), declared in
 * `movements` and repeated as each beat's own `requires`, so the director
 * needs to know nothing about movements:
 *
 * | # | Movement | Opens | Required dungeons | Optional |
 * |---|---|---|---|---|
 * | 0 | Two Seats | act start (after Charizard's letter) | (town) | |
 * | 1 | The Forgotten King | A4-0a | Apple Woods | Tiny Meadow |
 * | 2 | Chains | A4-1c | Rock Path, Side Path, Forest Path | |
 * | 3 | The Ogre's Masks | all three Paths | Uproar Forest | Crystal Cave Depths |
 * | 4 | The Last Night | A4-3a | (town) | |
 * | 5 | The Silent Chasm | the game day after the festival | Silent Chasm | |
 * | 6 | Credits and the return | A4-5d | | |
 *
 * Movement 7, the epilogue, is its own campaign (`act4-epilogue.campaign.ts`).
 *
 * **Key scenes** are `key: true`. **Personal** key scenes (doc 71 §16.1,
 * §17 Q2): Calyrex's crossing (A4-1b), the unbinding and the farewell
 * (A4-5c, A4-5d) and the return (A4-6c) count only on the player's own save.
 *
 * **The real-time wait** (doc 71 §16.3, doc 68 §3.7 wait 3): the walk to the
 * gate, and with it the Chasm (`the-map-road`'s door needs `act4.walk`),
 * waits for the game day after the festival: the server's game day, and the
 * device's own when offline.
 *
 * **The doors** are `the-map-road` (`regions.config.ts`, `STORY_ROADS`),
 * drawn at `act3.map`, each door opening with the movement whose Keeper it
 * holds (R59): its `alsoNeeds` row is that Keeper beat's `requires` below,
 * and `act4.campaign.spec.ts` holds the two together. **The descents** are
 * `story-descents.config.ts`: each boss beat here caps its dungeon's run
 * while it is due, so a door open before then was the full depth.
 *
 * **Built** (part 1, 2026-11-03): Movements 0 to 3. The square plays A4-0a,
 * Harrowfield and Lastlight over their paintings, "Hold it for me" at night and
 * Kirlia's masks (`act4-square-cutscenes.ts`); the boss floors Calyrex (the
 * crossing), Enamorus, the Loyal Three, Ogerpon and Terapagos
 * (`keeper-scenes.act4.ts`). Since R85 the square hands Harrowfield,
 * Lastlight and the masks to their region maps, which tell them; the
 * paintings are the fallback while a map's painting will not load.
 *
 * **Built** (part 2, 2026-11-03): Movements 4 to 6, and the act is
 * released. The festival at the Landing (`act4-festival-cutscene.ts`); the
 * walk, the three seats and the Return in the square
 * (`act4-square-cutscenes.ts`); the Chasm's mouth and the Lost and Found as
 * floor encounters (`story-floor-encounters.config.ts`); Pecharunt, the
 * unbinding, the farewell and the credits on the descent's last floor
 * (`PECHARUNT_FIRST`, its `alsoPlays` recording the two personal beats).
 */
import { Scenes } from '../../../../shared/enums/scenes';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';
import type { StoryBeatDef, StoryClockGate, StoryMovementDef } from '../campaign';
import { MAIN_STORY_LINE_ID } from '../story-lines';
import { CHARIZARD_LETTER_BEAT } from './act3-epilogue.campaign';

const beat = (id: string): Gate => ({ kind: 'beat', beat: id });
const all = (...of: Gate[]): Gate => ({ kind: 'all', of });
const cleared = (dungeonId: string): Gate => ({ kind: 'cleared', dungeonId });

/** The act's own gate: Act 3 finished (its completion beat, stamped after the map). */
export const ACT4_GATE: Gate = beat('act3.complete');

/**
 * A4-0a waits for Charizard's letter, the Act 3 epilogue's first square
 * scene ("the morning after Act 3's card"), and plays after the charter.
 */
export const ACT4_TWO_SEATS_AFTER = CHARIZARD_LETTER_BEAT;

/** Beat ids the scenes write. */
export const ACT4_BEATS = {
    twoSeats: 'act4.two-seats',
    harrowfield: 'act4.harrowfield',
    calyrex: 'act4.calyrex',
    holdIt: 'act4.hold-it',
    enamorus: 'act4.enamorus',
    lastlight: 'act4.lastlight',
    okidogi: 'act4.okidogi',
    munkidori: 'act4.munkidori',
    fezandipiti: 'act4.fezandipiti',
    masks: 'act4.masks',
    ogerpon: 'act4.ogerpon',
    terapagos: 'act4.terapagos',
    festival: 'act4.festival',
    walk: 'act4.walk',
    mouth: 'act4.mouth',
    lostAndFound: 'act4.lost-and-found',
    pecharunt: 'act4.pecharunt',
    unbinding: 'act4.unbinding',
    farewell: 'act4.farewell',
    threeSeats: 'act4.three-seats',
    return: 'act4.return',
} as const;

const B = ACT4_BEATS;

const M0_DONE = beat(B.twoSeats);
const M1_DONE = beat(B.holdIt);
/** Movement 2 is done when all three chains have snapped, in any order. */
export const ACT4_M2_DONE: Gate = all(beat(B.okidogi), beat(B.munkidori), beat(B.fezandipiti));
const M3_DONE = beat(B.ogerpon);
const M4_DONE = beat(B.walk);
const M5_DONE = beat(B.farewell);
const M6_DONE = beat(B.return);

/**
 * The walk's wait (doc 71 §16.3): the game day after the festival, on the
 * server's game day (02:00 New York), and the device's own when offline.
 */
export const ACT4_WALK_CLOCK: StoryClockGate = {
    kind: 'next-game-day',
    after: B.festival,
    source: 'server-game-day',
    offline: 'local-game-day',
};

export const ACT4_MOVEMENTS: readonly StoryMovementDef[] = [
    {
        id: 'act4.m0',
        title: 'Two Seats',
        opens: ACT4_GATE,
        done: M0_DONE,
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.twoSeats],
    },
    {
        id: 'act4.m1',
        title: 'The Forgotten King',
        opens: M0_DONE,
        done: M1_DONE,
        requiredDungeons: ['apple-woods'],
        optionalDungeons: ['tiny-meadow'],
        beats: [B.harrowfield, B.calyrex, B.holdIt, B.enamorus],
    },
    {
        id: 'act4.m2',
        title: 'Chains',
        opens: M1_DONE,
        done: ACT4_M2_DONE,
        requiredDungeons: ['rock-path', 'side-path', 'forest-path'],
        optionalDungeons: [],
        beats: [B.lastlight, B.okidogi, B.munkidori, B.fezandipiti, B.masks],
    },
    {
        id: 'act4.m3',
        title: "The Ogre's Masks",
        opens: ACT4_M2_DONE,
        done: M3_DONE,
        requiredDungeons: ['uproar-forest'],
        optionalDungeons: ['crystal-cave-depths'],
        beats: [B.ogerpon, B.terapagos],
    },
    {
        id: 'act4.m4',
        title: 'The Last Night',
        opens: M3_DONE,
        done: M4_DONE,
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.festival, B.walk],
    },
    {
        id: 'act4.m5',
        title: 'The Silent Chasm',
        opens: M4_DONE,
        done: M5_DONE,
        requiredDungeons: ['silent-chasm'],
        optionalDungeons: [],
        beats: [B.mouth, B.lostAndFound, B.pecharunt, B.unbinding, B.farewell],
    },
    {
        id: 'act4.m6',
        title: 'Credits and the return',
        opens: M5_DONE,
        done: M6_DONE,
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.threeSeats, B.return],
    },
];

/**
 * The act's six required dungeons (doc 71 §1): Apple Woods, the three
 * Paths, Uproar Forest and the Silent Chasm. Each player's own to clear.
 */
export const ACT4_REQUIRED_CLEARS: Gate = all(
    cleared('apple-woods'),
    cleared('rock-path'),
    cleared('side-path'),
    cleared('forest-path'),
    cleared('uproar-forest'),
    cleared('silent-chasm'),
);

/** A Keeper beat on a boss floor (`keeper-scenes.act4.ts`, `storyKeeperRow`). */
function storyBoss(
    id: string,
    dungeonId: string,
    requires: Gate,
    extra: Partial<Pick<StoryBeatDef, 'key' | 'personal' | 'required' | 'status'>> = {},
): StoryBeatDef {
    return {
        id,
        requires,
        home: { kind: 'boss', dungeonId },
        pushAt: ['boss-floor'],
        dismissible: false,
        ...extra,
    };
}

/** A square scene, pushed at the first square entry it is due. */
function square(
    id: string,
    requires: Gate,
    priority: number,
    extra: Partial<Pick<StoryBeatDef, 'key' | 'personal' | 'required' | 'status' | 'clock' | 'nudgeKey' | 'heldNudgeKey' | 'dismissible'>> = {},
): StoryBeatDef {
    return { id, requires, home: { kind: 'hub' }, patience: 0, priority, ...extra };
}

/** A beat at a fixed floor of a run (the Chasm's mouth, the Lost and Found). Never pushed elsewhere. */
function onFloor(
    id: string,
    dungeonId: string,
    floor: number,
    requires: Gate,
    extra: Partial<Pick<StoryBeatDef, 'key' | 'required' | 'status'>> = {},
): StoryBeatDef {
    return {
        id,
        requires,
        home: { kind: 'floor', dungeonId, floor },
        pushAt: [],
        patience: 0,
        dismissible: false,
        ...extra,
    };
}

export const ACT4_CAMPAIGN = defineCampaign({
    id: 'act4',
    // After Act 3's epilogue (35): a tie-break only.
    order: 40,
    // Act 4 of the main story (`story-lines.ts`), approved 2026-11-03.
    line: { id: MAIN_STORY_LINE_ID, act: 4 },
    // Released with part 2 (2026-11-03): no required beat is planned.
    nameKey: 'story.campaign.act4.name',
    blurbKey: 'story.campaign.act4.blurb',
    gate: ACT4_GATE,
    completionBeat: 'act4.complete',
    completionRequires: ACT4_REQUIRED_CLEARS,
    movements: ACT4_MOVEMENTS,
    beats: [
        // ─── Movement 0: Two Seats ───
        // A4-0a (E, core, key): Tyranitar on the crossroads stone, the map,
        // the margin note; `the-map-road` is already drawn (at `act3.map`),
        // and this beat opens its first two doors (Apple Woods, Tiny Meadow).
        // After Charizard's letter, and below the charter (38) in priority.
        square(B.twoSeats, beat(ACT4_TWO_SEATS_AFTER), 30, { key: true, dismissible: false }),

        // ─── Movement 1: The Forgotten King ───
        // A4-1a (E, trimmable): Harrowfield and the shrine carrot, told from
        // the square over the Harrowfield painting (doc 71 §15 item 2). The
        // beat having played IS the carrot (A4-1b reads it).
        square(B.harrowfield, M0_DONE, 60, { required: false }),
        // A4-1b (S, core, key, PERSONAL): Calyrex, the meal, the little
        // dance, the crossing, `crossing-reply`. Story descent, 20 floors.
        storyBoss(B.calyrex, 'apple-woods', M0_DONE, { key: true, personal: true }),
        // A4-1c (E, core, key): "Hold it for me", that night.
        square(B.holdIt, beat(B.calyrex), 95, { key: true, dismissible: false }),
        // A4-1d (H, trimmable, optional): Enamorus and the untied ribbon.
        storyBoss(B.enamorus, 'tiny-meadow', M0_DONE, { required: false }),

        // ─── Movement 2: Chains ───
        // A4-2a (E, trimmable): Lastlight. Raised on the square and handed to
        // Lastlight's own map, which tells it and sends the player back (R85,
        // `lastlight-region-cutscenes.ts`); over its painting on the square
        // while that map's painting will not load.
        square(B.lastlight, M1_DONE, 60, { required: false }),
        // A4-2b to A4-2d (S, core, key): a chain snaps on each Path, any
        // order; `loyal-mercy-<name>` after each.
        storyBoss(B.okidogi, 'rock-path', M1_DONE, { key: true }),
        storyBoss(B.munkidori, 'side-path', M1_DONE, { key: true }),
        storyBoss(B.fezandipiti, 'forest-path', M1_DONE, { key: true }),
        // Kirlia at Lastlight after the third, with the three masks: the
        // bridge to Uproar Forest, trimmable. Handed to Lastlight's map as
        // A4-2a is.
        square(B.masks, ACT4_M2_DONE, 80, { required: false }),

        // ─── Movement 3: The Ogre's Masks ───
        // A4-3a (S, core, key): Ogerpon; reads the three `loyal-mercy-*`.
        storyBoss(B.ogerpon, 'uproar-forest', ACT4_M2_DONE, { key: true }),
        // A4-3b (H, trimmable, optional): Terapagos's test; the Stellar Lamp
        // is the beat having played (read at A4-5a's dark floors).
        storyBoss(B.terapagos, 'crystal-cave-depths', ACT4_M2_DONE, { required: false }),

        // ─── Movement 4: The Last Night ───
        {
            // A4-4a (E, core, key): Lantern Festival #2 at Whiscash's pond,
            // the Landing (as Act 2's festival). Found there, never pushed.
            id: B.festival,
            requires: M3_DONE,
            home: { kind: 'district', id: Scenes.DistrictSouth },
            pushAt: [],
            key: true,
            nudgeKey: 'story.act4.nudge.festival',
        },
        // A4-4b (E, trimmable): the walk to the gate, the game day after the
        // festival (§16.3). Not required, but it is the Chasm's door.
        square(B.walk, beat(B.festival), 94, {
            clock: ACT4_WALK_CLOCK,
            heldNudgeKey: 'story.act4.nudge.walk',
            nudgeKey: 'story.act4.nudge.walk-open',
            required: false,
            dismissible: false,
        }),

        // ─── Movement 5: The Silent Chasm ───
        // A4-5a (E, core, key): Darkrai at the mouth, B1F; `darkrai-verdict`.
        onFloor(B.mouth, 'silent-chasm', 1, M4_DONE, { key: true }),
        // A4-5b (E, trimmable): the Lost and Found, B20F (the descent's halfway floor).
        onFloor(B.lostAndFound, 'silent-chasm', 20, M4_DONE, { required: false }),
        // A4-5c (S, core, key): Pecharunt at B40F, the descent's Keeper.
        // Requires the walk, not the mouth: the descent is decided at the
        // run's start, by this beat being due.
        storyBoss(B.pecharunt, 'silent-chasm', M4_DONE, { key: true }),
        // A4-5c's second half and A4-5d (S, core, key, PERSONAL): played per
        // client straight on from Phase 1 (doc 71 §16.1), by Pecharunt's own
        // scene (`playedBeat`, as Chime's fall plays `act3.chime`), so they
        // are never pushed anywhere. A boss home would be wrong: the floor
        // holds one boss beat, and the clear lands with Pecharunt's.
        {
            id: B.unbinding,
            requires: beat(B.pecharunt),
            home: { kind: 'hub' },
            pushAt: [],
            dismissible: false,
            key: true,
            personal: true,
        },
        {
            id: B.farewell,
            requires: beat(B.unbinding),
            home: { kind: 'hub' },
            pushAt: [],
            dismissible: false,
            key: true,
            personal: true,
        },

        // ─── Movement 6: Credits and the return ───
        // A4-6a, the credits, are a system sequence with no beat of their own.
        // A4-6b (E, core, key): mid-credits, the hill, three seats.
        // The square plays the Return straight after it when it is due (the
        // credits' mid- and post-credits scenes, one sitting).
        square(B.threeSeats, M5_DONE, 99, { key: true, dismissible: false }),
        // A4-6c (S, core, key, PERSONAL): the Return, the act's last scene.
        square(B.return, all(beat(B.threeSeats), ACT4_REQUIRED_CLEARS), 98, {
            key: true,
            personal: true,
            dismissible: false,
        }),
    ],
});
