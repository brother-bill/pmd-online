import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { rescueClaimLapsed } from '../../../../shared/lib/mission-ledger/rescue-mission-ids';
import { RescueConfirmService, rescueConfirmBackoffMs } from '../../../dungeon/services/rescue-confirm.service';
import { RescueService, rescueCodeMissionId, rescueJobToMission } from '../../../dungeon/services/rescue.service';
import type { RescueCompletionResult, RescueJob } from '../../../dungeon/services/rescue.service';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { esInstant } from '../../../../../testing/es-pack';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { MissionPayoutService } from './mission-payout.service';
import { RescueTurnInService, isCompletedRescue } from './rescue-turn-in.service';

const job = (id: number, extra: Partial<RescueJob> = {}): RescueJob => ({
    id, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '123',
    teamName: `Team ${id}`, leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '2026-12-06', ...extra,
});
const doc = (mission: Mission, status: PmdMissionDoc['status'] = 'completed') =>
    ({ id: mission.id, status, missionJson: mission }) as unknown as PmdMissionDoc;
const codeMission = (): Mission => ({
    id: rescueCodeMissionId('H7K2MH7K2MH7K2MH7K2M'), kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods',
    targetFloor: 2, client: 'Pikachu', target: 'Pikachu', difficulty: 1, reward: { money: 0, rp: 30, item: 'max_elixir' },
});

/**
 * Finished rescues are turned in by themselves back in town (owner
 * 2026-12-06): every one paid, the reward scenes back to back, nothing
 * claimed at the board by hand.
 */
