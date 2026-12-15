import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    eggRecordOf,
    emptyEggsRecord,
    waitingEgg,
    withArrivalStamped,
    withEggPlace,
    withEggSteps,
    withNewEgg,
    type PmdEgg,
    type PmdEggsRecord,
} from './egg-records';

const WAITING: PmdEgg = {
    id: 'mission:d1:egg',
    species: 'Pichu',
    gender: 'M',
    floor: 3,
    receivedAt: 1_765_000_000_000,
    place: 'bag',
    steps: 40,
    state: 'waiting',
    rosterId: null,
    itemId: null,
    hatchedAt: null,
};

const HATCHED: PmdEgg = {
    id: 'mission:d0:egg',
    species: 'Elekid',
    gender: 'M',
    floor: 5,
    receivedAt: 1_764_000_000_000,
    place: 'storage',
    steps: 250,
    state: 'hatched',
    rosterId: 'roster-1',
    itemId: 'electirizer',
    hatchedAt: 1_764_500_000_000,
};

function stored(...eggs: unknown[]): unknown {
    return { v: 1, eggs };
}

describe('eggRecordOf (doc 91 §8)', () => {
    it('reads a well-formed record back as stored', () => {
        expect(eggRecordOf(stored(WAITING, HATCHED), true)).toEqual({ v: 1, eggs: [WAITING, HATCHED] });
    });

    it('reads anything that is not a record as empty', () => {
        for (const raw of [undefined, null, 7, 'eggs', [], { v: 1 }, { eggs: 'no' }]) {
            expect(eggRecordOf(raw, true), JSON.stringify(raw)).toEqual(emptyEggsRecord());
        }
    });

    it('drops entries it cannot read: no id, no species, a floor below 1, a hatch with no Pokémon', () => {
        const record = eggRecordOf(
            stored(
                { ...WAITING, id: '' },
                { ...WAITING, species: 3 },
                { ...WAITING, floor: 0 },
                { ...WAITING, floor: 2.5 },
                { ...HATCHED, rosterId: null },
                'egg',
                HATCHED,
            ),
            true,
        );
        expect(record.eggs).toEqual([HATCHED]);
    });

    it('keeps one entry per id and one waiting Egg, the first read', () => {
        const second = { ...WAITING, id: 'mission:d2:egg' };
        const record = eggRecordOf(stored(WAITING, { ...WAITING, species: 'Togepi' }, second, HATCHED), true);
        expect(record.eggs).toEqual([WAITING, HATCHED]);
    });

    it('tidies the fields: gender, place, steps and instants', () => {
        const [egg] = eggRecordOf(
            stored({ ...WAITING, gender: 'X', place: 'attic', steps: 9_999, receivedAt: -5, rosterId: 'r', itemId: 'i', hatchedAt: 3 }),
            true,
        ).eggs;
        expect(egg).toEqual({
            ...WAITING,
            gender: null,
            place: 'bag',
            steps: BALANCE.eggs.hatchSteps,
            receivedAt: null,
            rosterId: null,
            itemId: null,
            hatchedAt: null,
        });
        expect(eggRecordOf(stored({ ...WAITING, steps: -3 }), true).eggs[0].steps).toBe(0);
        expect(eggRecordOf(stored({ ...WAITING, steps: 12.7 }), true).eggs[0].steps).toBe(12);
    });

    describe('settled against the bag', () => {
        it('a waiting Egg in the bag with no egg item carried is lost (the collapse cut took it, §2.4 Q1 B)', () => {
            expect(eggRecordOf(stored(WAITING, HATCHED), false).eggs).toEqual([HATCHED]);
            // ...and its place is free for the next Egg a notice brings.
            const next = withNewEgg(eggRecordOf(stored(WAITING, HATCHED), false), { ...WAITING, id: 'mission:d2:egg' }, 'bag', null);
            expect(next).not.toBe('holding');
        });

        it('a waiting Egg in a frozen run\'s bag is kept whole for the rescue: steps and arrival (§2.4)', () => {
            expect(eggRecordOf(stored(WAITING, HATCHED), true).eggs).toEqual([WAITING, HATCHED]);
        });

        it('a waiting Egg in storage needs no item', () => {
            const kept = { ...WAITING, place: 'storage' };
            expect(eggRecordOf(stored(kept), false).eggs).toEqual([kept]);
        });

        it('a waiting Egg stored as in storage while an egg item is carried is in the bag', () => {
            expect(eggRecordOf(stored({ ...WAITING, place: 'storage' }), true).eggs).toEqual([WAITING]);
        });

        it('an egg item with no waiting Egg is nothing: no Egg appears', () => {
            expect(waitingEgg(eggRecordOf(stored(HATCHED), true))).toBeNull();
        });

        it('a hatched entry stands whatever the bag holds', () => {
            expect(eggRecordOf(stored(HATCHED), false).eggs).toEqual([HATCHED]);
        });
    });
});

