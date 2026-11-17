import { healGameDayStamp, parseDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { cafeMealBuff, type CafeMealBuff } from '../../../../shared/config/cafe/cafe-meals.config';
import { getDish } from '../../config/recipes.config';
import { daysBetweenKeys } from '../../../home/lib/garden';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * A Zosma café meal's arithmetic (#4189, doc 75 §4.3): pure, and the only
 * place it is written. The numbers are `BALANCE.cafeMeal`'s.
 *
 * A meal has three lives:
 *  - **Eaten** in town: a stamp `{ dish, day }` in
 *    `townRecords.restaurant.meal` (`restaurant-records.ts`). ONE stamp, so a
 *    new meal replaces the last, and it is THE food-buff slot: nothing
 *    stacks with it.
 *  - **Taken** by the next expedition's first floor (Well rested's path,
 *    `DungeonRunService.takeCafeMeal`), while the stamp is under
 *    `validGameDays` old. The run then carries `CafeMealRun`.
 *  - **On the floors**: the max-belly bonus for the whole run, and the buff
 *    for `floors` floors from the first. Leaving the dungeon ends both.
 */

const MEAL = BALANCE.cafeMeal;

/** What an expedition carries of the meal it took: the dish, and floors of buff left INCLUDING the current one. */
export interface CafeMealRun {
    dish: string;
    floorsLeft: number;
}

/** What the engine applies on a floor. `buff` is null once the buff's floors are spent; the belly bonus stays. */
export interface CafeMealEffect {
    bellyBonus: number;
    buff: CafeMealBuff | null;
}

/**
 * The max-belly bonus `dish`'s meal gives: its tier's row of
 * `maxBellyBonus.byTier` (the last row for a tier past the table), capped at
 * `maxBellyBonus.max`. 0 for a dish this build has no recipe or meal row for.
 */
export function cafeMealBellyBonus(dish: string): number {
    const def = getDish(dish);
    if (!def || cafeMealBuff(dish) === null) return 0;
    const rows = MEAL.maxBellyBonus.byTier;
    const row = rows[Math.min(def.tier, rows.length - 1)] ?? 0;
    return Math.max(0, Math.min(MEAL.maxBellyBonus.max, row));
}

/** What a run's meal does on the floor it is on now, or `null` with no meal (every number as without one). */
export function cafeMealEffect(meal: CafeMealRun | null): CafeMealEffect | null {
    if (meal === null) return null;
    const bellyBonus = cafeMealBellyBonus(meal.dish);
    const buff = meal.floorsLeft > 0 ? cafeMealBuff(meal.dish) : null;
    return bellyBonus > 0 || buff !== null ? { bellyBonus, buff } : null;
}

/**
 * The belly clock with the meal: `hearty` raises the turns per belly point
 * to its number, and never past it, so with Energy Saver (the same number)
 * it changes nothing. The larger of the two, never their sum.
 */
export function cafeMealBellyInterval(iqInterval: number, buff: CafeMealBuff | null): number {
    return buff === 'hearty' ? Math.max(iqInterval, MEAL.buffs.hearty.bellyDepleteInterval) : iqInterval;
}

/** The player's own EXP multiplier with the meal: `bright`'s or Exp. Elite's, whichever is larger, never their product. */
export function cafeMealXpMultiplier(iqMultiplier: number, buff: CafeMealBuff | null): number {
    return buff === 'bright' ? Math.max(iqMultiplier, MEAL.buffs.bright.xpMult) : iqMultiplier;
}

/**
 * Whether a meal eaten on game day `day` still counts on `today`: under
 * `validGameDays` days old once healed (a stamp ahead of today, a clock wound
 * back since, is today's). An unparseable stamp never counts. Well rested's
 * rule (`restedHolds`), with the café's own number.
 */
export function cafeMealHolds(day: string | undefined, today: string): boolean {
    // Parsed before the heal: the heal compares strings, so garbage sorting
    // after a digit would be clamped onto today and honored.
    if (!day || !parseDayKey(day)) return false;
    const healed = healGameDayStamp(day, today) ?? day;
    return daysBetweenKeys(healed, today) < MEAL.validGameDays;
}

/**
 * Floors of buff left on `floor` for a meal whose buff runs through
 * `lastFloor`: the first floor is 1 of `floors`, each later floor one fewer,
 * and 0 from the floor after the last. A function of the floor rather than a
 * counter, so rebuilding the same floor (a resume, a revive) never spends one.
 */
export function cafeMealFloorsLeft(lastFloor: number, floor: number): number {
    return Math.max(0, Math.min(MEAL.floors, lastFloor - floor + 1));
}

/** The last floor the buff runs on, for a run that is on `floor` with `floorsLeft` of it. */
export function cafeMealLastFloor(floor: number, floorsLeft: number): number {
    return floor + Math.max(0, Math.min(MEAL.floors, Math.floor(floorsLeft))) - 1;
}

/** A stored or parked `CafeMealRun`, read defensively; `undefined` for anything else. */
export function cafeMealRunOf(raw: unknown): CafeMealRun | undefined {
    if (!isRecord(raw)) return undefined;
    const { dish, floorsLeft } = raw;
    if (typeof dish !== 'string' || cafeMealBuff(dish) === null) return undefined;
    if (typeof floorsLeft !== 'number' || !Number.isFinite(floorsLeft)) return undefined;
    return { dish, floorsLeft: Math.max(0, Math.min(MEAL.floors, Math.floor(floorsLeft))) };
}

/** The `cafeMeal` field a parked run's row carries: the meal on its floor, or no field at all with none. */
export function parkedCafeMeal(meal: CafeMealRun | null): { cafeMeal?: CafeMealRun } {
    return meal ? { cafeMeal: meal } : {};
}
