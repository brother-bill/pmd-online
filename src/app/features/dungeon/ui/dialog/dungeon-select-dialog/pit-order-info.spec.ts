import { describe, expect, it } from 'vitest';
import { PIT_ORDER_DAILY } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../testing/en-pack';
import { usePitOrder } from '../../../../../../testing/pit-order-switch';
import { pitFloorDef } from '../../../../../shared/config/pit-config';
import { pitEntryInfo } from './gate-info';
import { pitOrderInfo, type PitOrderAsk } from './pit-order-info';

/** What the Pit's panel says about the order of the day (doc 106 §7), and when it says nothing new. */

const TODAY = '2027-01-06';
const OLD_WORDS = "Every 5 floors the pit takes on the next dungeon's ground and Pokémon.";
const DAILY = "Every 5 floors the pit takes on another dungeon's ground and Pokémon. The order changes every day.";
const STRENGTH = 'Wild Pokémon are as strong as the floor, whichever dungeon they come from.';

const guardianOn = (floor: number) => pitFloorDef(floor, { pitDay: TODAY, pitRule: PIT_ORDER_DAILY }).boss.species;
const GUARDIANS = `Today's guardians: ${guardianOn(50)} on floor 50, ${guardianOn(100)} on floor 100.`;

function orderWords(ask: Partial<PitOrderAsk> = {}): string[] {
    const pitOrder = pitOrderInfo({ parked: null, alike: () => true, today: TODAY, locale: 'en', ...ask });
    const { rules } = pitEntryInfo({ t: enInstant, pitOrder });
    const plain = pitEntryInfo({ t: enInstant }).rules;
    return rules.filter(rule => rule === OLD_WORDS || !plain.includes(rule));
}

const parkedOn = (order: object) => ({ floorNumber: 37, pitParty: [order] });
const daily = (pitDay: string) => parkedOn({ pitDay, pitRule: PIT_ORDER_DAILY });

describe('the Pit’s panel with the order of the day on', () => {
    usePitOrder(true);

    it('says the order changes, what sets the strength and who guards today', () => {
        expect(orderWords()).toEqual([DAILY, STRENGTH, GUARDIANS]);
    });

    it('says which day’s order a parked run keeps, beside today’s guardians', () => {
        expect(orderWords({ parked: daily('2027-01-04') })).toEqual([DAILY, STRENGTH, GUARDIANS, 'Your run keeps the order of January 4.']);
        expect(orderWords({ parked: daily('2026-12-30') }).at(-1)).toBe('Your run keeps the order of December 30, 2026.');
    });

    it('keeps the old words for a run parked before there was an order of the day', () => {
        expect(orderWords({ parked: parkedOn({}) })).toEqual([OLD_WORDS]);
        expect(orderWords({ parked: { floorNumber: 37 } })).toEqual([OLD_WORDS]);
    });

    it('says the day a run saved only on its way in set out on, too', () => {
        const parked = { floorNumber: 1, pitOrder: { pitDay: '2027-01-04', pitRule: PIT_ORDER_DAILY } };
        expect(orderWords({ parked })).toEqual([DAILY, STRENGTH, GUARDIANS, 'Your run keeps the order of January 4.']);
        expect(orderWords({ parked: { floorNumber: 1, pitOrder: { pitRule: 0 } } })).toEqual([OLD_WORDS]);
    });

    it('tells an older row of a run saved only on its way in as a new one: it takes its order when it is entered', () => {
        expect(orderWords({ parked: { floorNumber: 1 } })).toEqual([DAILY, STRENGTH, GUARDIANS]);
    });

    it('keeps the old words where a teammate’s game cannot lay the order, but not for a run parked in it', () => {
        const alike = () => false;
        expect(orderWords({ alike })).toEqual([OLD_WORDS]);
        expect(orderWords({ alike, parked: { floorNumber: 1 } })).toEqual([OLD_WORDS]);
        expect(orderWords({ alike, parked: daily('2027-01-04') })).toContain('Your run keeps the order of January 4.');
    });
});

describe('the Pit’s panel with the order of the day off', () => {
    usePitOrder(false);

    it('says nothing new, whatever is parked', () => {
        for (const parked of [null, parkedOn({}), daily('2027-01-04')]) expect(orderWords({ parked })).toEqual([OLD_WORDS]);
    });
});
