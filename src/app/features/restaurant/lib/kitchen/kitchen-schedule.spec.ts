import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { RUN_DAYS } from '../../config/restaurant/days.config';
import type { Arrival, KitchenState } from './kitchen-machine';
import { arrivalRate, initKitchen, stepKitchen } from './kitchen-machine';
import { layoutOf } from './kitchen-layout';
import type { RestaurantCheckpoint } from './kitchen-run';
import { runIdOf } from './kitchen-run';

/**
 * The arrival schedule's pacing (owner playtest 2026-11-15, #4264 item 1):
 * day 1 had a minute with nobody in it and then a rush at the end, because
 * R1's curve (1.5 → 2.5 → 5 → 4 groups a minute) times a solo crew's 0.7 and
 * day 1's 0.65 is ~0.7 groups a minute in minute one and ~2.3 in minute three.
 *
 * Every day of a run, solo and at four, over 60 seeds, opened from its
 * checkpoint as a resumed run opens it (the modifiers spec's path):
 *
 * - after the first group, no gap is longer than `arrivalMaxGapSeconds`;
 * - no gap is shorter than `arrivalMinGapSeconds`, so no two groups stand
 *   stacked on the door cell;
 * - the last minute before last orders holds at most 1.5× the service's
 *   mean arrivals a minute.
 *
 * A rush day's burst and its quiet spell after (`kitchen-modifiers.ts`,
 * days 6 and 10) are the day's mechanic, so a gap with a rush group at
 * either end is not held to the bounds. The critic takes an ordinary
 * group's slot (days 4 and 10), so it is.
 */

const R = BALANCE.restaurant;
const DINER = getBlueprint('diner')!;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const CHEFS = [
    { peer: 'aaa', species: 'Pikachu' },
    { peer: 'bbb', species: 'Chikorita' },
    { peer: 'ccc', species: 'Totodile' },
    { peer: 'ddd', species: 'Cyndaquil' },
];
const SEEDS = Array.from({ length: 60 }, (_, i) => (i + 1) * 7919);

/** Day `day` of a run, its doors just opened (the schedule is built at the opening). */
function opened(day: number, seed: number, chefs: number): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(seed),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: layoutOf(DINER),
        menu: MENU,
        upgrades: [],
        till: 0,
        radio: { playlist: ['a', 'b', 'c'], at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: seed,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 0, served: 0, lost: 0, limit: 4, stars: 1, mods: [],
        })),
        cooks: [],
    };
    const roster = CHEFS.slice(0, chefs);
    const planning = initKitchen({
        seed: 0,
        blueprintId: 'diner',
        menu: MENU,
        chefs: roster,
        species: ['Fomantis', 'Wingull', 'Wurmple'],
        run: { dishes: [...MENU, 'dream_juice'] },
        resume: cp,
    });
    return stepKitchen(planning, [{ h: { kind: 'open', roster } }]);
}

/** Gaps between consecutive groups, seconds, leaving out any with a rush group at either end. */
function ordinaryGaps(schedule: readonly Arrival[]): number[] {
    const gaps: number[] = [];
    for (let i = 1; i < schedule.length; i++) {
        if (schedule[i].rush || schedule[i - 1].rush) continue;
        gaps.push((schedule[i].tick - schedule[i - 1].tick) / R.tickHz);
    }
    return gaps;
}

describe('the arrival schedule — a steady stream, no dead minute and no closing rush', () => {
    for (const chefs of [1, 4]) {
        for (let day = 1; day <= RUN_DAYS; day++) {
            it(`day ${day}, ${chefs === 1 ? 'solo' : 'four chefs'}: every gap within the bounds, a calm last minute`, () => {
                for (const seed of SEEDS) {
                    const s = opened(day, seed, chefs);
                    const where = `day ${day}, ${chefs} chef(s), seed ${seed}`;
                    expect(s.run!.day, where).toBe(day);
                    expect(s.schedule.length, where).toBeGreaterThan(2);
                    for (const gap of ordinaryGaps(s.schedule)) {
                        expect(gap, where).toBeLessThanOrEqual(R.arrivalMaxGapSeconds);
                        expect(gap, where).toBeGreaterThanOrEqual(R.arrivalMinGapSeconds);
                    }
                    // Nobody after last orders, and none of the window wasted at its start.
                    expect(s.schedule.every(a => a.tick >= s.clock.start && a.tick < s.clock.lastOrders), where).toBe(true);
                    expect((s.schedule[0].tick - s.clock.start) / R.tickHz, where).toBeLessThanOrEqual(R.arrivalMaxGapSeconds);

                    const minutes = (s.clock.lastOrders - s.clock.start) / R.tickHz / 60;
                    const mean = s.schedule.length / minutes;
                    const lastMinute = s.schedule.filter(a => a.tick >= s.clock.lastOrders - 60 * R.tickHz).length;
                    expect(lastMinute, where).toBeLessThanOrEqual(1.5 * mean);
                }
            });
        }
    }

    it('the curve itself is nearly flat: no point of it more than 1.5× another', () => {
        const rates = Array.from({ length: 301 }, (_, t) => arrivalRate(t));
        expect(Math.max(...rates) / Math.min(...rates)).toBeLessThanOrEqual(1.5);
    });
});
