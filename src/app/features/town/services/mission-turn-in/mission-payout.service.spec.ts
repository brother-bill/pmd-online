import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import type { EggReceipt } from '../egg.service';
import { EggService } from '../egg.service';
import { MissionPayoutService } from './mission-payout.service';

const mission = {
    id: 'player-rescue-7', kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Team 7', target: 'Pikachu', difficulty: 1, reward: { money: 40, rp: 30, item: 'max_elixir' },
} as Mission;

/** One way to pay a turn-in, for the board and the square's automatic one. */
describe('MissionPayoutService', () => {
    let order: string[];
    let statusTaken: boolean;
    /** What `claimMissionReward` answers: a fresh claim, a replay, or the ledger's refusal. */
    let claimAnswer: { claimed: boolean; crossed: typeof RANK_TIERS[number][] } | null;
    let eggAnswer: EggReceipt;
    /** The mission ledger's status for every id, and the roster, as the recruit reads them. */
    let missionStatus: string;
    let roster: { id: string }[];
    let rosterRoom: boolean;
    let added: { species: string; level: number; opts: Record<string, unknown> }[];
    const open = vi.fn(() => ({ closed: of(undefined) }));

    function setup(): MissionPayoutService {
        order = [];
        statusTaken = true;
        claimAnswer = { claimed: true, crossed: [RANK_TIERS[1]] };
        eggAnswer = 'bag';
        missionStatus = 'completed';
        roster = [];
        rosterRoom = true;
        added = [];
        open.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: ItemGrantService, useValue: { grant: async (g: { id: string }) => { order.push(`grant ${g.id}`); } } },
                {
                    provide: SaveService,
                    useValue: {
                        claimMissionReward: async (id: string, paid: { money: number; rp: number; flags?: readonly string[] }) => {
                            order.push(`pay ${id} money ${paid.money} rp ${paid.rp}${paid.flags?.length ? ` flags ${paid.flags.join(',')}` : ''}`);
                            return claimAnswer;
                        },
                        setMissionStatus: async () => { order.push('claimed'); return statusTaken; },
                        clearMissionClaimReceipts: async (id: string) => { order.push(`clear ${id}`); },
                        getMissions: async () => [{ id: 'daily-2026-12-15-3', status: missionStatus }],
                        getRoster: async () => roster,
                        canAddToRoster: async () => rosterRoom,
                        addToRoster: async (species: string, level: number, opts: Record<string, unknown>) => {
                            order.push(`recruit ${String(opts['id'])}`);
                            added.push({ species, level, opts });
                            roster.push({ id: String(opts['id']) });
                            return { id: opts['id'], species, level };
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => order.push('dirty') } },
                { provide: DialogService, useValue: { open } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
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
        expect(payment?.itemNames).toEqual(['Max Elixir', 'Oran Berry']);
        expect(payment?.crossed).toEqual([RANK_TIERS[1]]);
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

    it('pays a points-only rescue its RP alone: no reward item, offer, treasure or money', async () => {
        const payout = setup();
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: 'max_elixir', pointsOnly: true, via: 'board' });
        expect(order).toEqual([`pay ${mission.id} money 0 rp 30`, 'claimed', `clear ${mission.id}`, 'dirty']);
        expect(order.some(step => step.startsWith('grant'))).toBe(false);
        expect(payment).toEqual({ itemNames: [], crossed: [RANK_TIERS[1]], egg: null, recruit: null });
    });

    it('pays a points-only rescue nothing at all once the ledger has it', async () => {
        const payout = setup();
        claimAnswer = null;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, pointsOnly: true, via: 'board' })).toBeNull();
        expect(order).toEqual([`pay ${mission.id} money 0 rp 30`]);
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

    describe('a daily rescue notice\'s "???" rescued Pokémon (board-recruit.ts)', () => {
        const daily = { ...mission, id: 'daily-2026-12-15-3', kind: 'daily', target: 'Togepi' } as Mission;
        const recruit = { species: 'Togepi', level: 7 };

        it('joins to storage under its fixed id, before the ledger flip, and says so', async () => {
            const payout = setup();
            const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, recruit, via: 'board' });
            expect(order).toEqual([
                `grant mission:${daily.id}:reward`,
                `recruit mission-recruit-${daily.id}`,
                `pay ${daily.id} money 40 rp 30`,
                'claimed',
                `clear ${daily.id}`,
                'dirty',
            ]);
            expect(payment?.recruit).toEqual({ species: 'Togepi', joined: true });
            expect(added).toHaveLength(1);
            expect(added[0]).toMatchObject({ species: 'Togepi', level: 7, opts: { toStorage: true, origin: 'unfiled' } });
            expect((added[0].opts['moves'] as string[]).length).toBeGreaterThan(0);
        });

        it('adds no second one when a turn-in a reload cut short runs again', async () => {
            const payout = setup();
            roster = [{ id: `mission-recruit-${daily.id}` }];
            const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, recruit, via: 'board' });
            expect(added).toHaveLength(0);
            expect(payment?.recruit).toEqual({ species: 'Togepi', joined: true });
        });

        it('cannot join a full roster, and the receipt says it could not', async () => {
            const payout = setup();
            rosterRoom = false;
            const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, recruit, via: 'board' });
            expect(added).toHaveLength(0);
            expect(payment?.recruit).toEqual({ species: 'Togepi', joined: false });
        });

        it('adds nothing for a job no longer completed (a stale tab paying a claimed job)', async () => {
            const payout = setup();
            missionStatus = 'claimed';
            statusTaken = false;
            expect(await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, recruit, via: 'board' })).toBeNull();
            expect(added).toHaveLength(0);
        });

        it('is null on a job without one, and never asked for on a points-only rescue', async () => {
            const payout = setup();
            expect((await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, via: 'board' }))?.recruit).toBeNull();
            const points = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, recruit, pointsOnly: true, via: 'board' });
            expect(points?.recruit).toBeNull();
            expect(added).toHaveLength(0);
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
});
