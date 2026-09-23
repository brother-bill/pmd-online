/**
 * The run's ten days (doc 45 §14): each adds ONE mechanic, announced by the
 * day card and the HUD badge, while arrivals rise mildly beside it.
 *
 * Every modifier here is DATA — a kind and its numbers. The machine
 * (`shared/lib/kitchen/kitchen-modifiers.ts`) implements each kind once and
 * scales it for the chefs seated the way the arrival curve is, so a later day
 * can be re-mixed, or a new day written, without touching it. The per-kind
 * numbers live here rather than in `BALANCE.restaurant`, because they are
 * the day's identity, not a tuning knob shared across the café.
 *
 * Remix (§14): a completed run unlocks runs where days 2–9 are shuffled by the
 * run seed. The table is data, so that is a permutation (`dayOrder`), not new
 * code. Day 1 stays the floor and day 10 the finale.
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
    /** Arrival curve × this. Mild: 1.00 → 1.27. Star thresholds follow it. */
    arrivalScale: number;
    /** Overrides the blueprint's service length (day 10: 4:30). */
    serviceSeconds?: number;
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
    // The floor — §1.3 exactly. On a first run it doubles as the tutorial.
    { ...day(1), icon: 'day-open', arrivalScale: 1, mods: [] },
    {
        ...day(2),
        icon: 'day-picky',
        arrivalScale: 1.03,
        mods: [{ kind: 'picky', share: 0.3, patienceRefill: 1 / 3 }],
    },
    {
        ...day(3),
        icon: 'day-outage',
        arrivalScale: 1.06,
        // A second stove does not help (both go out); a juice-press dish on the menu does.
        mods: [{ kind: 'outage', station: 'stove', count: 2, seconds: 20, warnSeconds: 5 }],
    },
    {
        ...day(4),
        icon: 'day-critic',
        arrivalScale: 1.09,
        answers: ['plate_warmer'],
        mods: [{ kind: 'critic', count: 1, payMult: 5, patienceSeconds: 50, lostWeight: 2 }],
    },
    {
        ...day(5),
        icon: 'day-courses',
        arrivalScale: 1.12,
        answers: ['plate_rack_plus', 'chansey_dishwasher', 'big_sink'],
        mods: [{ kind: 'courses', share: 0.5 }],
    },
    {
        ...day(6),
        icon: 'day-rush',
        arrivalScale: 1.15,
        answers: ['extra_table', 'call_bell', 'second_board'],
        mods: [
            {
                kind: 'rush',
                atSeconds: 90,
                groups: 12,
                windowSeconds: 40,
                queuePatienceMult: 1.5,
                quietSeconds: 60,
            },
        ],
    },
    {
        ...day(7),
        icon: 'day-spills',
        arrivalScale: 1.18,
        answers: ['mop'],
        mods: [{ kind: 'spills', everySeconds: 25, speedTenths: 5, drySeconds: 40, mopSeconds: 1 }],
    },
    {
        ...day(8),
        icon: 'day-shortage',
        arrivalScale: 1.21,
        answers: ['second_board'],
        mods: [{ kind: 'shortage', stock: 10, restockAtSeconds: 120, restockShare: 0.5 }],
    },
    {
        ...day(9),
        icon: 'day-off-menu',
        arrivalScale: 1.24,
        mods: [{ kind: 'offMenu', share: 0.2, payMult: 2, declineSeconds: 15 }],
    },
    {
        // The finale: everything the run taught, lightly — §14's list, plus a
        // few second courses, because "all of them" includes day 5's.
        ...day(10),
        icon: 'day-grand',
        arrivalScale: 1.27,
        serviceSeconds: 270,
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
    let state = (runSeed ^ 0x5eed_da75) | 0;
    const draw = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Shuffle positions 1…len−2 (days 2–9), leaving the floor and the finale.
    for (let i = order.length - 2; i > 1; i--) {
        const j = 1 + Math.floor(draw() * i);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

/**
 * What day `n` of a run plays: its row's rule, name and modifiers, at the
 * arrival scale of its POSITION — a remixed day 3 is still a day-3 crowd.
 * `n` outside 1…10 clamps.
 */
export function dayDefFor(n: number, runSeed = 0, remix = false): DayDef {
    const position = Math.max(1, Math.min(RUN_DAYS, Math.trunc(n)));
    const row = DAYS[dayOrder(runSeed, remix)[position - 1] - 1];
    return { ...row, arrivalScale: DAYS[position - 1].arrivalScale };
}
