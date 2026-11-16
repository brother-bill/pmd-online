import { TestBed } from '@angular/core/testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RescueService } from './rescue.service';
import {
    RESCUE_REWARD_RP,
    rescueJobIdFrom,
    rescueJobToMission,
    rescueMissionId,
    rescueRewardItem,
    rescueCodeMissionId,
    RESCUE_REWARD_ITEMS,
} from './rescue.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { RescueJob } from './rescue.service';

const job = (overrides: Partial<RescueJob> = {}): RescueJob => ({
    id: 42,
    dungeonId: 'miracle-sea',
    dungeonIndex: 32,
    floor: 3,
    seed: '123456789',
    teamName: 'Team Poképals',
    leaderSpecies: 'Pikachu',
    status: 'open',
    createdAt: '2026-07-04T00:00:00.000Z',
    ...overrides,
});

describe('rescue mission mapping (doc 05 §4)', () => {
    it('round-trips the job id through the mission id', () => {
        expect(rescueMissionId(42)).toBe('player-rescue-42');
        expect(rescueJobIdFrom('player-rescue-42')).toBe(42);
        expect(rescueJobIdFrom('daily-2026-07-04-3')).toBeNull();
        expect(rescueJobIdFrom('player-rescue-nope')).toBeNull();
    });

    it('maps a job onto the shared mission runtime', () => {
        const mission = rescueJobToMission(job());
        expect(mission.kind).toBe('player-rescue');
        expect(mission.type).toBe('rescue');
        expect(mission.dungeonId).toBe('miracle-sea');
        expect(mission.targetFloor).toBe(3);
        expect(mission.client).toBe('Team Poképals');
        // target doubles as the fallen-team marker sprite in-dungeon
        expect(mission.target).toBe('Pikachu');
        expect(mission.reward.rp).toBe(RESCUE_REWARD_RP);
        expect(mission.reward.money).toBe(0);
    });

    it('clamps boss-floor collapses onto the last regular floor', () => {
        expect(rescueJobToMission(job({ floor: 6 })).targetFloor).toBe(5);
    });

    it('bands difficulty by unlock index', () => {
        expect(rescueJobToMission(job({ dungeonIndex: 1 })).difficulty).toBe(1);
        expect(rescueJobToMission(job({ dungeonIndex: 104 })).difficulty).toBe(5);
    });
});

