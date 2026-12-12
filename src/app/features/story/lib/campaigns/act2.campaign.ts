/**
 * Act 2, "The Toll" (doc 68 §2), on the campaign registry.
 *
 * Gated on `act1.complete`. Five movements (doc 68 §2.0), declared in
 * `movements` and repeated as each beat's own `requires`, so the director
 * needs to know nothing about movements:
 *
 * | # | Movement | Opens | Required dungeons | Optional |
 * |---|---|---|---|---|
 * | 0 | The Morning After | act start | (town) | |
 * | 1 | Wings of Every Color | act start | Mt. Faraway | Purity Forest |
 * | 2 | The Sibling Who Stayed Home | act start | Pitfall Valley, Northern Range | Aegis Cave ×3 |
 * | 3 | Shore | Movement 1 or 2 done | Stormy Sea, Magma Cavern, Sky Tower | |
 * | 4 | Jirachi's Week | Movement 0 (A2-0c is day 1) | Wish Cave (day 7, also needs Sky Tower) | |
 * | 5 | The Toll | Movements 2, 3 and 4 done | Foggy Forest, Quicksand Cave, Crystal Crossing | |
 *
 * Meteor Cave (Deoxys) stays a template for a later campaign (doc 68 §2.0).
 *
 * **Key scenes** (doc 68 §2.0): every (S) scene, plus A2-0b, A2-2c, A2-3d,
 * the seven Jirachi days and A2-5d, are `key: true`; the act completes only
 * when each is witnessed (played, or seen to the end in someone else's
 * party, doc 68 §3.8) and every other required beat has played.
 *
 * **Built**: every beat. The square plays A2-0b, A2-0c, the heist and the
 * chase offer (`act2-square-cutscenes.ts`, `jirachi-week-cutscene.ts`),
 * the two weathers and the Clash (`act2-shore-cutscenes.ts`) and the old
 * well (`act2-well-cutscene.ts`, then the act card); the Landing the sea
 * sound, Saltlight and the Lantern Festival (`act2-landing-cutscenes.ts`,
 * `act2-festival-cutscene.ts`); the Guild Grounds the café
 * (`act2-cafe-cutscene.ts`); the boss floors their Keepers, Jirachi's bed
 * included (`keeper-scenes.act2.ts`); the chase is a story run
 * (`story-runs.config.ts`); Chime (Northern Range, Sky Tower) and Jirachi
 * (Wish Cave) are story guests (`story-guests.ts`).
 *
 * Beat ids are what the scenes will pass to `markBeat()`; a scene that is
 * built later keeps the id declared here.
 */
import { Scenes } from '../../../../shared/enums/scenes';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';
import { MAIN_STORY_LINE_ID } from '../story-lines';
import type { StoryBeatDef, StoryClockGate, StoryMovementDef } from '../campaign';
import { JIRACHI_WEEK_LENGTH, jirachiDayBeat } from '../jirachi-week';

const beat = (id: string): Gate => ({ kind: 'beat', beat: id });
const all = (...of: Gate[]): Gate => ({ kind: 'all', of });
const any = (...of: Gate[]): Gate => ({ kind: 'any', of });

/** The act's own gate: Act 1 finished. */
export const ACT2_GATE: Gate = beat('act1.complete');

/** A movement is done when its required beats have all played. */
const M1_DONE = beat('act2.ho-oh');
const M2_DONE = all(beat('act2.latias'), beat('act2.latios'));
const M3_DONE = all(beat('act2.kyogre'), beat('act2.groudon'), beat('act2.rayquaza'));
const M4_DONE = beat(jirachiDayBeat(JIRACHI_WEEK_LENGTH));
const M5_DONE = beat('act2.old-well');

/** Movement 3 opens when Movement 1 or 2 finishes. */
export const ACT2_M3_OPENS: Gate = any(M1_DONE, M2_DONE);
const M3_OPENS = ACT2_M3_OPENS;
/** Movement 5 opens when Movements 2, 3 and 4 are done. */
const M5_OPENS = all(M2_DONE, M3_DONE, M4_DONE);

