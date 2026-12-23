import {
    duplicateThanks,
    formatSpareThanks,
    parseSpareThanks,
    spareThanksToday,
    type SpareThanksRecord,
} from './duplicate-thanks';
import type { PmdRosterEntry, RosterOrigin } from '../../../core/services/database/database.service';
import { getItemDef } from '../../config/item-registry';
import { GUMMI_TYPES } from '../pokemon-data';

let next = 0;
const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: `mon-${next++}`,
    species: 'Pikachu',
    dexNo: 25,
    level: 10,
    xp: 100,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    origin: 'wild',
    ...overrides,
});
const many = (count: number, overrides: Partial<PmdRosterEntry> = {}) =>
    Array.from({ length: count }, () => entry(overrides));
/** The copies that stay, so every freed one is a spare. */
const stays = (...freed: PmdRosterEntry[]) => freed.map(e => ({ ...e, id: `kept-${e.id}`, origin: 'gift' as const }));

const thanksFor = (freed: PmdRosterEntry[], given = 0) => duplicateThanks(freed, stays(...freed), given);

describe('duplicateThanks: how many Gummis', () => {
    it.each([
        [4, 0, 4],
        [5, 1, 0],
        [9, 1, 4],
        [10, 2, 0],
    ])('%i plain spares give %i, with %i points left over', (spares, count, leftover) => {
        expect(thanksFor(many(spares))).toEqual({
            points: spares,
            leftover,
            itemId: 'electric_gummi',
            count,
            withheld: 0,
            dayFull: false,
        });
    });

    it('counts a shiny spare as five', () => {
        expect(thanksFor([entry({ shiny: true })])).toMatchObject({ points: 5, count: 1, leftover: 0 });
    });

    it('adds plain and shiny spares together', () => {
        expect(thanksFor([entry({ shiny: true }), ...many(6)])).toMatchObject({ points: 11, count: 2, leftover: 1 });
    });

    it('stops at three a day, and says how many the limit withheld', () => {
        expect(thanksFor(many(23))).toMatchObject({ points: 23, count: 3, withheld: 1, dayFull: false });
        expect(thanksFor(many(15))).toMatchObject({ count: 3, withheld: 0 });
        expect(thanksFor(many(10), 2)).toMatchObject({ count: 1, withheld: 1, dayFull: false });
        expect(thanksFor(many(10), 3)).toMatchObject({ count: 0, withheld: 2, dayFull: true });
        expect(thanksFor(many(1), 3)).toMatchObject({ count: 0, withheld: 0, dayFull: true });
    });
});

describe('duplicateThanks: which ones pay', () => {
    // Every origin, held to the contract's list by tsc: a new one is decided here.
    const PAYS: Record<RosterOrigin, boolean> = {
        wild: true,
        boss: true,
        pond: true,
        egg: true,
        unfiled: true,
        quiz: false,
        partner: false,
        minecraft: false,
        brobot: false,
        vault: false,
        gift: false,
        raid: false,
    };

    it.each(Object.entries(PAYS) as [RosterOrigin, boolean][])('%s: %s', (origin, pays) => {
        const freed = many(5, { origin });
        expect(duplicateThanks(freed, [entry()], 0)?.count ?? 0).toBe(pays ? 1 : 0);
        if (!pays) expect(duplicateThanks(freed, [entry()], 0)).toBeNull();
    });

    it('pays for an entry with no origin, which is unfiled', () => {
        const freed = many(5).map(({ origin: _origin, ...rest }) => rest);
        expect(duplicateThanks(freed, [entry()], 0)?.count).toBe(1);
    });

    it('pays nothing for a Pokémon that was the only one, or for no Pokémon', () => {
        expect(duplicateThanks([entry()], [entry({ species: 'Eevee' })], 0)).toBeNull();
        expect(duplicateThanks([], [entry()], 0)).toBeNull();
        // A plain copy that stays does not make a shiny a spare.
        expect(duplicateThanks([entry({ shiny: true })], [entry()], 0)).toBeNull();
    });

    it('keeps one back when every copy goes, for the plain and the shiny each', () => {
        expect(duplicateThanks(many(5), [], 0)).toMatchObject({ points: 4, count: 0 });
        expect(duplicateThanks(many(6), [], 0)).toMatchObject({ points: 5, count: 1 });
        expect(duplicateThanks([...many(6), ...many(2, { shiny: true })], [], 0)).toMatchObject({ points: 10, count: 2 });
    });

    it('keeps back one that would not pay anyway, if there is one', () => {
        expect(duplicateThanks([...many(5), entry({ origin: 'minecraft' })], [], 0)).toMatchObject({ points: 5 });
        expect(duplicateThanks(many(3, { origin: 'gift' }), [], 0)).toBeNull();
    });
});

