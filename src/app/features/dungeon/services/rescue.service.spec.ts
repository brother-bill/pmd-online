import { HttpHeaderResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { answerPmdApi, failPmdApiOffline, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RescueService } from './rescue.service';
import {
    RESCUE_POST_MAX_FLOOR,
    RESCUE_REWARD_RP,
    rescueJobIdFrom,
    rescueJobToMission,
    rescueMissionId,
    rescueRewardItem,
    rescueOfferPaid,
    rescueCodeMissionId,
    rescueRewardLeft,
    rescueRewardWon,
    rescueMissionAsPaid,
    rescuePointsWithheld,
    rescueRewardRp,
    rescueTargetFloor,
    RESCUE_REWARD_ITEMS,
} from './rescue.service';
import { BOARD_REWARD_TUNING, MISSION_MAX_TARGET_FLOOR, MissionSchema } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { RP_AWARDS } from '../../../shared/config/rank.config';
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
        expect(mission.reward.rp).toBe(rescueRewardRp(3));
        expect(mission.reward.money).toBe(0);
    });

    it('pays the reward item and the offer while the reward is still there (rewardClaimed absent or false)', () => {
        for (const patch of [{}, { rewardClaimed: false }] as const) {
            const mission = rescueJobToMission(job({ ...patch, rewardItemId: 'joy_seed' }));
            expect(mission.reward.item).toBe(rescueRewardItem(mission.difficulty, mission.id));
            expect(mission.reward.bonusItem).toBe('joy_seed');
            expect(mission.reward.rp).toBe(rescueRewardRp(3));
        }
    });

    it('pays the rescue points alone on a shared SOS a first rescue already took the reward from', () => {
        const mission = rescueJobToMission(job({ rewardClaimed: true, rewardItemId: 'joy_seed' }));
        expect(mission.reward).toEqual({ money: 0, rp: rescueRewardRp(3) });
        expect(mission.reward.item).toBeUndefined();
        expect(mission.reward.bonusItem).toBeUndefined();
        // Everything else about the run is the same SOS.
        expect(mission.id).toBe(rescueMissionId(42));
        expect(mission.targetFloor).toBe(3);
    });

    it('clamps boss-floor collapses onto the last regular floor', () => {
        // Miracle Sea has twelve regular floors; its boss floor is 13.
        expect(getDungeonById('miracle-sea')?.floors).toBe(12);
        expect(rescueJobToMission(job({ floor: 13 })).targetFloor).toBe(12);
        expect(rescueJobToMission(job({ floor: 6 })).targetFloor).toBe(6);
    });

    // Player report 2026-12-15 ("Do all rescues have a limit of 5 floors?"); owner 2026-12-16.
    it('puts the marker on the floor the team fell on, however deep', () => {
        const deep = job({ dungeonId: 'sky-tower', dungeonIndex: 20, floor: 23 });
        expect(getDungeonById('sky-tower')?.floors).toBe(24);
        const mission = rescueJobToMission(deep);
        expect(mission.targetFloor).toBe(23);
        expect(MissionSchema.safeParse(mission).success).toBe(true);
        const chasm = getDungeonById('silent-chasm')!;
        expect(rescueTargetFloor(chasm.id, chasm.index, chasm.floors + 1)).toBe(chasm.floors);
        expect(rescueTargetFloor(chasm.id, chasm.index, 90)).toBe(90);
        expect(chasm.floors).toBeLessThanOrEqual(MISSION_MAX_TARGET_FLOOR);
    });

    it('falls back to the unlock index for a dungeon this build does not know', () => {
        expect(rescueTargetFloor('no-such-dungeon', 1, 9)).toBe(getDungeonById('tiny-woods')!.floors);
        expect(rescueTargetFloor('no-such-dungeon', 104, 40)).toBe(40);
    });

    it('pays more rank points the deeper the team fell, by the board\'s floor bonus', () => {
        expect(rescueRewardRp(1)).toBe(RESCUE_REWARD_RP);
        expect(RESCUE_REWARD_RP).toBe(RP_AWARDS.playerRescue);
        expect(rescueRewardRp(3)).toBe(Math.round(RP_AWARDS.playerRescue * (1 + 2 * BOARD_REWARD_TUNING.floorDepthBonus)));
        expect(rescueRewardRp(3)).toBe(37);
        expect(rescueRewardRp(23)).toBe(109);
        expect(rescueRewardRp(98)).toBe(379);
        const b3 = rescueJobToMission(job({ dungeonId: 'sky-tower', dungeonIndex: 20, floor: 3 }));
        const b23 = rescueJobToMission(job({ dungeonId: 'sky-tower', dungeonIndex: 20, floor: 23 }));
        expect(b23.reward.rp).toBeGreaterThan(b3.reward.rp);
        // A shared SOS's points-only pay grows with depth too.
        expect(rescueJobToMission(job({ dungeonId: 'sky-tower', dungeonIndex: 20, floor: 23, rewardClaimed: true })).reward)
            .toEqual({ money: 0, rp: b23.reward.rp });
        for (let floor = 1; floor < 98; floor++) expect(rescueRewardRp(floor + 1)).toBeGreaterThan(rescueRewardRp(floor));
    });

    it('keeps an older mission parked at B5F or above as it was', () => {
        // A mission is stored whole (`missionJson`); nothing re-derives it, and it still parses.
        const old = { ...rescueJobToMission(job({ floor: 5 })), reward: { money: 0, rp: RESCUE_REWARD_RP } };
        expect(MissionSchema.safeParse(old).success).toBe(true);
        expect(rescueJobIdFrom(old.id)).toBe(42);
        expect(rescueMissionAsPaid(old, false)).toBe(old);
    });

    it('bands difficulty by unlock index', () => {
        expect(rescueJobToMission(job({ dungeonIndex: 1 })).difficulty).toBe(1);
        expect(rescueJobToMission(job({ dungeonIndex: 104 })).difficulty).toBe(5);
    });
});

