/**
 * Act 3, "Not Chosen. Called." (doc 70), on the campaign registry.
 *
 * Gated on `act2.complete`. Eight movements (doc 70 §1), declared in
 * `movements` and repeated as each beat's own `requires`, so the director
 * needs to know nothing about movements:
 *
 * | # | Movement | Opens | Required dungeons | Optional |
 * |---|---|---|---|---|
 * | 0 | Loose Hours | act start | (town) | |
 * | 1 | Time and Space | A3-0b | Temporal Tower, Spacial Rift | Miracle Sea |
 * | 2 | The Hour Before | both Movement 1 Keepers | (the tower, revisited) | |
 * | 3 | The Bell Tuner | A3-2b | (town, the hideout, Skyreach Steps) | |
 * | 4 | Where Forgotten Things Go | A3-3b | World Abyss | Concealed Ruins |
 * | 5 | Bad Dreams | A3-2b (beside 3 and 4) | The Nightmare, Dark Crater | |
 * | 6 | The Sky of Wells | Movements 4 and 5 done | Hidden Land | Sky Peak Summit |
 * | 7 | The Road North | A3-6a | Wyvern Hill OR Far Amp Plains, Vast Ice Mountain | the other dragon |
 *
 * **Key scenes** (doc 70 §1, the table's key column) are `key: true`; the act
 * completes only when each is witnessed (played, or seen to the end in
 * someone else's party, doc 68 §3.8) and every other required beat has
 * played. **A3-2a, the refusal, is a PERSONAL key scene** (`personal: true`,
 * doc 70 §15.1, §17 Q2): seen as a guest it is a replay, never credit; only
 * the player's own save plays it (`party-story.ts`, `isBeatSatisfied`).
 *
 * **The real-time wait** (doc 70 §15.3, doc 68 §3.7 wait 2): the Long Walk
 * plays at the first dusk after the refusal (`next-dusk`), read on
 * `ServerClock` with the device's own clock offline (`story-dusk.ts`).
 * Movement 5 and free play stay open meanwhile.
 *
 * **The dragons** (Movement 7): the player picks Reshiram OR Zekrom
 * (`north-dragon`). Neither boss beat is required on its own; A3-7c
 * requires either, so the act still needs one of the two dungeons.
 *
 * **Built** (part 1, 2026-11-03): Movements 0 to 3. The square plays A3-0a,
 * A3-0b, Halfturn over its painting, the refusal, the empty post, the
 * stash, the offer to climb to the waystation and Nib's name
 * (`act3-square-cutscenes.ts`); the Long Walk is handed out by the square
 * and told at the Skyreach waystation (`skyreach-long-walk-cutscene.ts`),
 * which records it; the café the Soul Dew
 * (`act3-soul-dew-cutscene.ts`); the boss floors Dialga, Palkia and Phione
 * (`keeper-scenes.act3.ts`); Chime is fought under the waystation bell at the
 * end of a one-floor story run (`story-runs.config.ts`). The board pins
 * A3-0c as a notice (`board-notices.ts`), so it has no beat.
 *
 * **Built** (part 2, 2026-11-03): Movements 4 to 7. The Keepers Giratina,
 * Regigigas, Cresselia, Darkrai, Arceus, Shaymin, Reshiram, Zekrom and
 * Kyurem (`keeper-scenes.act3.ts`); the square plays the grief talk, the
 * Observatory, Charizard going and the map, then the act card
 * (`act3-north-cutscenes.ts`); the guild desk the worst oath. Released.
 * The return of the stash (A3-4b) was a square montage until 2026-12-15 and
 * is four board jobs now, the last job's claim recording it (#6490). Since R85 the square hands Halfturn, the Observatory and
 * Charizard going to their region maps, which tell them; the paintings are
 * the fallback while a map's painting will not load.
 *
 * **Built** (2026-11-03, last): the mid-run story encounters (doc 70 §14
 * item 10): the three mochi-bound mini-bosses, Corsola, a Wingull twin and
 * Pachirisu (§8.1), and A3-5c, the star dreaming. Each is a beat whose home
 * is one floor of a run (`floorEncounter` below), staged by
 * `features/dungeon/scenes/floor-encounter.ts` from
 * `story-floor-encounters.config.ts`. All trimmable, never required.
 *
 * The beat id `act3.the-road-north` is the inert anchor `regions.config.ts`
 * and `zone-access.config.ts` have always declared (doc 70 §1): it is A3-7a
 * here, so the declared door finally means something once it is built.
 */
