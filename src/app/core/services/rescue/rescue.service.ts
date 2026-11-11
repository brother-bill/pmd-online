import { Injectable, inject } from '@angular/core';
import { RescueJobSchema, RescueJobsListResponseSchema, hashString } from '@singularity/pmd-contracts';
import type { RescueJob, PostRescueRequest, Mission } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { bearerHeader, pmdApiUrl } from '../../../shared/lib/http/pmd-api';
import { BALANCE } from '../../../shared/config/balance.config';

export type { RescueJob } from '@singularity/pmd-contracts';
export type PostRescueInput = Omit<PostRescueRequest, 'rewardItemId'>;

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

export type RescueCompletionResult =
    | { kind: 'success'; job: RescueJob }
    | { kind: 'refused'; code: RescueCompletionRefusal }
    | { kind: 'unavailable' };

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
 * it (not open any more, beyond their unlocks, no such job); `unavailable`
 * is offline, signed out, throttled or a server fault, worth trying again.
 */
export type RescueClaimResult =
    | { kind: 'claimed'; job: RescueJob }
    | { kind: 'gone' }
    | { kind: 'unavailable' };

/**
 * After `claim-expired`: can the rescuer claim the job again?
 * `claimable` offers it (the claim itself is the final word), `gone` means
 * the board no longer has it open, `unreachable` that the board could not be
 * read.
 */
export type LapsedClaimState = 'claimable' | 'gone' | 'unreachable';

/**
 * api-time's `OPEN_RESCUE_LIST_LIMIT`: GET /pmd/rescues answers at most this
 * many open jobs, newest first. A job missing from a FULL page may still be
 * open further down, so only a short page proves it gone.
 */
const OPEN_RESCUE_PAGE = 50;

/** A Nest refusal's code, read from `code` (an object body) or `message` (a string one). */
function refusalCode<T extends string>(body: unknown, codes: readonly T[]): T | null {
    if (!body || typeof body !== 'object') return null;
    const error = body as { code?: unknown; message?: unknown };
    for (const value of [error.code, error.message]) {
        if (codes.includes(value as T)) return value as T;
    }
    return null;
}

/** A completion must not hold ordinary run loot behind a stalled API. */
const RESCUE_COMPLETION_TIMEOUT_MS = 6_000;

export const RESCUE_MISSION_PREFIX = 'player-rescue-';
export const RESCUE_REWARD_RP = 30;

/** Mission-doc id for a claimed rescue job. */
export function rescueMissionId(jobId: number): string {
    return `${RESCUE_MISSION_PREFIX}${jobId}`;
}

/**
 * A rescue taken off a CODE rather than the board (doc 16 tier 3). The code
 * itself is the mission id, which is what makes the offline path need no
 * schema of its own: the seed, the dungeon and the floor are all in those
 * twenty letters, so anything holding the mission can re-derive the run
 * without a server, a job row or a field on PmdMissionDoc.
 */
export const RESCUE_CODE_MISSION_PREFIX = 'player-rescue-code-';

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

/**
 * A claimed rescue job rides the shared mission runtime (doc 05 §4): the
 * fallen-team marker is a 'rescue' client on the collapse floor, reached by
 * running the same dungeon with the job's seed.
 */
/**
 * Rescuer reward item by mission difficulty (doc 05 §4 "30 RP + a reward
 * item"). Exported because a CODE rescue (rescue-code.service.ts) pays the
 * same ladder — an offline rescue is worth what a board one is worth.
 */
export const RESCUE_REWARD_ITEMS = [
    'reviver_seed',
    'max_elixir',
    'protein',
    'joy_seed',
    'joy_seed',
] as const;

/**
 * The rescuer's reward item for a mission (doc 05 §4), by difficulty off
 * `RESCUE_REWARD_ITEMS`. The difficulty-1 rung's Reviver Seed is paid on one
 * mission in `BALANCE.reviverSeedSupply.rescueSeedOneIn`, picked by a hash of
 * the mission id, and `rescueStandInItem` otherwise (owner 2026-11-04). The
 * id is the job's or the code's own, so the board, a party peer and a
 * re-claim name the same item and nothing can be re-rolled.
 */
export function rescueRewardItem(difficulty: number, missionId: string): string {
    const item = RESCUE_REWARD_ITEMS[Math.min(RESCUE_REWARD_ITEMS.length, Math.max(1, difficulty)) - 1];
    if (item !== 'reviver_seed') return item;
    const supply = BALANCE.reviverSeedSupply;
    return hashString(missionId) % supply.rescueSeedOneIn === 0 ? item : supply.rescueStandInItem;
}