describe('rescue transport boundary', () => {
    let service: RescueService;
    let http: HttpTestingController;
    const renew = vi.fn();
    let signedIn = true;
    const BOARD = '/api/pmd/rescues';
    const COMPLETE = '/api/pmd/rescues/42/complete';
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: renew } }] });
        signedIn = true;
        renew.mockReset();
        renew.mockResolvedValue(false);
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(RescueService);
    });
    afterEach(() => {
        vi.useRealTimers();
        http.verify();
    });
    /** One answer to one request, the way a test of a single call reads. */
    const answered = async <T>(work: Promise<T>, method: 'GET' | 'POST', url: string, answer: PmdApiAnswer = {}) => {
        answerPmdApi(http, method, url, answer);
        return work;
    };
    const offline = async <T>(work: Promise<T>, method: 'GET' | 'POST', url: string) => {
        failPmdApiOffline(http, method, url);
        return work;
    };

    it('bounds a shared session-renewal wait without sending a late rescue request', async () => {
        vi.useFakeTimers();
        let release!: (renewed: boolean) => void;
        renew.mockImplementationOnce(() => new Promise<boolean>(resolve => { release = resolve; }));
        let settled: unknown;
        const completion = service.complete(42).then(result => { settled = result; return result; });
        answerPmdApi(http, 'POST', COMPLETE, { status: 401, body: {} });
        try {
            await vi.advanceTimersByTimeAsync(5999);
            expect(settled).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toEqual({ kind: 'unavailable' });
            expect(renew).toHaveBeenCalledOnce();
        } finally {
            release(true); await completion; vi.useRealTimers();
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        // A late renewal sends no retry: the call it would resume has been dropped.
        http.expectNone(COMPLETE);
        expect(settled).toEqual({ kind: 'unavailable' });
    });

    // `body`: the headers arrived and the body never did.
    it.each(['request', 'body'])('cancels a stalled completion %s and returns unavailable within six seconds', async stage => {
        vi.useFakeTimers();
        let settled: unknown;
        const completion = service.complete(42).then(result => { settled = result; return result; });
        const request = http.expectOne({ method: 'POST', url: COMPLETE });
        if (stage === 'body') request.event(new HttpHeaderResponse({ status: 200, statusText: 'OK', url: COMPLETE }));
        try {
            await vi.advanceTimersByTimeAsync(5999);
            expect(settled).toBeUndefined();
            expect(request.cancelled).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toEqual({ kind: 'unavailable' });
            expect(request.cancelled).toBe(true);
        } finally {
            await completion; vi.useRealTimers();
        }
        expect(settled).toEqual({ kind: 'unavailable' });
    });

    it('bounds a board read too: a stalled list is empty at six seconds, not a hang', async () => {
        vi.useFakeTimers();
        let settled: unknown;
        const read = service.listOpen().then(jobs => { settled = jobs; });
        const request = http.expectOne({ method: 'GET', url: BOARD });
        await vi.advanceTimersByTimeAsync(5999);
        expect(settled).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        await read;
        expect(settled).toEqual([]);
        expect(request.cancelled).toBe(true);
    });

    it('does not accept a late completion response for a replacement session', async () => {
        let account = 1;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService,
            useValue: { isSignedIn: () => true, renewSession: renew, get accountVersion() { return account; } } }] });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(RescueService);
        const completion = service.complete(42);
        await new Promise(resolve => setTimeout(resolve, 0));
        account++;
        expect(await answered(completion, 'POST', COMPLETE, { body: job({ status: 'rescued' }) })).toEqual({ kind: 'unavailable' });
    });

    it('posts a whitelisted body carrying a giftable thank-you offer', async () => {
        const posting = service.post({ ...job(), rewardItemId: 'joy_seed' });
        const request = answerPmdApi(http, 'POST', BOARD, { body: job({ rewardItemId: 'joy_seed' }) });
        expect((await posting).kind).toBe('posted');
        expect(request.request.body).toEqual({ dungeonId: 'miracle-sea', dungeonIndex: 32,
            floor: 3, seed: '123456789', teamName: 'Team Poképals', leaderSpecies: 'Pikachu', rewardItemId: 'joy_seed' });
    });
    it('posts the floor the team fell on, up to the deepest the board takes', async () => {
        expect(RESCUE_POST_MAX_FLOOR).toBeGreaterThanOrEqual(6);
        const deep = service.post({ ...job(), floor: 23 });
        const request = answerPmdApi(http, 'POST', BOARD, { body: job() });
        await deep;
        expect(request.request.body.floor).toBe(Math.min(23, RESCUE_POST_MAX_FLOOR));
    });
    it.each([null, 'no_such_item'])('posts no offer for %s', async rewardItemId => {
        const posting = service.post({ ...job(), rewardItemId });
        const request = answerPmdApi(http, 'POST', BOARD, { body: job() });
        await posting;
        expect(request.request.body).not.toHaveProperty('rewardItemId');
    });
    // #5810: Friends only rides the contract's `friendsOnly`, and only when on.
    it('posts friendsOnly: true for a friends-only SOS', async () => {
        const posting = service.post({ ...job(), friendsOnly: true });
        const request = answerPmdApi(http, 'POST', BOARD, { body: job({ friendsOnly: true }) });
        expect((await posting).kind).toBe('posted');
        expect(request.request.body).toMatchObject({ dungeonId: 'miracle-sea', friendsOnly: true });
    });
    it.each([false, undefined])('sends no friendsOnly for an SOS to anyone (%s)', async friendsOnly => {
        const posting = service.post({ ...job(), friendsOnly });
        const request = answerPmdApi(http, 'POST', BOARD, { body: job() });
        await posting;
        expect(request.request.body).not.toHaveProperty('friendsOnly');
    });
    it('keeps the existing authenticated POST cancellation route', async () => {
        const cancelling = service.cancel(42);
        const request = answerPmdApi(http, 'POST', '/api/pmd/rescues/42/cancel', { body: job({ status: 'cancelled' }) });
        expect((await cancelling)?.status).toBe('cancelled');
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.headers.has('Authorization')).toBe(false);
    });
    it('parses old absent and new nullable claim fields', async () => {
        const jobs = [job(), job({ claimedAt: null, claimExpiresAt: null, claimedByName: null, postedByMe: false })];
        expect(await answered(service.listMine(), 'GET', '/api/pmd/rescues/mine', { body: { jobs } })).toEqual(jobs);
    });
    it.each(['code', 'message'])('reads exact Nest refusal from %s only', async field => {
        for (const code of ['rescue-withdrawn', 'claim-expired', 'rescue-too-soon']) {
            expect(await answered(service.complete(42), 'POST', COMPLETE, { status: 400, body: { [field]: code } }))
                .toEqual({ kind: 'refused', code });
        }
        expect(await answered(service.complete(42), 'POST', COMPLETE, { status: 400, body: { error: 'claim-expired', message: 'something else' } }))
            .toEqual({ kind: 'unavailable' });
    });
    // A job the server no longer has is final, never "try again" (Discord
    // 2026-12-10): no live claim on it, so the lapsed-claim path lets it go.
    it('reads a completion of a job that no longer exists as a lapsed claim, and a server fault as unavailable', async () => {
        expect(await answered(service.complete(42), 'POST', COMPLETE, { status: 404, body: { message: 'not found' } }))
            .toEqual({ kind: 'refused', code: 'claim-expired' });
        expect(await answered(service.complete(42), 'POST', COMPLETE, { status: 503, body: null }))
            .toEqual({ kind: 'unavailable' });
    });
    // Kept and asked again like any answer that never came: `RescueConfirmService`
    // retries an `unavailable`, and the marker and the board keep the rescue.
    it('reads a 429 as unavailable, never as a refusal that would let the rescue go', async () => {
        expect(await answered(service.complete(42), 'POST', COMPLETE, { status: 429, body: { message: 'ThrottlerException: Too Many Requests' } }))
            .toEqual({ kind: 'unavailable' });
    });
    it('reads which reward a completion won from rewardWon, absent meaning won (an older server)', async () => {
        // An older server sends no rewardWon: its one completion is the winner.
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: job({ status: 'rescued', rewardItemId: 'joy_seed' }) }))
            .toEqual({ kind: 'success', job: job({ status: 'rescued', rewardItemId: 'joy_seed' }), reward: 'full' });
        const won = job({ status: 'rescued', rewardWon: true, rewardClaimed: true, rewardItemId: 'joy_seed' });
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: won }))
            .toEqual({ kind: 'success', job: won, reward: 'full' });
        // A shared SOS another rescuer reached first: success, rescue points only.
        const lost = job({ status: 'rescued', rewardWon: false, rewardClaimed: true, rewardItemId: null });
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: lost }))
            .toEqual({ kind: 'success', job: lost, reward: 'points-only' });
        expect(rescueRewardWon({})).toBe('full');
        expect(rescueRewardWon({ rewardWon: true })).toBe('full');
        expect(rescueRewardWon({ rewardWon: false })).toBe('points-only');
        // Past the pair caps (#6390): the completion is a success all the same.
        const capped = job({ status: 'rescued', rewardWon: true, rewardClaimed: true, rpWon: false });
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: capped }))
            .toEqual({ kind: 'success', job: capped, reward: 'full' });
    });
    it('knows an unwon reward still on offer from one another rescuer took', () => {
        expect(rescueRewardLeft({ rewardWon: false, rewardClaimed: false })).toBe(true);
        expect(rescueRewardLeft({ rewardWon: false, rewardClaimed: true })).toBe(false);
        expect(rescueRewardLeft({ rewardWon: true, rewardClaimed: false })).toBe(false);
        // An older server's answer claims nothing about it.
        expect(rescueRewardLeft({ rewardWon: false })).toBe(false);
        expect(rescueRewardLeft({})).toBe(false);
    });
    it('pays no rescue points for a completion the pair caps withheld (#6390), and full points otherwise', () => {
        expect(rescuePointsWithheld({})).toBe(false);
        expect(rescuePointsWithheld({ rpWon: true })).toBe(false);
        expect(rescuePointsWithheld({ rpWon: false })).toBe(true);
        const mission = rescueJobToMission(job({ rewardItemId: 'joy_seed' }));
        expect(rescueMissionAsPaid(mission, false)).toBe(mission);
        const paid = rescueMissionAsPaid(mission, true);
        expect(paid.reward).toEqual({ ...mission.reward, rp: 0 });
        expect(mission.reward.rp).toBe(rescueRewardRp(3));
    });
    it('requires a rescued acknowledgment, including idempotent replays', async () => {
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: job({ status: 'rescued' }) }))
            .toEqual({ kind: 'success', job: job({ status: 'rescued' }), reward: 'full' });
        expect(await answered(service.complete(42), 'POST', COMPLETE, { body: job({ status: 'claimed' }) })).toEqual({ kind: 'unavailable' });
        expect(await offline(service.complete(42), 'POST', COMPLETE)).toEqual({ kind: 'unavailable' });
    });
    it('never sends signed out and keeps degraded reads empty', async () => {
        signedIn = false;
        expect(await service.complete(42)).toEqual({ kind: 'unavailable', signedOut: true });
        expect(await service.listMine()).toEqual([]);
        expect(await service.cancel(42)).toBeNull();
        expect(await service.post(job())).toEqual({ kind: 'unavailable' });
        expect(await service.claimOutcome(42)).toEqual({ kind: 'unavailable' });
        expect(await service.lapsedClaimState(42)).toBe('unreachable');
        expect(await service.start(42)).toEqual({ kind: 'unavailable' });
        expect(await service.drop(42)).toEqual({ kind: 'unavailable' });
        expect(await service.release(42)).toEqual({ kind: 'unavailable' });
        expect(http.match(() => true)).toEqual([]);
    });

    // api-time #552 (APISEC-11): a poster with 3 live calls or 10 in a day.
    it('tells the SOS post limit (409 rescue-post-limit) from a board that is down', async () => {
        const post = (answer: PmdApiAnswer) => answered(service.post(job()), 'POST', BOARD, answer);
        expect(await post({ status: 409, body: { code: 'rescue-post-limit', message: 'you already have 3 rescue calls open' } }))
            .toEqual({ kind: 'post-limit' });
        expect(await post({ status: 409, body: { statusCode: 409, message: 'rescue-post-limit' } })).toEqual({ kind: 'post-limit' });
        expect(await post({ status: 429, body: { message: 'ThrottlerException: Too Many Requests' } })).toEqual({ kind: 'unavailable' });
        expect(await post({ status: 502, body: '<html>bad gateway</html>' })).toEqual({ kind: 'unavailable' });
        expect(await post({ body: { not: 'a job' } })).toEqual({ kind: 'unavailable' });
        expect(await offline(service.post(job()), 'POST', BOARD)).toEqual({ kind: 'unavailable' });
    });

    it("reads a claim's refusal as final and a throttle or fault as worth retrying", async () => {
        const CLAIM = '/api/pmd/rescues/42/claim';
        const refusal = (status: number): PmdApiAnswer => ({ status, body: { statusCode: status, message: 'no' } });
        const claimed = { body: job({ status: 'claimed' }) };
        expect(await answered(service.claimOutcome(42), 'POST', CLAIM, claimed)).toEqual({ kind: 'claimed', job: job({ status: 'claimed' }) });
        expect(await answered(service.claim(42), 'POST', CLAIM, claimed)).toEqual(job({ status: 'claimed' }));
        for (const status of [400, 403, 404]) {
            expect(await answered(service.claimOutcome(42), 'POST', CLAIM, refusal(status))).toEqual({ kind: 'gone' });
            expect(await answered(service.claim(42), 'POST', CLAIM, refusal(status))).toBeNull();
        }
        for (const status of [401, 429, 500, 503]) {
            expect(await answered(service.claimOutcome(42), 'POST', CLAIM, refusal(status))).toEqual({ kind: 'unavailable' });
        }
        expect(await offline(service.claimOutcome(42), 'POST', CLAIM)).toEqual({ kind: 'unavailable' });
    });

    // claim-barred: the caller gave this SOS up (drop) and may not take it again.
    it.each(['code', 'message'])('tells claim-barred (read from %s) from any other refusal of a claim', async field => {
        const CLAIM = '/api/pmd/rescues/42/claim';
        expect(await answered(service.claimOutcome(42), 'POST', CLAIM, { status: 400, body: { [field]: 'claim-barred' } }))
            .toEqual({ kind: 'gone', barred: true });
        expect(await answered(service.claimOutcome(42), 'POST', CLAIM, { status: 400, body: { [field]: 'not open' } }))
            .toEqual({ kind: 'gone' });
    });

    // The one 403 a save push can cure (production, 2026-12-31). api-time sends no code for it, only this message.
    it('tells a claim past the synced unlocks from every other refusal', async () => {
        const CLAIM = '/api/pmd/rescues/42/claim';
        const message = 'rescue dungeon is beyond your synced unlocks';
        const refused = (status: number, body: unknown) => answered(service.claimOutcome(42), 'POST', CLAIM, { status, body });
        expect(await refused(403, { statusCode: 403, message, error: 'Forbidden' })).toEqual({ kind: 'gone', beyondUnlocks: true });
        expect(await refused(403, { statusCode: 403, message: 'online play is closed' })).toEqual({ kind: 'gone' });
        expect(await refused(403, null)).toEqual({ kind: 'gone' });
        expect(await refused(400, { statusCode: 400, message })).toEqual({ kind: 'gone' });
    });

    it('signals set-out once, and reads a 404 as a route not deployed rather than a failure', async () => {
        const START = '/api/pmd/rescues/42/start';
        const started = job({ status: 'claimed', startedAt: '2026-07-04T01:00:00.000Z', claimExpiresAt: '2026-07-04T07:00:00.000Z' });
        const sending = service.start(42);
        const request = answerPmdApi(http, 'POST', START, { body: started });
        expect(await sending).toEqual({ kind: 'started', job: started });
        expect(request.request.withCredentials).toBe(true);
        expect(await answered(service.start(42), 'POST', START, { status: 404, body: { message: 'Cannot POST' } })).toEqual({ kind: 'unsupported' });
        for (const code of ['rescue-withdrawn', 'claim-expired'] as const) {
            expect(await answered(service.start(42), 'POST', START, { status: 400, body: { code } })).toEqual({ kind: 'refused', code });
        }
        expect(await answered(service.start(42), 'POST', START, { status: 429, body: {} })).toEqual({ kind: 'unavailable' });
        expect(await answered(service.start(42), 'POST', START, { body: { not: 'a job' } })).toEqual({ kind: 'unavailable' });
        expect(await offline(service.start(42), 'POST', START)).toEqual({ kind: 'unavailable' });
    });

    it('gives up a claim, telling a claim already gone from a board that is down', async () => {
        const DROP = '/api/pmd/rescues/42/drop';
        expect(await answered(service.drop(42), 'POST', DROP, { body: job() })).toEqual({ kind: 'dropped', job: job() });
        expect(await answered(service.drop(42), 'POST', DROP, { status: 400, body: { code: 'claim-expired' } })).toEqual({ kind: 'claim-expired' });
        expect(await answered(service.drop(42), 'POST', DROP, { status: 400, body: { message: 'something else' } })).toEqual({ kind: 'unavailable' });
        expect(await answered(service.drop(42), 'POST', DROP, { status: 503, body: {} })).toEqual({ kind: 'unavailable' });
        expect(await offline(service.drop(42), 'POST', DROP)).toEqual({ kind: 'unavailable' });
    });

    it('releases a claimer, and reads release-too-soon as nothing changed', async () => {
        const RELEASE = '/api/pmd/rescues/42/release';
        expect(await answered(service.release(42), 'POST', RELEASE, { body: job() })).toEqual({ kind: 'released', job: job() });
        expect(await answered(service.release(42), 'POST', RELEASE, { status: 409, body: { code: 'release-too-soon' } })).toEqual({ kind: 'too-soon' });
        expect(await answered(service.release(42), 'POST', RELEASE, { status: 409, body: { statusCode: 409, message: 'release-too-soon' } })).toEqual({ kind: 'too-soon' });
        expect(await answered(service.release(42), 'POST', RELEASE, { status: 403, body: { code: 'not-your-job' } })).toEqual({ kind: 'refused' });
        expect(await answered(service.release(42), 'POST', RELEASE, { status: 404, body: {} })).toEqual({ kind: 'refused' });
        expect(await answered(service.release(42), 'POST', RELEASE, { status: 500, body: {} })).toEqual({ kind: 'unavailable' });
        expect(await offline(service.release(42), 'POST', RELEASE)).toEqual({ kind: 'unavailable' });
    });

    it('finds a lapsed claim still open on the board, and proves it gone only from a short page', async () => {
        const board = (jobs: RescueJob[]) => answered(service.lapsedClaimState(42), 'GET', BOARD, { body: { jobs } });
        expect(await board([job({ id: 7 }), job({ id: 42 })])).toBe('claimable');
        expect(await board([job({ id: 7 })])).toBe('gone');
        // The server answers its 50 newest open jobs: one missing from a full
        // page may be further down, so the claim decides.
        expect(await board(Array.from({ length: 50 }, (_, i) => job({ id: 100 + i })))).toBe('claimable');
        expect(await answered(service.lapsedClaimState(42), 'GET', BOARD, { status: 500 })).toBe('unreachable');
        expect(await offline(service.lapsedClaimState(42), 'GET', BOARD)).toBe('unreachable');
    });
    it('shows the offer on the claimed mission, and only an item a rescue can carry', () => {
        expect(rescueJobToMission(job({ rewardItemId: 'joy_seed' })).reward.bonusItem).toBe('joy_seed');
        expect(rescueJobToMission(job({ rewardItemId: 'no_such_item' })).reward.bonusItem).toBeUndefined();
        expect(rescueOfferPaid(job({ rewardItemId: 'joy_seed' }))).toBe('joy_seed');
        expect(rescueOfferPaid(job({ rewardItemId: 'no_such_item' }))).toBeNull();
        expect(rescueOfferPaid(job())).toBeNull();
        expect(rescueOfferPaid(null)).toBeNull();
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
