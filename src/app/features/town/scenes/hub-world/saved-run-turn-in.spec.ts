import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { generateDailyBoard, type Mission, type RescueJob } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { RELEASED_EXPEDITION_ROW, RELEASED_PIT_ROW } from '../../../../../testing/parked-rows.fixture';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { ExpeditionBoardDialogComponent } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { RescueCodeService } from '../../../dungeon/services/rescue-code.service';
import { getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { EggService } from '../../services/egg.service';
import { ArrivalTurnInService } from '../../services/mission-turn-in/arrival-turn-in.service';
import { BoardRecruitOfferService } from '../../services/mission-turn-in/board-recruit-offer.service';
import { RescueTurnInService } from '../../services/mission-turn-in/rescue-turn-in.service';
import { TurnInSummaryDialogComponent } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary-dialog.component';

/**
 * Back in the square with finished jobs and a run saved elsewhere (owner
 * 2026-12-27): the jobs are paid and shown, then the expedition board opens,
 * once, and a Resume there leaves nothing unpaid.
 *
 * Over the real save, payout and turn-in services and the square's own entry
 * flow, with its screens answered at once.
 */

const TODAY = '2026-12-27';
const DAILY: Mission = {
    ...generateDailyBoard(TODAY)[0], id: `daily-${TODAY}-turn-in`, type: 'find-item', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Azurill', target: 'oran_berry', difficulty: 2, reward: { money: 100, rp: 1, item: 'max_elixir' }, variant: undefined,
};
const QUEST = storyQuestToMission(getStoryQuest('whismur-frosty-echo')!);
const MONEY = 1000;

const ROWS: readonly [string, PmdRunState][] = [
    ['a Pit run', RELEASED_PIT_ROW],
    ['an expedition', RELEASED_EXPEDITION_ROW],
];

async function arrive(row: PmdRunState, opts: { answer?: 'resume'; party?: boolean; mine?: RescueJob[] } = {}) {
    const device = Object.assign(new FakeDatabaseService(), { progressChanges: () => NEVER });
    const order: string[] = [];
    const open = vi.fn((component: unknown, config: { data: { rows?: { state: PmdRunState }[] } }) => {
        if (component === TurnInSummaryDialogComponent) order.push('summary');
        if (component !== ExpeditionBoardDialogComponent) return { closed: of(undefined) };
        order.push('board');
        return { closed: of(opts.answer && { action: opts.answer, state: config.data.rows![0].state }) };
    });
    TestBed.configureTestingModule({
        providers: [
            new FakePartyGoods().provider(),
            { provide: DatabaseService, useValue: device },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open, confirm: async () => true } },
            { provide: EggService, useValue: { receive: async () => 'bag' } },
            { provide: BoardRecruitOfferService, useValue: { ask: async () => 'declined' } },
            { provide: RewardSceneService, useValue: { play: async () => { order.push('scene'); } } },
            { provide: ServerClock, useValue: { gameDay: () => TODAY, now: () => Date.parse(`${TODAY}T17:00:00Z`) } },
        ],
    });
    vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
    vi.spyOn(TestBed.inject(SyncService), 'completeBoardMission').mockResolvedValue({ kind: 'recorded', credited: true });
    await device.store['pmdRunState'].insert(structuredClone(row) as unknown as Record<string, unknown>);
    const save = TestBed.inject(SaveService);
    await save.mutateProfile(() => ({ patch: { money: MONEY }, result: undefined }));

    // A code rescue has no server to confirm it
    const codes = TestBed.inject(RescueCodeService);
    const sos = codes.read(codes.sosCodeFor({ dungeonId: 'thunderwave-cave', floorNumber: 2, runSeed: 0x13572468 } as PmdRunState, 'Lucario')!);
    if (!sos.ok) throw new Error('unreadable');
    const jobs = [DAILY, QUEST, codes.missionFor(sos)];
    for (const job of jobs) {
        expect(await save.acceptMission(job)).toBe('accepted');
        expect(await save.completeMission(job.id, { found: true })).toBe(true);
    }

    const crashReports = fakeCrashReports();
    let running = false;
    const resumed: PmdRunState[] = [];
    const nothing = async () => undefined;
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1, auth: { accountVersion: 1 }, db: device, save, crashReports,
        scene: { key: 'HubWorldScene', isActive: () => true },
        mapPreview: { active: () => false },
        session: { isActive: () => !!opts.party, hasCompany: () => !!opts.party },
        run: { isActive: () => running },
        rejoin: { whenFollowSettled: nothing },
        homeDeeds: { healGrantedPlot: nothing, recoverInterruptedPurchase: nothing },
        rescueOffers: { reconcile: nothing },
        gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => opts.mine ?? [] },
        rescueCodes: { outbox: () => [], finishAllClear: async () => 'none' },
        rescueTurnIn: TestBed.inject(RescueTurnInService),
        arrivalTurnIn: TestBed.inject(ArrivalTurnInService),
        storyState: { hasBeat: async () => false },
        storyText: (key: string) => key,
        dialogService: TestBed.inject(DialogService),
        resumeParkedRun: (state: PmdRunState) => {
            order.push('resume');
            resumed.push(state);
            running = true;
        },
        // The first step past the board ends the visit: the rest is `hub-mission-turn-in.spec.ts`'s
        rescueThanks: { recoverSends: async () => { order.push('later steps'); running = true; }, receivePending: async () => [], announceHeld: nothing },
        gifts: { takeArrivals: async () => [], dismissArrivalNotice: nothing },
    });
    Object.assign(save, { ensureCampLedger: nothing, pruneFreedPokemonRecords: async () => 0 });
    vi.spyOn(HubWorldScene.prototype as unknown as { noticeTaughtRecipes: () => Promise<void> }, 'noticeTaughtRecipes').mockResolvedValue(undefined);
    const enter = async () => {
        running = false;
        order.length = 0;
        Object.assign(hub, { scene: { key: 'HubWorldScene', isActive: () => !order.includes('later steps') } });
        await (HubWorldScene.prototype as unknown as { performHubEntryFlow: () => Promise<void> }).performHubEntryFlow.call(hub);
        return [...order];
    };
    const held = async (itemId: string) => [...await save.getBag(), ...await save.getStorage()].filter(slot => slot.itemId === itemId).reduce((sum, slot) => sum + slot.qty, 0);
    return { device, save, jobs, enter, resumed, held, crashReports };
}

