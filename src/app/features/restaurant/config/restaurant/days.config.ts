import { mulberry32 } from '@singularity/pmd-contracts';
import { dishSteps, getDish } from '../../../../shared/config/cafe/recipes.config';

/**
 * The run's ten days (doc 45 §14): each adds ONE mechanic, announced by the
 * day card and the HUD badge, while arrivals rise mildly beside it.
 *
 * Every modifier here is DATA — a kind and its numbers. The machine
 * (`features/restaurant/lib/kitchen/kitchen-modifiers.ts`) implements each kind once and
 * scales it for the chefs seated the way the arrival curve is, so a later day
 * can be re-mixed, or a new day written, without touching it. The per-kind
 * numbers live here rather than in `BALANCE.restaurant`, because they are
 * the day's identity, not a tuning knob shared across the café.
 *
 * Remix (§14): a completed run unlocks runs where days 2–9 are shuffled by the
 * run seed. The table is data, so that is a permutation (`dayOrder`), not new
 * code. Day 1 stays the floor and day 10 the finale.
 *
 * **The ramp** (owner report 2026-11-06: "way too difficult, especially on
 * day one"). Day 1 is a gentle first shift for one new chef: three minutes
 * (three and a half until the owner's 2026-11-26 "at least 30 seconds
 * less"; every day lost the same 30 s then), a slow trickle of customers who wait 1.75× as long, no modifier —
 * and STEAK and nothing else (the owner's design the same day: "a steak is
 * easy. you put it on the pan, and wait"; since #4264 item 3 it goes
 * straight on the stove, no pan at all). Day 2 adds the second timed dish,
 * Hotcakes; days 3 and 4 add the menu's simplest one and then two dishes
 * beside them, and only from day 5 does the café cook its whole menu, with
 * its chopping, stews and juice (`dishes`, `orders`). The grace comes off
 * over days 2–4 (`patienceMult`, a shorter service) while one mechanic a day
 * comes in, and arrivals climb to §14's 1.27 on day 10.
 * `days.config.spec.ts` pins day 1's limits, and `kitchen-day-one.spec.ts`
 * has a solo crew bot clear it on every layout.
 */

export interface DayDef {
    /** 1–10: the row's own day in the authored order. */
    day: number;
    /** `story.restaurant.day.<n>.title` — "The Critic". */
    titleKey: string;
    /** One line of rule, for the day card and the HUD badge. */
    ruleKey: string;
    /** The badge glyph: a UI icon id the day card and the HUD map to art (R15). */
    icon: string;
    /** Arrival curve × this: 0.5 on day 1, rising to 1.27 on day 10. Star thresholds follow it. */
    arrivalScale: number;
    /**
     * The takings star ladder × this, on top of `arrivalScale`. A day whose
     * orders are capped to cheap dishes (`orders`) earns less a dish, so its
     * ladder comes down further than its crowd does. Absent = ×1.
     */
    payScale?: number;
    /** Overrides the blueprint's service length (days 1 and 2: 3:00, day 10: 4:00; the rest play the blueprint's 3:30). */
    serviceSeconds?: number;
    /**
     * Every patience timer × this, on top of the patience assist: an early
     * day's grace while the kitchen is still new. Absent = ×1.
     */
    patienceMult?: number;
    /**
     * The day's OWN dishes — timed pan dishes (`DishDef.doneness`) — cooked
     * and ordered whatever the menu says. On such a day the kitchen cooks
     * only these and the `orders` picks beside them: its crates, the pans on
     * its stoves and its recipe rules are that list's (`cookMenu`), and the
     * menu waits for a later day. Absent = the menu's day.
     */
    dishes?: readonly string[];
    /**
     * Customers order only from the `dishes` simplest dishes on the menu
     * (`dishSteps`, the menu's order breaking ties) of tier ≤ `maxTier` — on
     * a day with dishes of its own, beside those (`dishes: 0`: none of the
     * menu's). Without dishes of its own the menu, its crates and its
     * stations stay whole. Absent = the whole menu. See `dayDishes`.
     */
    orders?: { dishes: number; maxTier: number };
    /** Upgrade ids the day card may suggest when the team bought none of them. */
    answers?: readonly string[];
    mods: readonly DayModifier[];
}

/**
 * One modifier kind and its numbers. Shares are of GROUPS (which already
 * scale with the chefs); counts, stock and intervals are scaled by the chef
 * scale in the machine. `max` caps how many groups a share may touch (day 10's
 * "one picky change, one off-menu request").
 */
