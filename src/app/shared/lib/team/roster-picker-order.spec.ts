import { describe, expect, it } from 'vitest';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { rosterPickerOrder } from './roster-picker-order';

const entry = (id: string, species: string, partySlot: number, level = 10) =>
    ({ id, species, partySlot, level }) as PmdRosterEntry;

describe('rosterPickerOrder', () => {
    it('puts the party first by slot, then the rest by species and highest level first', () => {
        const roster = [
            entry('z', 'Zubat', -1),
            entry('a-low', 'Abra', -1, 5),
            entry('partner', 'Pikachu', 1),
            entry('a-high', 'Abra', -1, 30),
            entry('leader', 'Totodile', 0),
        ];
        expect(rosterPickerOrder(roster).map(row => row.id)).toEqual(['leader', 'partner', 'a-high', 'a-low', 'z']);
    });

    it('leaves its input alone', () => {
        const roster = [entry('b', 'Bulbasaur', -1), entry('l', 'Eevee', 0)];
        rosterPickerOrder(roster);
        expect(roster.map(row => row.id)).toEqual(['b', 'l']);
    });
});
