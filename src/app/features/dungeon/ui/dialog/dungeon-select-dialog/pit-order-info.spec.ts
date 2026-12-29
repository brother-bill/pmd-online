import { describe, expect, it } from 'vitest';
import { PIT_ORDER_DAILY } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../testing/en-pack';
import { usePitOrder } from '../../../../../../testing/pit-order-switch';
import { pitFloorDef } from '../../../../../shared/config/pit-config';
import { PIT_STRENGTH } from '../../../../../shared/lib/pit-order/pit-order';
import { pitEntryInfo } from './gate-info';
import { pitOrderInfo, type PitOrderAsk } from './pit-order-info';

/** What the Pit's panel says about the order of the day (doc 106 §7) and its mini bosses (doc 103 §7), and when it says nothing new. */

const TODAY = '2027-01-06';
const OLD_WORDS = "Every 5 floors the pit takes on the next dungeon's ground and Pokémon.";
const DAILY = "Every 5 floors the pit takes on another dungeon's ground and Pokémon. The order changes every day.";
const STRENGTH = 'Wild Pokémon are as strong as the floor, whichever dungeon they come from.';
const DEEP = 'Wild Pokémon get much stronger from floor 130 down to floor 520. Below that they stay the same.';

const guardianOn = (floor: number) => pitFloorDef(floor, { pitDay: TODAY, pitRule: PIT_ORDER_DAILY }).boss.species;
const MINI_BOSSES = 'Every 10 floors a mini boss guards the stairs, on a floor of its own. Each player gets 500 Poké and an item for beating it.';
const GUARDIANS = `Today's guardians: ${guardianOn(50)} on floor 50, ${guardianOn(100)} on floor 100.`;

function orderWords(ask: Partial<PitOrderAsk> = {}): string[] {
    const pitOrder = pitOrderInfo({ parked: null, alike: () => true, today: TODAY, locale: 'en', ...ask });
    const { rules } = pitEntryInfo({ t: enInstant, pitOrder });
    const plain = pitEntryInfo({ t: enInstant }).rules;
    return rules.filter(rule => rule === OLD_WORDS || !plain.includes(rule));
}

const parkedOn = (order: object) => ({ pitParty: [order] });
const daily = (pitDay: string) => parkedOn({ pitDay, pitRule: PIT_ORDER_DAILY });

describe('the Pit’s panel with the order of the day on', () => {
    usePitOrder(true);

    it('says the order changes, what sets the strength and who guards today', () => {
        expect(orderWords()).toEqual([DAILY, STRENGTH, DEEP, GUARDIANS, MINI_BOSSES]);
    });

    it('says which day’s order a parked run keeps, beside today’s guardians', () => {
        expect(orderWords({ parked: daily('2027-01-04') })).toEqual([DAILY, STRENGTH, GUARDIANS, 'Your run keeps the order of January 4.', MINI_BOSSES]);
        expect(orderWords({ parked: daily('2026-12-30') })).toContain('Your run keeps the order of December 30, 2026.');
    });

    it('does not promise the deep floors\' strength to a parked run that set out before it', () => {
        const parked = (pitStrength?: number) => ({ pitOrder: { pitDay: '2027-01-04', pitRule: PIT_ORDER_DAILY, ...(pitStrength ? { pitStrength } : {}) } });
        expect(orderWords({ parked: parked() })).not.toContain(DEEP);
        expect(orderWords({ parked: parked(PIT_STRENGTH) })).toContain(DEEP);
    });

    it('keeps the old words for a run parked before there was an order of the day', () => {
        expect(orderWords({ parked: parkedOn({}) })).toEqual([OLD_WORDS]);
        expect(orderWords({ parked: {} })).toEqual([OLD_WORDS]);
    });

    it('says the day a run saved only on its way in set out on, too', () => {
        const parked = { pitOrder: { pitDay: '2027-01-04', pitRule: PIT_ORDER_DAILY } };
        expect(orderWords({ parked })).toEqual([DAILY, STRENGTH, GUARDIANS, 'Your run keeps the order of January 4.', MINI_BOSSES]);
        expect(orderWords({ parked: { pitOrder: { pitRule: 0 } } })).toEqual([OLD_WORDS]);
    });

    it('keeps the old words where a teammate’s game cannot lay the order, but not for a run parked in it', () => {
        const alike = () => false;
        expect(orderWords({ alike })).toEqual([OLD_WORDS]);
        expect(orderWords({ alike, parked: daily('2027-01-04') })).toContain('Your run keeps the order of January 4.');
    });
});

describe('the Pit’s panel with the order of the day off', () => {
    usePitOrder(false);

    it('says nothing new, whatever is parked', () => {
        for (const parked of [null, parkedOn({}), daily('2027-01-04')]) expect(orderWords({ parked })).toEqual([OLD_WORDS]);
    });
});