export type DayModifier =
    | { kind: 'picky'; share: number; patienceRefill: number; max?: number }
    | { kind: 'outage'; station: 'stove'; count: number; seconds: number; warnSeconds: number }
    | { kind: 'critic'; count: number; payMult: number; patienceSeconds: number; lostWeight: number }
    | { kind: 'courses'; share: number }
    | { kind: 'rush'; atSeconds: number; groups: number; windowSeconds: number; queuePatienceMult: number; quietSeconds: number }
    | { kind: 'spills'; everySeconds: number; speedTenths: number; drySeconds: number; mopSeconds: number }
    | { kind: 'shortage'; stock: number; restockAtSeconds: number; restockShare: number }
    | { kind: 'offMenu'; share: number; payMult: number; declineSeconds: number; max?: number };

export type DayModifierKind = DayModifier['kind'];

export const DAY_MODIFIER_KINDS: readonly DayModifierKind[] = [
    'picky', 'outage', 'critic', 'courses', 'rush', 'spills', 'shortage', 'offMenu',
];

const day = (n: number) => ({
    day: n,
    titleKey: `story.restaurant.day.${n}.title`,
    ruleKey: `story.restaurant.day.${n}.rule`,
});

export const DAYS: readonly DayDef[] = [
    // The floor: a gentle first shift. On a first run it doubles as the tutorial.
    {
        ...day(1),
        icon: 'day-open',
        arrivalScale: 0.65,
        // A steak pays less than the quick-start three average: a day that
        // serves everyone must clear the first star. 0.6 until the day lost
        // 30 s (2026-11-26): the blueprints' ladders came down 6/7 with their
        // own 30 s, and a day 1 or 2 loses 5/6 of its arrivals (150 s of
        // doors open of 180, not 180 of 210), so × (5/6) / (6/7) more here.
        payScale: 0.58,
        serviceSeconds: 180,
        patienceMult: 1.75,
        dishes: ['steak'],
        orders: { dishes: 0, maxTier: 0 },
        mods: [],
    },
    {
        ...day(2),
        icon: 'day-picky',
        arrivalScale: 0.7,
        // At ×1 a quiet seed served every customer and still scored 0★.
        // 0.85 before the 30 s came off (day 1's note).
        payScale: 0.83,
        serviceSeconds: 180,
        patienceMult: 1.5,
        dishes: ['steak', 'hotcakes'],
        orders: { dishes: 0, maxTier: 0 },
        mods: [{ kind: 'picky', share: 0.3, patienceRefill: 1 / 3 }],
    },
    {
        ...day(3),
        icon: 'day-outage',
        arrivalScale: 0.8,
        patienceMult: 1.25,
        // The timed dishes beside the menu's simplest dish: a second stove does not
        // help (both go out); a dish that needs no stove does.
        dishes: ['steak', 'hotcakes'],
        orders: { dishes: 1, maxTier: 0 },
        mods: [{ kind: 'outage', station: 'stove', count: 2, seconds: 20, warnSeconds: 5 }],
    },
    {
        ...day(4),
        icon: 'day-critic',
        arrivalScale: 0.95,
        patienceMult: 1.1,
        dishes: ['steak', 'hotcakes'],
        orders: { dishes: 2, maxTier: 1 },
        answers: ['plate_warmer'],
        mods: [{ kind: 'critic', count: 1, payMult: 5, patienceSeconds: 50, lostWeight: 2 }],
    },
    {
        ...day(5),
        icon: 'day-courses',
        arrivalScale: 1.03,
        answers: ['plate_rack_plus', 'chansey_dishwasher', 'big_sink'],
        mods: [{ kind: 'courses', share: 0.5 }],
    },
    {
        ...day(6),
        icon: 'day-rush',
        arrivalScale: 1.09,
        answers: ['extra_table', 'call_bell', 'second_board'],
        mods: [
            {
                kind: 'rush',
                atSeconds: 90,
                // §14 had 12 groups in 40 s at ×1.5 queue patience: the solo
                // crew bot survived it in 1–9 of the 26–36 runs per layout
                // that reached it. 8 in a minute at ×2 keeps it the hardest
                // day yet without being a wall (10–20 of 24).
                groups: 8,
                windowSeconds: 60,
                queuePatienceMult: 2,
                quietSeconds: 60,
            },
        ],
    },
    {
        ...day(7),
        icon: 'day-spills',
        arrivalScale: 1.14,
        answers: ['mop'],
        mods: [{ kind: 'spills', everySeconds: 25, speedTenths: 5, drySeconds: 40, mopSeconds: 1 }],
    },
    {
        ...day(8),
        icon: 'day-shortage',
        arrivalScale: 1.19,
        answers: ['second_board'],
        mods: [{ kind: 'shortage', stock: 10, restockAtSeconds: 120, restockShare: 0.5 }],
    },
    {
        ...day(9),
        icon: 'day-off-menu',
        arrivalScale: 1.23,
        mods: [{ kind: 'offMenu', share: 0.2, payMult: 2, declineSeconds: 15 }],
    },
    {
        // The finale: everything the run taught, lightly — §14's list, plus a
        // few second courses, because "all of them" includes day 5's.
        ...day(10),
        icon: 'day-grand',
        arrivalScale: 1.27,
        serviceSeconds: 240,
        answers: ['mop', 'plate_warmer', 'call_bell'],
        mods: [
            { kind: 'picky', share: 0.3, patienceRefill: 1 / 3, max: 1 },
            { kind: 'outage', station: 'stove', count: 1, seconds: 10, warnSeconds: 5 },
            { kind: 'critic', count: 1, payMult: 5, patienceSeconds: 50, lostWeight: 2 },
            { kind: 'courses', share: 0.15 },
            {
                kind: 'rush',
                atSeconds: 150,
                groups: 6,
                windowSeconds: 30,
                queuePatienceMult: 1.5,
                quietSeconds: 30,
            },
            { kind: 'spills', everySeconds: 50, speedTenths: 5, drySeconds: 40, mopSeconds: 1 },
            { kind: 'shortage', stock: 14, restockAtSeconds: 150, restockShare: 0.5 },
            { kind: 'offMenu', share: 0.2, payMult: 2, declineSeconds: 15, max: 1 },
        ],
    },
];