import { Scenes } from '../../../../shared/enums/scenes';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';
import { MAIN_STORY_LINE_ID } from '../story-lines';
import type { StoryClockGate, StoryMovementDef } from '../campaign';

const beat = (id: string): Gate => ({ kind: 'beat', beat: id });
const all = (...of: Gate[]): Gate => ({ kind: 'all', of });
const any = (...of: Gate[]): Gate => ({ kind: 'any', of });

/** The act's own gate: Act 2 finished (its completion beat, stamped after the old well). */
export const ACT3_GATE: Gate = beat('act2.complete');

/** Beat ids the scenes write (the square, the café, the story run). */
export const ACT3_BEATS = {
    squareSkips: 'act3.square-skips',
    briefing: 'act3.briefing',
    halfturn: 'act3.halfturn',
    dialga: 'act3.dialga',
    corsolaBound: 'act3.corsola-bound',
    palkia: 'act3.palkia',
    phione: 'act3.phione',
    offer: 'act3.offer',
    longWalk: 'act3.long-walk',
    emptyPost: 'act3.empty-post',
    stash: 'act3.stash',
    soulDew: 'act3.soul-dew',
    chime: 'act3.chime',
    nib: 'act3.nib',
    theRoadNorth: 'act3.the-road-north',
    charizardGoes: 'act3.charizard-goes',
} as const;

const B = ACT3_BEATS;

/** Movement 1 is done when both Keepers have played. */
const M1_DONE = all(beat(B.dialga), beat(B.palkia));
const M2_DONE = beat(B.longWalk);
const M3_DONE = beat(B.nib);
const M4_DONE = all(beat('act3.giratina'), beat('act3.grief-talk'));
const M5_DONE = beat('act3.darkrai');
const M6_DONE = beat('act3.arceus');
const M7_DONE = beat('act3.map');

/** Movement 4 opens at the stash; Movement 5 at the Long Walk (beside 3 and 4). */
const M4_OPENS = beat(B.stash);
const M5_OPENS = beat(B.longWalk);
/** Movement 6 opens when Movements 4 and 5 are done (doc 70 §1). */
export const ACT3_M6_OPENS: Gate = all(M4_DONE, M5_DONE);

/**
 * The Long Walk's wait (doc 70 §15.3): the first dusk after the refusal, on
 * the server's clock, and the device's own when offline.
 */
export const LONG_WALK_CLOCK: StoryClockGate = {
    kind: 'next-dusk',
    after: B.offer,
    source: 'server-dusk',
    offline: 'local-dusk',
};

