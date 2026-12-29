import { describe, expect, it } from 'vitest';
import { PIT_ORDER_VECTORS, type PitRunOrder } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { PIT_STRENGTH, parkedPitOrder, pitDeepClimb, pitFloorStrengths, pitOrderKnown, pitOrderToPark, pitRunOrderOf, withPitOrder } from './pit-order';

/** The order a Pit run keeps to its end, as a save row and a party's message name it (doc 106 §5.3). */
const DAY = { pitDay: '2027-01-04', pitRule: 1 };

describe("a Pit run's order", () => {
    it('reads the order of the day, and the main quest\'s as no order at all', () => {
        expect(pitRunOrderOf({ ...DAY, other: 1 } as object)).toEqual(DAY);
        for (const old of [{}, { pitRule: 0 }, { pitDay: DAY.pitDay }, { ...DAY, pitRule: 0 }]) expect(pitRunOrderOf(old)).toEqual({});
    });

    it('refuses an order no run can have', () => {
        for (const bad of [
            { pitRule: 1 }, { pitRule: 1, pitDay: '2027-02-29' }, { pitRule: 1, pitDay: 'today' }, { pitRule: 1, pitDay: 20270104 }, { pitRule: 1, pitDay: null },
            { ...DAY, pitRule: -1 }, { ...DAY, pitRule: 1.5 }, { ...DAY, pitRule: '1' }, { ...DAY, pitRule: null }, { ...DAY, pitRule: 1001 }, { pitDay: 'x' },
            { ...DAY, pitStrength: 0 }, { ...DAY, pitStrength: 1.5 }, { ...DAY, pitStrength: '2' }, { ...DAY, pitStrength: null }, { ...DAY, pitStrength: 1001 },
        ]) expect(pitRunOrderOf(bad), JSON.stringify(bad)).toBeNull();
    });

    it('keeps a rule newer than this build, which it knows it cannot lay', () => {
        const newer = pitRunOrderOf({ ...DAY, pitRule: 2 })!;
        expect(newer).toEqual({ ...DAY, pitRule: 2 });
        expect(pitOrderKnown(newer)).toBe(false);
        for (const known of [{}, DAY]) expect(pitOrderKnown(known)).toBe(true);
        // The contracts' own examples: whatever names a dungeon can be laid
        for (const { floor, dungeon, ...order } of PIT_ORDER_VECTORS.floors) {
            if (dungeon !== null) expect(pitOrderKnown(order), `${JSON.stringify(order)} floor ${floor}`).toBe(true);
        }
    });

    it('a parked run goes on in its own, and one parked before there was another in the main quest\'s', () => {
        const row = (...pitParty: object[]) => ({ pitParty });
        expect(parkedPitOrder(row(DAY, {}))).toEqual(DAY);
        expect(parkedPitOrder(row({}, {}))).toEqual({});
        expect(parkedPitOrder(row({ pitRule: 1 }))).toEqual({});
        // Saved on its way in, before it had a team to say it on
        for (const bare of [{}, row()]) expect(parkedPitOrder(bare)).toEqual({});
    });

    it('a parked run\'s own word goes first, with no team to say it on too, and one that does not read is none', () => {
        for (const order of [DAY, {}, { ...DAY, pitRule: 2 }]) {
            const pitOrder = pitOrderToPark(order);
            expect(parkedPitOrder({ pitOrder })).toEqual(order);
            expect(parkedPitOrder({ pitOrder, pitParty: [{ pitDay: '2027-01-01', pitRule: 1 }] })).toEqual(order);
        }
        expect(pitOrderToPark({})).toEqual({ pitRule: 0 });
        expect(parkedPitOrder({ pitOrder: { pitRule: 1 } })).toEqual({});
        expect(parkedPitOrder({ pitOrder: { pitRule: 1 }, pitParty: [DAY] })).toEqual(DAY);
    });

    it('is on the leader\'s row alone, and the run\'s word replaces the row\'s', () => {
        const [a, b]: (PitRunOrder & { id: string })[] = [{ id: 'a' }, { id: 'b' }];
        expect(withPitOrder([a, b], DAY)).toEqual([{ ...a, ...DAY }, b]);
        const back = withPitOrder([{ ...a, ...DAY }, b], {});
        expect(back).toEqual([a, b]);
        expect(back[0]).not.toHaveProperty('pitDay');
        expect(withPitOrder([], DAY)).toEqual([]);
    });

    it('names the strengths its floors have, and one that names none has the first', () => {
        const now = { ...DAY, pitStrength: PIT_STRENGTH };
        expect(pitRunOrderOf(now)).toEqual(now);
        expect(parkedPitOrder({ pitOrder: pitOrderToPark(now) })).toEqual(now);
        // Parked before there were others
        expect(parkedPitOrder({ pitOrder: pitOrderToPark(DAY) })).toEqual(DAY);
        expect(pitFloorStrengths(DAY)).toBe(BALANCE.pitOrder.pastFloorStrengths[0]);
        expect(pitFloorStrengths(now)).toBe(BALANCE.pitOrder.floorStrength);
        // The main quest's order has none, and the leader's row for older games does not say it
        expect(pitRunOrderOf({ pitRule: 0, pitStrength: 2 })).toEqual({});
        // Strengths newer than this build: it knows it cannot lay them
        expect([PIT_STRENGTH, PIT_STRENGTH + 1].map(pitStrength => pitOrderKnown({ ...DAY, pitStrength }))).toEqual([true, false]);
    });

    it('says between which floors its wild Pokémon climb past the first strengths', () => {
        expect(pitDeepClimb({ ...DAY, pitStrength: PIT_STRENGTH })).toEqual({ from: 130, to: 520 });
        expect(pitDeepClimb(DAY)).toBeNull();
    });
});
