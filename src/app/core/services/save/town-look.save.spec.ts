import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { TOWN_LOOK_SETTING, hasTownLook, townLookIdOf } from './town-look';

/**
 * The Town look (owner 2026-12-06, dec7 review): a roster id in the
 * profile's settings bag, read back as the body the town draws, which is
 * the leader whenever the setting names nobody on the roster.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Pikachu',
    dexNo: 25,
    level: 5,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[], settings?: PmdProfile['settings']) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
        ...(settings ? { settings } : {}),
    } as PmdProfile;
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdUnlockLedger: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return { save: TestBed.inject(SaveService) };
}

afterEach(() => TestBed.resetTestingModule());

const team = () => [
    entry({ id: 'lead', species: 'Charmander', dexNo: 4, partySlot: 0 }),
    entry({ id: 'pika', species: 'Pikachu', dexNo: 25, partySlot: -1, shiny: true }),
];

describe('SaveService Town look', () => {
    it('is the leader on a save that never picked one', async () => {
        const { save } = setup(team());
        const town = await save.getTownLook();
        expect(town.leader?.id).toBe('lead');
        expect(town.look?.id).toBe('lead');
        expect(hasTownLook(town)).toBe(false);
    });

    it('draws the picked Pokémon in town and leaves the leader leading', async () => {
        const { save } = setup(team());
        expect(await save.setTownLook('pika')).toBe(true);
        const town = await save.getTownLook();
        expect(town.leader?.id).toBe('lead');
        expect(town.look).toMatchObject({ id: 'pika', species: 'Pikachu', shiny: true });
        expect(hasTownLook(town)).toBe(true);
        // Not a roster write: nobody changed slot.
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'lead')?.partySlot).toBe(0);
        expect(roster.find(r => r.id === 'pika')?.partySlot).toBe(-1);
    });

    it('clears to no key at all, and the town draws the leader again', async () => {
        const { save } = setup(team(), { other: 'kept' });
        await save.setTownLook('pika');
        expect(await save.setTownLook(null)).toBe(true);
        const profile = await save.getProfile();
        expect(TOWN_LOOK_SETTING in (profile.settings ?? {})).toBe(false);
        // The rest of the settings bag is untouched.
        expect(profile.settings?.['other']).toBe('kept');
        expect((await save.getTownLook()).look?.id).toBe('lead');
    });

    it('refuses an id that is not on the roster, writing nothing', async () => {
        const { save } = setup(team());
        expect(await save.setTownLook('gone')).toBe(false);
        expect(townLookIdOf(await save.getProfile())).toBeNull();
    });

    it('falls back to the leader when the picked Pokémon left the team', async () => {
        const { save } = setup(team(), { [TOWN_LOOK_SETTING]: 'set-free-long-ago' });
        expect((await save.getTownLook()).look?.id).toBe('lead');
    });

    it('may pin the leader itself, which then stays the look after another Pokémon leads', async () => {
        // Pikachu in the party, so leading needs no camp (doc 65).
        const { save } = setup([team()[0], { ...team()[1], partySlot: 1 }]);
        await save.setTownLook('lead');
        await save.setLeader('pika');
        const town = await save.getTownLook();
        expect(town.leader?.id).toBe('pika');
        expect(town.look?.id).toBe('lead');
    });
});

describe('townLookIdOf', () => {
    it('reads only a non-empty string', () => {
        expect(townLookIdOf({})).toBeNull();
        expect(townLookIdOf({ settings: { [TOWN_LOOK_SETTING]: '' } })).toBeNull();
        expect(townLookIdOf({ settings: { [TOWN_LOOK_SETTING]: 7 } })).toBeNull();
        expect(townLookIdOf({ settings: { [TOWN_LOOK_SETTING]: 'pika' } })).toBe('pika');
    });
});
