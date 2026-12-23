import { TestBed } from '@angular/core/testing';
import { MARKET_CONFIG, POST_CREDIT_REASONS, boardEgg, generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import type { BoardCompletionOutcome } from '../../../../core/services/sync/board-completion';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { boardTreasure } from '../../../../shared/lib/items/board-treasure';
import { DUNGEON_SPAWN_TABLES } from '../../../dungeon/config/dungeon-spawn-tables.generated';
import { DungeonSpawnTablesService, type DungeonSpawnTables } from '../../../dungeon/services/dungeon-spawn-tables.service';
import { getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { noticeEgg } from '../../lib/eggs/board-egg';
import { boardDust } from '../../lib/missions/board-dust';
import { boardRecruit, boardRecruitLevel } from '../../lib/missions/board-recruit';
import { enInstant } from '../../../../../testing/en-pack';
import { MissionPayoutService, type MissionPayment } from './mission-payout.service';
import { MissionTurnInService, postCreditLine, postCreditPoke, type ConfirmedRescue } from './mission-turn-in.service';

const TODAY = '2026-11-10';
const YESTERDAY = '2026-11-09';
const TWO_DAYS_AGO = '2026-11-08';

function docOf(mission: Mission, boardDate?: string): PmdMissionDoc {
    return {
        id: mission.id,
        ...(boardDate ? { boardDate } : {}),
        missionJson: mission,
        status: 'completed',
        progress: {},
        acceptedAt: `${TODAY}T12:00:00.000Z`,
    } as unknown as PmdMissionDoc;
}

/** A real posting from `boardDate`'s board, accepted and finished. */
function daily(boardDate: string, pick: (board: Mission[]) => Mission = board => board[0]): PmdMissionDoc {
    return docOf(pick(generateDailyBoard(boardDate)), boardDate);
}

/** Today's first posting under an id whose notice does, or does not, carry an Egg. */
function eggJob(wanted: boolean): PmdMissionDoc {
    const mission = generateDailyBoard(TODAY)[0];
    for (let i = 0; ; i++) {
        const id = `daily-${TODAY}-e${i}`;
        if (boardEgg({ ...mission, id }) === wanted) return docOf({ ...mission, id }, TODAY);
    }
}

const RESCUE = {
    id: 'player-rescue-42', kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Team 42', target: 'Pikachu', difficulty: 1, reward: { money: 40, rp: 30, item: 'max_elixir', bonusItem: 'old_offer' },
} as Mission;

/** What a claim paid into the Post Vault, in the server's own words for it (doc 100 §6). */
describe('postCreditLine', () => {
    it('says how much a paid claim put in the vault', () => {
        expect(postCreditLine({ paid: 750, reason: null }, enInstant)).toBe(enInstant('story.board.vault-credit', { poke: 750 }));
        expect(postCreditLine({ paid: 750, reason: null }, enInstant)).toContain('750 Poké');
    });

    it('says why for every reason the contract lists, each in its own words', () => {
        const lines = POST_CREDIT_REASONS.map(reason => postCreditLine({ paid: 0, reason }, enInstant));
        for (const line of lines) {
            expect(line).toContain('No Post credit');
            expect(line).not.toContain('story.');
        }
        expect(new Set(lines).size).toBe(POST_CREDIT_REASONS.length);
    });

    it('says nothing for an older server, or for a reason this build has no words for', () => {
        expect(postCreditLine(undefined, enInstant)).toBe('');
        expect(postCreditLine({ paid: 0, reason: null }, enInstant)).toBe('');
        expect(postCreditLine({ paid: 0, reason: 'some-later-reason' }, enInstant)).toBe('');
    });
});

/** The one turn-in decision (doc 82 §6): each outcome, and what it leaves unpaid. */
describe('MissionTurnInService', () => {
    let completion: BoardCompletionOutcome;
    let payment: MissionPayment | null;
    let loadTables: () => Promise<DungeonSpawnTables>;
    const completeBoardMission = vi.fn(async () => completion);
    const abandonMission = vi.fn(async () => undefined);
    const pay = vi.fn(async () => payment);
    const recordClaim = vi.fn(async () => undefined);
    const reported = vi.fn();

    function service(): MissionTurnInService {
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { abandonMission } },
                { provide: SyncService, useValue: { completeBoardMission } },
                { provide: ServerClock, useValue: { gameDay: () => TODAY } },
                { provide: MissionPayoutService, useValue: { pay } },
                { provide: DungeonSpawnTablesService, useValue: { load: () => loadTables() } },
                { provide: StoryQuestService, useValue: { recordClaim } },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
            ],
        });
        return TestBed.inject(MissionTurnInService);
    }

    beforeEach(() => {
        completion = { kind: 'recorded', credited: false };
        payment = { itemIds: ['max_elixir'], itemNames: ['Max Elixir'], crossed: [RANK_TIERS[1]], egg: null };
        loadTables = async () => DUNGEON_SPAWN_TABLES;
        for (const spy of [completeBoardMission, abandonMission, pay, recordClaim, reported]) spy.mockClear();
    });

    afterEach(() => TestBed.resetTestingModule());

    describe('expired', () => {
        it('outside the claim window: abandons the job, never asks the server, pays nothing', async () => {
            const target = daily(TWO_DAYS_AGO);
            const asking = vi.fn();

            expect(await service().turnIn(target, { via: 'board', asking })).toEqual({ kind: 'expired' });
            expect(abandonMission).toHaveBeenCalledExactlyOnceWith(target.id);
            expect(completeBoardMission).not.toHaveBeenCalled();
            expect(asking).not.toHaveBeenCalled();
            expect(pay).not.toHaveBeenCalled();
        });

        it("on the server's window-closed: abandons the job and pays nothing", async () => {
            completion = { kind: 'window-closed' };
            const target = daily(YESTERDAY);

            expect(await service().turnIn(target, { via: 'board' })).toEqual({ kind: 'expired' });
            expect(completeBoardMission).toHaveBeenCalledExactlyOnceWith(YESTERDAY, target.id);
            expect(abandonMission).toHaveBeenCalledExactlyOnceWith(target.id);
            expect(pay).not.toHaveBeenCalled();
        });
    });

    describe('egg-unreadable', () => {
        it('stops before the server and the payout, and reports the failed table', async () => {
            loadTables = () => Promise.reject(new Error('chunk failed'));

            expect(await service().turnIn(eggJob(true), { via: 'board' })).toEqual({ kind: 'egg-unreadable' });
            expect(reported).toHaveBeenCalledOnce();
            expect(completeBoardMission).not.toHaveBeenCalled();
            expect(abandonMission).not.toHaveBeenCalled();
            expect(pay).not.toHaveBeenCalled();
        });

        it('a notice without an Egg loads no table and pays', async () => {
            const load = vi.fn(loadTables);
            loadTables = load;

            expect((await service().turnIn(eggJob(false), { via: 'board' })).kind).toBe('paid');
            expect(load).not.toHaveBeenCalled();
        });
    });

    it('already-turned-in: the ledger refused the claim, so no story claim is recorded', async () => {
        payment = null;
        const quest = getStoryQuest('whismur-lost-sibling')!;

        expect(await service().turnIn(docOf(storyQuestToMission(quest)), { via: 'board' })).toEqual({ kind: 'already-turned-in' });
        expect(recordClaim).not.toHaveBeenCalled();
    });

    describe('paid', () => {
        it('a daily job: asks the server first, then pays its Egg and treasure, and says whether the vault was credited', async () => {
            completion = { kind: 'recorded', credited: true };
            const target = eggJob(true);
            const mission = target.missionJson as unknown as Mission;
            const asking = vi.fn();

            const outcome = await service().turnIn(target, { via: 'board', asking });

            expect(asking).toHaveBeenCalledOnce();
            expect(asking.mock.invocationCallOrder[0]).toBeLessThan(completeBoardMission.mock.invocationCallOrder[0]);
            expect(completeBoardMission.mock.invocationCallOrder[0]).toBeLessThan(pay.mock.invocationCallOrder[0]);
            expect(pay).toHaveBeenCalledExactlyOnceWith(target, mission, {
                bonusItem: null,
                treasure: boardTreasure(mission),
                dust: null,
                egg: noticeEgg(mission, DUNGEON_SPAWN_TABLES),
                pointsOnly: false,
                flags: undefined,
                via: 'board',
                // The Poké the server minted into the vault, for the claim record (doc 82 §9).
                vaultPoke: Math.floor(mission.reward.money * MARKET_CONFIG.postCreditRate),
            });
            expect(postCreditPoke(mission)).toBeGreaterThan(0);
            expect(outcome).toEqual({
                kind: 'paid',
                payment,
                mission,
                vaultCredited: true,
                bonusItem: null,
                treasure: boardTreasure(mission),
                dust: null,
                quest: null,
                recruit: null,
                pointsOnly: false,
                rewardLeft: false,
                rpWithheld: false,
            });
            expect(recordClaim).not.toHaveBeenCalled();
        });

        it("a daily rescue notice whose \"???\" is the rescued Pokémon: the payout adds nobody, and the outcome carries the ask (owner 2026-12-21)", async () => {
            completion = { kind: 'recorded', credited: false };
            const base: Mission = { ...generateDailyBoard(TODAY)[0], type: 'rescue', target: 'Togepi', dungeonId: 'mt-thunder', targetFloor: 3 };
            let mission = base;
            for (let i = 0; boardRecruit(mission) === null; i++) mission = { ...base, id: `daily-${TODAY}-r${i}` };
            const target = docOf(mission, TODAY);

            const outcome = await service().turnIn(target, { via: 'board' });

            expect(pay).toHaveBeenCalledOnce();
            expect((pay.mock.calls[0] as unknown[])[2]).not.toHaveProperty('recruit');
            expect(outcome).toMatchObject({
                kind: 'paid',
                recruit: { missionId: mission.id, species: 'Togepi', level: boardRecruitLevel(mission) },
            });
        });

        it('a turn-in that did not pay carries no ask, and a plain daily job carries none', async () => {
            const base: Mission = { ...generateDailyBoard(TODAY)[0], type: 'rescue', target: 'Togepi' };
            let mission = base;
            for (let i = 0; boardRecruit(mission) === null; i++) mission = { ...base, id: `daily-${TODAY}-r${i}` };
            payment = null;
            const turnIns = service();
            expect(await turnIns.turnIn(docOf(mission, TODAY), { via: 'board' })).toEqual({ kind: 'already-turned-in' });
            payment = { itemIds: [], itemNames: [], crossed: [], egg: null };
            let plain: Mission = { ...base, type: 'find-item' };
            for (let i = 0; boardEgg(plain); i++) plain = { ...plain, id: `daily-${TODAY}-p${i}` };
            expect(await turnIns.turnIn(docOf(plain, TODAY), { via: 'board' })).toMatchObject({ kind: 'paid', recruit: null });
        });

        it("carries the server's own word on the vault credit, and records the Poké it says", async () => {
            completion = { kind: 'recorded', credited: true, postCredit: { paid: 123, reason: null } };
            const paidOne = await service().turnIn(daily(TODAY), { via: 'board' });
            expect(paidOne).toMatchObject({ kind: 'paid', vaultCredited: true, postCredit: { paid: 123, reason: null } });
            expect(pay).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ vaultPoke: 123 }));

            TestBed.resetTestingModule();
            completion = { kind: 'recorded', credited: false, postCredit: { paid: 0, reason: 'no-run' } };
            const unpaid = await service().turnIn(daily(TODAY), { via: 'board' });
            // The job itself is paid; only the vault is not.
            expect(unpaid).toMatchObject({ kind: 'paid', vaultCredited: false, postCredit: { paid: 0, reason: 'no-run' } });
            expect(pay).toHaveBeenLastCalledWith(
                expect.anything(), expect.anything(), expect.not.objectContaining({ vaultPoke: expect.anything() }),
            );
        });

        it('a daily job whose completion was a replay, refused or never sent is paid without the vault line', async () => {
            for (const answer of [
                { kind: 'recorded', credited: false },
                { kind: 'refused', status: 500 },
                { kind: 'unsent' },
            ] satisfies BoardCompletionOutcome[]) {
                completion = answer;
                const outcome = await service().turnIn(daily(TODAY), { via: 'board' });
                expect(outcome.kind === 'paid' && outcome.vaultCredited).toBe(false);
                // No vault credit, no vault Poké on the claim record.
                expect(pay).toHaveBeenLastCalledWith(
                    expect.anything(),
                    expect.anything(),
                    expect.not.objectContaining({ vaultPoke: expect.anything() }),
                );
                TestBed.resetTestingModule();
            }
        });

        it('pays and carries the treasure a top-rank notice names', async () => {
            // Today's first posting, made top-rank, under an id that draws a treasure.
            const base = { ...generateDailyBoard(TODAY)[0], difficulty: 5 };
            let mission = base;
            for (let i = 0; !boardTreasure(mission); i++) mission = { ...base, id: `daily-${TODAY}-t${i}` };
            const treasure = boardTreasure(mission)!;

            const outcome = await service().turnIn(docOf(mission, TODAY), { via: 'board' });

            expect(pay).toHaveBeenCalledWith(expect.anything(), mission, expect.objectContaining({ treasure }));
            expect(outcome.kind === 'paid' && outcome.treasure).toBe(treasure);
        });

        it('pays and carries the type Dust a top-rank notice names, and none on one that names none (doc 88 §5)', async () => {
            const base: Mission = { ...generateDailyBoard(TODAY)[0], type: 'find-item', client: 'Wooper', difficulty: 5 };
            const under = (wanted: boolean): Mission => {
                for (let i = 0; ; i++) {
                    const mission = { ...base, id: `daily-${TODAY}-d${i}` };
                    if (!boardEgg(mission) && (boardDust(mission) !== null) === wanted) return mission;
                }
            };
            const mission = under(true);
            const dust = boardDust(mission)!;
            const turnIns = service();

            const outcome = await turnIns.turnIn(docOf(mission, TODAY), { via: 'board' });
            expect(pay).toHaveBeenLastCalledWith(expect.anything(), mission, expect.objectContaining({ dust, treasure: null }));
            expect(outcome).toMatchObject({ kind: 'paid', dust });

            expect(await turnIns.turnIn(docOf(under(false), TODAY), { via: 'board' })).toMatchObject({ kind: 'paid', dust: null });
            expect(pay).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ dust: null }));
        });

        it('a story quest: its flags go in the payout\'s commit, its beat is recorded after it, and the quest comes back', async () => {
            const quest = getStoryQuest('whismur-lost-sibling')!;
            const target = docOf(storyQuestToMission(quest));

            const outcome = await service().turnIn(target, { via: 'arrival' });

            // No board date: the server is not asked.
            expect(completeBoardMission).not.toHaveBeenCalled();
            expect(pay).toHaveBeenCalledExactlyOnceWith(target, storyQuestToMission(quest), expect.objectContaining({
                flags: quest.setsFlags,
                via: 'arrival',
            }));
            expect(recordClaim).toHaveBeenCalledExactlyOnceWith(quest);
            expect(pay.mock.invocationCallOrder[0]).toBeLessThan(recordClaim.mock.invocationCallOrder[0]);
            expect(outcome).toMatchObject({ kind: 'paid', quest, vaultCredited: false });
        });

        it('a board rescue pays its confirmed terms, not the doc\'s own copy', async () => {
            const rescue: ConfirmedRescue = {
                mission: { ...RESCUE, reward: { ...RESCUE.reward, rp: 0 } },
                bonusItem: 'oran_berry',
                pointsOnly: false,
                rewardLeft: false,
                rpWithheld: true,
            };
            const target = docOf(RESCUE);

            const outcome = await service().turnIn(target, { via: 'board', rescue });

            expect(pay).toHaveBeenCalledExactlyOnceWith(target, rescue.mission, expect.objectContaining({
                bonusItem: 'oran_berry',
                pointsOnly: false,
            }));
            expect(outcome).toMatchObject({
                kind: 'paid', mission: rescue.mission, bonusItem: 'oran_berry', rpWithheld: true, pointsOnly: false,
            });
        });

        it('a board rescue without its confirmation is a caller bug, and pays nothing', async () => {
            await expect(service().turnIn(docOf(RESCUE), { via: 'board' })).rejects.toThrow(/without its confirmation/);
            expect(pay).not.toHaveBeenCalled();
        });
    });
});
