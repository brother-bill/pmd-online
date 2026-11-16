import { BALANCE } from '../../../../shared/config/balance.config';
import { getBlueprint } from '../../config/restaurant/blueprints';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from './kitchen-machine';
import { layoutOf } from './kitchen-layout';
import { shortageItem } from './kitchen-modifiers';
import { parseKitchenState, parseRestaurantCheckpoint } from './kitchen-parse';
import type { KitchenHostInput, TickInput } from './kitchen-protocol';
import type { RestaurantCheckpoint } from './kitchen-run';
import {
    budgetedShare,
    checkpointOf,
    isDayLost,
    keepCheckpoints,
    lostLimit,
    pickCheckpoint,
    runIdOf,
    runSeedOf,
    survivalMult,
    upgradePrice,
} from './kitchen-run';
import { dayDefFor } from '../../config/restaurant/days.config';

/**
 * The run in the machine (doc 45 §13, §15, §16.6): the phases, the day's
 * settle, the planning inputs validated in the reducer, and the checkpoint.
 */

const R = BALANCE.restaurant;
const DINER = getBlueprint('diner')!;
const CHEF = { peer: 'aaa', species: 'Pikachu' };
const MATE = { peer: 'bbb', species: 'Eevee' };
const META = { savedAt: 1, palette: { tileset: 't', variant: 'v' } };

const SETUP: KitchenSetup = {
    seed: 99,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [CHEF],
    countdownSeconds: 0,
    species: ['Fomantis', 'Wingull'],
    run: { dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice', 'gummi_salad'], playlist: ['a', 'b'] },
};

const host = (h: KitchenHostInput): TickInput => ({ h });

/** Play the day out with nobody cooking, and settle it with `stars` and `lost`. */
function endDay(s: KitchenState, stars: number, lost = 0): KitchenState {
    let t = structuredClone(s);
    t.schedule = [];
    t.clock.end = t.tick + 1;
    t = stepKitchen(t, []);
    // The settle ran on an empty day; restate it as the day under test would have.
    t.run!.ledger.at(-1)!.stars = stars;
    t.run!.ledger.at(-1)!.lost = lost;
    t.run!.status = isDayLost(stars, lost, t.chefs.length) ? 'lost' : t.run!.day >= R.run.days ? 'complete' : 'on';
    return t;
}

/** A run in day `day`'s planning, `till` in the till. */
function planningOn(day = 2, till = 1000, setup: Partial<KitchenSetup> = {}): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(99),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: META.palette,
        layout: layoutOf(DINER),
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        upgrades: [],
        till,
        radio: { playlist: ['a', 'b'], at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: 1234,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 100, served: 5, lost: 0, limit: 4, stars: 1, mods: [],
        })),
        cooks: [],
    };
    return initKitchen({ ...SETUP, ...setup, resume: cp });
}

