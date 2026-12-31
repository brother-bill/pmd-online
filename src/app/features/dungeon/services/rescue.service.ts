import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
    MISSION_MAX_TARGET_FLOOR,
    PostRescueRequestSchema,
    RescueJobSchema,
    RescueJobsListResponseSchema,
    pmdRescue,
} from '@singularity/pmd-contracts';
import type { RescueJob, PostRescueRequest, Mission } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { isRescueGiftItem } from '../../../shared/lib/items/rescue-gift';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';
import { floorsForDungeon, getDungeonById, missionFloorFor } from '../../../shared/config/dungeon-registry';
import { RP_AWARDS } from '../../../shared/config/rank.config';
import { RESCUE_CODE_MISSION_PREFIX, RESCUE_MISSION_PREFIX } from '../../../shared/lib/mission-ledger/rescue-mission-ids';
import { rescueDifficulty, rescueRewardItem, rescueRewardRp } from '../lib/rescue-reward/rescue-reward';

export type { RescueJob } from '@singularity/pmd-contracts';
/**
 * An SOS post. `rewardItemId` is the thank-you offer (owner 2026-12-02): the
 * one item the poster escrowed (`RescueOfferEscrowService`) for whoever
 * rescues them. It rides the contract's `rewardItemId`, which api-time
 * still stores and returns on every read of the job, completion included.
 */
export type PostRescueInput = Omit<PostRescueRequest, 'rewardItemId'> & { rewardItemId?: string | null };

/**
 * Whether an offer can be changed on an SOS already on the board. False:
 * api-time has no route for it yet (the FLEET_TICKET in the PR that added
 * the offer asks for `PUT /pmd/rescues/:id/offer`), and a change kept only
 * on this device would pay the rescuer the posted item while holding
 * another one in escrow. The escrow itself already supports a change
 * (`RescueOfferEscrowService.setOffer`); this flag turns on the UI once the
 * route exists.
 */
export const RESCUE_OFFER_CHANGES = false;

/**
 * The item a rescuer is paid for an SOS's offer, from the server's own copy
 * of the job: null for none, or for an id no rescue can carry (api-time
 * does not check the id it stores, so the client does).
 */
export function rescueOfferPaid(job: Pick<RescueJob, 'rewardItemId'> | null | undefined): string | null {
    const item = job?.rewardItemId ?? null;
    return item && isRescueGiftItem(item) ? item : null;
}

/**
 * Why api-time refused a completion (`completeRescue`, pmd.service.ts):
 *
 * - `rescue-withdrawn`: the poster cancelled the SOS. Final.
 * - `claim-expired`: the caller holds no live claim. That is an open job
 *   nobody claimed, a claim held by someone else, or the caller's own claim
 *   past its 6 hours (`RESCUE_CLAIM_LIFETIME_MS`), which the server turns back
 *   into an OPEN job as it refuses. So it is not final: the job may still be
 *   there to claim again (`lapsedClaimState`, `claimOutcome`).
 * - `rescue-too-soon`: the claim is under a minute old
 *   (`RESCUE_MIN_CLAIM_TO_COMPLETE_MS`). The server KEEPS the claim, so the
 *   same completion succeeds a little later.
 */
export const RESCUE_COMPLETION_REFUSALS = ['rescue-withdrawn', 'claim-expired', 'rescue-too-soon'] as const;
export type RescueCompletionRefusal = (typeof RESCUE_COMPLETION_REFUSALS)[number];

/**
 * Which reward a completed rescue won (shared SOS, parent #6019): the job's
 * own item and the poster's offer. Several completions of one SOS can win
 * it, the first rescue and everyone who set out before it landed, each
 * within their own caps. One that did not still earns the rescue points
 * (`rescueRewardRp` at its floor) and nothing else.
 */
export type RescueReward = 'full' | 'points-only';

/**
 * The reward a completion's own copy of the job says it won, from
 * `rewardWon`. Absent means won: an older server lets only one rescuer
 * complete, so its one completion is always the winner.
 */
