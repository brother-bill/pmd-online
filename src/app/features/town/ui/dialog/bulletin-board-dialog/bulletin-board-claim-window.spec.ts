import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../../testing/es-pack';
import { vi } from 'vitest';
import { MARKET_CONFIG, boardEgg, generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import type { BoardCompletionOutcome } from '../../../../../core/services/sync/board-completion';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../../core/services/database/database.service';
import { RescueService } from '../../../../dungeon/services/rescue.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { fakeTownRecords } from '../../../../../../testing/fake-town-records';
import { RewardSceneService } from '../../../../story/services/reward-scene.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { boardTreasure } from '../../../../../shared/lib/items/board-treasure';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { DungeonSpawnTablesService, type DungeonSpawnTables } from '../../../../dungeon/services/dungeon-spawn-tables.service';
import { DUNGEON_SPAWN_TABLES } from '../../../../dungeon/config/dungeon-spawn-tables.generated';
import { EggService, type EggReceipt } from '../../../services/egg.service';
import type { PmdEgg } from '../../../../../shared/lib/records/egg-records';
import { noticeEgg } from '../../../lib/eggs/board-egg';
import { boardRecruit } from '../../../lib/missions/board-recruit';
import { BoardRecruitOfferService } from '../../../services/mission-turn-in/board-recruit-offer.service';

// The board's EventBus extends Phaser's emitter (see the board's own spec)
vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * A daily board job turned in against api-time's claim window (api-time
 * #549): `POST /pmd/board/complete` accepts only today's game day and
 * yesterday's and answers 400 otherwise. Before, the client paid money and
 * RP for a job turned in on D+2 while the server refused the vault credit
 * in silence, and the completion call's answer was never read.
 *
 * The translation stub echoes the key with its params, so a notice names
 * exactly which line the player was shown.
 */

const PROFILE = {
    money: 0,
    rankPoints: 0,
    storyFlags: {} as Record<string, boolean>,
    story: { beats: {} as Record<string, boolean> },
};

const TODAY = '2026-11-10';
const YESTERDAY = '2026-11-09';
const TWO_DAYS_AGO = '2026-11-08';
const TOMORROW = '2026-11-11';

/** A real posting from `boardDate`'s board, accepted and finished. */
function job(boardDate: string, pick: (board: Mission[]) => Mission = board => board[0]): PmdMissionDoc {
    const mission = pick(generateDailyBoard(boardDate));
    return {
        id: mission.id,
        boardDate,
        missionJson: mission,
        status: 'completed',
        progress: {},
        acceptedAt: `${boardDate}T12:00:00.000Z`,
    } as unknown as PmdMissionDoc;
}

describe('BulletinBoardDialogComponent — turning in against the claim window', () => {
    let completion: BoardCompletionOutcome;
    let expiring: PmdMissionDoc[];
    const completeBoardMission = vi.fn();
    const claimMissionReward = vi.fn();
    const grant = vi.fn();
    const abandonMission = vi.fn();
    const setMissionStatus = vi.fn();
    const expireBoardMissions = vi.fn();
    /** The spawn tables, as `DungeonSpawnTablesService` holds them once loaded. */
    const spawnTables = signal<DungeonSpawnTables | null>(null);
    let loadTables: () => Promise<DungeonSpawnTables>;
    /** The Egg the player already holds, and what handing one over answers. */
    let heldEgg: PmdEgg | null;
    /** What `SaveService.getMissions` answers; empty unless a test seeds it. */
    let ledger: PmdMissionDoc[];
    const addToRoster = vi.fn(async (species: string) => ({ id: 'x', species }));
    const receiveEgg = vi.fn();

    beforeEach(async () => {
        completion = { kind: 'recorded', credited: true };
        expiring = [];
        spawnTables.set(null);
        loadTables = async () => {
            spawnTables.set(DUNGEON_SPAWN_TABLES);
            return DUNGEON_SPAWN_TABLES;
        };
        heldEgg = null;
        ledger = [];
        addToRoster.mockClear();
        for (const spy of [completeBoardMission, claimMissionReward, grant, abandonMission, setMissionStatus, expireBoardMissions, receiveEgg]) {
            spy.mockReset();
        }
        completeBoardMission.mockImplementation(async () => completion);
        claimMissionReward.mockResolvedValue({ claimed: true, crossed: [] });
        setMissionStatus.mockResolvedValue(true);
        receiveEgg.mockResolvedValue('bag' satisfies EggReceipt);
        expireBoardMissions.mockImplementation(async () => {
            const gone = expiring;
            expiring = [];
            return gone;
        });

        await TestBed.configureTestingModule({
            imports: [BulletinBoardDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => PROFILE,
                        getMissions: async () => ledger,
                        getRoster: async () => [],
                        canAddToRoster: async () => true,
                        addToRoster,
                        expireBoardMissions,
                        abandonMission,
                        setMissionStatus,
                        claimMissionReward,
                        clearMissionClaimReceipts: async () => undefined,
                        mutateProfile: async () => null,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn(), completeBoardMission } },
                { provide: DialogService, useValue: { open: vi.fn() } },
                { provide: ItemGrantService, useValue: { grant, drain: vi.fn(async () => undefined) } },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        // Every dungeon cleared: the whole board is within this team's story.
                        getProgress: async () => ({ clearedIds: DUNGEON_REGISTRY.map(def => def.id), highestUnlockedIndex: 1 }),
                    },
                },
                { provide: RescueService, useValue: { listOpen: async () => [], listMine: async () => [] } },
                // Signed out as far as the board's own rescue reads go: the sync stub
                // stands in for the account's half of a turn-in.
                { provide: GuildRollService, useValue: { myGuild: () => null, loadMine: async () => undefined } },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, user: () => null } },
                { provide: StoryStateService, useValue: { hasBeat: async () => false, markBeat: async () => undefined } },
                { provide: ProgressService, useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isCleared: () => false } },
                { provide: RewardSceneService, useValue: { play: vi.fn(async () => ({ granted: true, accepted: [] })) } },
                fakeTownRecords(),
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                {
                    provide: ServerClock,
                    useValue: { gameDay: () => TODAY, now: () => new Date(`${TODAY}T16:00:00Z`) },
                },
                { provide: DungeonSpawnTablesService, useValue: { tables: spawnTables.asReadonly(), load: () => loadTables() } },
                { provide: EggService, useValue: { waiting: async () => heldEgg, receive: receiveEgg } },
            ],
        }).compileComponents();
    });

    async function board(): Promise<BulletinBoardDialogComponent> {
        const instance = TestBed.createComponent(BulletinBoardDialogComponent).componentInstance;
        // Let the constructor's own refresh settle before the test acts.
        await new Promise(resolve => setTimeout(resolve, 0));
        return instance;
    }

    async function turnIn(target: PmdMissionDoc): Promise<string> {
        const instance = await board();
        await instance['claim'](target);
        return instance['notice']();
    }

    function vaultPoke(target: PmdMissionDoc): number {
        return Math.floor((target.missionJson as unknown as Mission).reward.money * MARKET_CONFIG.postCreditRate);
    }

    describe('inside the window', () => {
        it("today's job asks the server first, then pays once and shows the vault credit it minted", async () => {
            const target = job(TODAY, posts => posts.find(m => m.difficulty < MARKET_CONFIG.postCreditItemDifficulty)!);
            const notice = await turnIn(target);

            expect(completeBoardMission).toHaveBeenCalledWith(TODAY, target.id);
            // The server's word came before anything was paid.
            expect(completeBoardMission.mock.invocationCallOrder[0]).toBeLessThan(
                setMissionStatus.mock.invocationCallOrder[0],
            );
            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toContain(`story.board.vault-credit {"poke":${vaultPoke(target)}}`);
            expect(abandonMission).not.toHaveBeenCalled();
        });

        it('says the vault credit the server says it paid, or why it paid none, and pays the job either way', async () => {
            const target = job(TODAY, posts => posts.find(m => m.difficulty < MARKET_CONFIG.postCreditItemDifficulty)!);
            completion = { kind: 'recorded', credited: true, postCredit: { paid: 77, reason: null } };
            expect(await turnIn(target)).toContain('story.board.vault-credit {"poke":77}');

            completion = { kind: 'recorded', credited: false, postCredit: { paid: 0, reason: 'no-run' } };
            const notice = await turnIn(target);
            expect(notice).toMatch(/^story\.board\.notice\.claimed/);
            expect(notice).toContain('story.board.no-credit.no-run');
            expect(notice).not.toContain('vault-credit');
            expect(claimMissionReward).toHaveBeenCalledTimes(2);
        });

        it("names what it paid in Spanish in the payout notice, and saves the item's id", async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: esInstant } });
            const base = job(TODAY);
            const mission: Mission = { ...(base.missionJson as unknown as Mission), reward: { money: 10, rp: 5, item: 'oran_berry' } };
            const notice = await turnIn({ ...base, missionJson: mission as unknown as Record<string, unknown> });

            expect(notice).toContain('Baya Aranja');
            expect(notice).not.toContain('Oran Berry');
            const record = setMissionStatus.mock.calls[0][2] as { rewardItemIds: string[] };
            expect(record.rewardItemIds[0]).toBe('oran_berry');
            expect(JSON.stringify(record)).not.toContain('Baya');
        });

        it("yesterday's job is the day of grace: it pays, and a high-difficulty one names the item", async () => {
            const target = job(YESTERDAY, posts => posts.find(m => m.difficulty >= MARKET_CONFIG.postCreditItemDifficulty)!);
            const notice = await turnIn(target);

            expect(completeBoardMission).toHaveBeenCalledWith(YESTERDAY, target.id);
            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toContain(`story.board.vault-credit-item {"poke":${vaultPoke(target)}}`);
        });

        it('offline (no word from the server) still pays locally, with no vault credit claimed', async () => {
            completion = { kind: 'unsent' };
            const notice = await turnIn(job(TODAY));

            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toMatch(/^story\.board\.notice\.claimed/);
            expect(notice).not.toContain('vault-credit');
        });

        it('another refusal (403 unlocks not synced) pays locally as before, with no vault credit', async () => {
            completion = { kind: 'refused', status: 403 };
            const notice = await turnIn(job(TODAY));

            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).not.toContain('vault-credit');
        });
    });

    describe('a device clock a day behind', () => {
        it("a job dated after this device's today is not expired: the server is asked and it pays", async () => {
            // Unsynced, a device a day behind reads the server's today as
            // tomorrow; the server still takes that job.
            const target = job(TOMORROW);
            const notice = await turnIn(target);

            expect(completeBoardMission).toHaveBeenCalledWith(TOMORROW, target.id);
            expect(abandonMission).not.toHaveBeenCalled();
            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toMatch(/^story\.board\.notice\.claimed/);
        });
    });

    describe('while the server is asked', () => {
        /** A completion that answers only when the test says so. */
        function hangingCompletion(): (outcome: BoardCompletionOutcome) => void {
            let answer!: (outcome: BoardCompletionOutcome) => void;
            completeBoardMission.mockImplementation(
                () => new Promise<BoardCompletionOutcome>(resolve => (answer = resolve)),
            );
            return outcome => answer(outcome);
        }

        it('says the turn-in is pending, in the status region and on the row, until the answer replaces it', async () => {
            const answer = hangingCompletion();
            const target = job(TODAY);
            const fixture = TestBed.createComponent(BulletinBoardDialogComponent);
            const instance = fixture.componentInstance;
            await new Promise(resolve => setTimeout(resolve, 0));
            instance['tab'].set('accepted');
            instance['accepted'].set([target]);

            const claim = instance['claim'](target);
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();

            expect(completeBoardMission).toHaveBeenCalledTimes(1);
            expect(claimMissionReward).not.toHaveBeenCalled();
            const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')!;
            expect(status.textContent?.trim()).toBe('story.board.turn-in.pending');
            const row = instance['rows']().find(r => r.id === target.id)!;
            expect(row.action).toBe('story.board.turn-in.pending-action');
            expect(row.actionAria).toContain('story.board.turn-in.pending-aria');
            expect(row.disabled).toBe(true);
            const button = (fixture.nativeElement as HTMLElement).querySelector('li.mission button')!;
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(button.textContent?.trim()).toBe('story.board.turn-in.pending-action');

            // A second press, by the row or straight at claim(), asks nothing more.
            instance['press'](row);
            await instance['claim'](target);
            expect(completeBoardMission).toHaveBeenCalledTimes(1);

            answer({ kind: 'recorded', credited: false });
            await claim;
            fixture.detectChanges();

            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(instance['notice']()).toMatch(/^story\.board\.notice\.claimed/);
            expect(status.textContent?.trim()).toMatch(/^story\.board\.notice\.claimed/);
            expect(instance['claiming']().has(target.id)).toBe(false);
        });

        it('the status region is in the page before the pending line, so a screen reader hears it', async () => {
            const fixture = TestBed.createComponent(BulletinBoardDialogComponent);
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();

            const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
            expect(status).not.toBeNull();
            expect(status!.textContent?.trim()).toBe('');
            expect(status!.classList).toContain('idle');
        });

        it('a turn-in that pays nothing on the server\'s word still clears its pending state', async () => {
            const answer = hangingCompletion();
            const target = job(YESTERDAY);
            const instance = await board();

            const claim = instance['claim'](target);
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(instance['notice']()).toBe('story.board.turn-in.pending');

            answer({ kind: 'window-closed' });
            await claim;
            expect(instance['notice']()).toBe('story.board.expired.turn-in');
            expect(instance['claiming']().has(target.id)).toBe(false);
        });
    });

    describe('after the window', () => {
        it('a job from two days ago pays nothing, never reaches the server, and comes off the list', async () => {
            const target = job(TWO_DAYS_AGO);
            const notice = await turnIn(target);

            expect(completeBoardMission).not.toHaveBeenCalled();
            expect(grant).not.toHaveBeenCalled();
            expect(setMissionStatus).not.toHaveBeenCalled();
            expect(claimMissionReward).not.toHaveBeenCalled();
            expect(abandonMission).toHaveBeenCalledWith(target.id);
            expect(notice).toBe('story.board.expired.turn-in');
        });

        it("the server's 400 is a handled outcome: this device's clock said open, the server's did not", async () => {
            completion = { kind: 'window-closed' };
            const target = job(YESTERDAY);
            const notice = await turnIn(target);

            expect(completeBoardMission).toHaveBeenCalledTimes(1);
            expect(grant).not.toHaveBeenCalled();
            expect(setMissionStatus).not.toHaveBeenCalled();
            expect(claimMissionReward).not.toHaveBeenCalled();
            expect(abandonMission).toHaveBeenCalledWith(target.id);
            expect(notice).toBe('story.board.expired.turn-in');
        });

        it('opening the board takes expired jobs off the list and says how many went', async () => {
            expiring = [job(TWO_DAYS_AGO), job(TWO_DAYS_AGO, posts => posts[1])];
            const instance = await board();

            expect(expireBoardMissions).toHaveBeenCalledWith(TODAY);
            expect(instance['notice']()).toBe('story.board.expired.many {"count":2}');
        });

        it('one expired job reads in the singular', async () => {
            expiring = [job(TWO_DAYS_AGO)];
            const instance = await board();

            expect(instance['notice']()).toBe('story.board.expired.one');
        });
    });

    describe('a replay', () => {
        it('an already-recorded completion pays the local claim once and claims no second vault credit', async () => {
            completion = { kind: 'recorded', credited: false };
            const notice = await turnIn(job(TODAY));

            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toMatch(/^story\.board\.notice\.claimed/);
            expect(notice).not.toContain('vault-credit');
        });

        it('a double press asks the server once and pays once', async () => {
            const target = job(TODAY);
            const instance = await board();
            await Promise.all([instance['claim'](target), instance['claim'](target)]);

            expect(completeBoardMission).toHaveBeenCalledTimes(1);
            expect(claimMissionReward).toHaveBeenCalledTimes(1);
        });

        it('a replay of an older completion refused with 400 pays nothing and is not an error', async () => {
            completion = { kind: 'window-closed' };
            const target = job(YESTERDAY);
            const instance = await board();
            await expect(instance['claim'](target)).resolves.toBeUndefined();

            expect(claimMissionReward).not.toHaveBeenCalled();
            expect(instance['notice']()).toBe('story.board.expired.turn-in');
        });
    });

    describe("a top-rank notice's treasure (owner 2026-12-04)", () => {
        /** Today's 5-star notice, under the first id whose treasure roll says `wanted`. */
        function topRankJob(wanted: boolean): PmdMissionDoc {
            const base = job(TODAY, posts => ({ ...posts[0], difficulty: 5 }));
            const mission = base.missionJson as unknown as Mission;
            for (let i = 0; ; i++) {
                const id = `daily-${TODAY}-t${i}`;
                if ((boardTreasure({ ...mission, id }) !== null) === wanted) {
                    return { ...base, id, missionJson: { ...mission, id } } as unknown as PmdMissionDoc;
                }
            }
        }

        it('is owed under its own fixed grant id, and the notice names it', async () => {
            const target = topRankJob(true);
            const treasure = boardTreasure(target.missionJson as unknown as Mission)!;
            const notice = await turnIn(target);

            const treasureGrants = grant.mock.calls
                .map(([request]) => request as { id: string })
                .filter(request => request.id === `mission:${target.id}:treasure`);
            expect(treasureGrants).toEqual([{ id: `mission:${target.id}:treasure`, itemId: treasure, source: 'mission' }]);
            // Owed BEFORE the pay-once flip, like the reward item: a reload
            // between the two keeps the queued grant.
            const treasureCall = grant.mock.calls.findIndex(
                ([request]) => (request as { id: string }).id === `mission:${target.id}:treasure`,
            );
            expect(grant.mock.invocationCallOrder[treasureCall]).toBeLessThan(setMissionStatus.mock.invocationCallOrder[0]);
            expect(notice).toContain('story.board.notice.claimed-items');
            expect(notice).toContain(getItemDef(treasure)!.name);
        });

        it('pays nothing extra on a notice that carries none', async () => {
            const target = topRankJob(false);
            await turnIn(target);

            expect(grant.mock.calls.map(([request]) => (request as { id: string }).id)).not.toContain(
                `mission:${target.id}:treasure`,
            );
        });
    });
    describe('a daily rescue notice\'s "???" rescued Pokémon (board-recruit.ts)', () => {
        /** Today's first notice made a rescue of Togepi, under the first id whose "???" is the rescued Pokémon. */
        function recruitJob(): PmdMissionDoc {
            const base = job(TODAY);
            const mission: Mission = { ...(base.missionJson as unknown as Mission), type: 'rescue', target: 'Togepi' };
            for (let i = 0; ; i++) {
                const id = `daily-${TODAY}-r${i}`;
                if (boardRecruit({ ...mission, id }) !== null) {
                    return { ...base, id, missionJson: { ...mission, id } } as unknown as PmdMissionDoc;
                }
            }
        }

        it('the turn-in adds nobody and its receipt says nothing of it: the client asks afterwards (owner 2026-12-21)', async () => {
            const ask = vi.fn(async () => 'declined' as const);
            TestBed.overrideProvider(BoardRecruitOfferService, { useValue: { ask } });
            const target = recruitJob();
            ledger = [target];
            const notice = await turnIn(target);

            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(addToRoster).not.toHaveBeenCalled();
            expect(notice).not.toContain('story.board.recruit');
            expect(receiveEgg).not.toHaveBeenCalled();
            await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
            expect(ask).toHaveBeenCalledWith(expect.objectContaining({ missionId: target.id, species: 'Togepi' }));
        });

        it('shows the same "???" an Egg shows on its row, so the row does not say which', async () => {
            const target = recruitJob();
            const instance = await board();
            instance['missions'].set([target.missionJson as unknown as Mission]);
            const row = instance['rows']().find(r => r.id === target.id)!;
            expect(row.mystery).toEqual({ text: 'story.board.egg.mystery', name: 'story.board.egg.mystery-name' });
        });
    });

    describe('a daily notice\'s "???" Egg (doc 91 §3)', () => {
        /**
         * Today's first notice, under the first id `boardEgg` says `wanted`
         * for. One without carries no "???" at all: no rescued Pokémon either.
         */
        function eggJob(wanted: boolean): PmdMissionDoc {
            const base = job(TODAY);
            const mission = base.missionJson as unknown as Mission;
            for (let i = 0; ; i++) {
                const id = `daily-${TODAY}-e${i}`;
                if (boardEgg({ ...mission, id }) === wanted && boardRecruit({ ...mission, id }) === null) {
                    return { ...base, id, missionJson: { ...mission, id } } as unknown as PmdMissionDoc;
                }
            }
        }

        const missionOf = (doc: PmdMissionDoc) => doc.missionJson as unknown as Mission;

        it('is handed over under its fixed grant id, before the pay-once flip, and the receipt says so', async () => {
            const target = eggJob(true);
            const notice = await turnIn(target);

            const egg = noticeEgg(missionOf(target), DUNGEON_SPAWN_TABLES)!;
            expect(egg.id).toBe(`mission:${target.id}:egg`);
            expect(receiveEgg).toHaveBeenCalledExactlyOnceWith(egg);
            expect(receiveEgg.mock.invocationCallOrder[0]).toBeLessThan(setMissionStatus.mock.invocationCallOrder[0]);
            expect(claimMissionReward).toHaveBeenCalledTimes(1);
            expect(notice).toContain('story.board.egg.received');
            expect(notice).not.toContain('received-storage');
        });

        it('says where it went when the bag was full, and why none came when one is held', async () => {
            receiveEgg.mockResolvedValue('storage' satisfies EggReceipt);
            expect(await turnIn(eggJob(true))).toContain('story.board.egg.received-storage');

            receiveEgg.mockResolvedValue('holding' satisfies EggReceipt);
            const notice = await turnIn(eggJob(true));
            expect(notice).toContain('story.board.egg.not-received');
            // The job still pays its money and rank points.
            expect(claimMissionReward).toHaveBeenCalledTimes(2);
        });

        it('hands over nothing on a notice without one, and loads no table for it', async () => {
            const load = vi.fn(loadTables);
            loadTables = load;
            const notice = await turnIn(eggJob(false));

            expect(receiveEgg).not.toHaveBeenCalled();
            expect(notice).not.toContain('story.board.egg');
        });

        it('stops before the server or the ledger when the floor table cannot be read, so a retry still pays it', async () => {
            loadTables = () => Promise.reject(new Error('chunk failed'));
            const notice = await turnIn(eggJob(true));

            expect(notice).toBe('story.board.egg.unreadable');
            expect(completeBoardMission).not.toHaveBeenCalled();
            expect(setMissionStatus).not.toHaveBeenCalled();
            expect(claimMissionReward).not.toHaveBeenCalled();
            expect(receiveEgg).not.toHaveBeenCalled();
        });

        it('shows "???" on the row with the spoken name "Mystery reward", and the one-Egg note while one is held', async () => {
            const target = eggJob(true);
            const plain = eggJob(false);
            const fixture = TestBed.createComponent(BulletinBoardDialogComponent);
            const instance = fixture.componentInstance;
            await new Promise(resolve => setTimeout(resolve, 0));
            instance['missions'].set([missionOf(target), missionOf(plain)]);
            await instance['readEggs']();
            fixture.detectChanges();

            const rows = instance['rows']();
            const eggRow = rows.find(row => row.id === target.id)!;
            expect(eggRow.mystery).toEqual({ text: 'story.board.egg.mystery', name: 'story.board.egg.mystery-name' });
            expect(eggRow.rewardNote).toBeUndefined();
            expect(rows.find(row => row.id === plain.id)!.mystery).toBeUndefined();

            const li = (fixture.nativeElement as HTMLElement).querySelectorAll('li.mission')[0];
            expect(li.querySelector('[aria-hidden="true"]')?.textContent).toBe('story.board.egg.mystery');
            expect(li.querySelector('.sr-only')?.textContent).toBe('story.board.egg.mystery-name');

            heldEgg = { id: 'mission:old:egg' } as PmdEgg;
            await instance['readEggs']();
            expect(instance['rows']().find(row => row.id === target.id)!.rewardNote).toBe('story.board.egg.one-only');
            expect(instance['rows']().find(row => row.id === plain.id)!.rewardNote).toBeUndefined();
        });

        it('gives nothing away in Spanish either: no picture, and no name but "???"', async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: esInstant } });
            const base = missionOf(eggJob(true));
            const mission: Mission = { ...base, reward: { money: base.reward.money, rp: base.reward.rp } };
            const egg = noticeEgg(mission, DUNGEON_SPAWN_TABLES)!;
            const fixture = TestBed.createComponent(BulletinBoardDialogComponent);
            const instance = fixture.componentInstance;
            await new Promise(resolve => setTimeout(resolve, 0));
            instance['missions'].set([mission]);
            await instance['readEggs']();
            fixture.detectChanges();

            const row = instance['rows']()[0];
            expect(row.mystery).toBeDefined();
            expect(JSON.stringify(row)).not.toContain(egg.species);
            const li = (fixture.nativeElement as HTMLElement).querySelector('li.mission')!;
            expect(li.querySelectorAll('app-item-icon')).toHaveLength(row.bonus.length);
            expect(li.querySelector('.bonus:last-of-type')!.querySelector('app-item-icon')).toBeNull();
            expect(li.textContent).toContain('???');
            expect(li.textContent).not.toContain(egg.species);
            expect(li.textContent).not.toContain(esInstant('item_names.id.egg'));
        });

        it('shows no "???" until the floor tables are in, and fetches none for a board without an Egg', async () => {
            const instance = await board();
            // The day's real board, opened just now, may carry an Egg of its own.
            spawnTables.set(null);
            const load = vi.fn(loadTables);
            loadTables = load;
            instance['missions'].set([missionOf(eggJob(false))]);
            await instance['readEggs']();
            expect(load).not.toHaveBeenCalled();

            const target = eggJob(true);
            instance['missions'].set([missionOf(target)]);
            expect(instance['rows']()[0].mystery).toBeUndefined();
            await instance['readEggs']();
            expect(load).toHaveBeenCalled();
            expect(instance['rows']()[0].mystery).toBeDefined();
        });
    });
});