/** Days a run lasts — the length of the table. */
export const RUN_DAYS = DAYS.length;

/**
 * The row played on each day of a run, index = day − 1. A plain run is the
 * table in order; a Remix shuffles days 2–9 by the run seed (Fisher–Yates
 * over its own mulberry32 stream — never the kitchen's `state.rng`, so the
 * order is known in planning and costs the day nothing).
 */
export function dayOrder(runSeed: number, remix: boolean): number[] {
    const order = DAYS.map(def => def.day);
    if (!remix) return order;
    const draw = mulberry32((runSeed ^ 0x5eed_da75) | 0);
    // Shuffle positions 1…len−2 (days 2–9), leaving the floor and the finale.
    for (let i = order.length - 2; i > 1; i--) {
        const j = 1 + Math.floor(draw() * i);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

/**
 * What day `n` of a run plays: its row's rule, name and modifiers, at the
 * difficulty of its POSITION — a remixed day 3 is still a day-3 crowd, with
 * day 3's patience, length and orders.
 * `n` outside 1…10 clamps.
 */
export function dayDefFor(n: number, runSeed = 0, remix = false): DayDef {
    const position = Math.max(1, Math.min(RUN_DAYS, Math.trunc(n)));
    const row = DAYS[dayOrder(runSeed, remix)[position - 1] - 1];
    const at = DAYS[position - 1];
    return {
        ...row,
        arrivalScale: at.arrivalScale,
        payScale: at.payScale,
        serviceSeconds: at.serviceSeconds,
        patienceMult: at.patienceMult,
        dishes: at.dishes,
        orders: at.orders,
    };
}

/**
 * The dishes customers order today: the day's own (`DayDef.dishes`), then
 * the simplest of the menu's dishes of tier ≤ `maxTier`, at most
 * `orders.dishes` of them, in menu order (`DayDef.orders`). A menu with no
 * dish that low a tier offers its simplest dishes instead, so a day is never
 * left with nothing to order. Without a cap, the whole menu.
 */
export function dayDishes(def: Pick<DayDef, 'orders' | 'dishes'>, menu: readonly string[]): string[] {
    const own = (def.dishes ?? []).filter(id => getDish(id));
    const rest = menu.filter(id => !own.includes(id));
    const cap = def.orders;
    if (!cap) return [...own, ...rest];
    const known = rest.filter(id => getDish(id));
    const low = known.filter(id => getDish(id)!.tier <= cap.maxTier);
    const pool = low.length > 0 ? low : known;
    // A day with dishes of its own may take none of the menu's; one without takes at least one.
    const take = own.length > 0 ? Math.max(0, cap.dishes) : Math.max(1, cap.dishes);
    const picked = [...pool]
        .sort((a, b) => dishSteps(getDish(a)!) - dishSteps(getDish(b)!) || pool.indexOf(a) - pool.indexOf(b))
        .slice(0, take);
    return [...own, ...rest.filter(id => picked.includes(id))];
}

/**
 * What the kitchen COOKS today, when that is not simply the menu: on a day
 * with dishes of its own, exactly the dishes ordered (`dayDishes`); otherwise
 * null, and the kitchen cooks the menu as it always has.
 */
export function dayCookMenu(def: Pick<DayDef, 'orders' | 'dishes'>, menu: readonly string[]): string[] | null {
    return def.dishes && def.dishes.length > 0 ? dayDishes(def, menu) : null;
}
