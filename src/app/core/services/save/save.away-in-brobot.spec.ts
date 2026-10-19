import { TestBed } from '@angular/core/testing';
import { makeDb } from '../../../../testing/fake-save-db';
import { DatabaseService } from '../database/database.service';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { SaveService } from './save.service';

/**
 * Never in both games (brobot migration plan §4, doc 46 §6): a roster entry
 * whose register row brobot now holds is dropped the moment a PUT reports it.
 * These pin the RULE — what goes, what stays, and that the save is never left
 * without a leader. `sync.away-in-brobot.spec.ts` pins who calls it.
 */

const entry = (id: string, overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species: 'Pikachu',
    dexNo: 25,
    level: 30,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const profile = (overrides: Partial<PmdProfile> = {}): PmdProfile => ({
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    heroRosterId: 'hero',
    partnerRosterId: 'partner',
    ...overrides,
});

describe('SaveService.dropAwayElsewhere', () => {
    let save: SaveService;
    let db: ReturnType<typeof makeDb>;

    async function seed(roster: PmdRosterEntry[], p: PmdProfile = profile()): Promise<void> {
        await db.collections.pmdProfile.insert({ ...p });
        for (const row of roster) await db.collections.pmdRoster.insert({ ...row });
    }

    const ids = async () => (await save.getRoster()).map(r => r.id).sort();
    const slotOf = async (id: string) => (await save.getRoster()).find(r => r.id === id)?.partySlot;

    beforeEach(() => {
        db = makeDb();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        save = TestBed.inject(SaveService);
    });

    it('removes exactly the entries named, and reports them', async () => {
        await seed([
            entry('hero', { partySlot: 0 }),
            entry('partner', { partySlot: 1 }),
            entry('brobot-1', { origin: 'brobot', species: 'Gible' }),
            entry('brobot-2', { origin: 'brobot' }),
        ]);

        const dropped = await save.dropAwayElsewhere(['brobot-1']);

        expect(dropped.map(d => d.species)).toEqual(['Gible']);
        expect(await ids()).toEqual(['brobot-2', 'hero', 'partner']);
    });

    it('takes a party member too — it is not here to fight', async () => {
        await seed([
            entry('hero', { partySlot: 0 }),
            entry('brobot-1', { origin: 'brobot', partySlot: 1 }),
        ]);
        await save.dropAwayElsewhere(['brobot-1']);
        expect(await ids()).toEqual(['hero']);
        expect(await slotOf('hero')).toBe(0);
    });

    it('never leaves the save without a leader: the hero steps up', async () => {
        await seed([
            entry('hero', { partySlot: -1 }),
            entry('partner', { partySlot: 1 }),
            entry('brobot-1', { origin: 'brobot', partySlot: 0 }),
        ]);
        await save.dropAwayElsewhere(['brobot-1']);
        expect(await slotOf('hero')).toBe(0);
        expect(await slotOf('partner')).toBe(1);
    });

    it('falls back to the party when there is no hero to promote', async () => {
        await seed(
            [entry('brobot-1', { origin: 'brobot', partySlot: 0 }), entry('other', { partySlot: 1 })],
            profile({ heroRosterId: undefined, partnerRosterId: undefined }),
        );
        await save.dropAwayElsewhere(['brobot-1']);
        expect(await slotOf('other')).toBe(0);
    });

    it('refuses a cast anchor — a hero cannot have come from brobot', async () => {
        await seed([entry('hero', { partySlot: 0 }), entry('partner', { partySlot: 1 })]);
        expect(await save.dropAwayElsewhere(['hero', 'partner'])).toEqual([]);
        expect(await ids()).toEqual(['hero', 'partner']);
    });

    it('is a no-op for ids this device never had', async () => {
        await seed([entry('hero', { partySlot: 0 })]);
        expect(await save.dropAwayElsewhere(['elsewhere'])).toEqual([]);
        expect(await save.dropAwayElsewhere([])).toEqual([]);
        expect(await ids()).toEqual(['hero']);
    });
});
