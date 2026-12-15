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
    let eggAnswer: EggReceipt;
    const open = vi.fn(() => ({ closed: of(undefined) }));

    function setup(): MissionPayoutService {
        order = [];
        statusTaken = true;
        eggAnswer = 'bag';
        open.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: ItemGrantService, useValue: { grant: async (g: { id: string }) => { order.push(`grant ${g.id}`); } } },
                {
                    provide: SaveService,
                    useValue: {
                        setMissionStatus: async () => { order.push('claimed'); return statusTaken; },
                        earnMoney: async (n: number) => { order.push(`money ${n}`); },
                        awardRp: async (n: number) => { order.push(`rp ${n}`); return { oldRp: 0, newRp: n, crossed: [RANK_TIERS[1]] }; },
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

    it('owes the items before the ledger flip, then pays money and RP', async () => {
        const payout = setup();
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: null });
        expect(order).toEqual([
            `grant mission:${mission.id}:reward`,
            `grant mission:${mission.id}:bonus`,
            'claimed',
            'money 40',
            'rp 30',
            'dirty',
        ]);
        expect(payment?.itemNames).toEqual(['Max Elixir', 'Oran Berry']);
        expect(payment?.crossed).toEqual([RANK_TIERS[1]]);
    });

    it('pays no money or RP for a job the ledger refused', async () => {
        const payout = setup();
        statusTaken = false;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null })).toBeNull();
        expect(order).toEqual([`grant mission:${mission.id}:reward`, 'claimed']);
    });

    it('pays a points-only rescue its RP alone: no reward item, offer, treasure or money', async () => {
        const payout = setup();
        const payment = await payout.pay({ id: mission.id }, mission, { bonusItem: 'oran_berry', treasure: 'max_elixir', pointsOnly: true });
        expect(order).toEqual(['claimed', 'rp 30', 'dirty']);
        expect(order.some(step => step.startsWith('grant'))).toBe(false);
        expect(payment).toEqual({ itemNames: [], crossed: [RANK_TIERS[1]], egg: null });
    });

    it('pays a points-only rescue nothing at all once the ledger has it', async () => {
        const payout = setup();
        statusTaken = false;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, pointsOnly: true })).toBeNull();
        expect(order).toEqual(['claimed']);
    });

    describe("a daily notice's Egg (doc 91 §3)", () => {
        const daily = { ...mission, id: 'daily-2026-12-15-3', kind: 'daily' } as Mission;
        const egg = { id: `mission:${daily.id}:egg`, species: 'Pichu', gender: 'M' as const, floor: 3 };

        it('is handed over with the items, before the ledger flip, and its receipt comes back', async () => {
            const payout = setup();
            const payment = await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, egg });
            expect(order).toEqual([
                `grant mission:${daily.id}:reward`,
                `egg mission:${daily.id}:egg`,
                'claimed',
                'money 40',
                'rp 30',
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
                expect((await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null, egg }))?.egg).toBe(answer);
                TestBed.resetTestingModule();
            }
        });

        it('is null on a job without one, and never asked for on a points-only rescue', async () => {
            const payout = setup();
            expect((await payout.pay({ id: daily.id }, daily, { bonusItem: null, treasure: null }))?.egg).toBeNull();
            const points = await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, egg, pointsOnly: true });
            expect(points?.egg).toBeNull();
            expect(order.some(step => step.startsWith('egg'))).toBe(false);
        });
    });

    it('opens one rank-up box per tier crossed and resolves when they close', async () => {
        const payout = setup();
        await payout.showRankUps([RANK_TIERS[1], RANK_TIERS[2]]);
        expect(open).toHaveBeenCalledTimes(2);
    });
});
