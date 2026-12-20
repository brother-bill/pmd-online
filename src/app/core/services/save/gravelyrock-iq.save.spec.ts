import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

/**
 * The Gravelyrock's IQ (a lookalike, doc 06 §3.12, #6643). The dungeon eats
 * it and emits `ITEM_IQ_GAIN`; the scene persists that through
 * `applyGummiIq`, whose `gummiGainFor` is taught the species gate
 * (`speciesIqGain`): +10 for a Sudowoodo or a Bonsly, nothing for anyone
 * else. The team desk's `feedGummi` stays a Gummi's alone: a Gravelyrock's
 * IQ comes with a dungeon's belly, and never out of the home bag.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Sudowoodo',
    dexNo: 185,
    level: 5,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    iq: 40,
    ...overrides,
});

function setup(roster: PmdRosterEntry[], bag: { itemId: string; qty: number }[] = []) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
    } as PmdProfile;
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', bag as unknown as Record<string, unknown>[]),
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

describe('the Gravelyrock\'s IQ, persisted', () => {
    it.each([
        ['Sudowoodo', 10],
        ['Bonsly', 10],
        ['Geodude', 0],
        ['Pikachu', 0],
    ])('gummiGainFor a %s: %i', (species, gain) => {
        const { save } = setup([]);
        expect(save.gummiGainFor(entry({ id: 'a', species }), 'gravelyrock')).toBe(gain);
    });

    it('applyGummiIq raises a Sudowoodo by 10 and leaves anyone else as they were', async () => {
        const { save } = setup([entry({ id: 'woody' }), entry({ id: 'rock', species: 'Geodude', dexNo: 74 })]);
        expect(await save.applyGummiIq('woody', 'gravelyrock')).toBe(10);
        expect(await save.applyGummiIq('rock', 'gravelyrock')).toBe(0);
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'woody')?.iq).toBe(50);
        expect(roster.find(r => r.id === 'rock')?.iq).toBe(40);
    });

    it('a Gummi keeps its own gain beside it', () => {
        const { save } = setup([]);
        expect(save.gummiGainFor(entry({ id: 'a' }), 'wonder_gummi')).toBe(15);
    });

    it('feedGummi will not feed one from the home bag, to anyone', async () => {
        const { save } = setup([entry({ id: 'woody' })], [{ itemId: 'gravelyrock', qty: 3 }]);
        expect(await save.feedGummi('woody', 'gravelyrock')).toBe(0);
        expect((await save.getRoster())[0]?.iq).toBe(40);
        expect((await save.getBag()).find(b => b.itemId === 'gravelyrock')?.qty).toBe(3);
    });
});
