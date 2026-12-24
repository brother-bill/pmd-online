import { BALANCE } from '../../../../shared/config/balance.config';
import type { DayDef, DayModifierKind } from '../../config/restaurant/days.config';
import { dayDefFor } from '../../config/restaurant/days.config';
import type { KitchenLayout } from './kitchen-layout';
import type { KitchenAssists, KitchenState } from './kitchen-machine';

/**
 * The run (doc 45 §13, §16.6): up to ten days at one café, a till, a ledger —
 * and the checkpoint that brings it back.
 *
 * Everything about a run is machine state (`KitchenState.run`, `layout`,
 * `radio`) or one host input; nothing here is a side channel. A one-day setup
 * (the tutorial shift, and every setup R1's specs build) has no `run` and
 * hashes exactly as before, because the fields are absent.
 *
 * The checkpoint is a pure PROJECTION of the state in planning
 * (`checkpointOf`), and resuming it (`initKitchen({ …, resume })`) lands in
 * the very same planning state — same RNG, so a restarted day brings the same
 * customers in the same order, which is what keeps "quit and retry" from
 * being a strategy (§13.4).
 */

export type RunStatus = 'on' | 'lost' | 'complete' | 'retired';

/**
 * The day's generated modifier state, drawn from `state.rng` at the doors'
 * opening like the schedule (§14). Present from `open` until planning; the
 * rules themselves are re-derived from `days.config.ts`, never stored.
 */
export interface DayToday {
    /** Stove outages as tick windows: `[from, to)` pairs, flat. */
    outages: number[];
    /** Puddles to come: `[tick, cell]` pairs, flat, in tick order. */
    spills: number[];
    /** Index of the next `spills` pair. */
    nextSpill: number;
    /** The rationed ingredient ('' = none today) and the tick Pelipper restocks it. */
    short: string;
    restockAt: number;
    restock: number;
    /** An off-menu dish the café can cook today ('' = none), and cooks for the day. */
    request: string;
}

export interface RunState {
    /** `'rn' + base36(seed)` — the checkpoint's key on every chef's save. */
    id: string;
    seed: number;
    /** The day being played — or, in planning, the day to play next. */
    day: number;
    remix: boolean;
    /** The run's own money: takings in, upgrades out. Never anyone's pay (§15.1). */
    till: number;
    ledger: DayResult[];
    status: RunStatus;
    /** The café's unlocked dishes — the Off-the-Menu pool and the menu tab's (§14 day 9). */
    dishes: string[];
    /** The customer species pool (the palette dungeon's spawn table) each day draws from. */
    species: string[];
    /** The menu tab's one change this planning phase has been spent. */
    menuDone: boolean;
    today?: DayToday;
    /**
     * The café's name on its sign (R18) — the dealer's, then whatever the
     * host hangs in planning. Absent = Spinda's own (the default is a
     * translated string, never state), so a run nobody named hashes as before.
     */
    sign?: string;
}

/** The radio (§16.1): 0 = today's track, 1…n = the run's playlist in order. */
export interface RadioState {
    playlist: string[];
    at: number;
}

/** A puddle tracked in by a customer on a rainy day (§14 day 7). */
export interface Puddle {
    c: number;
    /** The tick it has dried by. */
    dry: number;
    /** Mop work so far, ticks. */
    mop: number;
}

/** What the caller knows and the machine does not. */
export interface CheckpointMeta {
    savedAt: number;
    palette: { tileset: string; variant: string };
    /** Peer → display name, for `cooks`. A missing name falls back to the peer id. */
    names?: Readonly<Record<string, string>>;
}

const RUN = BALANCE.restaurant.run;

export function runIdOf(seed: number): string {
    return `rn${(seed >>> 0).toString(36)}`;
}

/** The run seed back out of its id — `runIdOf`'s inverse, as a signed 32-bit int. */
export function runSeedOf(runId: string): number {
    return parseInt(runId.slice(2), 36) | 0;
}

/** The day `run` plays (or plans for) — its row, remixed if the run is. */
export function runDay(run: Pick<RunState, 'day' | 'seed' | 'remix'>): DayDef {
    return dayDefFor(run.day, run.seed, run.remix);
}

/** Customers a day may lose before it is lost: `3 + chefs` (§13.1). */
export function lostLimit(chefs: number): number {
    return RUN.lostToFailBase + RUN.lostToFailPerChef * Math.max(1, chefs);
}

/**
 * A day is lost at 0★ or at the lost-customer limit (§13.1). Under the
 * relaxed-patience assist nobody storms off, so only 0★ — measured in dishes
 * there (§6.4) — can lose a day: a full door turning a group away is the
 * room's size, not the team's failing.
 */
export function isDayLost(stars: number, lost: number, chefs: number, relaxed = false): boolean {
    return stars === 0 || lostLimitReached(lost, chefs, relaxed);
}

/**
 * The half of the rule a service can trip mid-day (R19): the lost-customer
 * limit. Stars are only counted at the close, so 0★ waits for the clock; the
 * limit does not — the machine closes the day on the tick it is reached.
 */
export function lostLimitReached(lost: number, chefs: number, relaxed = false): boolean {
    return !relaxed && lost >= lostLimit(chefs);
}

/**
 * What a run pays of its days' shares when it ends for you (D5, §16.4): by the last day
 * played, and `complete` for surviving the last day.
 */
export function survivalMult(daysPlayed: number, completed: boolean): number {
    if (completed) return RUN.survivalMult.complete;
    const byDay = RUN.survivalMult.byDay;
    return byDay[Math.max(0, Math.min(byDay.length - 1, daysPlayed - 1))];
}

