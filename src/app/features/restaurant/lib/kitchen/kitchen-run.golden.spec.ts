import { BALANCE } from '../../../../shared/config/balance.config';
import { KitchenBot } from './kitchen-bot';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from './kitchen-machine';
import { parseRestaurantCheckpoint } from './kitchen-parse';
import type { TickInput } from './kitchen-protocol';
import type { RestaurantCheckpoint } from './kitchen-run';
import { checkpointOf } from './kitchen-run';

/**
 * The run's golden (doc 45 §16.9) — `kitchen-golden.spec.ts`'s sibling for
 * the ten-day run. A scripted THREE-day solo Diner run: `KitchenBot` cooks
 * every service, and a script plays the host between days — a buy, a layout
 * move, a radio pick and a short walk before day 2; a menu add before day 3.
 * Its ledger, till and final hash are PINNED; a deliberate rules or tuning
 * change updates them here, in the same commit, with the reason. The R1
 * golden keeps pinning a one-day service.
 *
 * Then the two properties a run lives on:
 *
 * - **Resume.** Day 3's planning checkpoint, through JSON and the parse gate,
 *   resumes into the very same state (the same hash), and from there the same
 *   frames play the same day 3 — "restart the day" cannot reroll it.
 * - **Two reducers agree** at every hash point of the whole run, planning
 *   included.
 *
 * Solo, under the relaxed-patience assist: nobody storms off, so the bot's
 * modest cooking is judged on dishes served (§6.4) and the run lives to
 * play its third day.
 */

const R = BALANCE.restaurant;
const CHEF = { peer: 'aaa', species: 'Pikachu' };

const SETUP: KitchenSetup = {
    seed: 6,
    blueprintId: 'diner',
    menu: ['apple_slices', 'sitrus_sizzle'],
    chefs: [CHEF],
    assists: { patience: 3, speed: 0, burn: 0 },
    species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
    run: {
        dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
        playlist: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10'],
    },
};

const META = { savedAt: 1_790_000_000_000, palette: { tileset: 'tiny_woods', variant: 'a' } };

/**
 * The Diner with the counter at (1,5) moved into the gap at (10,5), drawn on
 * the Diner's rows from BEFORE #4264 item 5 (the sink at (22,1) boxed in by
 * the crate at (21,1)), so days 2 and 3 are a run saved on the old room and
 * resumed on today's: kept that way on purpose.
 */
const MOVED = [
    '########################',
    '#CCCCCCSSZJPPBBYCCCCCCK#',
    '#.....................R#',
    '#.....................X#',
    '#......................#',
    '#.PPPPPPPPP...PPPPPPPPP#',
    '#......................#',
    '#.sTs.sTs.sTs..........#',
    '#.,,,,,,,,,,,,,,,,,,,,,D',
    '#.sTs.sTs.sTs..........#',
    '#.....................M#',
    '########################',
];

