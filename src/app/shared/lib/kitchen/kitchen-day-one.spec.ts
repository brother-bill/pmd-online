import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { getDish } from '../../config/recipes.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { DAYS } from '../../config/restaurant/days.config';
import { KitchenBot } from './kitchen-bot';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, stepKitchen } from './kitchen-machine';

/**
 * Day 1 of a run as the machine plays it (owner report 2026-11-06: "way too
 * difficult, especially on day one"): a new solo chef's first shift.
 * `days.config.spec.ts` pins the row's numbers; this pins what they DO —
 * the schedule a solo day 1 draws, the patience its customers bring, and a
 * solo crew bot clearing it on every layout.
 *
 * The bot (`KitchenBot`) is the naive policy: one job at a time, take an
 * order, cook that ticket start to finish, bus, wash, never plan ahead and
 * never buy anything. `lagged` is the same crew pressing a round trip late
 * and walking in open-loop legs, which is slower and closer to a person
 * still learning the room. Both must serve at least 90% of day 1's
 * customers on every layout's quick-start menu, and never lose the day.
 *
 * Measured 2026-11-06, 40 seeds a layout, both crews: every day 1 won,
 * 100% served, 1–3★. Before the ramp the same bot lost day 1 on the Open
 * Kitchen and the Diner with four customers gone.
 */

const R = BALANCE.restaurant;
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8].map(n => n * 7919);

function dayOne(blueprintId: string, menu: readonly string[], seed: number): KitchenSetup {
    return { seed, blueprintId, menu, chefs: SOLO, countdownSeconds: 1, run: {} };
}

function play(s: KitchenState, bot: KitchenBot): KitchenState {
    while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
    return s;
}

describe('day 1 of a run — what a solo first shift draws', () => {
    for (const blueprint of BLUEPRINTS) {
        it(`${blueprint.id}: a few groups, two simple dishes at most, no modifier`, () => {
            for (const seed of SEEDS) {
                const s = initKitchen(dayOne(blueprint.id, blueprint.defaultMenu, seed));
                const where = `${blueprint.id} seed ${seed}`;
                expect(s.run!.day).toBe(1);
                // Three and a half minutes, not the blueprint's four.
                expect(s.clock.end - s.clock.start, where).toBe(DAYS[0].serviceSeconds! * R.tickHz);
                // A trickle: one group every ~40 s.
                expect(s.schedule.length, where).toBeGreaterThanOrEqual(3);
                expect(s.schedule.length, where).toBeLessThanOrEqual(6);
                const dishes = new Set(s.schedule.flatMap(arrival => arrival.order));
                expect(dishes.size, where).toBeLessThanOrEqual(2);
                for (const id of dishes) expect(getDish(id)!.tier, `${where} ${id}`).toBe(0);
                // No modifier: nothing on any arrival, nothing generated for the day.
                for (const arrival of s.schedule) {
                    expect(arrival.critic ?? arrival.rush ?? arrival.change ?? arrival.courses ?? arrival.request).toBeUndefined();
                }
                expect(s.run!.today).toEqual({
                    outages: [],
                    spills: [],
                    nextSpill: 0,
                    short: '',
                    restockAt: 0,
                    restock: 0,
                    request: '',
                });
            }
        });
    }

    it('brings patient customers: every timer × the day\'s grace', () => {
        const blueprint = BLUEPRINTS[0];
        let s = initKitchen(dayOne(blueprint.id, blueprint.defaultMenu, SEEDS[0]));
        // Idle until the first group has walked to its table and is waiting to order.
        while (!s.customers.some(group => group.phase === 'waiting')) s = stepKitchen(s, []);
        const waiting = s.customers.find(group => group.phase === 'waiting')!;
        expect(waiting.patienceMax).toBe(Math.round(R.patience.order * DAYS[0].patienceMult! * R.tickHz));
    });
});

describe('day 1 of a run — a naive solo crew clears it comfortably', () => {
    for (const lagged of [false, true]) {
        for (const blueprint of BLUEPRINTS) {
            const crew = lagged ? 'lagged bot' : 'bot';
            it(`${blueprint.id}, ${crew}: ≥ 90% served, at least one star, the run goes on`, () => {
                let served = 0;
                let lost = 0;
                for (const seed of SEEDS) {
                    const s = play(initKitchen(dayOne(blueprint.id, blueprint.defaultMenu, seed)), new KitchenBot(undefined, { lagged }));
                    const where = `${blueprint.id} ${crew} seed ${seed}`;
                    expect(s.score.stars, where).toBeGreaterThanOrEqual(1);
                    expect(s.run!.status, where).toBe('on');
                    expect(s.score.lost, where).toBeLessThan(2);
                    served += s.score.served;
                    lost += s.score.lost;
                }
                expect(served / (served + lost)).toBeGreaterThanOrEqual(0.9);
            }, 60_000);
        }
    }
});
