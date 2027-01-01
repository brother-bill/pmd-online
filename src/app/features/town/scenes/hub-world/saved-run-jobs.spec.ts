import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission, PmdSaveBlob, RescueJob } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { RELEASED_EXPEDITION_ROW, RELEASED_PIT_ROW } from '../../../../../testing/parked-rows.fixture';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import type { PmdMissionDoc, PmdRunState } from '../../../../core/services/database/database.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { holdsJobPlace } from '../../../../shared/lib/mission-ledger/rescue-mission-ids';
import type { RunMission } from '../../../../shared/lib/mission-ledger/run-missions';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { DungeonRunService, type RunResume } from '../../../dungeon/services/dungeon-run.service';
import { RescueCodeService } from '../../../dungeon/services/rescue-code.service';
import { rescueJobToMission } from '../../../dungeon/services/rescue.service';
import { MissionPlanAnswerService } from '../../../multiplayer/services/mission-plan-answer';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { BagExtrasService } from '../../services/bag-extras.service';
import { EggService } from '../../services/egg.service';
import { MissionPayoutService } from '../../services/mission-turn-in/mission-payout.service';

/**
 * Jobs beside a saved run (owner, 2026-12-27): any saved run, a Pit run above
 * all, refused every job on every board. Now only a job in the saved run's
 * own dungeon is refused. Here every kind of job is taken, played, finished
 * and turned in with a run saved elsewhere, and that run is then resumed as
 * it was left, with none of those jobs in it.
 *
 * Over the real save, job services, run service and the scenes' own methods
 * on stand-ins; the rows are a released build's (`parked-rows.fixture.ts`).
 */

const FALLEN = { dungeonId: 'thunderwave-cave', floorNumber: 2, runSeed: 0x13572468 };
const DAILY: Mission = {
    id: 'saved-run-daily-1', kind: 'daily', type: 'find-item', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Azurill', target: 'oran_berry', difficulty: 2, reward: { money: 100, rp: 1 },
};
const QUEST = getStoryQuest('whismur-frosty-echo')!;
const BOARD_RESCUE: RescueJob = {
    id: 9234, dungeonId: 'mt-thunder', dungeonIndex: getDungeonById('mt-thunder')!.index, floor: 2, seed: '77',
    teamName: 'Wanderers', leaderSpecies: 'Metapod', status: 'claimed', createdAt: '2026-12-26',
};

const ROWS: readonly [string, PmdRunState][] = [
    ['a Pit run on B1050F', RELEASED_PIT_ROW],
    ['an expedition', RELEASED_EXPEDITION_ROW],
];

type Method = (...args: unknown[]) => unknown;
const hubMethod = (name: string) => (HubWorldScene.prototype as unknown as Record<string, Method>)[name];
const sceneMethod = (name: string) => (DungeonScene.prototype as unknown as Record<string, Method>)[name];

/** Sit down at a device: a page load over what its database holds. */
async function open(device: FakeDatabaseService, parked: readonly PmdRunState[] = []) {
    Object.assign(device, { progressChanges: () => NEVER });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            new FakePartyGoods().provider(),
            { provide: DatabaseService, useValue: device },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: vi.fn(() => ({ closed: of(undefined) })) } },
            { provide: EggService, useValue: { receive: async () => 'bag' } },
        ],
    });
    vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
    for (const row of parked) await device.store['pmdRunState'].insert(structuredClone(row) as unknown as Record<string, unknown>);
    const progress = await device.getProgress();
    if (progress.highestUnlockedIndex < 104) {
        await device.store['pmdProgress'].upsert({ ...progress, highestUnlockedIndex: 104 } as unknown as Record<string, unknown>);
    }
    const save = TestBed.inject(SaveService);
    return { save, run: TestBed.inject(DungeonRunService), codes: TestBed.inject(RescueCodeService) };
}

type Device = Awaited<ReturnType<typeof open>>;

/** An SOS code for `dungeonId`, read back as the player who types it does. */
function sosReading(codes: RescueCodeService, dungeonId = FALLEN.dungeonId) {
    const reading = codes.read(codes.sosCodeFor({ ...FALLEN, dungeonId }, 'Lucario')!);
    if (!reading.ok) throw new Error('unreadable');
    return reading;
}