describe('rescue transport boundary', () => {
    let service: RescueService;
    const renew = vi.fn();
    let signedIn = true;
    const request = vi.fn();
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: renew } }] });
        signedIn = true;
        renew.mockReset();
        renew.mockResolvedValue(false);
        request.mockReset();
        vi.stubGlobal('fetch', request);
        service = TestBed.inject(RescueService);
    });
    afterEach(() => vi.unstubAllGlobals());
    const response = (body: unknown, ok = true) => ({ ok, json: async () => body });

    it('bounds a shared session-renewal wait without sending a late rescue request', async () => {
        vi.useFakeTimers();
        let release!: (renewed: boolean) => void;
        renew.mockImplementationOnce(() => new Promise<boolean>(resolve => { release = resolve; }));
        request.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
        let settled: unknown;
        const completion = service.complete(42).then(result => { settled = result; return result; });
        try {
            await vi.advanceTimersByTimeAsync(5999);
            expect(settled).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toEqual({ kind: 'unavailable' });
            expect(request).toHaveBeenCalledOnce();
        } finally {
            release(true); await completion; vi.useRealTimers();
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        // A late renewal may retry, but only under the aborted signal, which sends nothing.
        for (const [, init] of request.mock.calls.slice(1) as [string, RequestInit][]) expect(init.signal?.aborted).toBe(true);
        expect(settled).toEqual({ kind: 'unavailable' });
    });

    it.each(['fetch', 'body'])('aborts a stalled completion %s and returns unavailable within six seconds', async stage => {
        vi.useFakeTimers();
        let release!: () => void;
        let signal: AbortSignal | undefined;
        let settled: unknown;
        request.mockImplementation(async (_url: string, init: RequestInit) => {
            signal = init.signal ?? undefined;
            const stall = () => new Promise<unknown>((resolve, reject) => {
                release = () => resolve(job({ status: 'rescued' }));
                signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
            });
            if (stage === 'fetch') await stall();
            return { ok: true, json: stage === 'body' ? stall : async () => job({ status: 'rescued' }) };
        });
        const completion = service.complete(42).then(result => { settled = result; return result; });
        try {
            await vi.advanceTimersByTimeAsync(5999);
            expect(settled).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toEqual({ kind: 'unavailable' });
            expect(signal?.aborted).toBe(true);
        } finally {
            release(); await completion; vi.useRealTimers();
        }
        expect(settled).toEqual({ kind: 'unavailable' });
    });

    it('bounds a board read too: a stalled list is empty at six seconds, not a hang', async () => {
        vi.useFakeTimers();
        try {
            request.mockImplementation(() => new Promise(() => undefined));
            let settled: unknown;
            const read = service.listOpen().then(jobs => { settled = jobs; });
            await vi.advanceTimersByTimeAsync(5999);
            expect(settled).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            await read;
            expect(settled).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not accept a late completion response for a replacement session', async () => {
        let account = 1;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService,
            useValue: { isSignedIn: () => true, renewSession: renew, get accountVersion() { return account; } } }] });
        service = TestBed.inject(RescueService);
        let release!: (body: unknown) => void;
        request.mockResolvedValue({ ok: true, json: () => new Promise(resolve => { release = resolve; }) });
        const completion = service.complete(42);
        await new Promise(resolve => setTimeout(resolve, 0));
        account++; release(job({ status: 'rescued' }));
        expect(await completion).toEqual({ kind: 'unavailable' });
    });

    it('posts a whitelisted body without a stale attached reward', async () => {
        request.mockResolvedValue(response(job()));
        const staleCaller = { ...job(), rewardItemId: 'joy_seed' };
        expect(await service.post(staleCaller)).toEqual({ kind: 'posted', job: job() });
        const [url, init] = request.mock.calls[0] as [string, RequestInit];
        expect(url).toMatch(/\/pmd\/rescues$/);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual({ dungeonId: 'miracle-sea', dungeonIndex: 32,
            floor: 3, seed: '123456789', teamName: 'Team Poképals', leaderSpecies: 'Pikachu' });
    });
    it('keeps the existing authenticated POST cancellation route', async () => {
        request.mockResolvedValue(response(job({ status: 'cancelled' })));
        expect((await service.cancel(42))?.status).toBe('cancelled');
        expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/pmd\/rescues\/42\/cancel$/),
            expect.objectContaining({ method: 'POST', credentials: 'include' }));
        const init = request.mock.calls[0][1] as RequestInit;
        expect(new Headers(init.headers).has('Authorization')).toBe(false);
    });
    it('parses old absent and new nullable claim fields', async () => {
        request.mockResolvedValue(response({ jobs: [job(), job({ claimedAt: null, claimExpiresAt: null, claimedByName: null, postedByMe: false })] }));
        expect(await service.listMine()).toEqual([job(), job({ claimedAt: null, claimExpiresAt: null, claimedByName: null, postedByMe: false })]);
    });
    it.each(['code', 'message'])('reads exact Nest refusal from %s only', async field => {
        for (const code of ['rescue-withdrawn', 'claim-expired', 'rescue-too-soon']) {
            request.mockResolvedValue(response({ [field]: code }, false));
            expect(await service.complete(42)).toEqual({ kind: 'refused', code });
        }
        request.mockResolvedValue(response({ error: 'claim-expired', message: 'something else' }, false));
        expect(await service.complete(42)).toEqual({ kind: 'unavailable' });
    });
    it('requires a rescued acknowledgment, including idempotent replays', async () => {
        request.mockResolvedValue(response(job({ status: 'rescued' })));
        expect(await service.complete(42)).toEqual({ kind: 'success', job: job({ status: 'rescued' }) });
        request.mockResolvedValue(response(job({ status: 'claimed' })));
        expect(await service.complete(42)).toEqual({ kind: 'unavailable' });
        request.mockRejectedValue(new Error('offline'));
        expect(await service.complete(42)).toEqual({ kind: 'unavailable' });
    });
    it('never fetches signed out and keeps degraded reads empty', async () => {
        signedIn = false;
        expect(await service.complete(42)).toEqual({ kind: 'unavailable' });
        expect(await service.listMine()).toEqual([]);
        expect(await service.cancel(42)).toBeNull();
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
        expect(await service.claimOutcome(42)).toEqual({ kind: 'unavailable' });
        expect(await service.lapsedClaimState(42)).toBe('unreachable');
        expect(request).not.toHaveBeenCalled();
    });

    // api-time #552 (APISEC-11): a poster with 3 live calls or 10 in a day.
    it('tells the SOS post limit (409 rescue-post-limit) from a board that is down', async () => {
        const refusal = (status: number, body: unknown) => ({ ok: false, status, json: async () => body });
        request.mockResolvedValue(refusal(409, { code: 'rescue-post-limit', message: 'you already have 3 rescue calls open' }));
        expect(await service.post(job())).toEqual({ kind: 'post-limit' });
        request.mockResolvedValue(refusal(409, { statusCode: 409, message: 'rescue-post-limit' }));
        expect(await service.post(job())).toEqual({ kind: 'post-limit' });
        request.mockResolvedValue(refusal(429, { message: 'ThrottlerException: Too Many Requests' }));
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
        request.mockResolvedValue({ ok: false, status: 502, json: async () => { throw new SyntaxError('html'); } });
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
        request.mockResolvedValue(response({ not: 'a job' }));
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
        request.mockRejectedValue(new Error('offline'));
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
    });

    it("reads a claim's refusal as final and a throttle or fault as worth retrying", async () => {
        const answer = (status: number) => ({ ok: false, status, json: async () => ({ statusCode: status, message: 'no' }) });
        request.mockResolvedValue(response(job({ status: 'claimed' })));
        expect(await service.claimOutcome(42)).toEqual({ kind: 'claimed', job: job({ status: 'claimed' }) });
        expect(await service.claim(42)).toEqual(job({ status: 'claimed' }));
        expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/pmd\/rescues\/42\/claim$/), expect.objectContaining({ method: 'POST' }));
        for (const status of [400, 403, 404]) {
            request.mockResolvedValue(answer(status));
            expect(await service.claimOutcome(42)).toEqual({ kind: 'gone' });
            expect(await service.claim(42)).toBeNull();
        }
        for (const status of [401, 429, 500, 503]) {
            request.mockResolvedValue(answer(status));
            expect(await service.claimOutcome(42)).toEqual({ kind: 'unavailable' });
        }
        request.mockRejectedValue(new Error('offline'));
        expect(await service.claimOutcome(42)).toEqual({ kind: 'unavailable' });
    });

    it('finds a lapsed claim still open on the board, and proves it gone only from a short page', async () => {
        const board = (jobs: RescueJob[]) => response({ jobs });
        request.mockResolvedValue(board([job({ id: 7 }), job({ id: 42 })]));
        expect(await service.lapsedClaimState(42)).toBe('claimable');
        request.mockResolvedValue(board([job({ id: 7 })]));
        expect(await service.lapsedClaimState(42)).toBe('gone');
        // The server answers its 50 newest open jobs: one missing from a full
        // page may be further down, so the claim decides.
        request.mockResolvedValue(board(Array.from({ length: 50 }, (_, i) => job({ id: 100 + i }))));
        expect(await service.lapsedClaimState(42)).toBe('claimable');
        request.mockResolvedValue(response(null, false));
        expect(await service.lapsedClaimState(42)).toBe('unreachable');
        request.mockRejectedValue(new Error('offline'));
        expect(await service.lapsedClaimState(42)).toBe('unreachable');
    });
    it('retains legacy attached reward conversion', () => {
        expect(rescueJobToMission(job({ rewardItemId: 'joy_seed' })).reward.bonusItem).toBe('joy_seed');
    });
});

