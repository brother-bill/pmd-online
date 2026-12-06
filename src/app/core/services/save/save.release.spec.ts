import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';

/**
 * The player's Set free (`releaseFromRoster`, owner 2026-12-06): the roster
 * delete of `removeFromRoster` (its own spec is in save.roster.spec.ts), and
 * the two things a player is owed on top: a held item lands in storage
 * rather than leaving with the Pokémon, and the leader is never freed.
 */
describe('SaveService — releaseFromRoster', () => {
    const PROFILE = {
        id: 'main',
        rankPoints: 0,
        money: 0,
        storyFlags: {},
        updatedAt: '',
        heroRosterId: 'hero',
        partnerRosterId: 'partner',
    };

    const mon = (id: string, extra: Record<string, unknown> = {}) => ({
        id,
        species: 'Pikachu',
        dexNo: 25,
        level: 12,
        xp: 0,
        moves: [],
        heldItem: null,
        partySlot: -1,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
        ...extra,
    });

    function harness(seed: Parameters<typeof fakeDatabaseService>[0]) {
        const db = fakeDatabaseService({ profile: [PROFILE], ...seed });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        return { save: TestBed.inject(SaveService), db };
    }

    it('frees the Pokémon and puts what each one held into storage', async () => {
        const { save, db } = harness({
            roster: [
                mon('a', { heldItem: 'oran_berry' }),
                mon('b', { heldItem: 'oran_berry', heldItemSticky: true }),
                mon('c'),
                mon('d'),
            ],
            storage: [{ itemId: 'oran_berry', qty: 3 }],
        });

        const outcome = await save.releaseFromRoster(['a', 'b', 'c']);

        expect(outcome.freed.map(f => f.id)).toEqual(['a', 'b', 'c']);
        expect(outcome.refused).toEqual([]);
        // One per holder, the stuck one included: its Pokémon is gone.
        expect(outcome.stored).toEqual(['oran_berry', 'oran_berry']);
        expect(db.collections.pmdRoster.rows.map(r => r['id'])).toEqual(['d']);
        const storage = await save.getStorage();
        const berries = storage.find(row => row.itemId === 'oran_berry')!;
        expect(berries.qty + berries.lockedQty).toBe(5);
    });

    it('refuses the leader, and lets an anchor say it is an anchor even when it leads', async () => {
        const { save, db } = harness({
            roster: [
                mon('hero', { partySlot: 0 }),
                mon('partner', { partySlot: 1 }),
                mon('lead', { partySlot: 0, heldItem: 'oran_berry' }),
                mon('other'),
            ],
        });

        const outcome = await save.releaseFromRoster(['hero', 'partner', 'lead', 'other']);

        expect(outcome.refused).toEqual([
            { id: 'lead', reason: 'leader' },
            { id: 'hero', reason: 'hero' },
            { id: 'partner', reason: 'partner' },
        ]);
        expect(outcome.freed.map(f => f.id)).toEqual(['other']);
        // A refused holder keeps its item.
        expect(outcome.stored).toEqual([]);
        expect(await save.getStorage()).toEqual([]);
        expect(db.collections.pmdRoster.rows.map(r => r['id'])).toEqual(['hero', 'partner', 'lead']);
    });

    it('stores nothing for an item id this build does not know', async () => {
        const { save } = harness({ roster: [mon('a', { heldItem: 'not_an_item' })] });
        const outcome = await save.releaseFromRoster(['a']);
        expect(outcome.freed.map(f => f.id)).toEqual(['a']);
        expect(outcome.stored).toEqual([]);
        expect(await save.getStorage()).toEqual([]);
    });
});