const PAID = ['scene', 'scene', 'scene', 'summary', 'board'];

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe.each(ROWS)('with finished jobs and %s saved', (_name, row) => {
    describe.each([['alone', false], ['in a party', true]])('%s', (_party, party) => {
        it('Resume, the first thing chosen at the board, leaves nothing unpaid', async () => {
            const at = await arrive(row, { answer: 'resume', party });
            const before = await at.save.getProfile();

            expect(await at.enter()).toEqual([...PAID, 'resume']);

            expect(at.resumed).toEqual([row]);
            expect(await at.device.listRunStates()).toEqual([row]);
            expect((await at.save.getMissions()).map(doc => doc.status)).toEqual(at.jobs.map(() => 'claimed'));
            const after = await at.save.getProfile();
            const sum = (of: (job: Mission) => number) => at.jobs.reduce((total, job) => total + of(job), 0);
            expect(after.rankPoints - before.rankPoints).toBe(sum(job => job.reward.rp));
            // The rank-ups pay on top of the jobs
            expect(after.money - before.money).toBeGreaterThanOrEqual(sum(job => job.reward.money));
            expect(after.storyFlags['whismur_arc_done']).toBe(true);
            expect(await at.held('max_elixir')).toBeGreaterThanOrEqual(1);
            expect(at.crashReports.wheres()).toEqual([]);

            // Home again, there is nothing more to turn in: the board alone
            expect(await at.enter()).toEqual(['board', 'resume']);
            expect((await at.save.getProfile()).money).toBe(after.money);
        });

        it('Later keeps the saved run, and the entry goes on', async () => {
            const at = await arrive(row, { party });
            expect(await at.enter()).toEqual([...PAID, 'later steps']);
            expect(at.resumed).toEqual([]);
            expect(await at.device.listRunStates()).toEqual([row]);
        });
    });
});

/**
 * An SOS from before the wallet went down with the team takes the purse when
 * it runs out (`sos-wallet.ts`). It is settled first, or a job turned in on
 * the same visit would pay into a purse about to be emptied.
 */
it('an old SOS that ran out takes its loss before the jobs pay, not out of them', async () => {
    const old: PmdRunState = { ...RELEASED_EXPEDITION_ROW, status: 'awaiting-rescue', rescueJobId: 5, collapseSettlementId: 'old-sos' };
    const at = await arrive(old, { mine: [{ id: 5, status: 'expired' } as RescueJob] });

    // Its row is settled, so no board follows
    expect(await at.enter()).toEqual([...PAID.slice(0, -1), 'later steps']);

    expect(await at.device.listRunStates()).toEqual([]);
    expect(at.crashReports.wheres()).toEqual([]);
    const { money } = await at.save.getProfile();
    expect(money).toBeGreaterThanOrEqual(DAILY.reward.money + QUEST.reward.money);
    expect(money).toBeLessThan(MONEY);
});
