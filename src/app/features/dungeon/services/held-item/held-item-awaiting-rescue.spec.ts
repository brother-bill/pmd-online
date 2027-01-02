import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { useCollapseHeldItems } from '../../../../../testing/collapse-held-items-switch';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { HeldItemService } from './held-item.service';

/** What a team that waits for a rescue holds is at stake with its bag, so no door in town takes it off first. */
function town() {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: [
            { id: 'down', species: 'Pikachu', partySlot: 0, level: 5, heldItem: 'power_band' },
            { id: 'home', species: 'Eevee', partySlot: -1, level: 5, heldItem: 'zinc_band' },
        ],
        bag: [{ itemId: 'special_band', qty: 2 }],
        runStates: [{ id: 'tiny-woods', dungeonId: 'tiny-woods', runSeed: 1, floorNumber: 2, belly: 9, inventory: [], status: 'awaiting-rescue',
            party: [{ rosterId: 'down', hp: 0, maxHp: 9, pp: [] }], updatedAt: '' }],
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
    return { held: TestBed.inject(HeldItemService), save: TestBed.inject(SaveService) };
}

describe('a collapse takes held items', () => {
    useCollapseHeldItems(true);

    it('refuses to take from, or swap, the fallen team alone, and moves nothing', async () => {
        const { held, save } = town();
        const refused = { kind: 'refused', reason: 'awaiting-rescue', name: 'Pikachu', held: 'power_band' };
        expect(await held.take('down')).toEqual(refused);
        expect(await held.give('down', 'special_band')).toEqual(refused);
        expect((await save.getBag()).map(({ itemId, qty }) => [itemId, qty])).toEqual([['special_band', 2]]);
        expect(await held.take('home')).toMatchObject({ kind: 'took', itemId: 'zinc_band' });
    });
});

describe('a collapse leaves held items alone', () => {
    useCollapseHeldItems(false);

    it('takes it off as before', async () => {
        expect(await town().held.take('down')).toMatchObject({ kind: 'took', itemId: 'power_band' });
    });
});