export function rescueJobToMission(job: RescueJob): Mission {
    const difficulty = Math.min(5, Math.max(1, Math.ceil(job.dungeonIndex / 21)));
    const id = rescueMissionId(job.id);
    return {
        id,
        kind: 'player-rescue',
        type: 'rescue',
        dungeonId: job.dungeonId,
        // Boss-floor collapses (floor 6) put the marker on the last regular floor
        targetFloor: Math.min(job.floor, 5),
        client: job.teamName,
        // target doubles as the marker sprite in-dungeon — show the fallen leader
        target: job.leaderSpecies,
        difficulty,
        reward: {
            money: 0,
            rp: RESCUE_REWARD_RP,
            item: rescueRewardItem(difficulty, id),
            // Poster's thank-you rides inside the Mission so it replicates
            // P2P and pays out through the normal claim path
            bonusItem: job.rewardItemId ?? undefined,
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

    /** One authenticated call; null when signed out or the request never got an answer. */
    private async send(
        path: string,
        method: 'GET' | 'POST',
        body?: unknown,
    ): Promise<{ ok: boolean; status: number; body: unknown } | null> {
        try {
            const token = await this.auth.getValidAccessToken();
            if (!token) return null;
            const res = await fetch(pmdApiUrl(path), {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    ...bearerHeader(token),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            let parsed: unknown = null;
            try {
                parsed = await res.json();
            } catch {
                if (res.ok) return null;
            }
            return { ok: res.ok, status: res.status, body: parsed };
        } catch {
            return null;
        }
    }

    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        body?: unknown,
    ): Promise<T | null> {
        const res = await this.send(path, method, body);
        return res?.ok ? (res.body as T) : null;
    }

    /** Open jobs on the board (server caps the list). */
    async listOpen(): Promise<RescueJob[]> {
        const res = await this.request<{ jobs: RescueJob[] }>('/pmd/rescues', 'GET');
        return RescueJobsListResponseSchema.safeParse(res).data?.jobs ?? [];
    }

    /** Jobs I posted or claimed — the fallen player polls this for 'rescued'. */
    async listMine(): Promise<RescueJob[]> {
        const res = await this.request<{ jobs: RescueJob[] }>('/pmd/rescues/mine', 'GET');
        return RescueJobsListResponseSchema.safeParse(res).data?.jobs ?? [];
    }

    /** Post an SOS for a collapsed run. Anything but `posted` → the caller falls back to a code. */
    async post(input: PostRescueInput): Promise<RescuePostResult> {
        const { dungeonId, dungeonIndex, floor, seed, teamName, leaderSpecies } = input;
        const res = await this.send('/pmd/rescues', 'POST', {
            dungeonId, dungeonIndex, floor, seed, teamName, leaderSpecies,
        });
        if (res?.ok) {
            const job = RescueJobSchema.safeParse(res.body).data;
            return job ? { kind: 'posted', job } : { kind: 'unavailable' };
        }
        if (res && refusalCode(res.body, ['rescue-post-limit'] as const)) return { kind: 'post-limit' };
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
        const res = await this.send(`/pmd/rescues/${jobId}/claim`, 'POST');
        if (res?.ok) {
            const job = RescueJobSchema.safeParse(res.body).data;
            return job?.status === 'claimed' ? { kind: 'claimed', job } : { kind: 'unavailable' };
        }
        if (res && (res.status === 400 || res.status === 403 || res.status === 404)) return { kind: 'gone' };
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
        const res = await this.request<unknown>('/pmd/rescues', 'GET');
        const jobs = RescueJobsListResponseSchema.safeParse(res).data?.jobs;
        if (!jobs) return 'unreachable';
        const job = jobs.find(candidate => candidate.id === jobId);
        if (job) return job.status === 'open' ? 'claimable' : 'gone';
        return jobs.length >= OPEN_RESCUE_PAGE ? 'claimable' : 'gone';
    }

    /** Mark a claimed job rescued — called when the marker is touched in-dungeon. */
    async complete(jobId: number): Promise<RescueCompletionResult> {
        const account = this.auth.accountVersion;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), RESCUE_COMPLETION_TIMEOUT_MS);
        try {
            // Auth owns a shared refresh; only our wait is cancelled. The
            // late token can settle this already-rejected promise but cannot
            // resume an aborted rescue request or issue a subsequent fetch.
            const token = await new Promise<string | null>((resolve, reject) => {
                const abort = () => {
                    controller.signal.removeEventListener('abort', abort);
                    reject(controller.signal.reason);
                };
                controller.signal.addEventListener('abort', abort, { once: true });
                this.auth.getValidAccessToken().then(value => {
                    controller.signal.removeEventListener('abort', abort);
                    resolve(value);
                }, error => {
                    controller.signal.removeEventListener('abort', abort);
                    reject(error);
                });
            });
            if (!token || controller.signal.aborted || this.auth.accountVersion !== account) return { kind: 'unavailable' };
            const response = await fetch(pmdApiUrl(`/pmd/rescues/${jobId}/complete`), {
                method: 'POST', signal: controller.signal,
                headers: { 'Content-Type': 'application/json', ...bearerHeader(token) },
            });
            const body: unknown = await response.json();
            if (controller.signal.aborted || this.auth.accountVersion !== account) return { kind: 'unavailable' };
            if (response.ok) {
                const job = RescueJobSchema.safeParse(body).data;
                return job?.status === 'rescued' ? { kind: 'success', job } : { kind: 'unavailable' };
            }
            const code = refusalCode(body, RESCUE_COMPLETION_REFUSALS);
            return code ? { kind: 'refused', code } : { kind: 'unavailable' };
        } catch {
            return { kind: 'unavailable' };
        } finally {
            clearTimeout(timeout);
        }
    }

    /** Withdraw my own SOS; null leaves the frozen run available for retry. */
    async cancel(jobId: number): Promise<RescueJob | null> {
        return RescueJobSchema.safeParse(await this.request<unknown>(`/pmd/rescues/${jobId}/cancel`, 'POST')).data ?? null;
    }
}