describe('a run — phases and the day\'s settle (§13.1, §16.6)', () => {
    it('a one-day setup carries none of the run\'s fields, and `ended` stays final', () => {
        const { run: _run, ...oneDay } = SETUP;
        let s = initKitchen(oneDay);
        for (const field of ['run', 'layout', 'radio', 'puddles'] as const) expect(s).not.toHaveProperty(field);
        s.clock.end = 2;
        s = stepKitchen(stepKitchen(s, []), []);
        expect(s.phase).toBe('ended');
        expect(stepKitchen(s, [host({ kind: 'next' })])).toBe(s);
    });

    it('a new run opens day 1 straight into its countdown, with the blueprint\'s own layout', () => {
        const s = initKitchen({ ...SETUP, countdownSeconds: 3 });
        expect(s.phase).toBe('countdown');
        expect(s.run).toMatchObject({ id: runIdOf(99), seed: 99, day: 1, till: 0, ledger: [], status: 'on' });
        expect(s.layout).toEqual(layoutOf(DINER));
        expect(s.radio).toEqual({ playlist: ['a', 'b'], at: 0 });
        expect(s.run!.today).toBeDefined();
        expect(runSeedOf(s.run!.id)).toBe(99);
    });

    it('settles the day at `ended`: a ledger row, the takings into the till', () => {
        let s = initKitchen(SETUP);
        s = structuredClone(s);
        s.score.takings = 320;
        s.score.served = 9;
        s.score.lost = 2;
        s.schedule = [];
        s.clock.end = s.tick + 1;
        s = stepKitchen(s, []);
        expect(s.phase).toBe('ended');
        expect(s.run!.ledger).toEqual([
            { day: 1, takings: 320, served: 9, lost: 2, limit: 4, stars: s.score.stars, mods: [] },
        ]);
        expect(s.run!.till).toBe(320);
    });

    it.each<[string, number, number, number, boolean, boolean]>([
        ['0★', 0, 0, 1, false, true],
        ['the solo limit, 4 lost', 1, 4, 1, false, true],
        ['one under it', 1, 3, 1, false, false],
        ['four chefs lose at 7', 2, 7, 4, false, true],
        ['relaxed patience: only 0★ loses', 1, 9, 1, true, false],
    ])('loses a day at %s', (_what, stars, lost, chefs, relaxed, want) => {
        expect(isDayLost(stars, lost, chefs, relaxed)).toBe(want);
    });

    it('limits lost customers at 3 + chefs', () => {
        expect([1, 2, 3, 4].map(lostLimit)).toEqual([4, 5, 6, 7]);
    });

    describe('a lost day ends when it is lost, not when the clock runs out (R19)', () => {
        /** A day in service with nobody walking in, `lost` customers down. */
        function losing(lost: number, setup: KitchenSetup = SETUP): KitchenState {
            const s = structuredClone(initKitchen(setup));
            s.schedule = [];
            s.score.lost = lost;
            return s;
        }

        it('closes on the tick the limit is reached, settled as lost, and the clock stops there', () => {
            const under = stepKitchen(losing(lostLimit(1) - 1), []);
            expect(under.phase).toBe('service');

            const s = losing(lostLimit(1));
            const ended = stepKitchen(s, []);
            expect(ended.phase).toBe('ended');
            expect(ended.tick).toBe(s.tick + 1);
            expect(ended.tick).toBeLessThan(ended.clock.end);
            expect(ended.run!.status).toBe('lost');
            expect(ended.run!.ledger.at(-1)).toMatchObject({ day: 1, lost: 4, limit: 4 });
            // Frozen: no tick passes on the results, so the day's timer is stopped.
            expect(stepKitchen(ended, [])).toBe(ended);
            expect(stepKitchen(ended, [host({ kind: 'next' })]).phase).toBe('over');
        });

        it('plays on under relaxed patience, and in a one-day service, which have no limit to reach', () => {
            const relaxed = R.assist.patience.indexOf(0);
            expect(stepKitchen(losing(9, { ...SETUP, assists: { patience: relaxed, speed: 0, burn: 0 } }), []).phase)
                .toBe('service');
            const { run: _run, ...oneDay } = SETUP;
            expect(stepKitchen(losing(9, oneDay), []).phase).toBe('service');
        });
    });

    it('`next` goes to planning — the clock at 0, the room set, the chefs at their spawns — or to `over`', () => {
        const ended = endDay(initKitchen(SETUP), 1);
        expect(stepKitchen(ended, [])).toBe(ended);
        const planning = stepKitchen(ended, [host({ kind: 'next' })]);
        expect(planning).toMatchObject({ phase: 'planning', tick: 0, seen: {}, customers: [], orders: [] });
        expect(planning.run).toMatchObject({ day: 2, status: 'on', menuDone: false });
        expect(planning.run).not.toHaveProperty('today');

        const lost = endDay(initKitchen(SETUP), 0);
        const over = stepKitchen(lost, [host({ kind: 'next' })]);
        expect(over.phase).toBe('over');
        expect(over.run!.status).toBe('lost');
        expect(stepKitchen(over, [host({ kind: 'next' })])).toBe(over);
    });

    it('completes the run by surviving day 10', () => {
        let s = stepKitchen(planningOn(10), [host({ kind: 'open', roster: [CHEF] })]);
        s = endDay(s, 2);
        expect(s.run!.status).toBe('complete');
        expect(stepKitchen(s, [host({ kind: 'next' })]).phase).toBe('over');
    });

    it('*Close the café* retires the run from planning, and only from planning', () => {
        const s = stepKitchen(planningOn(), [host({ kind: 'retire' })]);
        expect(s.phase).toBe('over');
        expect(s.run!.status).toBe('retired');
        const service = initKitchen(SETUP);
        expect(stepKitchen(service, [host({ kind: 'retire' })]).phase).not.toBe('over');
    });
});

