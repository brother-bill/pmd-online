/**
 * The story director (doc 35 §2.2) — pure, synchronous, IO-free.
 *
 * Given a moment, a snapshot of the local save, and the campaigns' scheduling
 * state, it answers with AT MOST ONE beat and the state the save should now
 * hold. Everything Angular, everything async and everything Phaser lives in
 * `StoryDirectorService`; everything decidable lives here, so the push model
 * is testable without a TestBed or a scene.
 */
import type { GateSnapshot } from '../progression/gate';
import type { StoryBeatDef, StoryCampaign, StoryMoment } from './campaign';
import {
    beatPushMoments,
    dueBeats,
    isBeatHome,
    isCampaignActive,
    isCampaignComplete,
} from './campaign';
import type { StoryCampaignsRecord } from './story-record';
import { beatDeferrals, beatWaiting, campaignState } from './story-record';

/**
 * Dismissals before a beat stops pushing for good (doc 35 §3). It never
 * stops being playable at its home — the game gets three chances to bring
 * the story to you; you get unlimited chances to go and get it.
 */
export const MAX_BEAT_DEFERRALS = 3;

/** Moments of quiet enforced after a pushed beat plays (doc 35 §5 brake 2). */
export const BEAT_REST_MOMENTS = 2;

/**
 * The chrome a pushed beat is wrapped in (doc 35 §3). Declared here as
 * literals rather than built at the call site so `validate:story-keys` — which
 * scans for `'story.*'` string literals — can see them; a summons whose
 * "Not now" button has no translation is exactly the gap that check exists
 * to catch.
 */
export const STORY_SUMMONS_KEYS = {
    /** Confirm label on a dismissible summons. */
    accept: 'story.campaign.dismiss.now',
    /** Decline label — always present on a dismissible summons. */
    later: 'story.campaign.dismiss.later',
    /** Said once when the player declines. */
    declined: 'story.campaign.deferred.1',
    /** Said once when a beat gives up pushing and settles at its home. */
    settled: 'story.campaign.settled.1',
} as const;

/** How the player is meeting this beat. */
export type StoryBeatDelivery = 'home' | 'push';

export interface DueStoryBeat {
    campaignId: string;
    beat: StoryBeatDef;
    delivery: StoryBeatDelivery;
    /** Qualifying moments this beat had waited when it was selected. */
    waited: number;
    /** Times the player has already dismissed its push. */
    deferrals: number;
    /**
     * The line to lead with when the beat is PUSHED rather than found —
     * null for a `home` delivery, which needs no introduction.
     */
    summonsKey: string | null;
    /** Can the player wave this one away? */
    dismissible: boolean;
}

export interface StoryMomentResult {
    /** The scheduling state the save should now hold (same object if unchanged). */
    state: StoryCampaignsRecord;
    /** The beat to play, or null. */
    due: DueStoryBeat | null;
    /**
     * Nudge lines for beats still waiting at their homes (doc 35 §3.1),
     * highest priority first. The town may say one of these; it is never
     * obliged to, and saying none is always correct.
     */
    nudgeKeys: readonly string[];
}

interface Candidate {
    campaign: StoryCampaign;
    beat: StoryBeatDef;
    delivery: StoryBeatDelivery;
    waited: number;
    deferrals: number;
    campaignIndex: number;
    beatIndex: number;
}

/**
 * Run one moment (doc 35 §2.2).
 *
 * Order of operations matters and is the one thing to preserve if this is
 * ever rewritten: selection reads the state as it STANDS, and the counters
 * advance afterwards for the next moment. So `patience: N` means "N
 * qualifying moments of grace": `patience: 0` pushes at the first
 * opportunity, `patience: 1` lets one hub entry go by first. Advancing
 * before selection would collapse 0 and 1 into the same behaviour.
 */
export function runStoryMoment(
    moment: StoryMoment,
    snapshot: GateSnapshot,
    state: StoryCampaignsRecord,
    campaigns: readonly StoryCampaign[],
): StoryMomentResult {
    const active = campaigns.filter(
        campaign => isCampaignActive(campaign, snapshot) && !isCampaignComplete(campaign, snapshot),
    );

    const resting = state.rest > 0;

    const candidates: Candidate[] = [];
    const nudges: { key: string; priority: number }[] = [];

    active.forEach((campaign, campaignIndex) => {
        const campaignScheduling = campaignState(state, campaign.id);
        dueBeats(campaign, snapshot).forEach((beat, beatIndex) => {
            const waited = beatWaiting(campaignScheduling, beat.id);
            const deferrals = beatDeferrals(campaignScheduling, beat.id);

            if (isBeatHome(beat, moment)) {
                candidates.push({
                    campaign,
                    beat,
                    delivery: 'home',
                    waited,
                    deferrals,
                    campaignIndex,
                    beatIndex,
                });
                return;
            }

            const patience = beat.patience ?? 0;
            const canPush =
                !resting &&
                beatPushMoments(beat).includes(moment.kind) &&
                waited >= patience &&
                deferrals < MAX_BEAT_DEFERRALS;
            if (canPush) {
                candidates.push({
                    campaign,
                    beat,
                    delivery: 'push',
                    waited,
                    deferrals,
                    campaignIndex,
                    beatIndex,
                });
            } else if (beat.nudgeKey) {
                nudges.push({ key: beat.nudgeKey, priority: beat.priority ?? 0 });
            }
        });
    });

    candidates.sort(compareCandidates);
    const chosen = candidates[0];

    return {
        // Counters advance for the NEXT moment, after this one was decided.
        state: advanceWaiting(moment, snapshot, state, active),
        due: chosen
            ? {
                  campaignId: chosen.campaign.id,
                  beat: chosen.beat,
                  delivery: chosen.delivery,
                  waited: chosen.waited,
                  deferrals: chosen.deferrals,
                  summonsKey:
                      chosen.delivery === 'push' ? (chosen.beat.summonsKey ?? null) : null,
                  dismissible: chosen.delivery === 'push' && chosen.beat.dismissible !== false,
              }
            : null,
        nudgeKeys: nudges
            .sort((a, b) => b.priority - a.priority)
            .map(nudge => nudge.key),
    };
}