describe('withNewEgg', () => {
    const egg = { id: 'mission:d3:egg', species: 'Riolu', gender: 'F' as const, floor: 4 };

    it('adds a waiting Egg with no steps, first in the list', () => {
        const next = withNewEgg({ v: 1, eggs: [HATCHED] }, egg, 'storage', null) as PmdEggsRecord;
        expect(next.eggs).toEqual([
            { ...egg, receivedAt: null, place: 'storage', steps: 0, state: 'waiting', rosterId: null, itemId: null, hatchedAt: null },
            HATCHED,
        ]);
        expect(waitingEgg(next)?.id).toBe(egg.id);
    });

    it('refuses a second Egg while one waits (one at a time, §3.4)', () => {
        expect(withNewEgg({ v: 1, eggs: [WAITING] }, egg, 'bag', 1)).toBe('holding');
    });

    it('refuses an id already received, waiting or hatched (a grant cannot pay twice)', () => {
        expect(withNewEgg({ v: 1, eggs: [WAITING] }, { ...egg, id: WAITING.id }, 'bag', 1)).toBe('duplicate');
        expect(withNewEgg({ v: 1, eggs: [HATCHED] }, { ...egg, id: HATCHED.id }, 'bag', 1)).toBe('duplicate');
    });
});

describe('changes to the waiting Egg', () => {
    const record: PmdEggsRecord = { v: 1, eggs: [WAITING, HATCHED] };

    it('moves it, and is the same object when it is already there', () => {
        expect(waitingEgg(withEggPlace(record, 'storage'))?.place).toBe('storage');
        expect(withEggPlace(record, 'bag')).toBe(record);
        expect(withEggPlace({ v: 1, eggs: [HATCHED] }, 'bag').eggs).toEqual([HATCHED]);
    });

    it('stamps an arrival only once', () => {
        const unstamped: PmdEggsRecord = { v: 1, eggs: [{ ...WAITING, receivedAt: null }] };
        expect(waitingEgg(withArrivalStamped(unstamped, 1_766_000_000_000.6))?.receivedAt).toBe(1_766_000_000_000);
        expect(withArrivalStamped(record, 1_766_000_000_000)).toBe(record);
    });

    it('counts steps in the bag, up to the goal and no further', () => {
        expect(waitingEgg(withEggSteps(record, WAITING.id, 10))?.steps).toBe(50);
        const near: PmdEggsRecord = { v: 1, eggs: [{ ...WAITING, steps: BALANCE.eggs.hatchSteps - 1 }] };
        expect(waitingEgg(withEggSteps(near, WAITING.id, 30))?.steps).toBe(BALANCE.eggs.hatchSteps);
        const full: PmdEggsRecord = { v: 1, eggs: [{ ...WAITING, steps: BALANCE.eggs.hatchSteps }] };
        expect(withEggSteps(full, WAITING.id, 1)).toBe(full);
    });

    it('counts nothing for another Egg, one in storage, or a step count that is not a step', () => {
        expect(withEggSteps(record, 'mission:other:egg', 10)).toBe(record);
        const kept = withEggPlace(record, 'storage');
        expect(withEggSteps(kept, WAITING.id, 10)).toBe(kept);
        for (const steps of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(withEggSteps(record, WAITING.id, steps), String(steps)).toBe(record);
        }
    });
});