export const ACT3_MOVEMENTS: readonly StoryMovementDef[] = [
    {
        id: 'act3.m0',
        title: 'Loose Hours',
        opens: ACT3_GATE,
        done: beat(B.briefing),
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.squareSkips, B.briefing],
    },
    {
        id: 'act3.m1',
        title: 'Time and Space',
        opens: beat(B.briefing),
        done: M1_DONE,
        requiredDungeons: ['temporal-tower', 'spacial-rift'],
        optionalDungeons: ['miracle-sea'],
        beats: [B.halfturn, B.dialga, B.corsolaBound, B.palkia, B.phione],
    },
    {
        id: 'act3.m2',
        title: 'The Hour Before',
        opens: M1_DONE,
        done: M2_DONE,
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.offer, B.longWalk],
    },
    {
        id: 'act3.m3',
        title: 'The Bell Tuner',
        opens: M2_DONE,
        done: M3_DONE,
        requiredDungeons: [],
        optionalDungeons: [],
        beats: [B.emptyPost, B.stash, B.soulDew, B.chime, B.nib],
    },
    {
        id: 'act3.m4',
        title: 'Where Forgotten Things Go',
        opens: M4_OPENS,
        done: M4_DONE,
        requiredDungeons: ['world-abyss'],
        optionalDungeons: ['concealed-ruins'],
        beats: ['act3.return-to-sender', 'act3.worst-oath', 'act3.giratina', 'act3.grief-talk', 'act3.regigigas'],
    },
    {
        id: 'act3.m5',
        title: 'Bad Dreams',
        opens: M5_OPENS,
        done: M5_DONE,
        requiredDungeons: ['the-nightmare', 'dark-crater'],
        optionalDungeons: [],
        beats: ['act3.star-dreaming', 'act3.wingull-bound', 'act3.cresselia', 'act3.pachirisu-bound', 'act3.darkrai'],
    },
    {
        id: 'act3.m6',
        title: 'The Sky of Wells',
        opens: ACT3_M6_OPENS,
        done: M6_DONE,
        requiredDungeons: ['hidden-land'],
        optionalDungeons: ['sky-peak-summit'],
        beats: ['act3.arceus', 'act3.shaymin'],
    },
    {
        id: 'act3.m7',
        title: 'The Road North',
        opens: M6_DONE,
        done: M7_DONE,
        // One of Wyvern Hill and Far Amp Plains is required (the pick); the
        // other is free play and not counted (doc 70 §1).
        requiredDungeons: ['vast-ice-mountain'],
        optionalDungeons: ['wyvern-hill', 'far-amp-plains'],
        beats: ['act3.the-road-north', 'act3.reshiram', 'act3.zekrom', 'act3.charizard-goes', 'act3.kyurem', 'act3.map'],
    },
];

/** A Keeper beat on a boss floor (`keeper-scenes.act3.ts`, `storyKeeperRow`). */
function storyBoss(
    id: string,
    dungeonId: string,
    requires: Gate,
    extra: { key?: boolean; required?: boolean; excludes?: readonly string[] } = {},
) {
    return {
        id,
        requires,
        home: { kind: 'boss' as const, dungeonId },
        pushAt: ['boss-floor' as const],
        dismissible: false,
        ...extra,
    };
}

const cleared = (dungeonId: string): Gate => ({ kind: 'cleared', dungeonId });

/**
 * The act's eight required dungeons (doc 70 §1): Temporal Tower, Spacial
 * Rift, World Abyss, The Nightmare, Dark Crater, Hidden Land, the dragon
 * picked (Wyvern Hill OR Far Amp Plains) and Vast Ice Mountain.
 */
export const ACT3_REQUIRED_CLEARS: Gate = all(
    cleared('temporal-tower'),
    cleared('spacial-rift'),
    cleared('world-abyss'),
    cleared('the-nightmare'),
    cleared('dark-crater'),
    cleared('hidden-land'),
    any(cleared('wyvern-hill'), cleared('far-amp-plains')),
    cleared('vast-ice-mountain'),
);

/** A3-7e plays after Kyurem, once the act's required dungeons are cleared. */
const ACT3_MAP_REQUIRES: Gate = all(beat('act3.kyurem'), ACT3_REQUIRED_CLEARS);

/**
 * A mid-run story encounter on a fixed floor (doc 70 §8.1, A3-5c): played
 * at its home floor only, never pushed anywhere else (`pushAt: []`), so a
 * run that is not on that floor never hears of it. Trimmable, never required.
 */
function floorEncounter(id: string, dungeonId: string, floor: number, requires: Gate) {
    return {
        id,
        requires,
        home: { kind: 'floor' as const, dungeonId, floor },
        pushAt: [],
        patience: 0,
        dismissible: false,
        required: false,
    };
}

