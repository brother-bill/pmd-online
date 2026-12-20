import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

/**
 * Nicknames through the real `SaveService` (owner 2026-12-06): one write per
 * accepted name, a cleared name leaves no key behind, a refused one writes
 * nothing, and evolving keeps the name.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string; species: string }): PmdRosterEntry => ({
    dexNo: 25,
    level: 5,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: 0,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[]) {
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
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [profile as PmdProfile & Record<string, unknown>]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdUnlockLedger: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } }],
    });
    return { save: TestBed.inject(SaveService), collections };
}

afterEach(() => TestBed.resetTestingModule());

describe('SaveService.setNickname', () => {
    it('saves the cleaned name on that Pokémon only', async () => {
        const { save } = setup([entry({ id: 'a', species: 'Pikachu' }), entry({ id: 'b', species: 'Eevee', partySlot: 1 })]);
        expect(await save.setNickname('a', '  Sparky ')).toEqual({ ok: true, nickname: 'Sparky' });
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'a')?.nickname).toBe('Sparky');
        expect(roster.find(r => r.id === 'b')?.nickname).toBeUndefined();
    });

    it('clears with null or an empty field, leaving no key behind', async () => {
        const { save } = setup([entry({ id: 'a', species: 'Pikachu', nickname: 'Sparky' })]);
        expect(await save.setNickname('a', null)).toEqual({ ok: true, nickname: null });
        expect('nickname' in (await save.getRoster())[0]).toBe(false);
        await save.setNickname('a', 'Zap');
        expect(await save.setNickname('a', '   ')).toEqual({ ok: true, nickname: null });
        expect('nickname' in (await save.getRoster())[0]).toBe(false);
    });

    it('refuses what the rule refuses and writes nothing', async () => {
        const { save } = setup([entry({ id: 'a', species: 'Pikachu', nickname: 'Sparky' })]);
        expect(await save.setNickname('a', 'A'.repeat(11))).toEqual({ ok: false, reason: 'long' });
        expect(await save.setNickname('a', 'Fuck')).toEqual({ ok: false, reason: 'filtered' });
        expect((await save.getRoster())[0].nickname).toBe('Sparky');
    });

    it('says so when the Pokémon is gone', async () => {
        const { save } = setup([]);
        expect(await save.setNickname('nobody', 'Sparky')).toEqual({ ok: false, reason: 'missing' });
    });

    it('keeps the nickname through an evolution', async () => {
        const { save } = setup([entry({ id: 'a', species: 'Pichu', dexNo: 172 })]);
        await save.setNickname('a', 'Sparky');
        const evolved = await save.applyEvolution('a', 'Pikachu', 25);
        expect(evolved?.species).toBe('Pikachu');
        expect((await save.getRoster())[0]).toMatchObject({ species: 'Pikachu', nickname: 'Sparky' });
    });
});
