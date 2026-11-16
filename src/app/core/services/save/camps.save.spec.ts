import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { CAMP_LEDGER_FLAG, campAskedFlag, campOwnedFlag } from '../../../features/home/lib/camps/camp-housing';

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: 'pikachu-1',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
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
    ...overrides,
});

function setup(roster: PmdRosterEntry[], p: PmdProfile = profile()) {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', roster as (PmdRosterEntry & Record<string, unknown>)[]),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [p as PmdProfile & Record<string, unknown>]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } }],
    });
    return { save: TestBed.inject(SaveService) };
}

// Pikachu lives in Energetic Forest, Onix in Boulder Cave, Squirtle in Turtleshell Pond.
const hero = () => entry({ id: 'hero', species: 'Pikachu', partySlot: 0, origin: 'quiz' });
const onix = () => entry({ id: 'onix', species: 'Onix', dexNo: 95, partySlot: -1, origin: 'wild' });

describe('SaveService camps (doc 65)', () => {
    it('keeps a homeless recruit out of the party until its camp is bought', async () => {
        const { save } = setup([hero(), onix()], profile({ heroRosterId: 'hero', money: 2000 }));
        expect(await save.moveToParty('onix')).toBe(false);
        await save.setLeader('onix');
        expect((await save.getParty()).map(r => r.id)).toEqual(['hero']);

        expect(await save.buyCamp('boulder-cave', 1500)).toBe('bought');
        expect((await save.getProfile()).money).toBe(500);
        expect(await save.moveToParty('onix')).toBe(true);
        expect((await save.getRoster()).find(r => r.id === 'onix')!.partySlot).toBe(1);
    });

    it('buys in one write: refuses short funds and a second purchase, charging nothing', async () => {
        const { save } = setup([hero()], profile({ heroRosterId: 'hero', money: 1000 }));
        expect(await save.buyCamp('boulder-cave', 1500)).toBe('short');
        let p = await save.getProfile();
        expect(p.money).toBe(1000);
        expect(p.storyFlags[campOwnedFlag('boulder-cave')]).toBeUndefined();
        expect(await save.buyCamp('mt-cleft', 600)).toBe('bought');
        expect(await save.buyCamp('mt-cleft', 600)).toBe('owned');
        p = await save.getProfile();
        expect(p.money).toBe(400);
        expect(p.storyFlags[campOwnedFlag('mt-cleft')]).toBe(true);
    });

    it('sends a homeless recruit to storage even when the ally slot is free, and keeps a housed one in the party', async () => {
        const { save } = setup([hero()], profile({ heroRosterId: 'hero' }));
        const rock = await save.addToRoster('Onix', 10, { origin: 'wild' });
        expect(rock.partySlot).toBe(-1);
        // Pikachu's forest is the hero's, so it is owned: a second Pikachu joins.
        const spark = await save.addToRoster('Pichu', 5, { origin: 'wild' });
        expect(spark.partySlot).toBe(1);
    });

    it('never gates the starters, by anchor id or by origin', async () => {
        const { save } = setup([], profile());
        const starter = await save.completeQuiz('Hardy', 'Pikachu');
        const partner = await save.recruitPartner('Squirtle');
        expect(starter.partySlot).toBe(0);
        expect(partner.partySlot).toBe(1);
        const ctx = await save.campHousing();
        expect(ctx.owned.has('energetic-forest')).toBe(true);
        expect(ctx.owned.has('turtleshell-pond')).toBe(true);
    });

    it('never benches a party member, and lets a dungeon-style leader swap stand', async () => {
        const ally = entry({ id: 'onix', species: 'Onix', partySlot: 1, origin: 'wild' });
        const { save } = setup([hero(), ally], profile({ heroRosterId: 'hero', storyFlags: { [CAMP_LEDGER_FLAG]: true } }));
        await save.setLeader('onix');
        expect((await save.getParty()).map(r => r.id)).toEqual(['onix', 'hero']);
    });

    it('grandfathers an existing save once: the party\'s camps owned, the storage box quiet', async () => {
        const ally = entry({ id: 'squirtle', species: 'Squirtle', partySlot: 1, origin: 'wild' });
        const { save } = setup([hero(), ally, onix()], profile({ heroRosterId: 'hero' }));
        await save.ensureCampLedger();
        const flags = (await save.getProfile()).storyFlags;
        expect(flags).toMatchObject({
            [campOwnedFlag('energetic-forest')]: true,
            [campOwnedFlag('turtleshell-pond')]: true,
            [campAskedFlag('onix')]: true,
            [CAMP_LEDGER_FLAG]: true,
        });
        expect(flags[campOwnedFlag('boulder-cave')]).toBeUndefined();
        // The pass never repeats: a later party change grants nothing.
        await save.moveToStorage('squirtle');
        await save.ensureCampLedger();
        expect((await save.getProfile()).storyFlags).toEqual(flags);
    });
});
