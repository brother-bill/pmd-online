import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { EggService } from '../../../services/egg.service';
import { DungeonSpawnTablesService } from '../../../../dungeon/services/dungeon-spawn-tables.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../../core/services/database/database.service';
import { RescueService } from '../../../../dungeon/services/rescue.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { RewardSceneService } from '../../../../story/services/reward-scene.service';
import { StoryQuestService } from '../../../../story/services/story-quest.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { getStoryQuest, storyQuestToMission } from '../../../../story/config/story-quests';
import { claimRewardScene, dailyThanksKey } from '../../../../dungeon/lib/missions/claim-reward-scene';
import { boardDust } from '../../../lib/missions/board-dust';
import { boardRecruit } from '../../../lib/missions/board-recruit';
import { BoardRecruitOfferService } from '../../../services/mission-turn-in/board-recruit-offer.service';
import { MissionPayoutService } from '../../../services/mission-turn-in/mission-payout.service';

// The board's EventBus extends Phaser's emitter (see the board's own spec)
vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * A board claim around the reward scene (owner brief 2026-10-13): the
 * claim still pays — once — through `settleClaim`, and only THEN closes the
 * board and hands the scene what it paid. The scene grants nothing.
 */

const PROFILE = {
    money: 0,
    rankPoints: 0,
    storyFlags: {} as Record<string, boolean>,
    story: { beats: {} as Record<string, boolean> },
};

function doc(mission: Mission): PmdMissionDoc {
    return {
        id: mission.id,
        // As `acceptMission` stamps it: a board date for a daily posting
        // only, on the game day the stubbed clock says it is.
        boardDate: mission.id.startsWith('daily-') ? '2026-10-13' : '',
        missionJson: mission,
        status: 'completed',
        progress: {},
        acceptedAt: '2026-10-13T08:00:00.000Z',
    } as unknown as PmdMissionDoc;
}