/** Take one of each kind, by the services the boards and the gate use. */
async function takeEveryKind({ save, codes }: Device): Promise<Mission[]> {
    expect(await save.acceptMission(DAILY)).toBe('accepted');
    expect(await TestBed.inject(StoryQuestService).accept(QUEST)).toBe('accepted');
    expect(await save.acceptMission(rescueJobToMission(BOARD_RESCUE))).toBe('accepted');
    expect(await codes.acceptSosCode(sosReading(codes))).toBe('accepted');
    const docs = await save.getMissions();
    expect(docs.filter(holdsJobPlace)).toHaveLength(4);
    return docs.map(doc => doc.missionJson as unknown as Mission);
}

/** The dungeon scene, as far as a run's jobs go. */
function dungeon({ save, run }: Device) {
    const store = TestBed.inject(DungeonTurnStore);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, saveService: save, townRecords: { dungeonClears: async () => 0 }, dungeonTurnStore: store,
        trans: { instant: (key: string) => key },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        session: { isActive: () => false },
        sharedMissionsDone: new Set<string>(),
        settleShortcutWord: async () => undefined,
        withdrawRequestLeave: () => undefined,
        requestLeaveOffer: { queue: () => undefined },
    }) as unknown as { activeMissions: RunMission<PmdMissionDoc>[] };
    return {
        /** What the first floor of the run in play stages. */
        jobs: async () => {
            await sceneMethod('loadActiveMissions').call(scene);
            return scene.activeMissions.map(({ mission }) => mission.id);
        },
        pickUp: (itemKey: string) => sceneMethod('onItemPickedUp').call(scene, { x: 1, y: 1, itemKey, count: 1 }),
    };
}

/** Play `mission` in its own dungeon to its end, and turn it in. */
async function playAndTurnIn(device: Device, mission: Mission): Promise<void> {
    const { save, run } = device;
    const before = (await save.getProfile()).rankPoints;
    run.startRun(getDungeonById(mission.dungeonId)!, 11);
    const visit = dungeon(device);
    expect(await visit.jobs()).toEqual([mission.id]);
    if (mission.type === 'find-item') {
        visit.pickUp(mission.target!);
        await vi.waitFor(async () => expect((await save.getMissions()).find(doc => doc.id === mission.id)?.progress['found']).toBe(true));
    }
    expect(await save.completeMission(mission.id, { found: true })).toBe(true);
    run.endRun();
    const paid = await TestBed.inject(MissionPayoutService).pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, via: 'board' });
    expect(paid).not.toBeNull();
    expect((await save.getProfile()).rankPoints).toBe(before + mission.reward.rp);
}

/** Resume the saved run from the board in town, and what the dungeon is handed. */
async function resume({ save, run }: Device, party = false) {
    const armed = vi.spyOn(run, 'setResume');
    const sent: RunStartPayload[] = [];
    const answer = TestBed.inject(MissionPlanAnswerService);
    vi.spyOn(answer, 'isCleared').mockResolvedValue(true);
    const db = TestBed.inject(DatabaseService);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        run, db, save, townRecords: { dungeonClears: async () => 0 },
        missionPlanAnswer: answer,
        auth: { accountVersion: 1 },
        session: {
            isActive: () => party,
            hasCompany: () => party,
            supportsPitOrder: () => true,
            supportsPartyVotes: () => false,
            collectMissionOffers: async (_dungeonId: string, mine: Mission[]) =>
                ({ offers: [{ peerId: 'me', missions: mine }], membersCleared: true, floorOffers: [] }),
            broadcastRunStart: (dungeonId: string, runSeed: number, extras: object) => sent.push({ dungeonId, runSeed, ...extras }),
        },
        bagExtras: TestBed.inject(BagExtrasService),
        rejoin: { partyInRun: async () => null },
        scene: { isActive: () => true },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        storyDirector: { bossBeatAt: async () => null },
        storyClock: { gameDay: () => '2027-01-05' },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        pitPartyReady: async () => true,
        settleFloorBoosts: async () => undefined,
        settleTrialPaid: async () => undefined,
        signalCarriedRescues: () => undefined,
        storyText: (key: string) => key,
        sayStory: async () => ({}),
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, ReturnType<typeof vi.fn>>;
    const [row] = await db.listRunStates();
    hubMethod('resumeParkedRun').call(hub, row);
    await vi.waitFor(() => expect(hub['changeScene']).toHaveBeenCalledOnce());
    return { resume: armed.mock.calls[0][0] as RunResume, sent };
}