describe('RescueTurnInService', () => {
    let missions: PmdMissionDoc[];
    let order: string[];
    let goods: FakePartyGoods;
    const confirm = vi.fn<RescueConfirmService['confirm']>();
    const pay = vi.fn<MissionPayoutService['pay']>();
    const showRankUps = vi.fn<MissionPayoutService['showRankUps']>();
    const drain = vi.fn();
    const play = vi.fn();

    function setup(): RescueTurnInService {
        order = [];
        goods = new FakePartyGoods();
        confirm.mockReset();
        pay.mockReset().mockImplementation(async (d, _m, extras) => {
            order.push(`pay ${d.id} ${extras.bonusItem ?? '-'}`);
            return { itemIds: [], itemNames: [], crossed: [], egg: null };
        });
        showRankUps.mockReset().mockImplementation(async crossed => { order.push(`rank-ups ${crossed.length}`); });
        drain.mockReset().mockImplementation(async () => { order.push('drain'); });
        play.mockReset().mockImplementation(async (spec: { thankers: { species: string }[] }) => {
            order.push(`scene ${spec.thankers.map(t => t.species).join(',')}`);
            return { granted: true, accepted: [] };
        });
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { getMissions: async () => missions } },
                { provide: RescueConfirmService, useValue: { confirm } },
                { provide: RescueService, useValue: {} },
                { provide: MissionPayoutService, useValue: { pay, showRankUps } },
                { provide: ItemGrantService, useValue: { drain } },
                goods.provider(),
                { provide: RewardSceneService, useValue: { play } },
                { provide: TranslationService, useValue: { instant: esInstant } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            ],
        });
        return TestBed.inject(RescueTurnInService);
    }

    afterEach(() => TestBed.resetTestingModule());

    it('knows a finished rescue, board or code, from every other job', () => {
        expect(isCompletedRescue(doc(rescueJobToMission(job(1))))).toBe(true);
        expect(isCompletedRescue(doc(codeMission()))).toBe(true);
        expect(isCompletedRescue(doc(rescueJobToMission(job(1)), 'accepted'))).toBe(false);
        expect(isCompletedRescue(doc(rescueJobToMission(job(1)), 'claimed'))).toBe(false);
        expect(isCompletedRescue({ id: 'daily-2026-12-06-3', status: 'completed' })).toBe(false);
    });

    it('pays every finished rescue, then plays their reward scenes back to back', async () => {
        const turnIn = setup();
        const board = rescueJobToMission(job(1, { leaderSpecies: 'Eevee' }));
        const code = codeMission();
        missions = [doc(board), doc(code), doc(rescueJobToMission(job(9)), 'accepted')];
        confirm.mockResolvedValue({ kind: 'success', job: job(1, { status: 'rescued', rewardItemId: 'oran_berry' }), reward: 'full' });

        const done = await turnIn.turnInCompleted(() => true);

        expect(confirm).toHaveBeenCalledExactlyOnceWith(1);
        // The board rescue pays the offer the completion's own copy names.
        expect(order).toEqual([
            `pay ${board.id} oran_berry`,
            `pay ${code.id} -`,
            'drain',
            'scene Eevee',
            'scene Pikachu',
            'rank-ups 0',
        ]);
        expect(done).toEqual([
            { missionId: board.id, byCode: false },
            { missionId: code.id, byCode: true },
        ]);
    });

    it('leaves a rescue whose offered item is past the day’s limit finished, for a later day', async () => {
        const turnIn = setup();
        goods.left = 0;
        const offered = rescueJobToMission(job(1));
        const plain = rescueJobToMission(job(2));
        missions = [doc(offered), doc(plain)];
        confirm.mockImplementation(async id =>
            ({ kind: 'success', job: job(id, { status: 'rescued', rewardItemId: id === 1 ? 'oran_berry' : null }), reward: 'full' }));

        expect((await turnIn.turnInCompleted(() => true)).map(done => done.missionId)).toEqual([plain.id]);

        goods.left = 1;
        missions = [doc(offered)];
        expect((await turnIn.turnInCompleted(() => true)).map(done => done.missionId)).toEqual([offered.id]);
        expect(order).toContain(`pay ${offered.id} oran_berry`);
    });

    it('pays the other rescues when one of them cannot be paid, and keeps that one', async () => {
        const turnIn = setup();
        const broken = rescueJobToMission(job(1));
        const fine = rescueJobToMission(job(2));
        missions = [doc(broken), doc(fine)];
        confirm.mockImplementation(async id => ({ kind: 'success', job: job(id, { status: 'rescued' }), reward: 'full' }));
        const paying = pay.getMockImplementation()!;
        pay.mockImplementation(async (d, ...rest) => {
            if (d.id === broken.id) throw new Error('write failed');
            return paying(d, ...rest);
        });
        expect((await turnIn.turnInCompleted(() => true)).map(done => done.missionId)).toEqual([fine.id]);
    });

    it("names the offered item in the player's language in the thank-you", async () => {
        const turnIn = setup();
        missions = [doc(rescueJobToMission(job(1)))];
        confirm.mockResolvedValue({ kind: 'success', job: job(1, { status: 'rescued', rewardItemId: 'oran_berry' }), reward: 'full' });

        await turnIn.turnInCompleted(() => true);

        expect(play.mock.calls[0][0].thankers[0].lines).toContainEqual({ key: 'story.reward.thanks.rescue.offer', params: { item: 'Baya Aranja' } });
    });

    it('pays a shared SOS another rescuer reached first its points alone, and its scene says why', async () => {
        const turnIn = setup();
        const board = rescueJobToMission(job(1, { rewardItemId: 'oran_berry' }));
        missions = [doc(board)];
        const scenes: { thankers: { lines: { key: string }[] }[]; rewards: { kind: string }[] }[] = [];
        play.mockImplementation(async spec => { scenes.push(spec); return { granted: true, accepted: [] }; });
        confirm.mockResolvedValue({
            kind: 'success', job: job(1, { status: 'rescued', rewardWon: false, rewardClaimed: true, rewardItemId: null }), reward: 'points-only',
        });

        await turnIn.turnInCompleted(() => true);

        expect(pay).toHaveBeenCalledExactlyOnceWith(doc(board), board, { bonusItem: null, treasure: null, pointsOnly: true, via: 'arrival' });
        expect(scenes[0].thankers[0].lines.map(line => line.key)).toContain('story.reward.thanks.rescue.points-only');
        expect(scenes[0].rewards.map(reward => reward.kind)).toEqual(['rp']);
    });

    /** Turns in one board rescue answered with `extra`, points only, and returns every scene played. */
    async function pointsOnlyScenes(extra: Partial<RescueJob>) {
        const turnIn = setup();
        missions = [doc(rescueJobToMission(job(1)))];
        confirm.mockResolvedValue({
            kind: 'success', job: job(1, { status: 'rescued', rewardWon: false, rewardItemId: null, ...extra }), reward: 'points-only',
        });
        await turnIn.turnInCompleted(() => true);
        return play.mock.calls.map(([spec]) => spec);
    }

    it('tells a rescuer past the daily limit that the item stays on offer, never that another rescuer got it', async () => {
        const { rp } = rescueJobToMission(job(1)).reward;
        const limit = esInstant('story.board.notice.claimed-past-daily-limit', { rp });
        const scenes = await pointsOnlyScenes({ rpWon: true, rewardClaimed: false, postCredit: { paid: 0, reason: 'daily-cap' } });
        expect(pay.mock.calls[0][2].pointsOnly).toBe(true);
        expect(scenes[0].thankers[0].lines.map((line: { key: string }) => line.key)).toEqual(['story.reward.thanks.rescue.1']);
        expect(scenes[0].rewards).toEqual([{ kind: 'rp', amount: rp }]);
        expect(scenes.slice(1)).toEqual([
            { thankers: [], narration: [limit, esInstant('story.board.no-credit.daily-cap')], rewards: [] },
        ]);

        // An answer with no `postCredit` says it too.
        TestBed.resetTestingModule();
        expect((await pointsOnlyScenes({ rpWon: true, rewardClaimed: false }))[1].narration).toEqual([limit]);
    });

    it('says nothing of the daily limit to a rescuer who was too late, or past the pair caps', async () => {
        expect(await pointsOnlyScenes({ rpWon: true, rewardClaimed: true })).toHaveLength(1);
        TestBed.resetTestingModule();
        expect(await pointsOnlyScenes({ rpWon: false, rewardClaimed: false })).toHaveLength(1);
    });

    it('pays a completion past the pair caps (#6390) no rank points, and its scene hands over none', async () => {
        const turnIn = setup();
        const board = rescueJobToMission(job(1));
        missions = [doc(board)];
        const scenes: { thankers: { lines: { key: string }[] }[]; rewards: { kind: string }[] }[] = [];
        play.mockImplementation(async spec => { scenes.push(spec); return { granted: true, accepted: [] }; });
        confirm.mockResolvedValue({
            kind: 'success', job: job(1, { status: 'rescued', rewardWon: true, rpWon: false, rewardItemId: 'oran_berry' }), reward: 'full',
        });

        await turnIn.turnInCompleted(() => true);

        const paidMission = { ...board, reward: { ...board.reward, rp: 0 } };
        expect(pay).toHaveBeenCalledExactlyOnceWith(doc(board), paidMission, { bonusItem: 'oran_berry', treasure: null, pointsOnly: false, via: 'arrival' });
        expect(scenes[0].rewards.map(reward => reward.kind)).not.toContain('rp');
    });

    it('pays a shared SOS past the pair caps nothing, and its scene does not promise points', async () => {
        const turnIn = setup();
        const board = rescueJobToMission(job(1));
        missions = [doc(board)];
        const scenes: { thankers: { lines: { key: string }[] }[]; rewards: { kind: string }[] }[] = [];
        play.mockImplementation(async spec => { scenes.push(spec); return { granted: true, accepted: [] }; });
        confirm.mockResolvedValue({
            kind: 'success',
            job: job(1, { status: 'rescued', rewardWon: false, rpWon: false, rewardClaimed: true, rewardItemId: null }),
            reward: 'points-only',
        });

        await turnIn.turnInCompleted(() => true);

        expect(pay.mock.calls[0][1].reward.rp).toBe(0);
        expect(scenes[0].thankers[0].lines.map(line => line.key)).toContain('story.reward.thanks.rescue.no-points');
        expect(scenes[0].rewards).toEqual([]);
    });

    it('pays an older server\'s completion (no rewardWon) in full', async () => {
        const turnIn = setup();
        const board = rescueJobToMission(job(1));
        missions = [doc(board)];
        confirm.mockResolvedValue({ kind: 'success', job: job(1, { status: 'rescued', rewardItemId: 'oran_berry' }), reward: 'full' });
        await turnIn.turnInCompleted(() => true);
        expect(pay).toHaveBeenCalledExactlyOnceWith(doc(board), board, { bonusItem: 'oran_berry', treasure: null, pointsOnly: false, via: 'arrival' });
    });

    describe('what the claim paid into the Post Vault (doc 100 §6)', () => {
        /** Turns in one board rescue answered with `postCredit`, and returns every scene played. */
        async function scenesFor(postCredit: RescueJob['postCredit']) {
            const turnIn = setup();
            missions = [doc(rescueJobToMission(job(1)))];
            confirm.mockResolvedValue({ kind: 'success', job: job(1, { status: 'rescued', postCredit }), reward: 'full' });
            await turnIn.turnInCompleted(() => true);
            return play.mock.calls.map(([spec]) => spec);
        }

        it('says it in a box of its own after the thanks, when it paid', async () => {
            const scenes = await scenesFor({ paid: 750, reason: null });
            expect(scenes).toHaveLength(2);
            expect(scenes[0].thankers).toHaveLength(1);
            expect(scenes[1]).toEqual({
                thankers: [], narration: [esInstant('story.board.vault-credit', { poke: 750 })], rewards: [],
            });
            // The claim record keeps it, as a board job's does (doc 82 §9).
            expect(pay.mock.calls[0][2].vaultPoke).toBe(750);
            // The rank-ups still come last.
            expect(order.at(-1)).toBe('rank-ups 0');
        });

        it('says why when it paid nothing', async () => {
            const scenes = await scenesFor({ paid: 0, reason: 'no-run' });
            expect(scenes[1].narration).toEqual([esInstant('story.board.no-credit.no-run')]);
        });

        it('plays the thanks alone for an older server, or a reason it has no words for', async () => {
            expect(await scenesFor(undefined)).toHaveLength(1);
            TestBed.resetTestingModule();
            expect(await scenesFor({ paid: 0, reason: 'some-later-reason' })).toHaveLength(1);
        });
    });

    it.each<[string, RescueCompletionResult]>([
        ['too soon (the confirmer keeps asking)', { kind: 'refused', code: 'rescue-too-soon' }],
        ['unreachable', { kind: 'unavailable' }],
        ['withdrawn (the board words that one)', { kind: 'refused', code: 'rescue-withdrawn' }],
    ])('leaves a board rescue the server has not confirmed, %s, completed and unpaid', async (_case, answer) => {
        const turnIn = setup();
        missions = [doc(rescueJobToMission(job(1)))];
        confirm.mockResolvedValue(answer);
        expect(await turnIn.turnInCompleted(() => true)).toEqual([]);
        expect(pay).not.toHaveBeenCalled();
        expect(play).not.toHaveBeenCalled();
    });

    it('pays nothing and shows nothing for a job the ledger already took', async () => {
        const turnIn = setup();
        missions = [doc(codeMission())];
        pay.mockResolvedValue(null);
        expect(await turnIn.turnInCompleted(() => true)).toEqual([]);
        expect(drain).not.toHaveBeenCalled();
        expect(play).not.toHaveBeenCalled();
    });

    it('stops showing once the visit is over; what was paid stays paid', async () => {
        const turnIn = setup();
        missions = [doc(codeMission())];
        let alive = true;
        pay.mockImplementation(async () => { alive = false; return { itemIds: [], itemNames: [], crossed: [], egg: null }; });
        await turnIn.turnInCompleted(() => alive);
        expect(pay).toHaveBeenCalledTimes(1);
        expect(play).not.toHaveBeenCalled();
        expect(showRankUps).not.toHaveBeenCalled();
    });

    it('runs one pass at a time, so two callers never pay the same job twice', async () => {
        const turnIn = setup();
        missions = [doc(codeMission())];
        pay.mockImplementation(async d => {
            missions = missions.map(m => (m.id === d.id ? { ...m, status: 'claimed' } : m));
            return { itemIds: [], itemNames: [], crossed: [], egg: null };
        });
        await Promise.all([turnIn.turnInCompleted(() => true), turnIn.turnInCompleted(() => true)]);
        expect(pay).toHaveBeenCalledTimes(1);
    });
});