export function rescueRewardWon(job: Pick<RescueJob, 'rewardWon'>): RescueReward {
    return job.rewardWon === false ? 'points-only' : 'full';
}

/**
 * Whether a completion that won no reward left it on offer: the rescuer was
 * past one of their own caps, so nobody else has it. With the rescue points
 * paid (`rescuePointsWithheld` false) that cap is the rescuer's daily one.
 * False once a paid completion has taken the reward, which is what a rescuer
 * who set out too late reads.
 */
export function rescueRewardLeft(job: Pick<RescueJob, 'rewardWon' | 'rewardClaimed'>): boolean {
    return job.rewardWon === false && job.rewardClaimed === false;
}

/**
 * Whether api-time withheld this completion's rescue points (#6390): the
 * poster and the rescuer, either way round, already completed each other's
 * SOSes up to the pair's cap for the day or the week. The rescue still
 * counts (the team is home, the reward items are paid); the rank points are
 * not. `rpWon` absent is an older server, which caps nothing.
 */
export function rescuePointsWithheld(job: Pick<RescueJob, 'rpWon'>): boolean {
    return job.rpWon === false;
}

/** The mission as a completion pays it: no rank points when they were withheld. */
export function rescueMissionAsPaid(mission: Mission, rpWithheld: boolean): Mission {
    return rpWithheld ? { ...mission, reward: { ...mission.reward, rp: 0 } } : mission;
}

export type RescueCompletionResult =
    | { kind: 'success'; job: RescueJob; reward: RescueReward }
    | { kind: 'refused'; code: RescueCompletionRefusal }
    /** No usable answer. `signedOut`: there is no session to ask with, so only a sign-in helps. */
    | { kind: 'unavailable'; signedOut?: true };

/**
 * Posting an SOS. `post-limit` is api-time's 409 `rescue-post-limit`: the
 * poster already has 3 calls open, or posted 10 in the last 24 hours
 * (`RESCUE_LIVE_POSTS_MAX`, `RESCUE_POSTS_PER_DAY`). The server does not say
 * how many a player has left before they post, so the client cannot show the
 * count up front; it explains the refusal instead.
 */
export type RescuePostResult =
    | { kind: 'posted'; job: RescueJob }
    | { kind: 'post-limit' }
    | { kind: 'unavailable' };

/**
 * Claiming a job. `gone` is the server's word that this caller cannot have
 * it (not open any more, beyond their unlocks, no such job); `barred` on it
 * is api-time's `claim-barred`: the caller gave this SOS up before
 * (`drop`), and its last claimer may never take it again. `beyondUnlocks`
 * on it is the one refusal a save push can cure: the SOS's dungeon is past
 * the `highestUnlockedIndex` of the last save the server stored
 * (`RESCUE_BEYOND_UNLOCKS`). `unavailable` is offline, signed out, throttled
 * or a server fault, worth trying again.
 */
export type RescueClaimResult =
    | { kind: 'claimed'; job: RescueJob }
    | { kind: 'gone'; barred?: true; beyondUnlocks?: true }
    | { kind: 'unavailable' };

/**
 * Setting out on a claimed rescue (`POST /pmd/rescues/:id/start`).
 * `unsupported` is a 404: an api-time without the route yet (or no such
 * job). Nothing waits on any of these: the run goes on whatever the answer.
 */
export type RescueStartResult =
    | { kind: 'started'; job: RescueJob }
    | { kind: 'refused'; code: 'rescue-withdrawn' | 'claim-expired' | null }
    | { kind: 'unsupported' }
    | { kind: 'unavailable' };

/**
 * The rescuer giving up a claim (`POST /pmd/rescues/:id/drop`). `dropped`
 * puts the SOS back on the board and bars the caller from it; `claim-expired`
 * is the server's word that the caller held no live claim to give up.
 */
export type RescueDropResult =
    | { kind: 'dropped'; job: RescueJob }
    | { kind: 'claim-expired' }
    | { kind: 'unavailable' };