/**
 * Re-pinned by R19: chefs walk 70/49 units a tick (≈ 5.5 cells/s) instead of
 * 51/36, so the lone bot gets more out each day — 8/9/8 dishes where it
 * served 6/8/6 — and day 3, one dish short of a star before, now makes it.
 * The ledger, till and hash all move with that. R19's lost-day rule cannot
 * touch this pin: the run plays under relaxed patience, which has no
 * lost-customer limit, and no day lost a customer anyway.
 *
 * Checked, not moved, by #708's star re-fit (the Diner's star dishes 8/14/20
 * → 6/12/18, doc 45 §13.1): solo, a 2★ day needs round(12 × 0.775 × the
 * day's arrival scale) = 9, 10 and 10 dishes on days 1–3, against 8, 9 and
 * 8 served — so every day is still 1★ and the ledger, till and hash stand.
 *
 * Re-pinned by R24: the base walk rises from 70/49 to 90/63 units a tick
 * (≈ 7 cells/s). The solo bot serves 10/11/9 dishes instead of 8/9/8; days
 * 1 and 2 consequently reach 2★ while day 3 stays 1★. The plate-rack buy is
 * unchanged, so the till becomes 479 − 150 + 495 + 461 = 1,285.
 *
 * Re-pinned by the 2026-09-27 playtest ("working as chef should be the same
 * speed, and it should be faster to walk around while cooking"): the base
 * walk is now DERIVED from the lobby walker's 160 px/s — 128/90 units a tick
 * (≈ 10 cells/s) — and chefs may cross the customers' aisle and doorway,
 * which the bot's routes now use. Positions diverge from the first step. The
 * solo bot serves 12/14/10 dishes instead of 10/11/9; day 2 reaches 3★ and
 * day 3 2★. The plate-rack buy is unchanged: 637 − 150 + 690 + 571 = 1,748.
 *
 * Re-pinned by the day-one ramp (owner report 2026-11-06, "way too
 * difficult, especially on day one"): days 1–3 now bring fewer customers
 * (arrivals ×0.65, ×0.7, ×0.8 of the curve) over shorter days (3:30, 3:30,
 * 4:00), and day 1 orders only the menu's two simplest dishes. Fewer
 * customers come, so the bot serves 7/4/7 dishes where it served 12/14/10.
 * The star ladder follows the arrival scale; the days score 2★/1★/2★
 * where they scored 2★/3★/2★. The plate-rack buy is unchanged: 420 − 150 + 161 + 395 = 826.
 *
 * Re-pinned by the timed dishes (owner 2026-11-06, "a steak is easy"): day 1
 * cooks steak and nothing else, day 2 steak and hotcakes, day 3 those two
 * beside the menu's simplest dish (so day 3's Oran Stew, added in planning,
 * waits for day 5), every stove carries a pan on those days, and patience is
 * longer. The bot puts a steak on, takes the next order while it cooks, and
 * plates it in the ticket's band: 7/7/8 dishes where it served 7/4/7, every
 * day 2★. The plate-rack buy is unchanged: 521 − 150 + 498 + 507 = 1,376.
 *
 * Re-pinned by the café's pacing and closing (owner playtest 2026-11-15,
 * #4264 items 1 and 2). The arrival curve is nearly flat with every gap held
 * to 5–45 s, so each day's schedule differs. A day no longer closes on the
 * clock with customers still in: it runs on until the room is empty, at most
 * `closingMaxSeconds` past the end. Under relaxed patience nobody storms off
 * before that cap, and the bot feeds the last tables, so it serves 8/8/9
 * dishes where it served 7/7/8. Nobody was lost, and every day is still 2★.
 * The plate-rack buy is unchanged: 607 − 150 + 565 + 549 = 1,571.
 *
 * Checked, NOT re-pinned, for steak and hotcakes cooking straight on the
 * stove (#4264 item 3): days 1–3 are timed-only, so their stoves now start
 * bare and the room holds no pans, but the bot presses the same keys on the
 * same ticks — a steak onto the stove where it went into the pan, a plate
 * onto the stove where it went onto the pan — so every day serves the same
 * dishes in the same bands for the same takings. The final hash is taken in
 * day 4's planning, whose menu has a pan dish beside the timed ones, so the
 * room it furnishes (the authored pots and pans) is the one it always was.
 *
 * Checked, not moved, by the straight-on stations (#4264 item 5: the Diner's
 * crate at (21,1) is floor now, and that crate stands at (22,4)). Day 1 plays
 * the new room and lands on the same ledger row. Days 2 and 3 play `MOVED`,
 * which keeps the old rows, so the till and the final hash stand.
 *
 * Re-pinned by the shorter day (owner 2026-11-26: "at least 30 seconds
 * less"): days 1–3 run 3:00, 3:00 and 3:30 (from 3:30, 3:30, 4:00), the
 * Diner's dish ladder came down 6/7 with its service (6 / 12 / 18 → 5 / 10 /
 * 15), and days 1 and 2 pay ×0.58 and ×0.83 (0.6, 0.85) for their shorter
 * doors-open time. The solo bot serves 7/7/7 dishes where it served 8/8/9,
 * nobody is lost, and every day is still 2★. The plate-rack buy is
 * unchanged: 522 − 150 + 497 + 419 = 1,288.
 */
const GOLDEN = {
    // 522 − 150 (the plate rack) + 497 + 419.
    till: 1288,
    hash: 1253183900,
    ledger: [
        { day: 1, takings: 522, served: 7, lost: 0, limit: 4, stars: 2, mods: [] },
        { day: 2, takings: 497, served: 7, lost: 0, limit: 4, stars: 2, mods: ['picky'] },
        { day: 3, takings: 419, served: 7, lost: 0, limit: 4, stars: 2, mods: ['outage'] },
    ],
};

interface Played {
    frames: TickInput[][];
    /**
     * `kitchenHash` of the state after frame `i`, at every hash point
     * (`i % hashEveryTicks === 0`) — what both replays below compare against.
     *
     * Hashes, not states. The run is 14,601 frames and every tick is a fresh
     * deep copy of the room, so keeping every state kept ~186 MB live for the
     * whole file. The two-reducer replay's 13,401 allocating ticks then ran
     * on top of that heap. Measured in full-suite runs, that test used about
     * twice the CPU it needs (915–988ms vs 434–719ms). Its scavenges took up
     * to 2s of wall time, and it timed out at 5s.
     */
    hashes: ReadonlyMap<number, number>;
    /** The first state of day 2's countdown, and of day 3's — every planning input has landed by then. */
    opened2: KitchenState;
    opened3: KitchenState;
    /** Day 3's planning phase, as it began, and its index into `frames`. */
    day3Planning: { at: number; state: KitchenState };
    final: KitchenState;
}

