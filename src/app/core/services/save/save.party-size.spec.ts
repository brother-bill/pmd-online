import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { MAX_PARTY_SLOT } from './party-slots';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

/**
 * The offline team of three (owner 2026-12-19): the leader and two more,
 * through the save's own party writes. Every Pokémon here is a Pikachu, so
 * the hero's camp (Energetic Forest, kept owned by the camp ledger) houses
 * them all and nobody is refused for want of a home (doc 65).
 */

const pikachu = (id: string, partySlot: number): PmdRosterEntry => ({
    id,
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    origin: id === 'hero' ? 'quiz' : 'wild',
});

const profile: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    heroRosterId: 'hero',
};

function setup(roster: PmdRosterEntry[]): SaveService {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', roster as (PmdRosterEntry & Record<string, unknown>)[]),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [profile as PmdProfile & Record<string, unknown>]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } }],
    });
    return TestBed.inject(SaveService);
}

describe('SaveService — a party of three', () => {
    it('takes two partners behind the leader and refuses a fourth', async () => {
        expect(MAX_PARTY_SLOT).toBe(2);
        const save = setup([pikachu('hero', 0), pikachu('a', -1), pikachu('b', -1), pikachu('c', -1)]);
        expect(await save.moveToParty('a')).toBe(true);
        expect(await save.moveToParty('b')).toBe(true);
        expect(await save.moveToParty('c')).toBe(false);
        const party = await save.getParty();
        expect(party.map(r => [r.id, r.partySlot])).toEqual([['hero', 0], ['a', 1], ['b', 2]]);
    });

    it('keeps a member in slot 2 and demotes one past the cap to storage', async () => {
        const save = setup([pikachu('hero', 0), pikachu('a', 1), pikachu('b', 2), pikachu('c', 3)]);
        expect((await save.getParty()).map(r => r.id)).toEqual(['hero', 'a', 'b']);
        expect((await save.getRoster()).find(r => r.id === 'c')!.partySlot).toBe(-1);
    });
});