/**
 * A completion whose claim is gone (2026-12-27: one client had sent the same
 * four every few minutes for hours, each answered 400 `claim-expired`). The
 * real confirmer over one save, and `boot()` is a reload: every service is
 * new and only the save is left.
 */
describe('a finished rescue whose claim is gone', () => {
    let missions: PmdMissionDoc[];
    const complete = vi.fn<RescueService['complete']>();
    const lapsedClaimState = vi.fn<RescueService['lapsedClaimState']>();
    const claimOutcome = vi.fn<RescueService['claimOutcome']>();
    const abandonMission = vi.fn<SaveService['abandonMission']>();
    const pay = vi.fn<MissionPayoutService['pay']>();
    const play = vi.fn();
    const lapsed: RescueCompletionResult = { kind: 'refused', code: 'claim-expired' };
    const said = () => play.mock.calls.flatMap(([spec]) => (spec as { narration?: string[] }).narration ?? []);

    function boot(): RescueTurnInService {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: {
                    getMissions: async () => missions,
                    updateMissionProgress: async (id: string, patch: Record<string, boolean>) => {
                        missions = missions.map(m => m.id === id ? { ...m, progress: { ...m.progress, ...patch } } : m);
                    },
                    abandonMission,
                } },
                { provide: PmdAuthService, useValue: { accountVersion: 1 } },
                { provide: RescueService, useValue: { complete, lapsedClaimState, claimOutcome } },
                { provide: MissionPayoutService, useValue: { pay, showRankUps: async () => undefined } },
                { provide: ItemGrantService, useValue: { drain: async () => undefined } },
                new FakePartyGoods().provider(),
                { provide: RewardSceneService, useValue: { play } },
                { provide: TranslationService, useValue: { instant: esInstant } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            ],
        });
        return TestBed.inject(RescueTurnInService);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        missions = [doc(rescueJobToMission(job(1)))];
        complete.mockReset().mockResolvedValue(lapsed);
        lapsedClaimState.mockReset().mockResolvedValue('claimable');
        claimOutcome.mockReset().mockResolvedValue({ kind: 'gone' });
        abandonMission.mockReset().mockImplementation(async id => { missions = missions.filter(m => m.id !== id); });
        pay.mockReset().mockImplementation(async d => {
            missions = missions.map(m => m.id === d.id ? { ...m, status: 'claimed' } : m);
            return { itemIds: [], itemNames: [], crossed: [], egg: null };
        });
        play.mockReset().mockResolvedValue({ granted: true, accepted: [] });
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('still open: keeps it for the board, which asks, and never sends the completion again', async () => {
        for (let visit = 0; visit < 3; visit++) await boot().turnInCompleted(() => true);
        expect(complete).toHaveBeenCalledExactlyOnceWith(1);
        expect(claimOutcome).not.toHaveBeenCalled();
        expect(missions.map(m => [m.status, rescueClaimLapsed(m)])).toEqual([['completed', true]]);
        expect(play).not.toHaveBeenCalled();
    });

    it('no longer open: says so, lets it go, and never sends the completion again', async () => {
        lapsedClaimState.mockResolvedValue('gone');
        play.mockImplementation(async () => {
            // Told before it goes.
            expect(missions).toHaveLength(1);
            return { granted: true, accepted: [] };
        });
        await boot().turnInCompleted(() => true);
        expect(said()).toEqual([esInstant('story.rescue.claim-taken')]);
        expect(missions).toEqual([]);
        await boot().turnInCompleted(() => true);
        expect(complete).toHaveBeenCalledTimes(1);
    });

    it('unreachable: keeps it, says so once, and later visits look it up without the completion', async () => {
        lapsedClaimState.mockResolvedValue('unreachable');
        await boot().turnInCompleted(() => true);
        await boot().turnInCompleted(() => true);
        expect(said()).toEqual([esInstant('story.rescue.reclaim-unavailable')]);
        expect(missions).toHaveLength(1);
        expect(claimOutcome).not.toHaveBeenCalled();

        lapsedClaimState.mockResolvedValue('gone');
        await boot().turnInCompleted(() => true);
        expect(missions).toEqual([]);
        expect(complete).toHaveBeenCalledTimes(1);
    });

    // The board leaves out SOSes that can still be claimed, so its list alone never lets one go.
    it('claims one the board does not list, and turns it in once that claim is confirmed', async () => {
        lapsedClaimState.mockResolvedValue('gone');
        claimOutcome.mockResolvedValue({ kind: 'claimed', job: job(1) });
        complete.mockResolvedValueOnce(lapsed).mockResolvedValueOnce({ kind: 'refused', code: 'rescue-too-soon' })
            .mockResolvedValue({ kind: 'success', job: job(1, { status: 'rescued' }), reward: 'full' });
        const turnIn = boot();
        const again: Promise<unknown>[] = [];
        TestBed.inject(RescueConfirmService).confirmed$.subscribe(() => again.push(turnIn.turnInCompleted(() => true)));
        await turnIn.turnInCompleted(() => true);
        expect(abandonMission).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(1));
        await Promise.all(again);
        expect(again).toHaveLength(1);
        expect(missions.map(m => m.status)).toEqual(['claimed']);
    });

    it('keeps one whose new claim got no answer, and claims it on the next visit', async () => {
        lapsedClaimState.mockResolvedValue('gone');
        claimOutcome.mockResolvedValueOnce({ kind: 'unavailable' }).mockResolvedValue({ kind: 'claimed', job: job(1) });
        await boot().turnInCompleted(() => true);
        expect(missions).toHaveLength(1);
        expect(complete).toHaveBeenCalledTimes(1);
        await boot().turnInCompleted(() => true);
        expect(claimOutcome).toHaveBeenCalledTimes(2);
        expect(abandonMission).not.toHaveBeenCalled();
    });

    it('keeps a lost one whose box a visit that ended may not have shown', async () => {
        lapsedClaimState.mockResolvedValue('gone');
        let alive = true;
        play.mockImplementation(async () => { alive = false; return { granted: true, accepted: [] }; });
        await boot().turnInCompleted(() => alive);
        expect(missions).toHaveLength(1);
    });

    it('settles each lapsed rescue and still pays the others', async () => {
        missions = [1, 2, 3].map(id => doc(rescueJobToMission(job(id))));
        lapsedClaimState.mockResolvedValue('gone');
        complete.mockImplementation(async id =>
            id === 2 ? { kind: 'success', job: job(2, { status: 'rescued' }), reward: 'full' } : lapsed);
        const done = await boot().turnInCompleted(() => true);
        expect(done.map(entry => entry.missionId)).toEqual(['player-rescue-2']);
        expect(said()).toEqual([esInstant('story.rescue.claim-taken'), esInstant('story.rescue.claim-taken')]);
        expect(missions.map(m => [m.id, m.status])).toEqual([['player-rescue-2', 'claimed']]);
    });

    it.each<[string, RescueCompletionResult]>([
        ['a network failure or server error', { kind: 'unavailable' }],
        ['a too-soon', { kind: 'refused', code: 'rescue-too-soon' }],
    ])('asks again after %s, in the background and on the next boot', async (_case, answer) => {
        complete.mockResolvedValue(answer);
        await boot().turnInCompleted(() => true);
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(1));
        expect(complete).toHaveBeenCalledTimes(2);
        await boot().turnInCompleted(() => true);
        expect(complete).toHaveBeenCalledTimes(3);
        expect(lapsedClaimState).not.toHaveBeenCalled();
        expect(missions).toHaveLength(1);
    });
});