/**
 * The poster releasing their SOS's claimer (`POST /pmd/rescues/:id/release`).
 * `too-soon` is the 409 `release-too-soon`: the claimer set out too recently
 * and nothing changed (the row's `releasableAt` says when it opens).
 * `refused` is a 403 `not-your-job` or a 404.
 */
export type RescueReleaseResult =
    | { kind: 'released'; job: RescueJob }
    | { kind: 'too-soon' }
    | { kind: 'refused' }
    | { kind: 'unavailable' };

/**
 * After `claim-expired`: can the rescuer claim the job again?
 * `claimable` offers it (the claim itself is the final word), `gone` means
 * the board does not list it, which only a claim can settle
 * (`offerRescueReclaim`), `unreachable` that the board could not be read.
 */
export type LapsedClaimState = 'claimable' | 'gone' | 'unreachable';

/**
 * api-time's `OPEN_RESCUE_LIST_LIMIT`: GET /pmd/rescues answers at most this
 * many open jobs, newest first. A job missing from a FULL page may still be
 * open further down, so only a short page proves it gone.
 */
const OPEN_RESCUE_PAGE = 50;

/**
 * api-time's 403 for a claim past the caller's synced unlocks
 * (`checkRescueEligibility`). It carries no code, so its message is what tells
 * it from any other 403. If that text ever changes, the claim reads as a
 * plain `gone` and nothing is pushed or retried.
 */
export const RESCUE_BEYOND_UNLOCKS = 'rescue dungeon is beyond your synced unlocks';

/** A Nest refusal's code, read from `code` (an object body) or `message` (a string one). */
function refusalCode<T extends string>(body: unknown, codes: readonly T[]): T | null {
    if (!body || typeof body !== 'object') return null;
    const error = body as { code?: unknown; message?: unknown };
    for (const value of [error.code, error.message]) {
        if (codes.includes(value as T)) return value as T;
    }
    return null;
}

/**
 * Every rescue call gives up after this long. A completion must not hold
 * ordinary run loot behind a stalled API, and a board read must not hold the
 * rescue counter. The thank-you calls (`rescue-thanks.service.ts`) take the
 * same bound.
 */
export const RESCUE_REQUEST_TIMEOUT_MS = 6_000;

export { RESCUE_CODE_MISSION_PREFIX, RESCUE_MISSION_PREFIX };
/**
 * A player rescue's RP on B1F: the rank table's `RP_AWARDS.playerRescue`
 * (doc 04), never a second number. A deeper rescue pays more
 * (`rescueRewardRp`, by the floor its team waits on).
 */
export const RESCUE_REWARD_RP = RP_AWARDS.playerRescue;

/**
 * The deepest floor POST /pmd/rescues accepts, read off the contract's own
 * schema so the client follows it the day pmd-contracts lifts it. A fall
 * deeper than that is posted on this floor rather than refused.
 */
export const RESCUE_POST_MAX_FLOOR = PostRescueRequestSchema.shape.floor.maxValue ?? 6;

/**
 * The floor a rescue's fallen-team marker stands on (owner 2026-12-16: "90floor
 * rescues are meant to exist"): the floor the team fell on, in that dungeon.
 * A collapse on the boss floor (`floors + 1`) moves to the last regular floor,
 * which stages jobs where the boss floor stages none (`missionFloorFor`). The
 * dungeon's length is the registry's; an id this build does not know falls
 * back to the length its unlock index has. Never past the mission schema's
 * `MISSION_MAX_TARGET_FLOOR`.
 */
export function rescueTargetFloor(dungeonId: string, dungeonIndex: number, fallenFloor: number): number {
    const floors = getDungeonById(dungeonId)?.floors ?? floorsForDungeon(dungeonIndex);
    return Math.min(MISSION_MAX_TARGET_FLOOR, missionFloorFor(fallenFloor, floors));
}

/** Mission-doc id for a claimed rescue job. */
export function rescueMissionId(jobId: number): string {
    return `${RESCUE_MISSION_PREFIX}${jobId}`;
}