/** The run comes back as the row left it: floor, seed, bag, Poké, team, moves and coats. */
function expectAsLeft(run: DungeonRunService, armed: RunResume, row: PmdRunState): void {
    expect(armed).toMatchObject({
        floor: row.floorNumber, belly: row.belly, inventory: row.inventory, money: row.money,
        party: row.party, turnCount: row.turnCount, coatSalt: row.coatSalt,
    });
    expect(armed.pitParty).toEqual(row.pitParty);
    expect(run.runSeed()).toBe(row.runSeed);
    expect(run.isPit()).toBe(row.dungeonId === PIT_ID);
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe.each(ROWS)('jobs with %s saved', (_name, row) => {
    it('every kind is taken, played, finished and turned in, and the saved run then comes back as it was left', async () => {
        const device = new FakeDatabaseService();
        const at = await open(device, [row]);

        const jobs = await takeEveryKind(at);
        for (const mission of jobs) await playAndTurnIn(at, mission);

        expect((await at.save.getMissions()).map(doc => doc.status)).toEqual(jobs.map(() => 'claimed'));
        expect((await at.save.getMissions()).filter(holdsJobPlace)).toEqual([]);
        // Nothing on the way wrote to the saved run
        expect(await device.listRunStates()).toEqual([row]);
        expectAsLeft(at.run, (await resume(at)).resume, row);
    });

    it.each([false, true])('a job taken meanwhile and still open is neither staged, credited nor lost by the resumed run (party: %s)', async party => {
        const device = new FakeDatabaseService();
        const at = await open(device, [row]);
        const taken = await takeEveryKind(at);

        const { sent } = await resume(at, party);
        // The Pit loads no jobs at all (`initTurnSystem`); an expedition loads its own dungeon's
        if (!at.run.isPit()) {
            const visit = dungeon(at);
            expect(await visit.jobs()).toEqual([]);
            visit.pickUp('oran_berry');
            visit.pickUp('sitrus_berry');
        }
        // The party is told of none of them, at the start or on a late join
        expect(sent).toHaveLength(party ? 1 : 0);
        for (const word of [...sent, at.run.describeForParty(row.floorNumber)!]) {
            expect(word.missionPlan?.entries ?? []).toEqual([]);
            expect(word.missions ?? []).toEqual([]);
        }
        const docs = await at.save.getMissions();
        expect(docs.map(doc => doc.id)).toEqual(taken.map(mission => mission.id));
        expect(docs.every(doc => doc.status === 'accepted' && Object.keys(doc.progress).length === 0)).toBe(true);
    });

    it('a cloud restore brings the saved run and the job back together, and the rule holds after it', async () => {
        const from = new FakeDatabaseService();
        const at = await open(from, [row]);
        expect(await at.save.acceptMission(DAILY)).toBe('accepted');
        const blob = structuredClone(await TestBed.inject(SyncService).buildSaveBlob()) as PmdSaveBlob;

        const to = new FakeDatabaseService();
        const there = await open(to);
        await there.save.importBlob(blob);

        const [restored] = await to.listRunStates();
        expect(restored).toMatchObject({ dungeonId: row.dungeonId, floorNumber: row.floorNumber, runSeed: row.runSeed, money: row.money, inventory: row.inventory });
        expect((await there.save.getMissions()).map(doc => [doc.id, doc.status])).toEqual([[DAILY.id, 'accepted']]);
        expect(await there.save.acceptMission({ ...DAILY, id: 'saved-run-daily-2' })).toBe('accepted');
        expect(await there.save.acceptMission({ ...DAILY, id: 'saved-run-daily-3', dungeonId: row.dungeonId })).toBe('expedition');
        await there.save.abandonMission('saved-run-daily-2');
        await playAndTurnIn(there, DAILY);
        expect((await to.listRunStates())[0]).toEqual(restored);
    });
});

describe('a job in the saved run\'s own dungeon', () => {
    const own = RELEASED_EXPEDITION_ROW.dungeonId;
    const story = getStoryQuest('torchic-blaze-walk')!;

    // By code, a team waiting for a rescue is the first thing said (`teamAwaitingRescue`)
    it.each([
        ['saved', RELEASED_EXPEDITION_ROW, 'expedition'],
        ['waiting for a rescue', { ...RELEASED_EXPEDITION_ROW, status: 'awaiting-rescue' as const, rescueJobId: 5 }, 'sos'],
    ])('is refused, whichever kind it is, while that run is %s; a daily job and a quest elsewhere are taken', async (_how, row, byCode) => {
        const at = await open(new FakeDatabaseService(), [row, RELEASED_PIT_ROW]);

        expect(storyQuestToMission(story).dungeonId).toBe(own);
        expect(await at.save.acceptMission({ ...DAILY, dungeonId: own })).toBe('expedition');
        expect(await TestBed.inject(StoryQuestService).accept(story)).toBe('expedition');
        expect(await at.save.acceptMission(rescueJobToMission({ ...BOARD_RESCUE, dungeonId: own }))).toBe('expedition');
        expect(await at.codes.acceptSosCode(sosReading(at.codes, own))).toBe(byCode);
        expect(await at.save.getMissions()).toEqual([]);

        expect(await at.save.acceptMission(DAILY)).toBe('accepted');
        expect(await TestBed.inject(StoryQuestService).accept(QUEST)).toBe('accepted');
        expect(await at.codes.acceptSosCode(sosReading(at.codes))).toBe(byCode === 'sos' ? 'sos' : 'accepted');
    });
});

describe('jobs beside a saved run, with a limit for each stack in the bag (doc 104)', () => {
    const SEED = 'reviver_seed';
    const inBag = async ({ save }: Device, itemId: string) => (await save.getBag()).reduce((sum, row) => sum + (row.itemId === itemId ? row.qty : 0), 0);
    const inStorage = async ({ save }: Device, itemId: string) => (await save.getStorage()).reduce((sum, row) => sum + (row.itemId === itemId ? row.qty + row.lockedQty : 0), 0);

    it.each(ROWS)('%s: a resumed Pit run leaves the town bag in town, any other takes one stack in with its own', async (_name, row) => {
        const at = await open(new FakeDatabaseService(), [row]);
        expect(BALANCE.bagLimits.enabled).toBe(true);
        await at.save.addToBag(SEED, 25);
        expect(await at.save.acceptMission(DAILY)).toBe('accepted');

        const { resume: armed } = await resume(at);

        // The run has what it was left with, to the copy
        expect(armed.inventory).toEqual(row.inventory);
        // Its own two seeds count toward the expedition's stack of ten
        const stays = row.dungeonId === PIT_ID ? 25 : bagLimitFor(SEED)! - 2;
        expect([await inBag(at, SEED), await inStorage(at, SEED)]).toEqual([stays, 25 - stays]);
    });

    it('a keepsake handed over to a full bag is in storage, once, and nothing in the bag gives way', async () => {
        const at = await open(new FakeDatabaseService(), [RELEASED_PIT_ROW]);
        const cap = await at.save.getBagCap();
        expect(await at.save.addToBag(SEED, cap * bagLimitFor(SEED)!)).toBe(true);
        const quest = getStoryQuest('return-ribbon')!;

        expect(await TestBed.inject(StoryQuestService).accept(quest)).toBe('accepted');

        expect([await inBag(at, SEED), await inStorage(at, SEED)]).toEqual([cap * bagLimitFor(SEED)!, 0]);
        expect([await inBag(at, quest.handsOver!), await inStorage(at, quest.handsOver!)]).toEqual([0, 1]);
    });
});
