import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { HeldItemService } from './held-item.service';

/**
 * A swap refused for want of a slot puts the given item back. The bag is over
 * its slots here, so with bag limits on it goes to storage, and with storage
 * full to the locked bin (doc 104 §7): never away.
 */
const TIER1 = rankForRp(0);
const BANDS = TIER1.bagSlots + 2;

async function refusedGive(storage: { itemId: string; qty: number }[]) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: [{ id: 'hero', species: 'Pikachu', partySlot: 0, level: 5, heldItem: 'defense_scarf' }],
        bag: [{ itemId: 'power_band', qty: BANDS }],
        storage,
    });
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
            { provide: PartySessionService, useValue: { reannounceIdentity: vi.fn() } },
        ],
    });
    const outcome = await TestBed.inject(HeldItemService).give('hero', 'power_band');
    expect(outcome).toMatchObject({ kind: 'refused', reason: 'no-room', held: 'defense_scarf' });
    const save = TestBed.inject(SaveService);
    const stored = (await save.getStorage()).find(row => row.itemId === 'power_band');
    return { bag: (await save.getBag())[0].qty, storage: stored?.qty ?? 0, locked: stored?.lockedQty ?? 0 };
}

describe('a refused give, bag limits on', () => {
    useBagLimits(true);

    it('stores the item it could not put back', async () => {
        expect(await refusedGive([])).toEqual({ bag: BANDS - 1, storage: 1, locked: 0 });
    });

    it('locks it when storage is full too', async () => {
        expect(await refusedGive([{ itemId: 'tm_dig', qty: TIER1.storageCap }])).toEqual({ bag: BANDS - 1, storage: 0, locked: 1 });
    });
});

describe('a refused give, bag limits off', () => {
    useBagLimits(false);

    it('puts it back in the bag', async () => {
        expect(await refusedGive([])).toEqual({ bag: BANDS, storage: 0, locked: 0 });
    });
});