/**
 * `home` before `push` (the player is standing in front of it), then
 * priority, then the beat that has waited longest, then campaign order, then
 * declaration order. Every tier is a total order over a finite set, so the
 * result is deterministic — which matters, because two clients replaying the
 * same save must agree about which beat is next.
 */
function compareCandidates(a: Candidate, b: Candidate): number {
    if (a.delivery !== b.delivery) return a.delivery === 'home' ? -1 : 1;
    const priority = (b.beat.priority ?? 0) - (a.beat.priority ?? 0);
    if (priority !== 0) return priority;
    if (b.waited !== a.waited) return b.waited - a.waited;
    if (a.campaignIndex !== b.campaignIndex) return a.campaignIndex - b.campaignIndex;
    return a.beatIndex - b.beatIndex;
}

/**
 * Advance every due beat's waiting counter by one, for beats this moment
 * counts toward (doc 35 §2.2 step 3), and burn one moment of rest.
 *
 * A beat waiting at its home does NOT advance when the moment IS its home —
 * the player just arrived and is about to get it, so counting that visit as
 * "waited another moment" would be nonsense.
 */
export function advanceWaiting(
    moment: StoryMoment,
    snapshot: GateSnapshot,
    state: StoryCampaignsRecord,
    campaigns: readonly StoryCampaign[],
): StoryCampaignsRecord {
    let changed = false;
    const byId = { ...state.byId };

    for (const campaign of campaigns) {
        const current = campaignState(state, campaign.id);
        let waiting: Record<string, number> | null = null;
        for (const beat of dueBeats(campaign, snapshot)) {
            if (isBeatHome(beat, moment)) continue;
            if (!beatPushMoments(beat).includes(moment.kind)) continue;
            const patience = beat.patience ?? 0;
            const was = beatWaiting(current, beat.id);
            // Stop counting once patience is met: the counter is a clock, not
            // an odometer, and an unbounded integer in the save buys nothing.
            if (was >= patience) continue;
            waiting ??= { ...(current.waiting ?? {}) };
            waiting[beat.id] = was + 1;
        }
        if (waiting) {
            byId[campaign.id] = { ...current, waiting };
            changed = true;
        }
    }

    const rest = state.rest > 0 ? state.rest - 1 : 0;
    if (rest !== state.rest) changed = true;
    return changed ? { ...state, rest, byId } : state;
}

/** The state after a pushed beat played: start the rest window. */
export function afterBeatPlayed(
    state: StoryCampaignsRecord,
    delivery: StoryBeatDelivery,
): StoryCampaignsRecord {
    if (delivery !== 'push') return state;
    return { ...state, rest: BEAT_REST_MOMENTS };
}

/**
 * The state after the player waved a pushed beat away (doc 35 §3): count the
 * deferral and reset the wait, so the beat backs all the way off rather than
 * returning at the next moment.
 */
export function afterBeatDismissed(
    state: StoryCampaignsRecord,
    campaignId: string,
    beatId: string,
): StoryCampaignsRecord {
    const current = campaignState(state, campaignId);
    const deferred = { ...(current.deferred ?? {}) };
    deferred[beatId] = (deferred[beatId] ?? 0) + 1;
    const waiting = { ...(current.waiting ?? {}) };
    waiting[beatId] = 0;
    return {
        ...state,
        rest: BEAT_REST_MOMENTS,
        byId: { ...state.byId, [campaignId]: { ...current, deferred, waiting } },
    };
}

/** What a campaign list / Team Log page shows for one campaign. */
export interface StoryCampaignStatus {
    campaign: StoryCampaign;
    active: boolean;
    started: boolean;
    complete: boolean;
    startedAt?: string;
    completedAt?: string;
    /** Required beats played / required beats total. */
    played: number;
    total: number;
}

export function campaignStatuses(
    campaigns: readonly StoryCampaign[],
    snapshot: GateSnapshot,
    state: StoryCampaignsRecord,
): readonly StoryCampaignStatus[] {
    return campaigns.map(campaign => {
        const scheduling = campaignState(state, campaign.id);
        const required = campaign.beats.filter(beat => beat.required !== false);
        return {
            campaign,
            active: isCampaignActive(campaign, snapshot),
            started: campaign.beats.some(beat => snapshot.beats.has(beat.id)),
            complete: isCampaignComplete(campaign, snapshot),
            startedAt: scheduling.startedAt,
            completedAt: scheduling.completedAt,
            played: required.filter(beat => snapshot.beats.has(beat.id)).length,
            total: required.length,
        };
    });
}
