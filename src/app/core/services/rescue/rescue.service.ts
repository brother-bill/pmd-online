import { Injectable, inject } from '@angular/core';
import type { Mission } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';

/** Mirror of api-time's RescueJobSchema (doc 09 §4). */
export interface RescueJob {
    id: number;
    dungeonId: string;
    dungeonIndex: number;
    floor: number;
    seed: string;
    teamName: string;
    leaderSpecies: string;
    /** Thank-you item the fallen player attached (2026-07-21) — extra rescuer reward. */
    rewardItemId?: string | null;
    status: 'open' | 'claimed' | 'rescued' | 'expired';
    createdAt: string;
}

export interface PostRescueInput {
    dungeonId: string;
    dungeonIndex: number;
    floor: number;
    seed: string;
    teamName: string;
    leaderSpecies: string;
    rewardItemId?: string;
}

export const RESCUE_MISSION_PREFIX = 'player-rescue-';
export const RESCUE_REWARD_RP = 30;

/** Mission-doc id for a claimed rescue job. */
export function rescueMissionId(jobId: number): string {
    return `${RESCUE_MISSION_PREFIX}${jobId}`;
}

/** Inverse of rescueMissionId; null for non-rescue missions. */
export function rescueJobIdFrom(missionId: string): number | null {
    if (!missionId.startsWith(RESCUE_MISSION_PREFIX)) return null;
    const id = Number(missionId.slice(RESCUE_MISSION_PREFIX.length));
    return Number.isInteger(id) ? id : null;
}

/**
 * A claimed rescue job rides the shared mission runtime (doc 05 §4): the
 * fallen-team marker is a 'rescue' client on the collapse floor, reached by
 * running the same dungeon with the job's seed.
 */
/** Rescuer reward item by mission difficulty (doc 05 §4 "30 RP + a reward item"). */
const RESCUE_REWARD_ITEMS = ['reviver_seed', 'max_elixir', 'protein', 'joy_seed', 'joy_seed'] as const;

export function rescueJobToMission(job: RescueJob): Mission {
    const difficulty = Math.min(5, Math.max(1, Math.ceil(job.dungeonIndex / 21)));
    return {
        id: rescueMissionId(job.id),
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
            item: RESCUE_REWARD_ITEMS[difficulty - 1],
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

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        body?: unknown,
    ): Promise<T | null> {
        const token = await this.auth.getValidAccessToken();
        if (!token) return null;
        try {
            const res = await fetch(this.apiUrl(path), {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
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
        return res?.jobs ?? [];
    }

    /** Jobs I posted or claimed — the fallen player polls this for 'rescued'. */
    async listMine(): Promise<RescueJob[]> {
        const res = await this.request<{ jobs: RescueJob[] }>('/pmd/rescues/mine', 'GET');
        return res?.jobs ?? [];
    }

    /** Post an SOS for a collapsed run. Null → offline/signed out (caller falls back). */
    async post(input: PostRescueInput): Promise<RescueJob | null> {
        return this.request<RescueJob>('/pmd/rescues', 'POST', input);
    }

    /** Claim an open job (locks it to me). */
    async claim(jobId: number): Promise<RescueJob | null> {
        return this.request<RescueJob>(`/pmd/rescues/${jobId}/claim`, 'POST');
    }

    /** Mark a claimed job rescued — called when the marker is touched in-dungeon. */
    async complete(jobId: number): Promise<RescueJob | null> {
        return this.request<RescueJob>(`/pmd/rescues/${jobId}/complete`, 'POST');
    }

    /**
     * Give up on my own SOS — expires the job so it leaves other boards.
     * Best-effort: null (offline/old server) is fine, the collapse settles
     * locally either way and the job dies by natural expiry.
     */
    async cancel(jobId: number): Promise<RescueJob | null> {
        return this.request<RescueJob>(`/pmd/rescues/${jobId}/cancel`, 'POST');
    }
}
