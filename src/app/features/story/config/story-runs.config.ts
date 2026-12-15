import type { DungeonDef, SpawnEntry } from '../../../shared/config/dungeon-registry';
import type { Direction8 } from '../../../shared/types/grid';

/**
 * Story runs (doc 68 §1.2, §3.2 item 5b): short authored dungeons that
 * belong to a campaign beat rather than to the 104-dungeon chain. The first
 * is Team Rascal's back-lanes chase.
 *
 * A story run is NOT a registry dungeon, and the run keeps it that way:
 * its own id (so no mission, parked run, clear or first-clear reward of a
 * real dungeon can ever attach to it), its own small spawn pool, no SOS
 * (`DungeonRunService.isStoryRun`), and a quicksave under that id so a
 * reload resumes the same run (R73). Its boss fight is a Keeper scene keyed
 * by the run's id in `boss-encounters.config.ts`, and the gang's fall plays
 * the run's `beat` (`BossFloor.recordBossStoryBeat`).
 *
 * In a party (doc 68 §3.2 item 5b, §3.8) a story run is the starter's run:
 * its run start goes out under the run's id (`startPartyRun`), every member
 * builds the same run from it (`HubWorldScene.followPartyRun`), and a
 * rejoiner from the whereabouts answer (`describeForParty`). The starter
 * plays the beat as its own; each follower's save is credited by
 * `guestStoryOutcome` against it. A member on a build from before party
 * story runs cannot build the id and sits the run out. The square's offer
 * and the Dungeon Gate's Story tab start one in a party the same way they
 * start one solo (part 2 of #6488).
 *
 * The chase wears its own tileset, `BackLanes` (art pass 2, 2026-11-04):
 * rooftops for walls, lit house fronts where a wall meets the lane, wet
 * cobbles and a canal, composed into the DTEF layout from PixelLab
 * textures. Until it is on the CDN the run falls back to the tileset it
 * borrowed before (`fallbackTileset`). Rain, by the weather pool, because
 * the heist is on a wet night.
 */
export interface StoryRunDef {
    /** The run's dungeon, with its own id. */
    def: DungeonDef;
    /** The enemy pool on every floor (the registry tables are keyed by registry ids). */
    pool: readonly SpawnEntry[];
    /** The beat the boss fight's win plays. */
    beat: string;
    /** Several boss species on one arena, in spawn-slot order (`BossDef.count` must match). */
    crew: readonly StoryRunCrewMember[];
    /**
     * The tileset to wear when `def.tileset` is not on the CDN (yet): a new
     * story tileset ships before its upload, and the run must still build.
     */
    fallbackTileset?: string;
    /**
     * The line that says the run is still there to start (R74): the Team
     * Log's Story page and the gate's Story row, while its beat is due.
     */
    waitingKey: string;
}

/**
 * A story run its beat still waits on (R74): the square asked, the player
 * said "later" (or has not gone yet), and the gate's Story tab and the Team
 * Log list it so it can be started from there. `campaignId` places it under
 * its act.
 */
export interface WaitingStoryRun {
    readonly runId: string;
    readonly campaignId: string;
}

export interface StoryRunCrewMember {
    species: string;
    dexNo: number;
    /** How this member fights in character (doc 68 §2.4), if it does. */
    tell?: CrewTell;
    /**
     * A fixed kit, as given: it replaces `getBossMoveset` for this member
     * (`BossFloor.spawnBosses`). Every move must be in the move data, and
     * the boss's sprite set follows it (`animationsForMoves`).
     */
    moves?: readonly string[];
    /**
     * It fights bound by a chain of light from a point out of sight in
     * `from` (`boss-fight-chain.ts`): the chain the Keeper scene draws in its
     * intro, held taut on the live boss until the outro takes over.
     * Presentation only: each client draws its own, nothing goes on the wire.
     */
    chain?: { from: Direction8 };
}

/**
 * A crew member's tell in the fight itself, not only in the scene around it
 * (doc 68 §2.4, #6489), played by the boss floor (`crew-tells.ts`):
 * - `after-hit`: after every strike that lands a hit on the team, one line
 *   in the dungeon log, `keys` in turn (`{{name}}` is the member). Zangoose
 *   apologizes; Sableye brags.
 * - `spares-partner`: it never targets the Partner, and never fires a move
 *   that would catch them (`DungeonEntity.spares`). Nib.
 *
 * Words and a target filter only: no tell changes a number, draws from the
 * RNG, or goes on the wire. In a party every client says the lines from the
 * floor host's strikes (`crew-tells.ts`); Nib's filter is the host's, which
 * simulates the crew.
 */
export type CrewTell = { kind: 'after-hit'; keys: readonly string[] } | { kind: 'spares-partner' };

export const RASCAL_CHASE_ID = 'rascal-chase';