describe('duplicateThanks: which Gummi', () => {
    const itemOf = (freed: PmdRosterEntry[]) => thanksFor(freed)?.itemId;

    it('is the type with the most points, a shiny counting for five', () => {
        expect(itemOf([...many(3), ...many(2, { species: 'Squirtle' })])).toBe('electric_gummi');
        expect(itemOf([...many(4), entry({ species: 'Squirtle', shiny: true })])).toBe('water_gummi');
    });

    it('counts both types of a dual-type Pokémon', () => {
        // Grass 2, Poison 2 + 1, Electric 2.
        expect(
            itemOf([...many(2, { species: 'Bulbasaur' }), entry({ species: 'Ekans' }), ...many(2)]),
        ).toBe('poison_gummi');
    });

    it('gives a tie to the first in GUMMI_TYPES order, whatever order they were freed in', () => {
        // Poison/Flying: Poison comes first.
        expect(itemOf(many(5, { species: 'Zubat' }))).toBe('poison_gummi');
        const tie = [...many(5), ...many(5, { species: 'Squirtle' })];
        expect(itemOf(tie)).toBe('water_gummi');
        expect(itemOf([...tie].reverse())).toBe('water_gummi');
    });

    it('does not count a Pokémon that pays nothing', () => {
        const freed = [...many(5), ...many(9, { species: 'Squirtle', origin: 'brobot' })];
        expect(itemOf(freed)).toBe('electric_gummi');
    });

    it('is an item for every type', () => {
        for (const type of GUMMI_TYPES) expect(getItemDef(`${type.toLowerCase()}_gummi`)).toBeDefined();
    });
});

describe('the day record', () => {
    // Noon and 01:00 in New York: the game day rolls at 02:00.
    const DEC_22 = new Date('2026-12-22T17:00:00Z');
    const DEC_23_BEFORE_ROLL = new Date('2026-12-23T06:00:00Z');
    const DEC_23 = new Date('2026-12-23T17:00:00Z');
    const given: SpareThanksRecord = { day: '2026-12-22', given: 2, owed: null };

    it('reads back what it wrote, with and without Gummis owed', () => {
        expect(parseSpareThanks(formatSpareThanks(given))).toEqual(given);
        const owed = { ...given, owed: { grantId: 'spare-thanks:a|b', itemId: 'grass_gummi', qty: 2 } };
        expect(parseSpareThanks(formatSpareThanks(owed))).toEqual(owed);
    });

    it.each([undefined, 3, true, '', 'nonsense', '2026-12-22', '2026-12-22|x', '2026-12-22|1|sword|1|id'])(
        'reads %j as never given',
        stored => {
            expect(parseSpareThanks(stored)).toEqual({ day: '', given: 0, owed: null });
        },
    );

    it('keeps the count through the game day and starts again on the next', () => {
        expect(spareThanksToday(given, DEC_22).given).toBe(2);
        expect(spareThanksToday(given, DEC_23_BEFORE_ROLL).given).toBe(2);
        expect(spareThanksToday(given, DEC_23)).toEqual({ day: '2026-12-23', given: 0, owed: null });
    });

    it('keeps the count when the clock is wound back', () => {
        expect(spareThanksToday({ ...given, day: '2026-12-23' }, DEC_22)).toEqual({ ...given, day: '2026-12-22' });
    });
});
