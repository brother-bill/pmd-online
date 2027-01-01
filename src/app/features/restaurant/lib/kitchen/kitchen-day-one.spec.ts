import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { DAYS } from '../../config/restaurant/days.config';
import { KitchenBot } from './kitchen-bot';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { cookMenu, gridOf, initKitchen, stepKitchen } from './kitchen-machine';

/**
 * Day 1 of a run as the machine plays it (owner report 2026-11-06: "way too
 * difficult, especially on day one"): a new solo chef's first shift, and
 * since the owner's design the same day, STEAK and nothing else — "you put
 * it on the pan, and wait a set amount of time, then its done".
 * `days.config.spec.ts` pins the row's numbers; this pins what they DO —
 * the schedule a solo day 1 draws, the patience its customers bring, and a
 * solo crew bot clearing it on every layout.
 *
 * The bot (`KitchenBot`) is the naive policy: take an order, put a steak on
 * a free pan, take the next order while it cooks, come back with a plate as
 * the pan nears the ticket's band, bus, wash, never buy anything. `lagged`
 * is the same crew pressing a round trip late and walking in open-loop legs,
 * which is slower and closer to a person still learning the room. Both must
 * serve at least 95% of day 1's customers on every layout's quick-start
 * menu, almost always in the band the ticket asked for, and never lose the day.
 *
 * Measured 2026-11-06 (steak only), 20 seeds a layout, both crews: every day
 * 1 won, 100% served, 2–3★, and 2 of 484 steaks a band off (the walk back
 * to the pan outran the bot's lead). Before the ramp the same bot lost day 1
 * on the Open Kitchen and the Diner with four customers gone.
 */

const R = BALANCE.restaurant;
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8].map(n => n * 7919);

function dayOne(blueprintId: string, menu: readonly string[], seed: number): KitchenSetup {
    return { seed, blueprintId, menu, chefs: SOLO, countdownSeconds: 1, run: {} };
}

/** One day 1 the bot played to its end, and what was seen on the way. */
interface PlayedDay {
    end: KitchenState;
    /** Each order's id → every `done` band it carried on any tick. */
    bands: Map<number, Set<number | undefined>>;
    /** Each served order's id → its `miss` (-1 when it has none). Orders leave the state with their group. */
    misses: Map<number, number>;
}

/**
 * Each (layout, crew, seed) day is played ONCE, by whichever test asks first:
 * the band test's unlagged Open Kitchen days are the same days as the crew
 * test's (same setup, same bot, same seed: the same end state, hash for hash),
 * and a day is most of this file's time.
 */
const played = new Map<string, PlayedDay>();
function playDay(blueprint: (typeof BLUEPRINTS)[number], lagged: boolean, seed: number): PlayedDay {
    const key = `${blueprint.id}|${lagged}|${seed}`;
    let day = played.get(key);
    if (!day) {
        const bot = new KitchenBot(undefined, { lagged });
        let s = initKitchen(dayOne(blueprint.id, blueprint.defaultMenu, seed));
        const bands = new Map<number, Set<number | undefined>>();
        const misses = new Map<number, number>();
        while (s.phase !== 'ended') {
            s = stepKitchen(s, bot.plan(s));
            for (const order of s.orders) {
                let seen = bands.get(order.id);
                if (!seen) bands.set(order.id, (seen = new Set()));
                seen.add(order.done);
                if (order.served) misses.set(order.id, order.miss ?? -1);
            }
        }
        day = { end: s, bands, misses };
        played.set(key, day);
    }
    return day;
}

describe('day 1 of a run — what a solo first shift draws', () => {
    for (const blueprint of BLUEPRINTS) {
        it(`${blueprint.id}: a few groups, steak and nothing else — each with a doneness — no modifier`, () => {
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
                expect([...dishes], where).toEqual(['steak']);
                // The kitchen cooks the steak alone: one crate, and every stove bare — the steak
                // cooks straight on it (#4264 item 3), so the room holds no pan at all.
                const grid = gridOf(s);
                expect(cookMenu(s), where).toEqual(['steak']);
                expect(grid.stations.filter(st => st.kind === 'crate' && st.crate !== '').map(st => st.crate), where).toEqual(['steak']);
                const stoves = grid.stations.flatMap((st, i) => (st.kind === 'stove' ? [s.cells[i].holds] : []));
                expect(stoves.length, where).toBeGreaterThan(0);
                expect(stoves.every(holds => holds.length === 0), where).toBe(true);
                expect(Object.values(s.items).some(item => item.kind === 'pan' || item.kind === 'pot'), where).toBe(false);
                expect(getDish('steak')!.doneness).toEqual(['rare', 'medium', 'well']);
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

    // A test per day: eight whole days in one of them ran past its time on a busy computer.
    for (const seed of SEEDS) {
        it(`takes every steak order with a band (seed ${seed})`, () => {
            const { bands } = playDay(BLUEPRINTS[0], false, seed);
            expect(bands.size).toBeGreaterThan(0);
            for (const [id, seen] of bands) {
                for (const done of seen) {
                    expect(done, `order ${id}`).toBeGreaterThanOrEqual(0);
                    expect(done, `order ${id}`).toBeLessThanOrEqual(2);
                }
            }
        });
    }

    it('draws all three bands across a day\'s seeds', () => {
        const seen = new Set(SEEDS.flatMap(seed => [...playDay(BLUEPRINTS[0], false, seed).bands.values()].flatMap(bands => [...bands])));
        expect([...seen].sort()).toEqual([0, 1, 2]);
    });
});

describe('day 1 of a run — a naive solo crew clears it comfortably', () => {
    for (const lagged of [false, true]) {
        for (const blueprint of BLUEPRINTS) {
            const crew = lagged ? 'lagged bot' : 'bot';
            it(`${blueprint.id}, ${crew}: ≥ 95% served, nearly all in the ordered band, at least one star, the run goes on`, () => {
                let served = 0;
                let lost = 0;
                let exact = 0;
                let steaks = 0;
                for (const seed of SEEDS) {
                    // Orders leave the state with their group: each serve is counted as it lands (`playDay`).
                    const { end: s, misses } = playDay(blueprint, lagged, seed);
                    const where = `${blueprint.id} ${crew} seed ${seed}`;
                    expect(s.score.stars, where).toBeGreaterThanOrEqual(1);
                    expect(s.run!.status, where).toBe('on');
                    expect(s.score.lost, where).toBeLessThan(2);
                    expect(s.score.burnt, where).toBe(0);
                    served += s.score.served;
                    lost += s.score.lost;
                    steaks += misses.size;
                    exact += [...misses.values()].filter(miss => miss === 0).length;
                }
                expect(served / (served + lost)).toBeGreaterThanOrEqual(0.95);
                expect(steaks).toBe(served);
                expect(exact / steaks).toBeGreaterThanOrEqual(0.9);
            }, 60_000);
        }
    }
});