describe('planning — the host\'s inputs, validated in the reducer (§13.3, §16.6)', () => {
    it('walks and plays the radio, but every other station is inert', () => {
        let s = planningOn();
        const x = s.chefs[0].x;
        s = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'mv', d: 3, x: 0, y: 0 } }]);
        expect(s.chefs[0].x).toBe(x + R.chefSpeedStraight);
        s = stepKitchen(s, [{ c: 0, q: 2, i: { kind: 'mv', d: 0, x: 0, y: 0 } }]);
        // Chef 0 spawns at (4,3); the crate at (4,1) is out of reach, (4,2)… stand under it.
        s.chefs[0].y = 2 * 256 + 128;
        s = stepKitchen(s, [{ c: 0, q: 3, i: { kind: 'ia', c: 24 + 4 } }]);
        expect(s.chefs[0].held).toBe(-1);
        expect(s.chefs[0].bonk).toBe(1);
        expect(s.customers).toEqual([]);
    });

    it('buys from the till — one of each, the capped rows up to their cap, never on credit', () => {
        let s = planningOn(2, 700);
        s = stepKitchen(s, [host({ kind: 'buy', u: 'second_stove' })]);
        expect(s.appliances).toEqual(['second_stove']);
        expect(s.run!.till).toBe(300);
        // The slot is a stove now, with its pot.
        expect(s.items[s.cells[s.cells.findIndex(c => c.c === 24 + 9)].holds[0]]?.kind).toBe('pot');
        const again = stepKitchen(s, [host({ kind: 'buy', u: 'second_stove' })]);
        expect(kitchenHash(again)).toBe(kitchenHash(stepKitchen(s, [])));
        const broke = stepKitchen(s, [host({ kind: 'buy', u: 'chansey_dishwasher' })]);
        expect(broke.appliances).toEqual(['second_stove']);
        s = stepKitchen(s, [host({ kind: 'buy', u: 'extra_counter' })]);
        s = stepKitchen(s, [host({ kind: 'buy', u: 'extra_counter' })]);
        s = stepKitchen(s, [host({ kind: 'buy', u: 'extra_counter' })]);
        s = stepKitchen(s, [host({ kind: 'buy', u: 'extra_counter' })]);
        expect(s.appliances.filter(u => u === 'extra_counter')).toHaveLength(0 + 3);
        expect(s.run!.till).toBe(0);
    });

    it('buys Running Shoes after day 1 and keeps their one-stack speed boost for the run', () => {
        let s = planningOn(2, 200);
        const x = s.chefs[0].x;
        s = stepKitchen(s, [host({ kind: 'buy', u: 'running_shoes' })]);
        expect(s.appliances).toEqual(['running_shoes']);
        expect(s.run!.till).toBe(0);
        s = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'mv', d: 3, x: 0, y: 0 } }]);
        expect(s.chefs[0].x).toBe(x + Math.floor(R.chefSpeedStraight * R.upgrades.running_shoes.speedMult));
        const twice = stepKitchen(s, [host({ kind: 'buy', u: 'running_shoes' })]);
        expect(twice.appliances).toEqual(['running_shoes']);
    });

    it('sells the mop at half price on the eve of a rainy day', () => {
        expect(upgradePrice('mop', dayDefFor(7))).toBe(R.upgrades.mop.price / 2);
        expect(upgradePrice('mop', dayDefFor(6))).toBe(R.upgrades.mop.price);
        const s = stepKitchen(planningOn(7, 75), [host({ kind: 'buy', u: 'mop' })]);
        expect(s.appliances).toEqual(['mop']);
        expect(s.run!.till).toBe(0);
    });

    it('commits a layout that validates, refuses one that does not, and steps a chef off a new station', () => {
        const moved = layoutOf(DINER);
        moved.rows[5] = '#.PPPPPPPPP...PPPPPPPPP#';
        let s = planningOn();
        s.chefs[0].x = 10 * 256 + 128;
        s.chefs[0].y = 5 * 256 + 128;
        s = stepKitchen(s, [host({ kind: 'layout', ...moved })]);
        expect(s.layout).toEqual(moved);
        expect(s.chefs[0]).toMatchObject({ x: 4 * 256 + 128, y: 3 * 256 + 128 });

        const broken = layoutOf(DINER);
        broken.rows[8] = '#.P,,,,,,,,,,,,,,,,,,,,D';
        const refused = stepKitchen(planningOn(), [host({ kind: 'layout', ...broken })]);
        expect(refused.layout).toEqual(layoutOf(DINER));
    });

    it('takes one menu change a planning phase — add, drop or swap — from the café\'s dishes', () => {
        let s = planningOn();
        const unlisted = stepKitchen(s, [host({ kind: 'menu', add: 'cheri_chili' })]);
        expect(unlisted.menu).toEqual(s.menu);
        s = stepKitchen(s, [host({ kind: 'menu', add: 'dream_juice', drop: 'oran_stew' })]);
        expect(s.menu).toEqual(['apple_slices', 'sitrus_sizzle', 'dream_juice']);
        expect(s.run!.menuDone).toBe(true);
        const twice = stepKitchen(s, [host({ kind: 'menu', add: 'gummi_salad' })]);
        expect(twice.menu).toEqual(s.menu);
        // Its crates are laid out for the new menu.
        expect(stepKitchen(s, []).cells.length).toBe(s.cells.length);
    });

    it('opens the doors with the roster that sits: seats may change, watermarks follow the peer', () => {
        let s = planningOn(2, 0, { chefs: [CHEF, MATE] });
        s = stepKitchen(s, [{ c: 1, q: 40, i: { kind: 'mv', d: 0, x: 0, y: 0 } }]);
        expect(s.seen).toEqual({ 1: 40 });
        const bad = stepKitchen(s, [host({ kind: 'open', roster: [CHEF, CHEF] })]);
        expect(bad.phase).toBe('planning');
        s = stepKitchen(s, [host({ kind: 'open', roster: [MATE] })]);
        expect(s.phase).toBe('countdown');
        expect(s.chefs.map(c => c.peer)).toEqual(['bbb']);
        expect(s.seen).toEqual({ 0: 40 });
        expect(s.run!.day).toBe(2);
        expect(s.clock.start).toBe(s.tick + R.countdownSeconds * R.tickHz);
    });

    it('the radio: a direct pick from the planning panel', () => {
        const s = stepKitchen(planningOn(), [host({ kind: 'radio', at: 2 })]);
        expect(s.radio!.at).toBe(2);
        expect(stepKitchen(s, [host({ kind: 'radio', at: 3 })]).radio!.at).toBe(2);
    });

    it('`paused` is presentation: nothing in the machine moves', () => {
        const s = planningOn();
        expect(kitchenHash(stepKitchen(s, [host({ kind: 'paused', on: 1 })]))).toBe(kitchenHash(stepKitchen(s, [])));
    });

    it('ignores planning inputs outside planning', () => {
        const s = initKitchen(SETUP);
        for (const h of [
            { kind: 'buy', u: 'mop' },
            { kind: 'menu', add: 'dream_juice' },
            { kind: 'open', roster: [CHEF] },
        ] as KitchenHostInput[]) {
            expect(kitchenHash(stepKitchen(s, [host(h)]))).toBe(kitchenHash(stepKitchen(s, [])));
        }
    });
});