/** Zangoose, after every hit it lands (doc 68 §2.4: "apologizes after every hit"). */
export const ZANGOOSE_SORRY_KEYS: readonly string[] = [
    'dungeon.log.boss.tell.zangoose-sorry.1',
    'dungeon.log.boss.tell.zangoose-sorry.2',
    'dungeon.log.boss.tell.zangoose-sorry.3',
    'dungeon.log.boss.tell.zangoose-sorry.4',
];
/** Sableye, after every hit it lands ("fights dirty and brags about it"). */
export const SABLEYE_BRAG_KEYS: readonly string[] = [
    'dungeon.log.boss.tell.sableye-brag.1',
    'dungeon.log.boss.tell.sableye-brag.2',
    'dungeon.log.boss.tell.sableye-brag.3',
    'dungeon.log.boss.tell.sableye-brag.4',
];

const RASCAL_CREW: readonly StoryRunCrewMember[] = [
    { species: 'Sableye', dexNo: 302, tell: { kind: 'after-hit', keys: SABLEYE_BRAG_KEYS } },
    { species: 'Zangoose', dexNo: 335, tell: { kind: 'after-hit', keys: ZANGOOSE_SORRY_KEYS } },
    // Nib: a thrown-away doll, and the Partner's town's lost name (doc 68 §1.1).
    { species: 'Shuppet', dexNo: 353, tell: { kind: 'spares-partner' } },
];

/**
 * Act 3's climb to the Skyreach waystation at night (doc 70 A3-3d): one
 * floor of the pilgrims' stair, then Chime under the bell. The waystation
 * has no arena of its own, so the run wears Sky Tower's tileset (doc 70 §14
 * item 8 records the gap). Chime fights on its chain of light (`chain`, the
 * one `CHIME_BELL` draws around the fight) and rings Heal Bell (`moves`).
 */
export const SKYREACH_BELL_ID = 'skyreach-bell';

/**
 * Chime's kit in the fight under the bell (doc 70 §14 item 8): the bell it
 * is named for, and moves from Chimecho's own learnset that sit under the
 * run's boss BP cap (80 at Temporal Tower's band, where its generic kit was
 * Extrasensory, Confusion, Astonish and Stored Power). Heal Bell cures the
 * boss side; the boss AI already reaches for a team cure when one of its
 * side is afflicted, so it needs no AI of its own.
 */
export const CHIME_BELL_MOVES: readonly string[] = ['Heal Bell', 'Extrasensory', 'Astonish', 'Yawn'];

const CHIME_CREW: readonly StoryRunCrewMember[] = [
    { species: 'Chimecho', dexNo: 358, moves: CHIME_BELL_MOVES, chain: { from: 'up' } },
];

export const STORY_RUNS: Readonly<Record<string, StoryRunDef>> = {
    [RASCAL_CHASE_ID]: {
        def: {
            id: RASCAL_CHASE_ID,
            // Pitfall Valley's band: the chase is the night after it.
            index: 16,
            displayName: 'The Back Lanes',
            nameKey: 'story.runs.rascal-chase.name',
            tileset: 'BackLanes',
            floors: 3,
            boss: { species: RASCAL_CREW[0].species, dexNo: RASCAL_CREW[0].dexNo, count: RASCAL_CREW.length },
            themeTags: ['ruin', 'spooky'],
            weatherPool: ['rain'],
        },
        // The town's night: strays and things that like the dark.
        pool: [
            { species: 'Poochyena', weight: 3 },
            { species: 'Purrloin', weight: 3 },
            { species: 'Murkrow', weight: 2 },
            { species: 'Stunky', weight: 2 },
            { species: 'Duskull', weight: 1 },
        ],
        beat: 'act2.rascal-chase',
        crew: RASCAL_CREW,
        fallbackTileset: 'ConcealedRuins',
        waitingKey: 'story.square.log.story.waiting.rascal-chase',
    },
    [SKYREACH_BELL_ID]: {
        def: {
            id: SKYREACH_BELL_ID,
            // Temporal Tower's band: the climb comes after the Hour Before.
            index: 26,
            displayName: 'Skyreach Steps, at Night',
            nameKey: 'story.runs.skyreach-bell.name',
            tileset: 'SkyTower',
            floors: 1,
            boss: { species: CHIME_CREW[0].species, dexNo: CHIME_CREW[0].dexNo },
            themeTags: ['sky', 'spooky'],
        },
        // The stair at night: things that keep watch, and things that ring.
        pool: [
            { species: 'Hoothoot', weight: 3 },
            { species: 'Misdreavus', weight: 2 },
            { species: 'Bronzor', weight: 2 },
            { species: 'Chingling', weight: 1 },
        ],
        beat: 'act3.chime',
        crew: CHIME_CREW,
        waitingKey: 'story.square.log.story.waiting.skyreach-bell',
    },
};

export function storyRun(id: string | null | undefined): StoryRunDef | undefined {
    return id ? STORY_RUNS[id] : undefined;
}

/** Is this run id a story run's (never a registry dungeon's)? */
export function isStoryRunId(id: string | null | undefined): boolean {
    return storyRun(id) !== undefined;
}
