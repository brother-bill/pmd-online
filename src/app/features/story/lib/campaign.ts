/**
 * Campaign + beat declarations (doc 35 §6).
 *
 * A campaign is a gated, ordered bag of beats with its own completion state.
 * Act 1 is the first one; a post-main or downloadable campaign is another
 * module of the same shape and nothing else (doc 35 §7).
 *
 * This module is deliberately dependency-free apart from the pure gate
 * evaluator: no Angular, no services, no config. The director (`story-
 * director.ts`) and the registry both consume it, and both stay testable
 * without a TestBed.
 */
import type { Gate, GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';

/**
 * The instants at which the director is allowed to think (doc 35 §2.1).
 *
 * Deliberately a small closed set: every member is a wiring point in a scene,
 * so a seventh moment is a design decision, not a convenience.
 */
export type StoryMomentKind =
    | 'hub-enter'
    | 'dungeon-clear'
    | 'boss-floor'
    | 'floor-enter'
    | 'station';

/** One moment, with the id the kind carries (station key, dungeon id, …). */
export interface StoryMoment {
    kind: StoryMomentKind;
    /** Station key / district id / dungeon id — absent for a bare `hub-enter`. */
    where?: string;
    /** Floor number, for `floor-enter` / `boss-floor`. */
    floor?: number;
}

/**
 * Where a beat naturally lives — the place a player who goes looking finds it
 * (doc 35 §2). A beat at its home ALWAYS plays; patience only governs whether
 * it also comes to the player.
 */
export type StoryBeatHome =
    | { kind: 'hub' }
    | { kind: 'station'; id: string }
    | { kind: 'district'; id: string }
    | { kind: 'board' }
    | { kind: 'boss'; dungeonId: string }
    | { kind: 'floor'; dungeonId: string; floor: number };

/**
 * Where a story gate's sense of TIME comes from (doc 68 §3.7). The whole
 * campaign must be completable with no server, so every source is declared
 * here with whether it needs api-time, and a clock gate that reads a
 * server-only source must name a local one to fall back to
 * (`story-time-sources.spec.ts` fails a campaign that does not).
 *
 * - `server-game-day`: the game day (02:00 New York) on api-time's clock,
 *   `ServerClock.trusted()` (the daily systems' day).
 * - `local-game-day`: the same day rule on this device's clock, which is what
 *   `DailyCycleService.localDay()` answers with `source: 'local'` when the
 *   server cannot be reached.
 */
export type StoryTimeSource = 'server-game-day' | 'local-game-day' | 'server-dusk' | 'local-dusk';

/**
 * - `server-dusk` / `local-dusk` (doc 70 §15.3, the Long Walk): the game's
 *   evening, the lighting cycle's `dusk` keyframe on the New York wall clock
 *   (`story-dusk.ts`), read from `ServerClock.now()` while it is trusted and
 *   from this device's own clock when it is not.
 */
export const STORY_TIME_SOURCES: Readonly<Record<StoryTimeSource, { serverOnly: boolean }>> = {
    'server-game-day': { serverOnly: true },
    'local-game-day': { serverOnly: false },
    'server-dusk': { serverOnly: true },
    'local-dusk': { serverOnly: false },
};

/**
 * A beat that waits for real time (doc 68 §3.7). `next-game-day`: due from
 * the game day AFTER the one on which `after` played, never the same day.
 * Days never skip: a player away for a fortnight is due the next beat, not
 * the seventh.
 *
 * With `orAfterClear` (Jirachi's Week, owner 2026-12-06, #5705) the beat is
 * also due once a full dungeon clear finished after `after` played,
 * whichever comes first. The director records that clear against the
 * anchor (`StoryClockReading.clearedAfter`), and only against an anchor
 * that had already played at the time, so a clear before the day does not
 * count and one clear moves the week at most one beat.
 *
 * Evaluated against `StorySnapshot.clock`. The gate union in
 * `progression/gate.ts` stays free of time on purpose (doc 21 §6 OFF-1);
 * this is a second, separately declared condition.
 */
export interface StoryClockGate {
    /**
     * - `next-game-day`: due from the game day after `after` played.
     * - `next-dusk` (doc 70 §15.3): due from the first dusk AFTER the one
     *   `after` played in: a beat played at noon waits for this evening, one
     *   played after dark waits for tomorrow's (`story-dusk.ts`).
     */
    kind: 'next-game-day' | 'next-dusk';
    /** The beat whose play day starts the wait. */
    after: string;
    source: StoryTimeSource;
    /** The local source used when `source` cannot be reached. */
    offline?: StoryTimeSource;
    /**
     * Also due after a full dungeon clear that finished after `after`
     * played (`StoryClockReading.clearedAfter`), whichever is first. Only
     * with `kind: 'next-game-day'`; the clock's own day rule is unchanged.
     */
    orAfterClear?: true;
}

/**
 * The live clock, as the director service reads it: today's game day and the
 * game day each clock-anchor beat played on (stored in the story record's
 * `choices` map under `clock.<beatId>`, see `storyClockChoiceId`).
 */
export interface StoryClockReading {
    /** `YYYY-MM-DD`, the game day (`gameDayKey`). */
    today: string;
    /**
     * `YYYY-MM-DD`, the evening we are in (`duskKey`): the date of the last
     * dusk that has begun. Absent: a reading that cannot tell, in which case
     * a `next-dusk` clock reads `today` instead.
     */
    dusk?: string;
    source: 'server' | 'local';
    /**
     * beatId → the game day it played on, or, for an anchor a `next-dusk`
     * clock waits on, the evening it played in (`duskKey`).
     */
    playedOn: Readonly<Record<string, string>>;
    /**
     * The anchor beats a qualifying full clear was recorded after (stored
     * under `clock-clear.<beatId>`, see `storyClockClearChoiceId`). A beat
     * whose clock has `orAfterClear` is due once its anchor is in here.
     * Absent: no clear recorded.
     */
    clearedAfter?: ReadonlySet<string>;
}

/**
 * A gate snapshot plus the story-only reads (doc 68 §3.8): which key scenes
 * the player has witnessed, and the clock. Both optional, so any
 * `GateSnapshot` is one: a snapshot with no `clock` is a SIMULATION (the
 * story timeline, the registry specs) in which time simply passes.
 */
export type StorySnapshot = GateSnapshot & {
    witnessed?: ReadonlySet<string>;
    clock?: StoryClockReading;
};

/** The `choices` id a clock-anchor beat's play day is stored under. */
export function storyClockChoiceId(beatId: string): string {
    return `clock.${beatId}`;
}

/**
 * The `choices` id under which a full clear recorded after a clock-anchor
 * beat is stored (value: the game day of the clear). Beside, never inside,
 * `clock.<beatId>`, so the play-day reader never sees it.
 */
export function storyClockClearChoiceId(beatId: string): string {
    return `clock-clear.${beatId}`;
}

/**
 * Every beat clock that could strand an offline player (doc 68 §3.7): one
 * that reads a server-only source with no `offline` source that works
 * without the server. Empty means every day gate has its offline path. The
 * spec runs it over every registered campaign.
 */
export function clockGatesWithoutOfflinePath(campaign: StoryCampaign): readonly string[] {
    return campaign.beats
        .filter(beat => {
            const clock = beat.clock;
            if (!clock || !STORY_TIME_SOURCES[clock.source].serverOnly) return false;
            return !clock.offline || STORY_TIME_SOURCES[clock.offline].serverOnly;
        })
        .map(beat => beat.id);
}

/**
 * Does a beat's clock let it be due now? No clock: yes. No reading (a
 * simulation): yes. An `orAfterClear` clock whose anchor has a full clear
 * recorded after it: yes. An anchor that played with no recorded day (a
 * save written by the story browser, or a beat marked before its day was
 * recorded): yes, it played "long ago". Otherwise only on a LATER game day.
 */
export function clockAllows(beat: StoryBeatDef, snapshot: StorySnapshot): boolean {
    const clock = beat.clock;
    if (!clock || !snapshot.clock) return true;
    if (clock.orAfterClear && snapshot.clock.clearedAfter?.has(clock.after)) return true;
    const playedOn = snapshot.clock.playedOn[clock.after];
    if (playedOn === undefined) return true;
    const now = clock.kind === 'next-dusk' ? (snapshot.clock.dusk ?? snapshot.clock.today) : snapshot.clock.today;
    return now > playedOn;
}

export interface StoryBeatDef {
    /**
     * Service-level beat id — exactly what `StoryStateService.markBeat()`
     * takes and `hasBeat()` reads, WITHOUT the `spine.` storage prefix.
     * The registry is a declaration of the same ids the scenes already use;
     * it never invents a parallel namespace.
     */
    id: string;
    /** When the beat becomes due. Absent = due as soon as its campaign is. */
    requires?: Gate;
    home: StoryBeatHome;
    /**
     * The beat plays in the plaza. Since 2026-11-01 every returning player's
     * Play opens there anyway (doc 35), so nothing reads this today; it
     * stays the declaration should Play's destination vary again.
     */
    spawn?: 'plaza';
    /** Moments this beat may be PUSHED at. Default: hub entry. */
    pushAt?: readonly StoryMomentKind[];
    /**
     * Qualifying moments the beat waits at its home before it pushes.
     * 0 (the default) = pushes at the first opportunity, which is what every
     * beat that already pushes today does — that is what makes the Act 1
     * migration behaviour-preserving (doc 35 §2).
     */
    patience?: number;
    /** Higher goes first among simultaneously eligible beats. Default 0. */
    priority?: number;
    /** Counts toward campaign completion. Default true. */
    required?: boolean;
    /** Can the player wave a pushed beat away? Default true (doc 35 §3). */
    dismissible?: boolean;
    /** One `story.*` line the town says while the beat waits (doc 35 §3.1). */
    nudgeKey?: string;
    /**
     * The Dungeon Gate's `story.*` line while this beat's `clock` holds it.
     * It takes `{{time}}`, when the clock opens in the player's own time
     * (`clockOpensAt`). Once it has opened, the Gate says `nudgeKey` instead.
     */
    heldNudgeKey?: string;
    /** One `story.*` line introducing the beat when it is pushed, not found. */
    summonsKey?: string;
    /**
     * A KEY scene (doc 68 §2.0, §3.8): the act cannot complete until the
     * player has witnessed it, solo or as a guest. Played counts as
     * witnessed. Default false.
     */
    key?: boolean;
    /**
     * A PERSONAL key scene (doc 70 §15.1, §17 Q2, owner 2026-11-03): one
     * that is about the player's own Partner (Act 3's refusal; Act 4's
     * Calyrex vision and farewell). It counts toward the act only when
     * played on the player's own save: seen as a guest in someone else's
     * party it is a replay (recorded as witnessed, so it can be offered
     * again), never credit. Only meaningful with `key: true`.
     */
    personal?: boolean;
    /**
     * `planned`: declared so the Story page and the story browser can show
     * it, but no scene plays it yet. The director never hands it out, so it
     * can never be done in play, and a campaign that requires it stays open
     * (doc 68 §3.2: Act 2 is built a scene at a time). Absent = built.
     */
    status?: 'planned';
    /**
     * Rival beats: once any of these has played, this one is never due
     * again (doc 70 §7.2, the dragon pick: Reshiram OR Zekrom). Not a gate
     * kind, so no consumer of `Gate` learns a `not`; only `dueBeats` reads it.
     */
    excludes?: readonly string[];
    /** A real-time wait before the beat is due (doc 68 §3.7). */
    clock?: StoryClockGate;
}

/** A movement of an act (doc 68 §2.0): a group of beats with its own gates. */
export interface StoryMovementDef {
    id: string;
    /** Developer-facing name ("Wings of Every Color"); the story browser shows it. */
    title: string;
    /** When the movement opens. Its beats' own `requires` repeat it. */
    opens: Gate;
    /** When the movement counts as finished, for the gates that read it. */
    done: Gate;
    /** Registry dungeon ids the movement needs. */
    requiredDungeons: readonly string[];
    /** Registry dungeon ids the story reads if done, never needs. */
    optionalDungeons: readonly string[];
    /** Beat ids in this movement, in story order. */
    beats: readonly string[];
}

export interface StoryCampaign {
    id: string;
    /** Tie-break only — `gate` decides availability (doc 35 §6.2). */
    order: number;
    /**
     * `false` while a campaign is still being built (doc 68: Act 2 ships
     * beat by beat). Real play skips it entirely, so a player can never walk
     * into a story that stalls on an unbuilt scene; the dev story slot plays
     * it, and the story browser always lists it. Omitted means released.
     */
    released?: boolean;
    /**
     * The story line this campaign is an act of (`story-lines.ts`), and its
     * act number there. Absent: no line (the square, an epilogue, an act not
     * approved yet), so no story picker lists it. Two campaigns may not
     * claim the same (line, act): `registerStoryCampaign` throws.
     */
    line?: { id: string; act: number };
    /** `story.campaign.<id>.name`. */
    nameKey: string;
    /** One line for a campaign list. */
    blurbKey?: string;
    /** When the campaign becomes active. Absent = active from a new save. */
    gate?: Gate;
    /**
     * Stamped by the director when every required beat is played, so that
     * "campaign X is finished" is expressible as an ordinary beat gate and
     * no consumer of `Gate` has to learn about campaigns (doc 35 §6.1).
     */
    completionBeat?: string;
    /**
     * Besides its required beats, what completion needs (doc 70 §1: Act 3
     * needs its eight dungeons CLEARED). A key scene can be witnessed as a
     * guest (doc 68 §3.8), so beats alone cannot say "you walked it
     * yourself". Absent = beats only.
     */
    completionRequires?: Gate;
    beats: readonly StoryBeatDef[];
    /** The act's movements (doc 68 §2.0), when it has them. Declaration only. */
    movements?: readonly StoryMovementDef[];
}

/** Identity helper — gives a campaign literal its type without a cast. */
export function defineCampaign(campaign: StoryCampaign): StoryCampaign {
    return campaign;
}

/** Moments a beat may be pushed at, defaulted. */
export function beatPushMoments(beat: StoryBeatDef): readonly StoryMomentKind[] {
    return beat.pushAt ?? DEFAULT_PUSH_AT;
}

const DEFAULT_PUSH_AT: readonly StoryMomentKind[] = ['hub-enter'];

/** Is this moment the beat's own home (doc 35 §2.2 step 4)? */
export function isBeatHome(beat: StoryBeatDef, moment: StoryMoment): boolean {
    const home = beat.home;
    switch (home.kind) {
        case 'hub':
            return moment.kind === 'hub-enter' && moment.where === undefined;
        case 'station':
            return moment.kind === 'station' && moment.where === home.id;
        case 'district':
            return moment.kind === 'hub-enter' && moment.where === home.id;
        case 'board':
            return moment.kind === 'station' && moment.where === 'board';
        case 'boss':
            return moment.kind === 'boss-floor' && moment.where === home.dungeonId;
        case 'floor':
            return (
                moment.kind === 'floor-enter' &&
                moment.where === home.dungeonId &&
                moment.floor === home.floor
            );
        default:
            // An unknown home kind (a save/bundle newer than this client)
            // never matches, so the beat simply waits — the same
            // shut-door-not-a-crash stance `evaluateGate` takes.
            return false;
    }
}

/** Beats that count toward completion (doc 35 §6.3). */
export function requiredBeats(campaign: StoryCampaign): readonly StoryBeatDef[] {
    return campaign.beats.filter(beat => beat.required !== false);
}

/** Is the campaign available right now? */
export function isCampaignActive(campaign: StoryCampaign, snapshot: GateSnapshot): boolean {
    return campaign.gate === undefined || evaluateGate(campaign.gate, snapshot);
}

/**
 * Completion is DERIVED from the beats, never stored (doc 35 §6.3) — it
 * cannot drift, and adding a required beat to a shipped campaign correctly
 * re-opens it.
 */
export function isCampaignComplete(
    campaign: StoryCampaign,
    snapshot: StorySnapshot,
): boolean {
    const required = requiredBeats(campaign);
    if (campaign.completionRequires !== undefined && !evaluateGate(campaign.completionRequires, snapshot)) return false;
    return required.length > 0 && required.every(beat => isBeatSatisfied(beat, snapshot));
}

/**
 * Does this beat count as done for completion (doc 68 §3.8)? A key scene
 * counts once WITNESSED (a guest who saw it to the end in someone else's
 * party never has to replay it); any other beat once played.
 */
export function isBeatSatisfied(beat: StoryBeatDef, snapshot: StorySnapshot): boolean {
    if (snapshot.beats.has(beat.id)) return true;
    // A personal scene witnessed in someone else's party is a replay, not
    // credit (doc 70 §15.1): only the player's own save plays it.
    if (beat.personal === true) return false;
    return beat.key === true && (snapshot.witnessed?.has(beat.id) ?? false);
}

/** Can a scene play this beat today? False for a `planned` one (doc 68 §3.2). */
export function isBeatBuilt(beat: StoryBeatDef): boolean {
    return beat.status !== 'planned';
}

/** Every key scene a campaign declares (doc 68 §2.0). */
export function keyScenes(campaign: StoryCampaign): readonly StoryBeatDef[] {
    return campaign.beats.filter(beat => beat.key === true);
}

/** Has any beat of this campaign been played? */
export function isCampaignStarted(
    campaign: StoryCampaign,
    snapshot: GateSnapshot,
): boolean {
    return campaign.beats.some(beat => snapshot.beats.has(beat.id));
}

/** Beats that have not played and whose gate passes. */
/**
 * Beats that have not played, whose gate passes and whose clock allows it.
 * Planned beats ARE listed: the story timeline simulates the whole story,
 * built or not. What may actually play is `playableBeats`.
 */
export function dueBeats(
    campaign: StoryCampaign,
    snapshot: StorySnapshot,
): readonly StoryBeatDef[] {
    return campaign.beats.filter(
        beat =>
            !snapshot.beats.has(beat.id) &&
            !isBeatExcluded(beat, snapshot) &&
            (beat.requires === undefined || evaluateGate(beat.requires, snapshot)) &&
            clockAllows(beat, snapshot),
    );
}

/** Has a rival of this beat (`excludes`) already played? Then it never comes due. */
export function isBeatExcluded(beat: StoryBeatDef, snapshot: GateSnapshot): boolean {
    return beat.excludes?.some(id => snapshot.beats.has(id)) ?? false;
}

/** `dueBeats` without the planned ones: what the director may hand out. */
export function playableBeats(
    campaign: StoryCampaign,
    snapshot: StorySnapshot,
): readonly StoryBeatDef[] {
    return dueBeats(campaign, snapshot).filter(isBeatBuilt);
}
