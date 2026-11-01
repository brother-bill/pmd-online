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
import type { Gate, GateSnapshot } from '../progression/gate';
import { evaluateGate } from '../progression/gate';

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
    /** One `story.*` line introducing the beat when it is pushed, not found. */
    summonsKey?: string;
}

export interface StoryCampaign {
    id: string;
    /** Tie-break only — `gate` decides availability (doc 35 §6.2). */
    order: number;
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
    beats: readonly StoryBeatDef[];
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
    snapshot: GateSnapshot,
): boolean {
    const required = requiredBeats(campaign);
    return required.length > 0 && required.every(beat => snapshot.beats.has(beat.id));
}

/** Has any beat of this campaign been played? */
export function isCampaignStarted(
    campaign: StoryCampaign,
    snapshot: GateSnapshot,
): boolean {
    return campaign.beats.some(beat => snapshot.beats.has(beat.id));
}

/** Beats that have not played and whose gate passes. */
export function dueBeats(
    campaign: StoryCampaign,
    snapshot: GateSnapshot,
): readonly StoryBeatDef[] {
    return campaign.beats.filter(
        beat =>
            !snapshot.beats.has(beat.id) &&
            (beat.requires === undefined || evaluateGate(beat.requires, snapshot)),
    );
}