/**
 * A rescue taken off a CODE rather than the board (doc 16 tier 3). The code
 * itself is the mission id, which is what makes the offline path need no
 * schema of its own: the seed, the dungeon and the floor are all in those
 * twenty letters, so anything holding the mission can re-derive the run
 * without a server, a job row or a field on PmdMissionDoc. Its id starts
 * with `RESCUE_CODE_MISSION_PREFIX`.
 */
export function rescueCodeMissionId(code: string): string {
    return `${RESCUE_CODE_MISSION_PREFIX}${code}`;
}

/** The code carried by a mission id, or null if it isn't a code rescue. */
export function rescueCodeFrom(missionId: string): string | null {
    if (!missionId.startsWith(RESCUE_CODE_MISSION_PREFIX)) return null;
    return missionId.slice(RESCUE_CODE_MISSION_PREFIX.length) || null;
}

/** Inverse of rescueMissionId; null for non-rescue and code-rescue missions. */
export function rescueJobIdFrom(missionId: string): number | null {
    if (!missionId.startsWith(RESCUE_MISSION_PREFIX)) return null;
    // A code rescue shares the prefix and has no job id — say so explicitly
    // rather than leaning on `Number('code-…')` being NaN.
    if (missionId.startsWith(RESCUE_CODE_MISSION_PREFIX)) return null;
    const id = Number(missionId.slice(RESCUE_MISSION_PREFIX.length));
    return Number.isInteger(id) ? id : null;
}

/** The reward ladder lives in a plain lib file the wiki reads too; re-exported for the existing callers. */
export { RESCUE_REWARD_ITEMS, rescueRewardItem, rescueRewardRp } from '../lib/rescue-reward/rescue-reward';

/**
 * A claimed rescue job rides the shared mission runtime (doc 05 §4): the
 * fallen-team marker is a 'rescue' client on the collapse floor, reached by
 * running the same dungeon with the job's seed.
 *
 * A job whose reward a first rescue already took (`rewardClaimed`, a shared
 * SOS) pays the rescue points alone: no reward item and no offer. Absent
 * from an older server, meaning the reward is still there.
 */
export function rescueJobToMission(job: RescueJob): Mission {
    const difficulty = rescueDifficulty(job.dungeonIndex);
    const id = rescueMissionId(job.id);
    const claimed = job.rewardClaimed === true;
    const targetFloor = rescueTargetFloor(job.dungeonId, job.dungeonIndex, job.floor);
    const rp = rescueRewardRp(targetFloor);
    return {
        id,
        kind: 'player-rescue',
        type: 'rescue',
        dungeonId: job.dungeonId,
        // The floor the team fell on; a boss-floor collapse, the last regular floor
        targetFloor,
        client: job.teamName,
        // target doubles as the marker sprite in-dungeon — show the fallen leader
        target: job.leaderSpecies,
        difficulty,
        reward: claimed
            ? { money: 0, rp }
            : {
                money: 0,
                rp,
                item: rescueRewardItem(difficulty, id),
                // The poster's thank-you offer, shown on the Accepted row. What is
                // PAID is the completion's own copy (`rescueOfferPaid` at turn-in).
                bonusItem: rescueOfferPaid(job) ?? undefined,
            },
    };
}

/**
 * Player-rescue job client (doc 05 §4, doc 09 §4). All methods degrade to
 * null/empty when signed out or offline — the UI narrates, never throws.
 */
@Injectable({ providedIn: 'root' })
export class RescueService {
    private readonly auth = inject(PmdAuthService);
    /** The rescue routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    /**
     * One authenticated call to a rescue route, bounded by
     * `RESCUE_REQUEST_TIMEOUT_MS` over the whole call, the session renewal
     * after a 401 included (`pmdCall`). Null when signed out: nothing is sent.
     */
    private async call<T>(send: PmdCallSend, schema: PmdResponseSchema<T>): Promise<PmdRequestResult<T> | null> {
        if (!this.auth.isSignedIn()) return null;
        return pmdCall(send, { schema, timeoutMs: RESCUE_REQUEST_TIMEOUT_MS, session: this.auth });
    }

