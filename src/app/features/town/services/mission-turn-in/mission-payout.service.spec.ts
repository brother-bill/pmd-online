import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { RESCUE_SHORTCUTS, type Mission } from '@singularity/pmd-contracts';
import { CraftingService } from '../../../../core/services/craft-bench/crafting.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import type { EggReceipt } from '../egg.service';
import { EggService } from '../egg.service';
import { TaughtRecipesNoticeService } from '../taught-recipes-notice.service';
import { enInstant } from '../../../../../testing/en-pack';
import { esInstant } from '../../../../../testing/es-pack';
import { useRescueShortcuts } from '../../../../../testing/rescue-shortcuts-switch';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { MissionPayoutService } from './mission-payout.service';

const mission = {
    id: 'player-rescue-7', kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Team 7', target: 'Pikachu', difficulty: 1, reward: { money: 40, rp: 30, item: 'max_elixir' },
} as Mission;

/** One way to pay a turn-in, for the board and the square's automatic one. */
describe('MissionPayoutService', () => {
    let order: string[];
    let goods: FakePartyGoods;
    let statusTaken: boolean;
    /** The claim record the status flip wrote. */
    let saved: unknown;
    /** What `claimMissionReward` answers: a fresh claim, a replay, or the ledger's refusal. */
    let claimAnswer: { claimed: boolean; crossed: typeof RANK_TIERS[number][] } | null;
    let eggAnswer: EggReceipt;
    const learnTaught = vi.fn<() => Promise<string[]>>();
    const hold = vi.fn();
    let crashReports: ReturnType<typeof fakeCrashReports>;
    const open = vi.fn(() => ({ closed: of(undefined) }));

    function setup(instant: (key: string, params?: Record<string, unknown>) => string = key => key): MissionPayoutService {
        order = [];
        goods = new FakePartyGoods();
        statusTaken = true;
        claimAnswer = { claimed: true, crossed: [RANK_TIERS[1]] };
        eggAnswer = 'bag';
        open.mockClear();
        learnTaught.mockReset().mockResolvedValue([]);
        hold.mockReset();
        crashReports = fakeCrashReports();
        TestBed.configureTestingModule({
            providers: [
                goods.provider(),
                { provide: ItemGrantService, useValue: { grant: async (g: { id: string }) => { order.push(`grant ${g.id}`); } } },
                {
                    provide: SaveService,
                    useValue: {
                        claimMissionReward: async (id: string, paid: { money: number; rp: number; flags?: readonly string[] }) => {
                            order.push(`pay ${id} money ${paid.money} rp ${paid.rp}${paid.flags?.length ? ` flags ${paid.flags.join(',')}` : ''}`);
                            return claimAnswer;
                        },
                        setMissionStatus: async (_id: string, _status: string, record: unknown) => { order.push('claimed'); saved = record; return statusTaken; },
                        clearMissionClaimReceipts: async (id: string) => { order.push(`clear ${id}`); },
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => order.push('dirty') } },
                { provide: DialogService, useValue: { open } },
                { provide: TranslationService, useValue: { instant } },
                { provide: CraftingService, useValue: { learnTaught } },
                { provide: TaughtRecipesNoticeService, useValue: { hold } },
                { provide: CrashReportService, useValue: crashReports },
                {
                    provide: EggService,
                    useValue: { receive: async (egg: { id: string }) => { order.push(`egg ${egg.id}`); return eggAnswer; } },
                },
            ],
        });
        return TestBed.inject(MissionPayoutService);
    }

    afterEach(() => TestBed.resetTestingModule());

    it('owes the items, pays money and RP in one commit, flips the ledger, then clears the receipt', async () => {
        const payout = setup();
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: null, via: 'board' });
        expect(order).toEqual([
            `grant mission:${mission.id}:reward`,
            `grant mission:${mission.id}:bonus`,
            `pay ${mission.id} money 40 rp 30`,
            'claimed',
            `clear ${mission.id}`,
            'dirty',
        ]);
        expect(payment?.itemIds).toEqual(['max_elixir', 'oran_berry']);
        expect(payment?.itemNames).toEqual(['Max Elixir', 'Oran Berry']);
        expect(payment?.crossed).toEqual([RANK_TIERS[1]]);
    });

    it('lists the poster’s offered item as received, never the job’s own reward, and only when the claim held', async () => {
        const payout = setup();
        await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: null, via: 'board' });
        expect(goods.recorded).toEqual([{ how: 'thanks', item: 'oran_berry', count: 1, from: 'Team 7' }]);
        claimAnswer = null;
        await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: null, via: 'board' });
        expect(goods.recorded).toHaveLength(1);
    });

    it("names what it paid in the player's language, and saves the ids alone", async () => {
        const payout = setup(esInstant);
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: null, via: 'board' });
        expect(payment?.itemNames).toEqual(['Elixir Máximo', 'Baya Aranja']);
        expect(saved).toEqual(expect.objectContaining({ rewardItemIds: ['max_elixir', 'oran_berry'] }));
        expect(JSON.stringify(saved)).not.toContain('Baya');
    });

    it("writes a story quest's flags in the same commit as the money, before the flip (doc 82 §6)", async () => {
        const payout = setup();
        await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, flags: ['quest_a', 'quest_b'], via: 'board' });
        expect(order).toEqual([
            `grant mission:${mission.id}:reward`,
            `pay ${mission.id} money 40 rp 30 flags quest_a,quest_b`,
            'claimed',
            `clear ${mission.id}`,
            'dirty',
        ]);
    });

    it('pays no money or RP for a job the ledger refused, and flips nothing', async () => {
        const payout = setup();
        claimAnswer = null;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, via: 'board' })).toBeNull();
        expect(order).toEqual([`grant mission:${mission.id}:reward`, `pay ${mission.id} money 40 rp 30`]);
    });

    it('returns null when another turn-in won the flip, and leaves its receipt to that one', async () => {
        const payout = setup();
        claimAnswer = { claimed: false, crossed: [RANK_TIERS[1]] };
        statusTaken = false;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, via: 'board' })).toBeNull();
        expect(order).toEqual([`grant mission:${mission.id}:reward`, `pay ${mission.id} money 40 rp 30`, 'claimed']);
    });

    it('a replay (receipt found, nothing added) still flips, clears and shows the tiers the first claim recorded', async () => {
        const payout = setup();
        claimAnswer = { claimed: false, crossed: [RANK_TIERS[1], RANK_TIERS[2]] };
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, via: 'board' });
        expect(payment?.crossed).toEqual([RANK_TIERS[1], RANK_TIERS[2]]);
        expect(order.slice(-3)).toEqual(['claimed', `clear ${mission.id}`, 'dirty']);
    });

    it('pays a points-only rescue its RP alone: no reward item, offer, treasure, Dust or money', async () => {
        const payout = setup();
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: 'max_elixir', dust: 'grass_dust', pointsOnly: true, via: 'board' });
        expect(order).toEqual([`pay ${mission.id} money 0 rp 30`, 'claimed', `clear ${mission.id}`, 'dirty']);
        expect(order.some(step => step.startsWith('grant'))).toBe(false);
        expect(payment).toEqual({ itemIds: [], itemNames: [], crossed: [RANK_TIERS[1]], egg: null });
    });

    it('pays a points-only rescue nothing at all once the ledger has it', async () => {
        const payout = setup();
        claimAnswer = null;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, pointsOnly: true, via: 'board' })).toBeNull();
        expect(order).toEqual([`pay ${mission.id} money 0 rp 30`]);
    });

    it("owes a notice's type Dust under its own fixed grant id, before the flip, and names it last (doc 88 §5)", async () => {
        const payout = setup();
        const grant = vi.spyOn(TestBed.inject(ItemGrantService), 'grant');
        const daily = { ...mission, id: 'daily-2026-12-15-3', kind: 'daily' } as Mission;
        const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, dust: 'grass_dust', via: 'board' });
        expect(order).toEqual([
            `grant mission:${daily.id}:reward`,
            `grant mission:${daily.id}:exclusive`,
            `pay ${daily.id} money 40 rp 30`,
            'claimed',
            `clear ${daily.id}`,
            'dirty',
        ]);
        expect(grant).toHaveBeenCalledWith({ id: `mission:${daily.id}:exclusive`, itemId: 'grass_dust', source: 'mission' });
        expect(payment?.itemNames).toEqual(['Max Elixir', 'Grass Dust']);
    });

    describe("a daily notice's Egg (doc 91 §3)", () => {
        const daily = { ...mission, id: 'daily-2026-12-15-3', kind: 'daily' } as Mission;
        const egg = { id: `mission:${daily.id}:egg`, species: 'Pichu', gender: 'M' as const, floor: 3 };

        it('is handed over with the items, before the ledger flip, and its receipt comes back', async () => {
            const payout = setup();
            const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, egg, via: 'board' });
            expect(order).toEqual([
                `grant mission:${daily.id}:reward`,
                `egg mission:${daily.id}:egg`,
                `pay ${daily.id} money 40 rp 30`,
                'claimed',
                `clear ${daily.id}`,
                'dirty',
            ]);
            expect(payment?.egg).toBe('bag');
            // The Egg is its own sentence, not one of the item names.
            expect(payment?.itemNames).toEqual(['Max Elixir']);
        });

        it('passes on where it went, or why it did not come', async () => {
            for (const answer of ['storage', 'holding', 'duplicate'] as const) {
                const payout = setup();
                eggAnswer = answer;
                expect((await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, egg, via: 'board' }))?.egg).toBe(answer);
                TestBed.resetTestingModule();
            }
        });

        it('is null on a job without one, and never asked for on a points-only rescue', async () => {
            const payout = setup();
            expect((await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, via: 'board' }))?.egg).toBeNull();
            const points = await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, egg, pointsOnly: true, via: 'board' });
            expect(points?.egg).toBeNull();
            expect(order.some(step => step.startsWith('egg'))).toBe(false);
        });
    });

    it('opens one rank-up box per tier crossed and resolves when they close', async () => {
        const payout = setup();
        await payout.showRankUps([RANK_TIERS[1], RANK_TIERS[2]]);
        expect(open).toHaveBeenCalledTimes(2);
    });

    it('names the small item, not the tier money, for a tier climbed back into', async () => {
        const payout = setup();
        await payout.showRankUps([RANK_TIERS[1], { ...RANK_TIERS[2], repeat: true }]);
        const lines = (open.mock.calls as unknown as [unknown, { data: { lines: unknown[] } }][]).map(call => call[1].data.lines[2]);
        expect(lines).toEqual(['story.board.rank-up.reward', 'story.board.rank-up.repeat']);
    });

    describe('the shortcuts a rank finds on rescues (doc 105 §10)', () => {
        const FIRST = 'You can now find shortcuts on rescues deeper than B20F, in any dungeon you have cleared.';
        const MORE = 'You will find shortcuts on long rescues more often.';
        const tierAt = (tier: number) => RANK_TIERS.find(row => row.tier === tier)!;
        const { firstRankTier, lastRankTier } = RESCUE_SHORTCUTS;
        /** What each crossed tier's box says of shortcuts. */
        const said = async (...crossed: Parameters<MissionPayoutService['showRankUps']>[0]) => {
            await setup(enInstant).showRankUps(crossed);
            return (open.mock.calls as unknown as [unknown, { data: { lines: unknown[] } }][])
                .map(call => call[1].data.lines.filter(line => typeof line === 'string' && /shortcut/i.test(line)));
        };

        describe('switched on', () => {
            useRescueShortcuts(true);

            it('says nothing at the tier below the first', async () => {
                expect(tierAt(firstRankTier - 1).name).toBe('Gold');
                expect(await said(tierAt(firstRankTier - 1))).toEqual([[]]);
            });

            it('says so at Diamond, the first tier that finds them', async () => {
                expect(tierAt(firstRankTier).name).toBe('Diamond');
                expect(await said(tierAt(firstRankTier))).toEqual([[FIRST]]);
            });

            it('says "more often" at every tier above, up to Guildmaster', async () => {
                const above = RANK_TIERS.filter(row => row.tier > firstRankTier);
                expect(above.at(-1)).toMatchObject({ tier: lastRankTier, name: 'Guildmaster' });
                expect(await said(...above)).toEqual(above.map(() => [MORE]));
            });

            it('says each once when two are crossed together', async () => {
                expect(await said(tierAt(firstRankTier), tierAt(firstRankTier + 1))).toEqual([[FIRST], [MORE]]);
            });

            it('does not say it again for a tier climbed back into', async () => {
                expect(await said({ ...tierAt(firstRankTier), repeat: true }, { ...tierAt(firstRankTier + 1), repeat: true })).toEqual([[], []]);
            });
        });

        describe('switched off', () => {
            useRescueShortcuts(false);

            it('says nothing at any tier', async () => {
                expect(await said(...RANK_TIERS)).toEqual(RANK_TIERS.map(() => []));
            });
        });
    });

    describe('the recipe a rank teaches (doc 53 §15)', () => {
        // Its lines are read whole, and Super has one about shortcuts too
        useRescueShortcuts(false);
        const [, bronze, silver] = RANK_TIERS;
        const superRank = RANK_TIERS.find(tier => tier.name === 'Super')!;
        /** Each box's lines after the congratulations, the badge and the reward. */
        const extraLines = () =>
            (open.mock.calls as unknown as [unknown, { data: { lines: unknown[] } }][]).map(call => call[1].data.lines.slice(3));

        it('a first-time Bronze names its trophy recipe, learned before the box opens', async () => {
            const payout = setup(enInstant);
            learnTaught.mockImplementation(async () => {
                expect(open).not.toHaveBeenCalled();
                return ['trophy_bronze'];
            });
            await payout.showRankUps([bronze]);
            expect(extraLines()).toEqual([['📜 New recipe: Bronze Trophy']]);
        });

        it('a repeat Bronze and a rank with no trophy have no such line, and learn nothing', async () => {
            const payout = setup(enInstant);
            await payout.showRankUps([{ ...bronze, repeat: true }, superRank]);
            expect(extraLines()).toEqual([[], []]);
            expect(learnTaught).not.toHaveBeenCalled();
        });

        it('two ranks crossed at once each name their own, and a recipe already known is not called new', async () => {
            const payout = setup(enInstant);
            learnTaught.mockResolvedValue(['trophy_bronze', 'trophy_silver']);
            await payout.showRankUps([bronze, silver]);
            expect(extraLines()).toEqual([['📜 New recipe: Bronze Trophy'], ['📜 New recipe: Silver Trophy']]);

            open.mockClear();
            learnTaught.mockResolvedValue([]);
            await payout.showRankUps([bronze]);
            expect(extraLines()).toEqual([[]]);
        });

        it("hands a story recipe learned in the same call to the square's notice", async () => {
            const payout = setup(enInstant);
            learnTaught.mockResolvedValue(['statue_lugia', 'trophy_bronze']);
            await payout.showRankUps([bronze]);
            expect(extraLines()).toEqual([['📜 New recipe: Bronze Trophy']]);
            expect(hold).toHaveBeenCalledExactlyOnceWith(['statue_lugia']);
        });

        it('a recipe write that fails is reported, and the ceremony still shows', async () => {
            const payout = setup(enInstant);
            learnTaught.mockRejectedValue(new Error('disk full'));
            await payout.showRankUps([bronze]);
            expect(extraLines()).toEqual([[]]);
            expect(crashReports.wheres()).toEqual(['rank-up/taught-recipes']);
        });
    });
});