describe('rescue reward items (owner 2026-11-04: rescue seeds rarer)', () => {
    const supply = BALANCE.reviverSeedSupply;

    it('pays a difficulty-1 seed on about one rescue in rescueSeedOneIn, the stand-in otherwise', () => {
        expect(supply.rescueSeedOneIn).toBe(3);
        const items = Array.from({ length: 3000 }, (_, i) => rescueRewardItem(1, rescueMissionId(i + 1)));
        const seeds = items.filter(item => item === 'reviver_seed').length;
        expect(new Set(items)).toEqual(new Set(['reviver_seed', supply.rescueStandInItem]));
        expect(seeds / items.length).toBeGreaterThan(0.29);
        expect(seeds / items.length).toBeLessThan(0.38);
    });

    it('names the same item for the same mission every time, board or code', () => {
        for (const id of [rescueMissionId(7), rescueCodeMissionId('ABCDEFGHJKMNPQRSTUVW')]) {
            const first = rescueRewardItem(1, id);
            for (let i = 0; i < 5; i++) expect(rescueRewardItem(1, id)).toBe(first);
        }
        const mission = rescueJobToMission(job({ id: 7, dungeonIndex: 3 }));
        expect(mission.reward.item).toBe(rescueRewardItem(1, mission.id));
    });

    it('leaves the higher rungs as they were', () => {
        for (let difficulty = 2; difficulty <= 5; difficulty++) {
            expect(rescueRewardItem(difficulty, rescueMissionId(1))).toBe(RESCUE_REWARD_ITEMS[difficulty - 1]);
        }
        expect(rescueJobToMission(job()).reward.item).toBe(RESCUE_REWARD_ITEMS[1]);
    });
});
