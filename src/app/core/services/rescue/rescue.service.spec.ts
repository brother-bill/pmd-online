import { TestBed } from '@angular/core/testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { RescueService } from './rescue.service';
import {
    RESCUE_REWARD_RP,
    rescueJobIdFrom,
    rescueJobToMission,
    rescueMissionId,
} from './rescue.service';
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
    const token = vi.fn();
    const request = vi.fn();
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: { getValidAccessToken: token } }] });
        token.mockResolvedValue('token');
        request.mockReset();
        vi.stubGlobal('fetch', request);
        service = TestBed.inject(RescueService);
    });
    afterEach(() => vi.unstubAllGlobals());
    const response = (body: unknown, ok = true) => ({ ok, json: async () => body });

    it('posts a whitelisted body without a stale attached reward', async () => {
        request.mockResolvedValue(response(job()));
        const staleCaller = { ...job(), rewardItemId: 'joy_seed' };
        await service.post(staleCaller);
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
            expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer token' }) }));
    });
    it('parses old absent and new nullable claim fields', async () => {
        request.mockResolvedValue(response({ jobs: [job(), job({ claimedAt: null, claimExpiresAt: null, claimedByName: null, postedByMe: false })] }));
        expect(await service.listMine()).toEqual([job(), job({ claimedAt: null, claimExpiresAt: null, claimedByName: null, postedByMe: false })]);
    });
    it.each(['code', 'message'])('reads exact Nest refusal from %s only', async field => {
        for (const code of ['rescue-withdrawn', 'claim-expired']) {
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
        token.mockResolvedValue(null);
        expect(await service.complete(42)).toEqual({ kind: 'unavailable' });
        expect(await service.listMine()).toEqual([]);
        expect(await service.cancel(42)).toBeNull();
        expect(request).not.toHaveBeenCalled();
    });
    it('retains legacy attached reward conversion', () => {
        expect(rescueJobToMission(job({ rewardItemId: 'joy_seed' })).reward.bonusItem).toBe('joy_seed');
    });
});