describe('BulletinBoardDialogComponent — claiming into the reward scene', () => {
    let order: string[];
    let statusAccepted: boolean;
    const close = vi.fn();
    const play = vi.fn();
    const claimMissionReward = vi.fn();
    const grant = vi.fn();

    beforeEach(async () => {
        order = [];
        statusAccepted = true;
        for (const spy of [close, play, claimMissionReward, grant]) spy.mockReset();
        close.mockImplementation(() => void order.push('close'));
        play.mockImplementation(async () => {
            order.push('scene');
            return { granted: true, accepted: [] };
        });
        // The ledger's word: a job it no longer holds as completed pays nothing.
        claimMissionReward.mockImplementation(async () => {
            if (!statusAccepted) return null;
            order.push('pay');
            return { claimed: true, crossed: [] };
        });
        grant.mockImplementation(async () => void order.push('item'));

        await TestBed.configureTestingModule({
            imports: [BulletinBoardDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close } },
                // The board's Egg reads (doc 91 §3), held still: no waiting
                // Egg, and empty spawn tables, so a board never starts the
                // tables' lazy chunk here (its own spec drives both).
                { provide: EggService, useValue: { waiting: async () => null, receive: async () => 'bag' } },
                { provide: DungeonSpawnTablesService, useValue: { tables: () => null, load: async () => ({}) } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => PROFILE,
                        getMissions: async () => [],
                        expireBoardMissions: async () => [],
                        setStoryFlag: async () => undefined,
                        setMissionStatus: async () => {
                            // The pay-once bound: the first flip wins
                            const ok = statusAccepted;
                            statusAccepted = false;
                            return ok;
                        },
                        claimMissionReward,
                        clearMissionClaimReceipts: async () => undefined,
                        mutateProfile: async () => null,
                    },
                },
                {
                    provide: SyncService,
                    useValue: { markDirty: vi.fn(), completeBoardMission: vi.fn(async () => ({ kind: 'unsent' })) },
                },
                { provide: DialogService, useValue: { open: vi.fn() } },
                { provide: ItemGrantService, useValue: { grant, drain: vi.fn(async () => undefined) } },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => ({ clearedIds: [], highestUnlockedIndex: 1 }),
                    },
                },
                {
                    provide: RescueService,
                    useValue: { listOpen: async () => [], listMine: async () => [] },
                },
                { provide: GuildRollService, useValue: { myGuild: () => null, loadMine: async () => undefined } },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                {
                    provide: StoryStateService,
                    useValue: {
                        hasBeat: async () => false,
                        markBeat: async () => undefined,
                        // A quest outro's names (`StoryQuestService.lineParams`).
                        peekCast: async () => null,
                        storyParams: async () => ({ nib: 'Nib' }),
                    },
                },
                {
                    provide: ProgressService,
                    useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isCleared: () => false },
                },
                { provide: RewardSceneService, useValue: { play } },
                { provide: TownRecordsService, useValue: { seeded: async () => ({}) } },
                {
                    provide: ServerClock,
                    useValue: { gameDay: () => '2026-10-13', now: () => new Date('2026-10-13T16:00:00Z') },
                },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            ],
        }).compileComponents();
    });

    function claim(target: PmdMissionDoc): Promise<void> {
        const board = TestBed.createComponent(BulletinBoardDialogComponent).componentInstance;
        return board['claim'](target);
    }

    const quest = getStoryQuest('whismur-lost-sibling')!;

    it('pays first, then closes the board and plays the scene for what was paid', async () => {
        const mission = storyQuestToMission(quest);
        await claim(doc(mission));

        expect(order).toEqual(['item', 'pay', 'close', 'scene']);
        expect(play).toHaveBeenCalledTimes(1);
        expect(play).toHaveBeenCalledWith(claimRewardScene(mission, quest.outro));
        // Presentation only: the scene is handed no grant to make
        expect(play.mock.calls[0][0].grant).toBeUndefined();
    });

    it('records the quest\'s claim (its flags and beat) through StoryQuestService, before the scene', async () => {
        const recordClaim = vi
            .spyOn(TestBed.inject(StoryQuestService), 'recordClaim')
            .mockImplementation(async () => void order.push('record'));

        await claim(doc(storyQuestToMission(quest)));

        expect(recordClaim).toHaveBeenCalledExactlyOnceWith(quest);
        expect(order).toEqual(['item', 'pay', 'record', 'close', 'scene']);
    });

    it('a double press pays and plays once', async () => {
        const target = doc(storyQuestToMission(quest));
        const board = TestBed.createComponent(BulletinBoardDialogComponent).componentInstance;
        await Promise.all([board['claim'](target), board['claim'](target)]);

        expect(claimMissionReward).toHaveBeenCalledTimes(1);
        expect(play).toHaveBeenCalledTimes(1);
    });

    it('a claim refused by the ledger plays nothing', async () => {
        statusAccepted = false;
        await claim(doc(storyQuestToMission(quest)));

        expect(order).not.toContain('pay');
        expect(play).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });

    it("a daily job closes the board and plays its client's thank-you and handout, as the arrival does (owner 2026-12-19)", async () => {
        const mission: Mission = { ...storyQuestToMission(quest), id: 'daily-1', kind: 'daily' };
        await claim(doc(mission));

        expect(claimMissionReward).toHaveBeenCalledTimes(1);
        expect(order).toEqual(['item', 'pay', 'close', 'scene']);
        const scene = play.mock.calls[0][0];
        expect(scene.thankers[0]).toEqual({ species: mission.client, lines: [{ key: dailyThanksKey('daily-1') }] });
        expect(scene.narration).toBeUndefined();
        expect(scene.rewards).toEqual(claimRewardScene(mission).rewards);
        expect(scene.rewards.length).toBeGreaterThan(0);
    });

    it("a top-rank daily job hands over the type Dust it paid (doc 88 §5)", async () => {
        const base: Mission = { ...storyQuestToMission(quest), id: 'daily-d', kind: 'daily', type: 'find-item', client: 'Wooper', difficulty: 5 };
        let mission = base;
        for (let i = 0; boardDust(mission) === null; i++) mission = { ...base, id: `daily-d${i}` };
        const dust = boardDust(mission)!;

        await claim(doc(mission));

        expect(grant).toHaveBeenCalledWith({ id: `mission:${mission.id}:exclusive`, itemId: dust, source: 'mission' });
        expect(play.mock.calls[0][0].rewards).toEqual(claimRewardScene(mission, undefined, undefined, { dust }).rewards);
        expect(play.mock.calls[0][0].rewards).toContainEqual({ kind: 'item', itemId: dust });
    });

    it('a daily rescue whose "???" is its client: the client asks to join after the scene and the rank-ups (owner 2026-12-21)', async () => {
        const base: Mission = { ...storyQuestToMission(quest), id: 'daily-r', kind: 'daily', type: 'rescue', target: 'Togepi' };
        let mission = base;
        for (let i = 0; boardRecruit(mission) === null; i++) mission = { ...base, id: `daily-r${i}` };
        const ask = vi.fn(async () => {
            order.push('recruit-ask');
            return 'declined' as const;
        });
        TestBed.overrideProvider(BoardRecruitOfferService, { useValue: { ask } });
        vi.spyOn(TestBed.inject(MissionPayoutService), 'showRankUps').mockImplementation(async () => void order.push('rank-ups'));

        await claim(doc(mission));

        await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
        expect(ask).toHaveBeenCalledWith(expect.objectContaining({ missionId: mission.id, species: 'Togepi' }));
        expect(order).toEqual(['item', 'pay', 'close', 'scene', 'rank-ups', 'recruit-ask']);
    });

    it('a daily job with no rescued client asks nothing', async () => {
        const ask = vi.fn();
        TestBed.overrideProvider(BoardRecruitOfferService, { useValue: { ask } });
        await claim(doc({ ...storyQuestToMission(quest), id: 'daily-1', kind: 'daily' }));
        await vi.waitFor(() => expect(order).toContain('scene'));
        expect(ask).not.toHaveBeenCalled();
    });

    it('a daily job records no story claim', async () => {
        const recordClaim = vi.spyOn(TestBed.inject(StoryQuestService), 'recordClaim');

        await claim(doc({ ...storyQuestToMission(quest), id: 'daily-1', kind: 'daily' }));

        expect(claimMissionReward).toHaveBeenCalledTimes(1);
        expect(recordClaim).not.toHaveBeenCalled();
    });
});
