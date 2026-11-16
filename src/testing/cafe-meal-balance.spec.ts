import { describe, expect, it } from 'vitest';
import { CAFE_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../app/shared/config/balance.config';
import { RECIPES } from '../app/features/restaurant/config/recipes.config';
import { CAFE_MEALS } from '../app/features/restaurant/config/cafe-meals.config';
import {
    cafeMealBellyBonus,
    cafeMealBellyInterval,
    cafeMealEffect,
    cafeMealFloorsLeft,
    cafeMealHolds,
    cafeMealLastFloor,
    cafeMealRunOf,
    cafeMealXpMultiplier,
} from '../app/features/restaurant/lib/economy/cafe-meal';
import {
    creditWage,
    eatMeal,
    emptyRestaurantRecord,
    restaurantRecordOf,
    takeMeal,
} from '../app/features/restaurant/lib/economy/restaurant-records';

/**
 * A Zosma café meal's balance (#4189, doc 75 §2.6, §4.3, §4.4): what
 * `BALANCE.cafeMeal` promises, pinned against the arithmetic that keeps it.
 *
 *  - **Caps**: the price is a sink a whole crew's wages never exceed; the
 *    wage stops at its daily cap; the belly bonus stops at its max; each
 *    buff stops at its IQ skill's number.
 *  - **Non-stacking**: one meal slot, the last meal eaten, spent by one run.
 *  - **Expiry**: an uneaten meal waits `validGameDays`; an eaten one's buff
 *    lasts `floors` floors and ends with the run.
 */

const MEAL = BALANCE.cafeMeal;
/** Energy Saver's belly interval and Exp. Elite's multiplier (`iq-skills.ts`), and the plain values. */
const ENERGY_SAVER = 4;
const PLAIN_INTERVAL = 3;
const EXP_ELITE = 1.1;

describe('café meal balance: caps (doc 75 §2.6, §4.4)', () => {
    it('a full crew’s wages for one dish never exceed its price, so ordering from your own crew only loses Poké', () => {
        expect(MEAL.wage * CAFE_LIMITS.crewMax).toBeLessThanOrEqual(MEAL.price);
    });

    it('prices and pays in whole, positive Poké', () => {
        for (const n of [MEAL.price, MEAL.wage, MEAL.wageDailyCap]) {
            expect(Number.isInteger(n)).toBe(true);
            expect(n).toBeGreaterThan(0);
        }
        expect(MEAL.wageDailyCap).toBeGreaterThanOrEqual(MEAL.wage);
    });

    it('pays the wage dish by dish up to the daily cap, then nothing until the next game day', () => {
        let record = emptyRestaurantRecord();
        let paid = 0;
        for (let dish = 0; dish < 100; dish++) {
            const step = creditWage(record, '2026-11-15');
            record = step.record;
            paid += step.credited;
            expect(step.credited).toBeLessThanOrEqual(MEAL.wage);
        }
        expect(paid).toBe(MEAL.wageDailyCap);
        expect(record.zosmaWage).toEqual({ day: '2026-11-15', earned: MEAL.wageDailyCap });
        const nextDay = creditWage(record, '2026-11-16');
        expect(nextDay.credited).toBe(MEAL.wage);
        expect(nextDay.record.zosmaWage).toEqual({ day: '2026-11-16', earned: MEAL.wage });
    });

    it('never pays a partial wage over the cap', () => {
        const record = { ...emptyRestaurantRecord(), zosmaWage: { day: '2026-11-15', earned: MEAL.wageDailyCap - 5 } };
        expect(creditWage(record, '2026-11-15').credited).toBe(5);
    });

    it('does not reopen a capped day when the clock is wound back (a stamp ahead of today)', () => {
        const record = { ...emptyRestaurantRecord(), zosmaWage: { day: '2026-11-16', earned: MEAL.wageDailyCap } };
        expect(creditWage(record, '2026-11-15').credited).toBe(0);
    });

    it('caps every dish’s belly bonus at maxBellyBonus.max, and gives every dish one', () => {
        for (const dish of RECIPES) {
            const bonus = cafeMealBellyBonus(dish.id);
            expect(bonus).toBeGreaterThan(0);
            expect(bonus).toBeLessThanOrEqual(MEAL.maxBellyBonus.max);
        }
    });

    it('keeps the belly bonus a café treat, under Well rested’s night in bed', () => {
        expect(MEAL.maxBellyBonus.max).toBeLessThanOrEqual(BALANCE.home.restedMaxBellyBonus);
    });

    it('hearty slows the belly to Energy Saver’s number, and with Energy Saver adds nothing', () => {
        expect(MEAL.buffs.hearty.bellyDepleteInterval).toBe(ENERGY_SAVER);
        expect(cafeMealBellyInterval(PLAIN_INTERVAL, 'hearty')).toBe(ENERGY_SAVER);
        expect(cafeMealBellyInterval(ENERGY_SAVER, 'hearty')).toBe(ENERGY_SAVER);
        expect(cafeMealBellyInterval(PLAIN_INTERVAL, 'bright')).toBe(PLAIN_INTERVAL);
        expect(cafeMealBellyInterval(PLAIN_INTERVAL, null)).toBe(PLAIN_INTERVAL);
    });

    it('bright is a small EXP nudge under Exp. Elite, and with Exp. Elite adds nothing (the larger, never the product)', () => {
        expect(MEAL.buffs.bright.xpMult).toBeGreaterThan(1);
        expect(MEAL.buffs.bright.xpMult).toBeLessThan(EXP_ELITE);
        expect(cafeMealXpMultiplier(1, 'bright')).toBe(MEAL.buffs.bright.xpMult);
        expect(cafeMealXpMultiplier(EXP_ELITE, 'bright')).toBe(EXP_ELITE);
        expect(cafeMealXpMultiplier(1, 'hearty')).toBe(1);
        expect(cafeMealXpMultiplier(1, null)).toBe(1);
    });
});

describe('café meal balance: one slot, never stacking (doc 75 §4.3)', () => {
    it('a new meal replaces the last one rather than adding to it', () => {
        const first = eatMeal(emptyRestaurantRecord(), 'steak', '2026-11-14');
        const second = eatMeal(first, 'wonder_parfait', '2026-11-15');
        expect(second.meal).toEqual({ dish: 'wonder_parfait', day: '2026-11-15' });
        expect(takeMeal(second, '2026-11-15').dish).toBe('wonder_parfait');
    });

    it('the same dish twice is still one meal, with one belly bonus', () => {
        const once = eatMeal(emptyRestaurantRecord(), 'lum_soup', '2026-11-15');
        const twice = eatMeal(once, 'lum_soup', '2026-11-15');
        expect(twice.meal).toEqual(once.meal);
        expect(cafeMealEffect({ dish: 'lum_soup', floorsLeft: MEAL.floors })?.bellyBonus).toBe(cafeMealBellyBonus('lum_soup'));
    });

    it('one run spends the meal: a second take finds none', () => {
        const fed = eatMeal(emptyRestaurantRecord(), 'steak', '2026-11-15');
        const taken = takeMeal(fed, '2026-11-15');
        expect(taken.dish).toBe('steak');
        expect(taken.record.meal).toBeUndefined();
        expect(takeMeal(taken.record, '2026-11-15').dish).toBeNull();
    });

    it('a meal’s effect is ONE buff, never both', () => {
        for (const dish of Object.keys(CAFE_MEALS)) {
            const effect = cafeMealEffect({ dish, floorsLeft: MEAL.floors })!;
            expect(effect.buff).toBe(CAFE_MEALS[dish]);
        }
    });

    it('eats nothing for a dish with no meal row', () => {
        const record = emptyRestaurantRecord();
        expect(eatMeal(record, 'moon_pie', '2026-11-15')).toBe(record);
    });

    it('reads a stored meal and wage defensively', () => {
        const raw = { ...emptyRestaurantRecord(), meal: { dish: 'steak', day: '2026-11-15' }, zosmaWage: { day: '2026-11-15', earned: 40 } };
        expect(restaurantRecordOf(raw).meal).toEqual({ dish: 'steak', day: '2026-11-15' });
        expect(restaurantRecordOf(raw).zosmaWage).toEqual({ day: '2026-11-15', earned: 40 });
        const junk = { ...emptyRestaurantRecord(), meal: { dish: 'moon_pie', day: 7 }, zosmaWage: { earned: -3 } };
        expect(restaurantRecordOf(junk).meal).toBeUndefined();
        expect(restaurantRecordOf(junk).zosmaWage).toBeUndefined();
        expect(restaurantRecordOf({ ...raw, zosmaWage: { day: '2026-11-15', earned: 'lots' } }).zosmaWage).toEqual({
            day: '2026-11-15',
            earned: 0,
        });
    });
});

describe('café meal balance: expiry (doc 75 §4.3)', () => {
    it('an uneaten meal waits validGameDays game days, then is gone', () => {
        expect(MEAL.validGameDays).toBe(BALANCE.home.restedValidGameDays);
        expect(cafeMealHolds('2026-11-15', '2026-11-15')).toBe(true);
        expect(cafeMealHolds('2026-11-14', '2026-11-15')).toBe(MEAL.validGameDays > 1);
        expect(cafeMealHolds('2026-11-13', '2026-11-15')).toBe(MEAL.validGameDays > 2);
        const stale = takeMeal(eatMeal(emptyRestaurantRecord(), 'steak', '2026-11-01'), '2026-11-15');
        expect(stale.dish).toBeNull();
        expect(stale.record.meal).toBeUndefined(); // cleared, not left to linger
    });

    it('never honors a stamp it cannot read; a stamp ahead of today is today’s', () => {
        expect(cafeMealHolds(undefined, '2026-11-15')).toBe(false);
        expect(cafeMealHolds('soon', '2026-11-15')).toBe(false);
        expect(cafeMealHolds('2026-11-20', '2026-11-15')).toBe(true);
    });

    it('the buff lasts `floors` floors from the first, then 0, while the belly bonus stays all run', () => {
        const last = cafeMealLastFloor(1, MEAL.floors);
        const left = [1, 2, 3, 4, 5, 6].map(floor => cafeMealFloorsLeft(last, floor));
        expect(left).toEqual([3, 2, 1, 0, 0, 0].map(n => Math.min(n, MEAL.floors)));
        expect(MEAL.floors).toBe(3);
        expect(cafeMealEffect({ dish: 'steak', floorsLeft: 0 })).toEqual({ bellyBonus: cafeMealBellyBonus('steak'), buff: null });
        expect(cafeMealEffect({ dish: 'steak', floorsLeft: 1 })).toEqual({ bellyBonus: cafeMealBellyBonus('steak'), buff: 'hearty' });
    });

    it('counts from whatever floor the run took it on (a follower joining deeper)', () => {
        const last = cafeMealLastFloor(4, MEAL.floors);
        expect([4, 5, 6, 7].map(floor => cafeMealFloorsLeft(last, floor))).toEqual([3, 2, 1, 0]);
    });

    it('a parked meal reads back clamped: never more floors than a meal has', () => {
        expect(cafeMealRunOf({ dish: 'steak', floorsLeft: 99 })).toEqual({ dish: 'steak', floorsLeft: MEAL.floors });
        expect(cafeMealRunOf({ dish: 'steak', floorsLeft: -2 })).toEqual({ dish: 'steak', floorsLeft: 0 });
        expect(cafeMealRunOf({ dish: 'moon_pie', floorsLeft: 2 })).toBeUndefined();
        expect(cafeMealRunOf(['steak', 2])).toBeUndefined();
        expect(cafeMealLastFloor(2, 99)).toBe(2 + MEAL.floors - 1);
    });

    it('no meal is every number as without one (the combat goldens)', () => {
        expect(cafeMealEffect(null)).toBeNull();
    });
});