    /** The board's open jobs, null when it could not be read. */
    private async openJobs(): Promise<RescueJob[] | null> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdListOpenRescues, {}),
            RescueJobsListResponseSchema,
        );
        return answer?.ok ? answer.data.jobs : null;
    }

    /** Open jobs on the board (server caps the list). */
    async listOpen(): Promise<RescueJob[]> {
        return (await this.openJobs()) ?? [];
    }

    /** Jobs I posted or claimed — the fallen player polls this for 'rescued'. */
    async listMine(): Promise<RescueJob[]> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdListMyRescues, {}),
            RescueJobsListResponseSchema,
        );
        return answer?.ok ? answer.data.jobs : [];
    }

    /**
     * Post an SOS for a collapsed run. `posted` → the caller offers the code beside it; anything else → the code alone.
     * `friendsOnly` posts it to the player's friends alone (#5810).
     */
    async post(input: PostRescueInput): Promise<RescuePostResult> {
        const { dungeonId, dungeonIndex, floor, seed, teamName, leaderSpecies, rewardItemId, friendsOnly } = input;
        const offer = rewardItemId && isRescueGiftItem(rewardItemId) ? { rewardItemId } : {};
        // Sent only when on (#5810): absent is the contract's "anyone may answer".
        const audience = friendsOnly === true ? { friendsOnly: true } : {};
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdPostRescue, {
                body: {
                    dungeonId, dungeonIndex, floor: Math.min(floor, RESCUE_POST_MAX_FLOOR), seed, teamName, leaderSpecies,
                    ...offer, ...audience,
                },
            }),
            RescueJobSchema,
        );
        if (answer?.ok) return { kind: 'posted', job: answer.data };
        // A 2xx this build cannot read is no refusal, whatever its body says.
        if (answer && answer.refusal !== 'malformed' && refusalCode(answer.body, ['rescue-post-limit'] as const)) {
            return { kind: 'post-limit' };
        }
        return { kind: 'unavailable' };
    }

    /** Claim an open job (locks it to me). */
    async claim(jobId: number): Promise<RescueJob | null> {
        const result = await this.claimOutcome(jobId);
        return result.kind === 'claimed' ? result.job : null;
    }

    /**
     * Claim, telling a refusal from a dropped request. 400 (not open), 403
     * (beyond the caller's unlocks) and 404 are the server's final word;
     * 429 (the `rescue-write` throttle), 5xx and no answer at all are not.
     */
    async claimOutcome(jobId: number): Promise<RescueClaimResult> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdClaimRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        if (answer?.ok) return answer.data.status === 'claimed' ? { kind: 'claimed', job: answer.data } : { kind: 'unavailable' };
        if (answer && (answer.status === 400 || answer.status === 403 || answer.status === 404)) {
            if (refusalCode(answer.body, ['claim-barred'] as const)) return { kind: 'gone', barred: true };
            return answer.status === 403 && refusalCode(answer.body, [RESCUE_BEYOND_UNLOCKS])
                ? { kind: 'gone', beyondUnlocks: true }
                : { kind: 'gone' };
        }
        return { kind: 'unavailable' };
    }

    /**
     * Tell the server the claimer has set out (entered the SOS dungeon on its
     * seed). It stamps `startedAt` once and moves `claimExpiresAt` to the
     * claim's cap; a replay is harmless. Fire and forget: a 404 is an
     * api-time without the route yet, and nothing here blocks the run.
     */
    async start(jobId: number): Promise<RescueStartResult> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdStartRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        if (answer?.ok) return { kind: 'started', job: answer.data };
        if (!answer || answer.refusal === 'malformed') return { kind: 'unavailable' };
        if (answer.status === 404) return { kind: 'unsupported' };
        if (answer.status === 400) {
            return { kind: 'refused', code: refusalCode(answer.body, ['rescue-withdrawn', 'claim-expired'] as const) };
        }
        return { kind: 'unavailable' };
    }

    /**
     * Give up a rescue I claimed: the SOS goes back on the board with no
     * penalty, and I become its barred last claimer (`claim-barred`).
     */
    async drop(jobId: number): Promise<RescueDropResult> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdDropRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        if (answer?.ok) return { kind: 'dropped', job: answer.data };
        if (answer && answer.refusal !== 'malformed' && answer.status === 400 &&
            refusalCode(answer.body, ['claim-expired'] as const)) {
            return { kind: 'claim-expired' };
        }
        return { kind: 'unavailable' };
    }

    /**
     * Release the player who claimed my SOS: back on the board, and never
     * the collapse penalty (Withdraw, `cancel`, is the one that applies it).
     */
    async release(jobId: number): Promise<RescueReleaseResult> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdReleaseRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        if (answer?.ok) return { kind: 'released', job: answer.data };
        if (!answer || answer.refusal === 'malformed') return { kind: 'unavailable' };
        if (answer.status === 409 && refusalCode(answer.body, ['release-too-soon'] as const)) return { kind: 'too-soon' };
        if (answer.status === 403 || answer.status === 404) return { kind: 'refused' };
        return { kind: 'unavailable' };
    }

    /**
     * Whether a job whose completion answered `claim-expired` is still open
     * on the board. The refusal itself reopened a lapsed claim server-side
     * (`normalizeLockedRescue` is committed even when the action is refused),
     * so a rescuer who claimed yesterday finds their job here unless someone
     * else has taken it, it expired, or it was withdrawn.
     */
    async lapsedClaimState(jobId: number): Promise<LapsedClaimState> {
        const jobs = await this.openJobs();
        if (!jobs) return 'unreachable';
        const job = jobs.find(candidate => candidate.id === jobId);
        if (job) return job.status === 'open' ? 'claimable' : 'gone';
        return jobs.length >= OPEN_RESCUE_PAGE ? 'claimable' : 'gone';
    }

    /**
     * Mark a claimed job rescued — called when the marker is touched
     * in-dungeon. `reward` on a success says whether this completion won the
     * reward or, on a shared SOS another rescuer reached first, only the
     * rescue points (`rescueRewardWon`).
     */
    async complete(jobId: number): Promise<RescueCompletionResult> {
        const account = this.auth.accountVersion;
        // The timeout bounds the whole call, a shared session renewal after
        // a 401 included (`pmdCall`).
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdCompleteRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        if (!answer) return { kind: 'unavailable', signedOut: true };
        if (this.auth.accountVersion !== account) return { kind: 'unavailable' };
        if (!answer.ok && answer.refusal === 'signed-out') return { kind: 'unavailable', signedOut: true };
        if (answer.ok) {
            return answer.data.status === 'rescued'
                ? { kind: 'success', job: answer.data, reward: rescueRewardWon(answer.data) }
                : { kind: 'unavailable' };
        }
        // No such job (404): nobody holds a live claim on it, which is what
        // `claim-expired` says, and the lapsed-claim check that follows it
        // finds it off the board and lets the job go. As `unavailable` it was
        // asked again forever: a completed rescue whose Turn in could never
        // succeed, with no way to give it up (Discord 2026-12-10).
        if (answer.refusal === 'refused' && answer.status === 404) return { kind: 'refused', code: 'claim-expired' };
        // A refusal's code is the server's no; a 2xx it could not read is not one.
        const code = answer.refusal === 'malformed' ? null : refusalCode(answer.body, RESCUE_COMPLETION_REFUSALS);
        return code ? { kind: 'refused', code } : { kind: 'unavailable' };
    }

    /** Withdraw my own SOS; null leaves the frozen run available for retry. */
    async cancel(jobId: number): Promise<RescueJob | null> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdCancelRescue, { params: { id: String(jobId) } }),
            RescueJobSchema,
        );
        return answer?.ok ? answer.data : null;
    }
}