/**
 * Jirachi's days run on the game day (doc 68 §2.6, §3.7): the server's,
 * and the device's own when offline. `orAfterClear` also lets a full
 * dungeon clear after `after` bring the day forward (owner 2026-12-06,
 * #5705).
 */
function nextGameDayAfter(after: string, opts: { orAfterClear?: boolean } = {}): StoryClockGate {
    return {
        kind: 'next-game-day',
        after,
        source: 'server-game-day',
        offline: 'local-game-day',
        ...(opts.orAfterClear ? { orAfterClear: true as const } : {}),
    };
}

/**
 * The Lantern Festival is an evening on the calendar: day 4 keeps the pure
 * game-day clock, and a clear never brings it forward (owner 2026-12-06).
 */
const FESTIVAL_DAY = 4;

/**
 * Jirachi day `day` (2–7): the day before it, on a later game day or after
 * a full clear that finished after it (day 4 excepted).
 */
function jirachiDay(day: number, extra: Partial<StoryBeatDef> = {}): StoryBeatDef {
    const previous = jirachiDayBeat(day - 1);
    return {
        id: jirachiDayBeat(day),
        requires: beat(previous),
        clock: nextGameDayAfter(previous, { orAfterClear: day !== FESTIVAL_DAY }),
        home: { kind: 'hub' },
        patience: 0,
        priority: 85,
        dismissible: false,
        key: true,
        ...extra,
    };
}

export const ACT2_MOVEMENTS: readonly StoryMovementDef[] = [
    {
        id: 'act2.m0',
        title: 'The Morning After',
        opens: ACT2_GATE,
        done: all(beat('act2.team-alakazam'), beat(jirachiDayBeat(1))),
        requiredDungeons: [],
        optionalDungeons: [],
        beats: ['act2.sea-sound', 'act2.team-alakazam', jirachiDayBeat(1)],
    },
    {
        id: 'act2.m1',
        title: 'Wings of Every Color',
        opens: ACT2_GATE,
        done: M1_DONE,
        requiredDungeons: ['mt-faraway'],
        optionalDungeons: ['purity-forest'],
        beats: ['act2.saltlight', 'act2.ho-oh', 'act2.celebi'],
    },
    {
        id: 'act2.m2',
        title: 'The Sibling Who Stayed Home',
        opens: ACT2_GATE,
        done: M2_DONE,
        requiredDungeons: ['pitfall-valley', 'northern-range'],
        optionalDungeons: ['aegis-cave-rock', 'aegis-cave-ice', 'aegis-cave-steel'],
        beats: ['act2.cafe-visitor', 'act2.latias', 'act2.rascal-heist', 'act2.rascal-chase', 'act2.latios'],
    },
    {
        id: 'act2.m3',
        title: 'Shore',
        opens: M3_OPENS,
        done: M3_DONE,
        requiredDungeons: ['stormy-sea', 'magma-cavern', 'sky-tower'],
        optionalDungeons: [],
        beats: ['act2.two-weathers', 'act2.kyogre', 'act2.groudon', 'act2.clash', 'act2.rayquaza'],
    },
    {
        id: 'act2.m4',
        title: "Jirachi's Week",
        // Day 1 is A2-0c, in Movement 0; the week then runs beside 1–3.
        opens: ACT2_GATE,
        done: M4_DONE,
        requiredDungeons: ['wish-cave'],
        optionalDungeons: [],
        beats: Array.from({ length: JIRACHI_WEEK_LENGTH - 1 }, (_, i) => jirachiDayBeat(i + 2)),
    },
    {
        id: 'act2.m5',
        title: 'The Toll',
        opens: M5_OPENS,
        done: M5_DONE,
        requiredDungeons: ['foggy-forest', 'quicksand-cave', 'crystal-crossing'],
        optionalDungeons: [],
        beats: ['act2.uxie', 'act2.mesprit', 'act2.azelf', 'act2.old-well'],
    },
];

