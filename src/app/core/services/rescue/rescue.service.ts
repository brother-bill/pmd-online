import { Injectable, inject } from '@angular/core';
import { RescueJobSchema, RescueJobsListResponseSchema, hashString } from '@singularity/pmd-contracts';
import type { RescueJob, PostRescueRequest, Mission } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { bearerHeader, pmdApiUrl } from '../../../shared/lib/http/pmd-api';
import { BALANCE } from '../../../shared/config/balance.config';

export type { RescueJob } from '@singularity/pmd-contracts';
export type PostRescueInput = Omit<PostRescueRequest, 'rewardItemId'>;
export type RescueCompletionResult =
    | { kind: 'success'; job: RescueJob }
    | { kind: 'refused'; code: 'rescue-withdrawn' | 'claim-expired' }
    | { kind: 'unavailable' };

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

    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        body?: unknown,
    ): Promise<T | null> {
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
            if (!res.ok) return null;
            return (await res.json()) as T;
        } catch {
            return null;
        }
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

    /** Post an SOS for a collapsed run. Null → offline/signed out (caller falls back). */
    async post(input: PostRescueInput): Promise<RescueJob | null> {
        const { dungeonId, dungeonIndex, floor, seed, teamName, leaderSpecies } = input;
        const result = await this.request<unknown>('/pmd/rescues', 'POST', {
            dungeonId, dungeonIndex, floor, seed, teamName, leaderSpecies,
        });
        return RescueJobSchema.safeParse(result).data ?? null;
    }

    /** Claim an open job (locks it to me). */
    async claim(jobId: number): Promise<RescueJob | null> {
        return RescueJobSchema.safeParse(await this.request<unknown>(`/pmd/rescues/${jobId}/claim`, 'POST')).data ?? null;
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
            if (body && typeof body === 'object') {
                const error = body as { code?: unknown; message?: unknown };
                for (const code of [error.code, error.message]) {
                    if (code === 'rescue-withdrawn' || code === 'claim-expired') {
                        return { kind: 'refused', code };
                    }
                }
            }
            return { kind: 'unavailable' };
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