describe('the checkpoint (§13.4, §16.6)', () => {
    it('is a projection of planning only', () => {
        expect(checkpointOf(initKitchen(SETUP), META)).toBeNull();
        const cp = checkpointOf(planningOn(4, 500), { ...META, names: { aaa: 'Marill' } })!;
        expect(cp).toMatchObject({ v: 1, day: 4, till: 500, cooks: [{ peer: 'aaa', name: 'Marill', species: 'Pikachu' }] });
        expect(cp.ledger).toHaveLength(3);
    });

    it('the doors-open checkpoint restarts the day with the same customers in the same order', () => {
        let s = planningOn(3);
        s = stepKitchen(s, [host({ kind: 'menu', add: 'dream_juice' })]);
        s = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'mv', d: 3, x: 0, y: 0 } }]);
        s = stepKitchen(s, []);
        const cp = checkpointOf(s, META)!;
        const live = stepKitchen(s, [host({ kind: 'open', roster: [CHEF] })]);
        const restarted = stepKitchen(initKitchen({ ...SETUP, resume: cp }), [host({ kind: 'open', roster: [CHEF] })]);
        const relative = (st: KitchenState) =>
            st.schedule.map(a => ({ ...a, tick: a.tick - st.clock.start }));
        expect(relative(restarted)).toEqual(relative(live));
        expect(restarted.run!.today!.outages.map(t => t - restarted.clock.start)).toEqual(
            live.run!.today!.outages.map(t => t - live.clock.start),
        );
    });

    it('survives the parse gate, and a bad one is dropped whole', () => {
        const cp = checkpointOf(planningOn(3), META)!;
        const wire = JSON.parse(JSON.stringify(cp));
        expect(parseRestaurantCheckpoint(wire)).toEqual(cp);
        for (const bad of [
            { ...wire, v: 2 },
            { ...wire, day: 11 },
            { ...wire, day: 5 },
            { ...wire, runId: 'ck12' },
            { ...wire, upgrades: ['jetpack'] },
            { ...wire, upgrades: ['mop', 'mop'] },
            { ...wire, menu: ['moon_pie'] },
            { ...wire, blueprintId: 'castle' },
            { ...wire, layout: { ...wire.layout, rows: wire.layout.rows.map((r: string) => r.replace('D', '#')) } },
            { ...wire, radio: { playlist: ['a'], at: 2 } },
            { ...wire, ledger: [{ ...wire.ledger[0], day: 2 }, wire.ledger[1]] },
        ]) {
            expect(parseRestaurantCheckpoint(bad)).toBeNull();
        }
    });

    it('a checkpoint saved on the Diner or the Open Kitchen before their sinks were unboxed still loads and plays (#4264 item 5)', () => {
        // The launch rows as they shipped until #4264 item 5: the crate at
        // (21,1) boxing the sink in, and (22,4) floor. A run saved then is
        // these rows; it has to parse (`validateLayout` re-runs on load),
        // resume and open on today's build, with the sink where it was.
        const OLD_ROWS: Record<string, readonly string[]> = {
            diner: [
                '########################',
                '#CCCCCCSSZJPPBBYCCCCCCK#',
                '#.....................R#',
                '#.....................X#',
                '#......................#',
                '#PPPPPPPPP....PPPPPPPPP#',
                '#......................#',
                '#.sTs.sTs.sTs..........#',
                '#.,,,,,,,,,,,,,,,,,,,,,D',
                '#.sTs.sTs.sTs..........#',
                '#.....................M#',
                '########################',
            ],
            open: [
                '########################',
                '#CCCCCCSSZJPPBBYCCCCCCK#',
                '#.....................R#',
                '#.....................X#',
                '#.......PPPPPPPP.......#',
                '#......................#',
                '#......................#',
                '#.sTs.sTs......sTs.sTs.#',
                '#.,,,,,,,,,,,,,,,,,,,,.#',
                '#.sTs.......,......sTs.#',
                '#...........,..........#',
                '#...........,.........M#',
                '############D###########',
            ],
        };
        for (const [blueprintId, rows] of Object.entries(OLD_ROWS)) {
            const blueprint = getBlueprint(blueprintId)!;
            expect(blueprint.rows, `${blueprintId} has moved on from its old rows`).not.toEqual(rows);
            const base = checkpointOf(planningOn(3), META)!;
            const saved: RestaurantCheckpoint = {
                ...base,
                blueprintId,
                layout: { rows: [...rows], vessels: layoutOf(blueprint).vessels },
            };
            const parsed = parseRestaurantCheckpoint(JSON.parse(JSON.stringify(saved)));
            expect(parsed, blueprintId).toEqual(saved);
            const resumed = initKitchen({ ...SETUP, blueprintId, resume: parsed! });
            expect(resumed.layout!.rows, blueprintId).toEqual(rows);
            const opened = stepKitchen(resumed, [host({ kind: 'open', roster: [CHEF] })]);
            expect(opened.phase, blueprintId).not.toBe('planning');
            expect(parseKitchenState(JSON.parse(JSON.stringify(opened))), blueprintId).toEqual(opened);
        }
    });

    it('a party continues the host\'s copy — or the proposer\'s, if the host has none', () => {
        const a = checkpointOf(planningOn(6), META)!;
        const b = { ...checkpointOf(planningOn(4), META)!, savedAt: 99 };
        expect(pickCheckpoint(a, b)).toBe(a);
        expect(pickCheckpoint(null, b)).toBe(b);
        expect(pickCheckpoint(a, { ...b, runId: 'rnzz' })).toBeNull();
    });

    it('each player keeps the newest three runs, one copy each', () => {
        const base = checkpointOf(planningOn(2), META)!;
        const cp = (runId: string, savedAt: number) => ({ ...base, runId, savedAt });
        let kept: RestaurantCheckpoint[] = [];
        for (const [id, at] of [['rn1', 1], ['rn2', 2], ['rn1', 3], ['rn3', 4], ['rn4', 5]] as const) {
            kept = keepCheckpoints(kept, cp(id, at));
        }
        expect(kept.map(k => [k.runId, k.savedAt])).toEqual([['rn4', 5], ['rn3', 4], ['rn1', 3]]);
    });

    it('a snapshot of a run in planning survives the wire', () => {
        const s = planningOn(3);
        expect(parseKitchenState(JSON.parse(JSON.stringify(s)))).toEqual(s);
        const opened = stepKitchen(s, [host({ kind: 'open', roster: [CHEF] })]);
        expect(parseKitchenState(JSON.parse(JSON.stringify(opened)))).toEqual(opened);
    });
});

describe('the run\'s economy (§16.4, D5)', () => {
    it('pays the bank ×0.8 for a first-day loss, ×1.0 from day 5, ×1.2 for completing', () => {
        expect(survivalMult(1, false)).toBe(0.8);
        expect(survivalMult(5, false)).toBe(1);
        expect(survivalMult(9, false)).toBe(1);
        expect(survivalMult(10, true)).toBe(1.2);
    });

    it('pays full until the day\'s café Poké reaches the budget, half above', () => {
        expect(budgetedShare(550, 1, 0)).toBe(550);
        expect(budgetedShare(1000, 2, 0)).toBe(600);
        expect(budgetedShare(550, 1, R.run.fullPayPokePerDay)).toBe(275);
        expect(budgetedShare(550, 1, R.run.fullPayPokePerDay - 50)).toBe(50 + 250);
    });

    it('names the rationed ingredient before the day, from the menu', () => {
        const menu = ['apple_slices', 'oran_stew'];
        const item = shortageItem(7, 8, menu);
        expect(['apple_red', 'oran_berry']).toContain(item);
        expect(shortageItem(7, 8, menu)).toBe(item);
        expect(shortageItem(7, 8, [])).toBe('');
    });
});