function play(): Played {
    let s = initKitchen(SETUP);
    const bot = new KitchenBot();
    const frames: TickInput[][] = [];
    const hashes = new Map<number, number>();
    let opened2: KitchenState | undefined;
    let opened3: KitchenState | undefined;
    const step = (frame: TickInput[]) => {
        const at = frames.push(frame) - 1;
        s = stepKitchen(s, frame);
        if (at % R.hashEveryTicks === 0) hashes.set(at, kitchenHash(s));
        if (s.phase === 'countdown' && s.run!.day === 2) opened2 ??= s;
        if (s.phase === 'countdown' && s.run!.day === 3) opened3 ??= s;
    };
    const serve = () => {
        while (s.phase !== 'ended') step(bot.plan(s));
        step([{ h: { kind: 'next' } }]);
    };

    serve();
    // ── planning before day 2: a buy, a layout move, the radio, a walk ──
    step([{ h: { kind: 'buy', u: 'plate_rack_plus' } }]);
    step([{ h: { kind: 'layout', rows: MOVED, vessels: { '7,1': 'pot', '8,1': 'pan', '9,1': 'pot' } } }]);
    step([{ h: { kind: 'radio', at: 3 } }]);
    step([bot.press(0, { kind: 'mv', d: 3, x: 0, y: 0 })]);
    for (let i = 0; i < 10; i++) step([]);
    step([bot.press(0, { kind: 'mv', d: 0, x: 0, y: 0 })]);
    step([{ h: { kind: 'open', roster: [CHEF] } }]);

    serve();
    const day3Planning = { at: frames.length - 1, state: s };
    // ── planning before day 3: a menu add ──
    step([{ h: { kind: 'menu', add: 'oran_stew' } }]);
    step([{ h: { kind: 'open', roster: [CHEF] } }]);
    serve();
    return { frames, hashes, opened2: opened2!, opened3: opened3!, day3Planning, final: s };
}

function deepFreeze<T>(value: T): T {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const inner of Object.values(value)) deepFreeze(inner);
    return Object.freeze(value);
}

function deepFreezeShared(state: KitchenState): KitchenState {
    deepFreeze(state.schedule);
    if (state.layout) deepFreeze(state.layout);
    return state;
}

describe('kitchen run golden — a scripted three-day solo run (doc 45 §16.9)', () => {
    const played = play();

    it('plays three days, with every planning input landing', () => {
        const { opened2, opened3 } = played;
        expect(opened2.appliances).toEqual(['plate_rack_plus']);
        expect(opened2.layout!.rows).toEqual(MOVED);
        expect(opened2.radio!.at).toBe(3);
        expect(opened3.menu).toEqual(['apple_slices', 'sitrus_sizzle', 'oran_stew']);
        expect(played.final.run!.ledger.map(row => row.day)).toEqual([1, 2, 3]);
        expect(played.final.run!.ledger.map(row => row.mods)).toEqual([[], ['picky'], ['outage']]);
    });

    it('lands on the pinned ledger, till and hash', () => {
        expect(played.final.run!.ledger).toEqual(GOLDEN.ledger);
        expect(played.final.run!.till).toBe(GOLDEN.till);
        expect(kitchenHash(played.final)).toBe(GOLDEN.hash);
    });

    it('resumes day 3 from its checkpoint into the very same state, and plays the same day', () => {
        const live = played.day3Planning.state;
        expect(live.phase).toBe('planning');
        const cp = checkpointOf(live, META)!;
        expect(cp).toMatchObject({ v: 1, day: 3, blueprintId: 'diner', upgrades: ['plate_rack_plus'] });
        const wired = parseRestaurantCheckpoint(JSON.parse(JSON.stringify(cp))) as RestaurantCheckpoint;
        expect(wired).toEqual(cp);

        let resumed = initKitchen({ ...SETUP, resume: wired });
        expect(resumed).toEqual(live);
        expect(kitchenHash(resumed)).toBe(kitchenHash(live));

        // The rest of the run, frame for frame, on the resumed reducer.
        let checked = 0;
        for (let i = played.day3Planning.at + 1; i < played.frames.length; i++) {
            resumed = stepKitchen(resumed, played.frames[i]);
            if (i % R.hashEveryTicks === 0) {
                expect(kitchenHash(resumed), `frame ${i}`).toBe(played.hashes.get(i));
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(100);
        expect(kitchenHash(resumed)).toBe(kitchenHash(played.final));
    });

    it('two reducers fed the same frames agree at every hash point, planning included', () => {
        // The first reducer is the one that played (`played.hashes`); the
        // second replays its frames from scratch — with the fields a step
        // SHARES with the tick before (`cloneState`: the schedule, the
        // layout) deep-frozen, so an in-place edit of either throws here.
        let b = deepFreezeShared(initKitchen(SETUP));
        played.frames.forEach((frame, i) => {
            b = deepFreezeShared(stepKitchen(b, frame));
            if (i % R.hashEveryTicks === 0) expect(kitchenHash(b), `frame ${i}`).toBe(played.hashes.get(i));
        });
        expect(b).toEqual(played.final);
        expect(kitchenHash(b)).toBe(kitchenHash(played.final));
    });
});
