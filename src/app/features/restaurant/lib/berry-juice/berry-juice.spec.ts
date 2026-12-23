import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { MAX_IQ } from '../../../../shared/lib/pokemon-data';
import {
    JUICE_BERRY_IDS,
    berriesLeft,
    berryJuiceToday,
    berryPiles,
    formatBerryJuice,
    parseBerryJuice,
    planBerryJuice,
    takeFromMix,
} from './berry-juice';

/** Berry juice's rules (owner 2026-12-23, doc 45 §21): three berries for +1 IQ, 30 a game day. */
describe('berry juice', () => {
    it('takes exactly the berries that cure one condition, never the Lum Berry', () => {
        const single = Object.values(ITEM_REGISTRY)
            .filter(def => def.category === 'berry' && def.effect.kind === 'cure-status' && def.effect.statuses !== 'all')
            .map(def => def.id);
        expect(JUICE_BERRY_IDS).toEqual(single);
    });

    it("is the owner's numbers, and a day's berries leave none over", () => {
        expect(BALANCE.berryJuice).toEqual({ berriesPerIq: 3, berriesPerDay: 30 });
    });

    it.each([
        [0, 2, 0, 0],
        [0, 3, 1, 3],
        [40, 8, 2, 6],
        [40, 30, 10, 30],
        [MAX_IQ - 1, 30, 1, 3],
        [MAX_IQ, 30, 0, 0],
    ])('from IQ %i, %i berries give +%i and use %i', (iq, berries, gain, used) => {
        expect(planBerryJuice(iq, berries)).toEqual({ gain, used });
    });

    it('offers loose bag copies and free storage copies, never stuck or locked ones', () => {
        const storage = [
            { itemId: 'pecha_berry', qty: 7, lockedQty: 9 },
            { itemId: 'aspear_berry', qty: 0, lockedQty: 3 },
        ];
        const piles = berryPiles(
            [
                { itemId: 'rawst_berry', qty: 5, stickyQty: 2 },
                { itemId: 'cheri_berry', qty: 1, stickyQty: 1 },
                { itemId: 'lum_berry', qty: 4, stickyQty: 0 },
            ],
            storage,
        );
        expect(piles).toEqual([
            { itemId: 'pecha_berry', source: 'storage', count: 7 },
            { itemId: 'rawst_berry', source: 'bag', count: 3 },
        ]);
    });

    it('takes the first of a mix and leaves the rest', () => {
        const mix = [
            { itemId: 'pecha_berry', source: 'bag', count: 2 },
            { itemId: 'cheri_berry', source: 'storage', count: 3 },
        ] as const;
        expect(takeFromMix(mix, 3)).toEqual([mix[0], { ...mix[1], count: 1 }]);
        expect(takeFromMix(mix, 2)).toEqual([mix[0]]);
    });
});

describe('the day’s count', () => {
    const DAY = new Date('2026-12-22T17:00:00Z');
    /** 1:30 AM in New York on the 23rd: still the 22nd's game day. */
    const BEFORE_ROLL = new Date('2026-12-23T06:30:00Z');
    const NEXT_DAY = new Date('2026-12-23T17:00:00Z');

    it('survives the trip through the save, and anything else reads as never blended', () => {
        const record = { day: '2026-12-22', blended: 27 };
        expect(parseBerryJuice(formatBerryJuice(record))).toEqual(record);
        for (const junk of [undefined, 3, true, '', '2026-12-22', '2026-12-22|-3', '2026-12-22|3|x']) {
            expect(parseBerryJuice(junk)).toEqual({ day: '', blended: 0 });
        }
    });

    it('starts again at the game day, not at midnight', () => {
        const record = { day: '2026-12-22', blended: 27 };
        expect(berriesLeft(berryJuiceToday(record, DAY))).toBe(3);
        expect(berriesLeft(berryJuiceToday(record, BEFORE_ROLL))).toBe(3);
        expect(berriesLeft(berryJuiceToday(record, NEXT_DAY))).toBe(30);
    });

    it('opens no second allowance on a clock wound back', () => {
        const ahead = { day: '2026-12-23', blended: 30 };
        expect(berryJuiceToday(ahead, DAY)).toEqual({ day: '2026-12-22', blended: 30 });
    });
});
