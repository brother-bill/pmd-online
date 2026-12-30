import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { RosterIdentityService } from './roster-identity.service';
import { SaveService } from './save.service';

/** The Mirror Ribbon's write (doc 111 §4): one key of one Pokémon. */
const entry = (id: string, species: string, gender?: 'M' | 'F') => ({
    id, species, dexNo: 1, level: 12, xp: 5, moves: ['Tackle'], heldItem: 'power_band', partySlot: -1, isBossRecruit: false,
    recruitedAt: '2026-12-29T00:00:00.000Z', nickname: 'Pip', shiny: true, ...(gender ? { gender } : {}),
});

function setup(...roster: ReturnType<typeof entry>[]) {
    const fake = fakeDatabaseService({ profile: [{ id: 'main', storyFlags: {} }], roster, bag: [], storage: [], townRecords: [{ id: 'main' }] });
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const told: PmdRosterEntry[] = [];
    TestBed.inject(RosterIdentityService).changes.subscribe(({ after }) => told.push(after));
    return { save: TestBed.inject(SaveService), rows: () => fake.collections.pmdRoster.rows, told };
}

afterEach(() => TestBed.resetTestingModule());

describe('SaveService.setGender', () => {
    it('changes that Pokémon’s gender, nothing else of it and nobody else', async () => {
        const { save, rows, told } = setup(entry('a', 'Combee', 'M'), entry('b', 'Combee', 'M'));
        expect(await save.setGender('a', 'F')).toBe(true);
        expect(rows()).toEqual([entry('a', 'Combee', 'F'), entry('b', 'Combee', 'M')]);
        expect(told.map(({ id, gender }) => [id, gender])).toEqual([['a', 'F']]);
    });

    it('says nothing when it has that gender already', async () => {
        const { save, told } = setup(entry('a', 'Combee', 'F'));
        expect(await save.setGender('a', 'F')).toBe(true);
        expect(told).toEqual([]);
    });

    it('refuses a gender the species cannot have, and somebody who is not there', async () => {
        const { save, rows } = setup(entry('a', 'Vespiquen', 'F'), entry('b', 'Magnemite'));
        expect([await save.setGender('a', 'M'), await save.setGender('b', 'F'), await save.setGender('gone', 'F')]).toEqual([false, false, false]);
        expect(rows()).toEqual([entry('a', 'Vespiquen', 'F'), entry('b', 'Magnemite')]);
    });
});