/**
 * One chef's share of a day under D5's Poké budget: the D2 split
 * (÷ chefs × the party bonus), paid in full until the game day's café
 * Poké reaches `fullPayPokePerDay` and at `softCapPayMult` above — a share
 * straddling the line is split at it.
 */
export function budgetedShare(takings: number, chefs: number, pokeToday: number): number {
    const r = BALANCE.restaurant;
    const n = Math.max(1, Math.min(r.maxChefs, chefs));
    const share = (takings / n) * r.partyBonus[n - 1];
    const full = Math.max(0, Math.min(share, RUN.fullPayPokePerDay - pokeToday));
    return Math.round(full + (share - full) * r.softCapPayMult);
}

/** Upgrade ids the till can buy (§15.1). */
export const UPGRADE_IDS: readonly string[] = Object.keys(BALANCE.restaurant.upgrades);

interface UpgradeRow {
    price: number;
    level: number;
    max?: number;
    spillDayPriceMult?: number;
    /** Multiplier for a machine rule; the reducer owns applying it. */
    speedMult?: number;
    /** This upgrade has no room fixture, so service keeps its name visible. */
    hud?: boolean;
}

export function upgradeRow(id: string): UpgradeRow | undefined {
    return (BALANCE.restaurant.upgrades as Record<string, UpgradeRow>)[id];
}

/** How many of an upgrade one run may own. */
export function upgradeMax(id: string): number {
    return upgradeRow(id)?.max ?? 1;
}

/**
 * What `id` costs in the planning phase before `tomorrow` — the mop is half
 * price when tomorrow brings puddles (the Tomorrow card says so).
 */
export function upgradePrice(id: string, tomorrow: DayDef): number {
    const row = upgradeRow(id);
    if (!row) return 0;
    const spills = tomorrow.mods.some(mod => mod.kind === 'spills');
    return Math.round(row.price * (spills && row.spillDayPriceMult ? row.spillDayPriceMult : 1));
}

/**
 * The checkpoint of a run in planning, or null (not a run, not in planning,
 * or already over). Pure: the state is not touched.
 */
export function checkpointOf(state: KitchenState, meta: CheckpointMeta): RestaurantCheckpoint | null {
    const run = state.run;
    if (!run || state.phase !== 'planning' || run.status !== 'on' || !state.layout || !state.radio) {
        return null;
    }
    return {
        v: 1,
        runId: run.id,
        day: run.day,
        savedAt: meta.savedAt,
        remix: run.remix,
        blueprintId: state.blueprintId,
        palette: { ...meta.palette },
        layout: structuredClone(state.layout),
        menu: [...state.menu],
        upgrades: [...state.appliances],
        till: run.till,
        radio: { playlist: [...state.radio.playlist], at: state.radio.at },
        assists: { ...state.assists },
        rng: state.rng,
        ledger: structuredClone(run.ledger),
        cooks: state.chefs.map(chef => ({
            peer: chef.peer,
            name: meta.names?.[chef.peer] ?? chef.peer,
            species: chef.species,
        })),
    };
}

/**
 * Which of two checkpoints of the SAME run a party continues (§13.4): the
 * host's wins — or the proposer's, if the host holds none. No merge, no
 * newest-wins. Different run ids are unrelated runs, and this answers null.
 */
export function pickCheckpoint(
    host: RestaurantCheckpoint | null,
    proposer: RestaurantCheckpoint | null,
): RestaurantCheckpoint | null {
    if (host && proposer && host.runId !== proposer.runId) return null;
    return host ?? proposer;
}

/**
 * A player's kept checkpoints after saving `next`: its run replaces any older
 * copy of the same run, newest first, at most `checkpointsKept`.
 */
export function keepCheckpoints(
    kept: readonly RestaurantCheckpoint[],
    next: RestaurantCheckpoint,
): RestaurantCheckpoint[] {
    const rest = kept.filter(cp => cp.runId !== next.runId);
    return [next, ...rest]
        .sort((a, b) => b.savedAt - a.savedAt)
        .slice(0, RUN.checkpointsKept);
}

/**
 * What a run is between days — written at the start of every planning phase
 * and again when the doors open (§13.4), to every seated chef's save. Its
 * `v: 1` is the record's first shape (R7 has not shipped the record), so
 * there is no migration step.
 */
export interface RestaurantCheckpoint {
    v: 1;
    /** `'rn' + base36(seed)`. */
    runId: string;
    /** The day to play next, 1–10. */
    day: number;
    /** Epoch ms — ordering only, never enters the machine. */
    savedAt: number;
    remix: boolean;
    blueprintId: string;
    /** Presentation: the cleared dungeon the room is dressed as. */
    palette: { tileset: string; variant: string };
    layout: KitchenLayout;
    menu: string[];
    upgrades: string[];
    till: number;
    radio: RadioState;
    assists: KitchenAssists;
    /** The machine's RNG state in planning. */
    rng: number;
    ledger: DayResult[];
    /** Who cooked the last day — for the Continue tab. */
    cooks: { peer: string; name: string; species: string }[];
}

/** One row of the run's ledger — a day played (§13.2). */
export interface DayResult {
    day: number;
    takings: number;
    served: number;
    lost: number;
    /** The lost-customer limit that day (`3 + chefs`). */
    limit: number;
    stars: number;
    /** The day's modifier kinds, in its row's order. */
    mods: DayModifierKind[];
}
