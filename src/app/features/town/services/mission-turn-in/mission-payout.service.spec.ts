import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { MissionPayoutService } from './mission-payout.service';

const mission = {
    id: 'player-rescue-7', kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 2,
    client: 'Team 7', target: 'Pikachu', difficulty: 1, reward: { money: 40, rp: 30, item: 'max_elixir' },
} as Mission;

/** One way to pay a turn-in, for the board and the square's automatic one. */
describe('MissionPayoutService', () => {
    let order: string[];
    let statusTaken: boolean;
    const open = vi.fn(() => ({ closed: of(undefined) }));

    function setup(): MissionPayoutService {
        order = [];
        statusTaken = true;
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
        expect(payment).toEqual({ itemNames: [], crossed: [RANK_TIERS[1]] });
    });

    it('pays a points-only rescue nothing at all once the ledger has it', async () => {
        const payout = setup();
        statusTaken = false;
        expect(await payout.pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, pointsOnly: true })).toBeNull();
        expect(order).toEqual(['claimed']);
    });

    it('opens one rank-up box per tier crossed and resolves when they close', async () => {
        const payout = setup();
        await payout.showRankUps([RANK_TIERS[1], RANK_TIERS[2]]);
        expect(open).toHaveBeenCalledTimes(2);
    });
});
