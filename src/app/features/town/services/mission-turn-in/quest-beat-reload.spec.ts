import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { EggService } from '../egg.service';
import { ArrivalTurnInService } from './arrival-turn-in.service';
import { MissionTurnInService } from './mission-turn-in.service';

/**
 * A story quest's beat (`StoryQuestDef.setsBeat`) across a reload. The beat
 * is written after the payout's status flip, so a tab closed between the two
 * leaves a claimed job no turn-in takes again. The next square entry
 * (`ArrivalTurnInService.turnInFinished`) records what is missing, once.
 *
 * Over the real save, payout, turn-in, quest and story-state services. A
 * "reload" is a fresh injector over the same in-memory database.
 */

type Device = FakeDatabaseService;

/** A page load over what `device` holds. */
function open(device: Device) {
    TestBed.resetTestingModule();
    const play = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            new FakePartyGoods().provider(),
            { provide: DatabaseService, useValue: device },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
            { provide: EggService, useValue: { receive: async () => 'bag' } },
            { provide: RewardSceneService, useValue: { play } },
        ],
    });
    const ledger = vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
    const save = TestBed.inject(SaveService);
    const status = async (id: string) => (await save.getMissions()).find(doc => doc.id === id)?.status;
    return {
        save,
        play,
        status,
        storyState: TestBed.inject(StoryStateService),
        turnIn: async (id: string) => {
            const doc = (await save.getMissions()).find(row => row.id === id)!;
            return TestBed.inject(MissionTurnInService).turnIn(doc, { via: 'board' });
        },
        enterSquare: (alive: () => boolean = () => true) =>
            TestBed.inject(ArrivalTurnInService).turnInFinished({ alive, holdWalker: () => undefined }),
        /** The unlock-ledger rows this session wrote for `beat`. */
        beatRows: (beat: string) => ledger.mock.calls.filter(([kind, id]) => kind === 'story-beat' && id === beat).length,
    };
}

async function withQuest(questId: string, status: PmdMissionDoc['status']): Promise<Device> {
    const device = new FakeDatabaseService();
    const mission = storyQuestToMission(getStoryQuest(questId)!);
    await device.store['pmdMissions'].insert({
        id: mission.id,
        boardDate: '',
        missionJson: mission,
        status,
        progress: {},
        acceptedAt: '2026-12-20T09:00:00.000Z',
    });
    return device;
}

describe.each([
    { questId: 'kecleon-messages-back', beat: 'quest.kecleon-messages', mirror: 'quest-kecleon-messages' },
    { questId: 'return-shell', beat: 'act3.return-to-sender', mirror: 'act3-return-to-sender' },
])('$questId: its beat $beat across a reload', ({ questId, beat, mirror }) => {
    const missionId = storyQuestToMission(getStoryQuest(questId)!).id;

    afterEach(() => TestBed.resetTestingModule());

    it.each([
        { dies: 'right after the status flip', kill: 'receipts' },
        { dies: 'in front of the beat itself', kill: 'beat' },
    ] as const)('a turn-in that dies $dies gets the beat on the next square entry, once', async ({ kill }) => {
        const device = await withQuest(questId, 'completed');
        const first = open(device);
        if (kill === 'receipts') vi.spyOn(first.save, 'clearMissionClaimReceipts').mockRejectedValueOnce(new Error('tab closed'));
        else vi.spyOn(first.storyState, 'markBeat').mockRejectedValueOnce(new Error('tab closed'));
        await expect(first.turnIn(missionId)).rejects.toThrow('tab closed');
        expect(await first.status(missionId)).toBe('claimed');
        expect(await first.storyState.hasBeat(beat)).toBe(false);
        expect(first.beatRows(beat)).toBe(0);
        const paid = await first.save.getProfile();

        const second = open(device);
        expect(await second.enterSquare()).toEqual([]);

        expect(await second.storyState.hasBeat(beat)).toBe(true);
        const mended = await second.save.getProfile();
        expect(mended.storyFlags[mirror]).toBe(true);
        expect(second.beatRows(beat)).toBe(1);
        // The beat only: nothing is paid or played a second time.
        expect(mended).toMatchObject({ money: paid.money, rankPoints: paid.rankPoints });
        expect(second.play).not.toHaveBeenCalled();

        const third = open(device);
        const write = vi.spyOn(third.storyState, 'markBeat');
        await third.enterSquare();
        expect(write).not.toHaveBeenCalled();
        expect(third.beatRows(beat)).toBe(0);
    });

    it('an uninterrupted turn-in leaves the next entry nothing to record', async () => {
        const device = await withQuest(questId, 'completed');
        const first = open(device);
        expect((await first.turnIn(missionId)).kind).toBe('paid');
        expect(first.beatRows(beat)).toBe(1);

        const second = open(device);
        await second.enterSquare();
        expect(second.beatRows(beat)).toBe(0);
        expect(await second.storyState.hasBeat(beat)).toBe(true);
    });

    it('a job still accepted records nothing', async () => {
        const s = open(await withQuest(questId, 'accepted'));
        await s.enterSquare();
        expect(await s.storyState.hasBeat(beat)).toBe(false);
    });

    it('a visit that is already over records nothing', async () => {
        const s = open(await withQuest(questId, 'claimed'));
        await s.enterSquare(() => false);
        expect(await s.storyState.hasBeat(beat)).toBe(false);
    });
});