export const ACT3_CAMPAIGN = defineCampaign({
    id: 'act3',
    // After Act 2's epilogue (25): a tie-break only.
    order: 30,
    // Act 3 of the main story (`story-lines.ts`).
    line: { id: MAIN_STORY_LINE_ID, act: 3 },
    // Released with part 2 (2026-11-03): no required beat is planned.
    nameKey: 'story.campaign.act3.name',
    blurbKey: 'story.campaign.act3.blurb',
    gate: ACT3_GATE,
    completionBeat: 'act3.complete',
    // Every key scene witnessed is not enough: the eight dungeons are each
    // player's own to clear (doc 70 §1, the brief's completion rule).
    completionRequires: ACT3_REQUIRED_CLEARS,
    movements: ACT3_MOVEMENTS,
    beats: [
        // ─── Movement 0: Loose Hours ───
        {
            // A3-0a (E, trimmable): the day cycle stutters, and the Kecleon
            // brothers stand at each other's counters until the square slides
            // back (they share one stall, side by side). The first square
            // visit after the act card, or after the Act 2 epilogue's dinner
            // when that is due too: the dinner outranks this beat, and only
            // a save that carried both Kecleon messages gets it (the board
            // quest `kecleon-messages`, `act2-epilogue.campaign.ts`). The
            // brothers' lines read whether it played.
            id: B.squareSkips,
            home: { kind: 'hub' },
            patience: 0,
            priority: 92,
            required: false,
        },
        {
            // A3-0b (E, core, key): Alakazam names the Refrain and points east.
            // After A3-0a, the same day (if A3-0a is trimmed, this needs
            // only the act's own gate).
            id: B.briefing,
            requires: beat(B.squareSkips),
            home: { kind: 'hub' },
            patience: 0,
            priority: 90,
            key: true,
        },
        // A3-0c (A, trimmable), Corsola has stopped selling: a board notice
        // (`board-notices.ts`, `act3-corsola`), from A3-0b until Palkia. No beat.

        // ─── Movement 1: Time and Space ───
        {
            // A3-1a (E, trimmable): Lapras ferries the team across to
            // Halfturn, the square entry after A3-0b (doc 70 §14 item 2).
            // The square hands it to Halfturn's own map, which tells it and
            // sends the player back (R85, `halfturn-region-cutscene.ts`);
            // over the Halfturn painting while that map's painting will not
            // load.
            id: B.halfturn,
            requires: beat(B.briefing),
            home: { kind: 'hub' },
            patience: 0,
            priority: 60,
            required: false,
        },
        {
            // A3-1b (H, core, key): Dialga at the top of Temporal Tower.
            id: B.dialga,
            requires: beat(B.briefing),
            home: { kind: 'boss', dungeonId: 'temporal-tower' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        // §8.1: Corsola, mochi-bound, halfway down Spacial Rift: a mid-run
        // mini-boss (doc 70 §14 item 10), trimmable.
        floorEncounter(B.corsolaBound, 'spacial-rift', 12, beat(B.briefing)),
        {
            // A3-1c (H, core, key): Palkia at the bottom of Spacial Rift.
            id: B.palkia,
            requires: beat(B.briefing),
            home: { kind: 'boss', dungeonId: 'spacial-rift' },
            pushAt: ['boss-floor'],
            dismissible: false,
            key: true,
        },
        {
            // Optional (doc 70 §1): Phione at Miracle Sea, comedy.
            id: B.phione,
            requires: beat(B.briefing),
            home: { kind: 'boss', dungeonId: 'miracle-sea' },
            pushAt: ['boss-floor'],
            dismissible: false,
            required: false,
        },

        // ─── Movement 2: The Hour Before ───
        {
            // A3-2a (S, core, key, PERSONAL): the offer at the top of the
            // tower, and the refusal in the Partner's words (`refusal`).
            // Raised at the square, told on the Temporal Tower summit set (R85, `TemporalSummitScene`).
            id: B.offer,
            requires: M1_DONE,
            home: { kind: 'hub' },
            patience: 0,
            priority: 95,
            dismissible: false,
            key: true,
            personal: true,
        },
        {
            // A3-2b (E, core, key): the Long Walk, at the next dusk (§15.3).
            // The bell handed to Chime. Handed out on a square entry, which
            // hands off to the Skyreach waystation; told and recorded there.
            id: B.longWalk,
            requires: beat(B.offer),
            clock: LONG_WALK_CLOCK,
            // Said on the Dungeon Gate (`clockNudge`): when the dusk comes, then that it has.
            heldNudgeKey: 'story.campaign.nudge.long-walk',
            nudgeKey: 'story.campaign.nudge.long-walk-open',
            home: { kind: 'hub' },
            patience: 0,
            priority: 94,
            dismissible: false,
            key: true,
        },

        // ─── Movement 3: The Bell Tuner ───
        {
            // A3-3a (E, core, key): the empty post. Zangoose keeps it from here.
            id: B.emptyPost,
            requires: beat(B.longWalk),
            home: { kind: 'hub' },
            patience: 0,
            priority: 93,
            dismissible: false,
            key: true,
        },
        {
            // A3-3b (S, core, key): Team Rascal's hideout, the stash.
            id: B.stash,
            requires: beat(B.emptyPost),
            home: { kind: 'hub' },
            patience: 0,
            priority: 92,
            dismissible: false,
            key: true,
        },
        {
            // A3-3c (E, trimmable): the Soul Dew home to the café.
            id: B.soulDew,
            requires: beat(B.stash),
            home: { kind: 'district', id: Scenes.DistrictNorth },
            pushAt: [],
            required: false,
            nudgeKey: 'story.campaign.nudge.soul-dew',
        },
        {
            // A3-3d (S, core, key): Chime under the waystation bell
            // (`chime-verdict`). The square offers the climb; the beat plays
            // when Chime falls at the end of the Skyreach story run, like
            // Act 2's chase.
            id: B.chime,
            requires: beat(B.stash),
            home: { kind: 'hub' },
            priority: 50,
            key: true,
        },
        {
            // A3-4a (E, core, key; Movement 3's last key scene in doc 70 §1):
            // Nib loses its name keeping the labels; `nib-nickname`.
            id: B.nib,
            requires: beat(B.chime),
            home: { kind: 'hub' },
            patience: 0,
            priority: 91,
            dismissible: false,
            key: true,
        },

        // ─── Movement 4: Where Forgotten Things Go ───
        {
            // A3-4b (Q, trimmable): the stash returned, as four board jobs
            // from A3-4a (`story-quests.ts`, the `return-*` quests, #6490).
            // No scene plays it: the claim of the last job, Whiscash's M
            // shell, records it (`setsBeat`). Its home is the board and it
            // is never pushed, so the square says nothing and the Team Log
            // names the board. Not required and excludes nothing, so an
            // untaken job holds up no other beat and not the act.
            id: 'act3.return-to-sender',
            requires: beat(B.nib),
            home: { kind: 'board' },
            pushAt: [],
            patience: 0,
            priority: 40,
            required: false,
        },
        {
            // A3-4c (E, trimmable): the worst oath, at the guild desk.
            id: 'act3.worst-oath',
            requires: beat(B.nib),
            home: { kind: 'station', id: 'guild' },
            // Found at the desk, never pushed to the square (no square scene plays it).
            pushAt: [],
            required: false,
            nudgeKey: 'story.campaign.nudge.worst-oath',
        },
        // A3-4d (S, core, key): Giratina, `yveltal-question`.
        storyBoss('act3.giratina', 'world-abyss', M4_OPENS, { key: true }),
        {
            // A3-4e (E, core, key): the grief talk, that night. Staged on
            // the square under a night grade (no plot set at night).
            id: 'act3.grief-talk',
            requires: beat('act3.giratina'),
            home: { kind: 'hub' },
            patience: 0,
            priority: 89,
            dismissible: false,
            key: true,
        },
        // Optional: Regigigas at Concealed Ruins, the cipher's payoff.
        storyBoss('act3.regigigas', 'concealed-ruins', M4_OPENS, { required: false }),

        // ─── Movement 5: Bad Dreams ───
        // A3-5c (E, trimmable): a star, dreaming, The Nightmare floor 6: a
        // display-only sleeper the team waves at.
        floorEncounter('act3.star-dreaming', 'the-nightmare', 6, M5_OPENS),
        // §8.1: a Wingull twin, sleepwalking, The Nightmare floor 9 (mini-boss).
        floorEncounter('act3.wingull-bound', 'the-nightmare', 9, M5_OPENS),
        // A3-5a (H): Cresselia. The scene is trimmable to the template; the dungeon is required.
        storyBoss('act3.cresselia', 'the-nightmare', M5_OPENS),
        // §8.1: Pachirisu, Dark Crater floor 14 (mini-boss).
        floorEncounter('act3.pachirisu-bound', 'dark-crater', 14, M5_OPENS),
        // A3-5b (S, key): Darkrai, `darkrai-verdict`.
        storyBoss('act3.darkrai', 'dark-crater', M5_OPENS, { key: true }),

        // ─── Movement 6: The Sky of Wells ───
        // A3-6a (S, core, key): Arceus, Vow 2.
        storyBoss('act3.arceus', 'hidden-land', ACT3_M6_OPENS, { key: true }),
        // Optional: Shaymin at Sky Peak Summit.
        storyBoss('act3.shaymin', 'sky-peak-summit', ACT3_M6_OPENS, { required: false }),

        // ─── Movement 7: The Road North ───
        {
            // A3-7a (E, core, key): the Observatory, `north-dragon`. The
            // anchor the Northern Reach and the zone table already read.
            // Raised on the square and handed to the Observatory's own map,
            // which tells it and sends the player back (R85,
            // `observatory-region-cutscenes.ts`); over the Observatory
            // painting on the square while that map's painting will not load.
            id: B.theRoadNorth,
            requires: M6_DONE,
            home: { kind: 'hub' },
            patience: 0,
            priority: 88,
            dismissible: false,
            key: true,
        },
        // A3-7b (H): one dragon is the pick; neither beat is required alone.
        // The first door taken plays; the other is excluded from then on.
        storyBoss('act3.reshiram', 'wyvern-hill', beat('act3.the-road-north'), { required: false, excludes: ['act3.zekrom'] }),
        storyBoss('act3.zekrom', 'far-amp-plains', beat('act3.the-road-north'), { required: false, excludes: ['act3.reshiram'] }),
        {
            // A3-7c (E, core, key): Charizard goes, at dawn. Needs a dragon.
            // Handed to the Observatory's map as A3-7a is.
            id: B.charizardGoes,
            requires: any(beat('act3.reshiram'), beat('act3.zekrom')),
            home: { kind: 'hub' },
            patience: 0,
            priority: 87,
            dismissible: false,
            key: true,
        },
        // A3-7d (H, core, key): Kyurem, the hollow Keeper.
        storyBoss('act3.kyurem', 'vast-ice-mountain', beat('act3.charizard-goes'), { key: true }),
        {
            // A3-7e (S, core, key): the map, Alakazam Silenced; the act card.
            // The square entry straight after Kyurem, over the grey
            // blizzard (no summit set, §14.1). It also needs every required
            // dungeon CLEARED (doc 68 §3.8): a key scene witnessed as a
            // guest is credit, but the act's dungeons are each player's own.
            id: 'act3.map',
            requires: ACT3_MAP_REQUIRES,
            home: { kind: 'hub' },
            patience: 0,
            priority: 99,
            dismissible: false,
            key: true,
        },

        // §10.1, after the card, is NOT declared here: a complete campaign
        // hands out nothing more. It is `act3-epilogue.campaign.ts`.
    ],
});