export const ACT2_CAMPAIGN = defineCampaign({
    id: 'act2',
    // After the square (10): a tie-break only, and Act 1's and the square's
    // order between themselves is unchanged.
    order: 20,
    // Act 2 of the main story (`story-lines.ts`).
    line: { id: MAIN_STORY_LINE_ID, act: 2 },
    // Released 2026-11-03: every beat is built (doc 68 §3.2), and the
    // director spec walks the whole act offline on the dev slot first.
    nameKey: 'story.campaign.act2.name',
    blurbKey: 'story.campaign.act2.blurb',
    gate: ACT2_GATE,
    completionBeat: 'act2.complete',
    movements: ACT2_MOVEMENTS,
    beats: [
        // ─── Movement 0: The Morning After ───
        {
            // A2-0a (E): the Landing at dawn, the sea heard for the first time.
            id: 'act2.sea-sound',
            home: { kind: 'district', id: Scenes.DistrictSouth },
            pushAt: [],
            required: false,
        },
        {
            // A2-0b (E, key): Team Alakazam walk in by the gate. Sends the
            // team out to the Sealed Coast and the Spine of the Sky.
            id: 'act2.team-alakazam',
            home: { kind: 'hub' },
            patience: 0,
            priority: 90,
            key: true,
        },
        {
            // A2-0c (E, key): "A star that yawned", day 1 of Jirachi's Week.
            // Built: `jirachi-week-cutscene.ts`, played by the square.
            id: jirachiDayBeat(1),
            home: { kind: 'hub' },
            patience: 0,
            priority: 85,
            dismissible: false,
            key: true,
        },

        // ─── Movement 1: Wings of Every Color ───
        {
            // A2-1a (E): Saltlight, the lighthouse that goes out by the second bell.
            // Raised on the Landing, the visit after the sea sound, and handed
            // to Saltlight's own map, which tells it and sends the player back
            // (R85, `saltlight-region-cutscenes.ts`); over the `saltlight-dusk`
            // painting on the Landing while that map's painting will not load
            // (`act2-landing-cutscenes.ts`).
            id: 'act2.saltlight',
            requires: beat('act2.sea-sound'),
            home: { kind: 'district', id: Scenes.DistrictSouth },
            pushAt: [],
            required: false,
        },
        {
            // A2-1b (S): Ho-Oh on the burned tower.
            id: 'act2.ho-oh',
            home: { kind: 'boss', dungeonId: 'mt-faraway' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        {
            // A2-1c (H, optional): Celebi, "Your lantern is full."
            id: 'act2.celebi',
            home: { kind: 'boss', dungeonId: 'purity-forest' },
            pushAt: ['boss-floor'],
            dismissible: false,
            required: false,
        },

        // ─── Movement 2: The Sibling Who Stayed Home ───
        {
            // A2-2a (E): the café, Latias having tea in plain sight. Spinda's Café
            // is in the Guild Grounds (`act2-cafe-cutscene.ts`).
            id: 'act2.cafe-visitor',
            home: { kind: 'district', id: Scenes.DistrictNorth },
            pushAt: [],
            required: false,
        },
        {
            // A2-2b (H): Latias, and the choice `latias-home`.
            id: 'act2.latias',
            home: { kind: 'boss', dungeonId: 'pitfall-valley' },
            pushAt: ['boss-floor'],
            dismissible: false,
        },
        {
            // A2-2c (E, key): Team Rascal's heist, the night after Pitfall Valley.
            id: 'act2.rascal-heist',
            requires: beat('act2.latias'),
            home: { kind: 'hub' },
            patience: 0,
            priority: 70,
            key: true,
        },
        {
            // The chase through the back lanes and the three-boss fight
            // (doc 68 §1.2). A new chase floor, not a registry dungeon.
            id: 'act2.rascal-chase',
            requires: beat('act2.rascal-heist'),
            home: { kind: 'hub' },
            required: false,
        },
        {
            // A2-2d (H): Latios in the graypatch on the summit.
            id: 'act2.latios',
            home: { kind: 'boss', dungeonId: 'northern-range' },
            pushAt: ['boss-floor'],
            dismissible: false,
        },

        // ─── Movement 3: Shore ───
        {
            // A2-3a (E): two weathers in the square.
            id: 'act2.two-weathers',
            requires: M3_OPENS,
            home: { kind: 'hub' },
            required: false,
        },
        {
            // A2-3b (H): Kyogre.
            id: 'act2.kyogre',
            requires: M3_OPENS,
            home: { kind: 'boss', dungeonId: 'stormy-sea' },
            pushAt: ['boss-floor'],
            dismissible: false,
        },
        {
            // A2-3c (H): Groudon.
            id: 'act2.groudon',
            requires: M3_OPENS,
            home: { kind: 'boss', dungeonId: 'magma-cavern' },
            pushAt: ['boss-floor'],
            dismissible: false,
        },
        {
            // A2-3d (S, key): The Clash at the Sealed Coast, after both.
            id: 'act2.clash',
            requires: all(beat('act2.kyogre'), beat('act2.groudon')),
            home: { kind: 'hub' },
            dismissible: false,
            key: true,
        },
        {
            // A2-3e (S): Rayquaza at the top of Sky Tower.
            id: 'act2.rayquaza',
            requires: beat('act2.clash'),
            home: { kind: 'boss', dungeonId: 'sky-tower' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },

        // ─── Movement 4: Jirachi's Week (day 1 is in Movement 0) ───
        jirachiDay(2),
        jirachiDay(3),
        // Day 4 is A2-4b, the Lantern Festival at the Landing pond, the
        // evening of day 4 (and the choice `blank-lantern`).
        jirachiDay(4, {
            home: { kind: 'district', id: Scenes.DistrictSouth },
            // Found at the Landing, never pushed: the square only nudges.
            pushAt: [],
            nudgeKey: 'story.campaign.nudge.festival',
        }),
        jirachiDay(5),
        jirachiDay(6),
        // Day 7 is A2-4c, the walk to Wish Cave: it also needs Sky Tower,
        // and until then Jirachi waits, awake and grumbling.
        jirachiDay(7, {
            requires: all(beat(jirachiDayBeat(6)), beat('act2.rayquaza')),
            home: { kind: 'boss', dungeonId: 'wish-cave' },
            pushAt: ['boss-floor'],
        }),

        // ─── Movement 5: The Toll ───
        {
            // A2-5a (S): Uxie, knowledge.
            id: 'act2.uxie',
            requires: M5_OPENS,
            home: { kind: 'boss', dungeonId: 'foggy-forest' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        {
            // A2-5b (S): Mesprit, emotion, and the confession (`confession-reply`).
            id: 'act2.mesprit',
            requires: M5_OPENS,
            home: { kind: 'boss', dungeonId: 'quicksand-cave' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        {
            // A2-5c (S): Azelf, willpower, the first vow.
            // "Last of the three, whatever the order" (doc 68 §2.7): Azelf
            // asks the vow, so it waits for the other two (builder's call).
            id: 'act2.azelf',
            requires: all(M5_OPENS, beat('act2.uxie'), beat('act2.mesprit')),
            home: { kind: 'boss', dungeonId: 'crystal-crossing' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        {
            // A2-5d (S, key): the old well at night, the act finale.
            id: 'act2.old-well',
            requires: all(beat('act2.uxie'), beat('act2.mesprit'), beat('act2.azelf')),
            home: { kind: 'hub' },
            patience: 0,
            priority: 95,
            dismissible: false,
            key: true,
        },

        // A2-5e, the epilogue (after the act card), is NOT declared here:
        // once `act2.old-well` plays the act is complete, and a complete
        // campaign hands out nothing more, so an epilogue beat in Act 2 could
        // never be due (the story timeline proves it). It is its own small
        // campaign gated on `act2.complete` (`act2-epilogue.campaign.ts`):
        // the Kecleon dinner and Saltlight. The Mewtwo scene still needs a
        // revisit home, since Western Cave is long cleared by then; the
        // Script tab lists it as planned.
    ],
});
