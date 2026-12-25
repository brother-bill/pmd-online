import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdPendingGrant, type PmdTrade } from '../../../core/services/database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../../../core/services/database/database.testing';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { TradeLedgerService } from './trade-ledger.service';

/**
 * A trade refused part way puts back what it had taken (doc 54 §4.2). With no
 * slot for it that goes to storage (doc 104 §7), where the bag's stack, which
 * the ledger reads after a reload, says nothing about it.
 */
interface Row { itemId: string; qty: number; lockedQty?: number }
const SEEDS = 30;
/** Over the bag's slots with the rest, so with bag limits on nothing that comes back fits. */
const BANDS = rankForRp(0).bagSlots;

function setup() {
    const trade: PmdTrade = {
        id: 'T', role: 'partner', phase: 'committing', h: 1, in: [],
        // One Escape Orb short: the last row is refused, and the two before it come back
        out: [['reviver_seed', 5], ['oran_berry', 4], ['escape_orb', 2]],
        expectOut: { reviver_seed: SEEDS - 5, oran_berry: 0, escape_orb: -1 },
        peerName: 'Pikachu', peerSpecies: 'pikachu', createdAt: Date.now(), settledAt: null,
    };
    const { collections, service } = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: [{ itemId: 'reviver_seed', qty: SEEDS }, { itemId: 'oran_berry', qty: 4 }, { itemId: 'escape_orb', qty: 1 }, { itemId: 'power_band', qty: BANDS }],
        trades: [trade as unknown as Record<string, unknown>],
    });
    const page = stopAtWrite([collections.pmdBag, collections.pmdStorage, collections.pmdPendingGrants, collections.pmdTrades] as unknown as FakeCollection<Record<string, unknown>>[]);
    const load = () => {
        page.revive();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: service },
                { provide: DialogService, useValue: {} },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
    };
    load();
    const total = (itemId: string): number => {
        const places = [...collections.pmdBag.rows, ...collections.pmdStorage.rows] as unknown as Row[];
        const owed = (collections.pmdPendingGrants.rows as unknown as PmdPendingGrant[]).filter(row => row.status !== 'settled');
        return [...places, ...owed as Row[]].filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0);
    };
    return {
        page, load, total,
        recover: () => TestBed.inject(TradeLedgerService).recover(),
        drain: () => TestBed.inject(ItemGrantService).drain(),
        phase: () => (collections.pmdTrades.rows as unknown as PmdTrade[])[0].phase,
    };
}

describe.each([{ limits: true }, { limits: false }])('a refused trade, bag limits $limits', ({ limits }) => {
    useBagLimits(limits);

    it('puts every row back', async () => {
        const s = setup();
        await s.recover();
        expect([s.total('reviver_seed'), s.total('oran_berry'), s.total('escape_orb'), s.phase()]).toEqual([SEEDS, 4, 1, 'void']);
    });
});

describe('a refused trade stopped at any write, bag limits on', () => {
    useBagLimits(true);

    it('puts every row back once', async () => {
        for (let write = 1; ; write++) {
            const s = setup();
            s.page.dieAt(write);
            await s.recover().catch(error => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            s.load();
            if (stopped) await s.recover();
            await s.drain();
            expect([s.total('reviver_seed'), s.total('oran_berry'), s.total('escape_orb'), s.phase()], `write ${write}`)
                .toEqual([SEEDS, 4, 1, 'void']);
            if (!stopped) {
                expect(write).toBeGreaterThan(5);
                return;
            }
        }
    });
});
