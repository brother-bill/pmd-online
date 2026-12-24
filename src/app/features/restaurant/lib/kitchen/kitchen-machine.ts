import { BALANCE } from '../../../../shared/config/balance.config';
import type { IngredientProcess, VesselKind } from '../../../../shared/config/cafe/recipes.config';
import { dishIngredients, getDish, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import { getBlueprint } from '../../config/restaurant/blueprints';
import type { DayDef } from '../../config/restaurant/days.config';
import { dayCookMenu, dayDishes } from '../../config/restaurant/days.config';
import { chance, randInt } from '../../../../shared/lib/util/rng';
import { hashSerializable } from '../../../../shared/lib/minigames/minigame-def';
import type { KitchenGrid, StationDef } from './kitchen-grid';
import { cellChebyshev, compileKitchenGrid, isChefWay, platesFor } from './kitchen-grid';
import type { KitchenLayout } from './kitchen-layout';
import { layoutOf, owned } from './kitchen-layout';
import { validateLayout } from './kitchen-layout-validator';
import { applyDay, modOf, shortageStock } from './kitchen-modifiers';
import type { KitchenDir, KitchenHostInput, KitchenIntent, TickInput } from './kitchen-protocol';
import { isHostInput } from './kitchen-protocol';
import { checkCafeName } from './cafe-sign';
import type { DonenessTicks } from './kitchen-recipes';
import {
    chopFits,
    cookTicks,
    dishFor,
    donenessBand,
    donenessMiss,
    donenessTicks,
    ingredientKey,
    plateFits,
    timedDishIn,
    vesselFits,
    vesselKey,
} from './kitchen-recipes';
import { kitchenRng } from './kitchen-rng';
import type { StrokeState } from './kitchen-work';
import { clearStroke, doneWindow, gripStroke, receiveStroke, workBoard } from './kitchen-work';
import type { Puddle, RadioState, RunState } from './kitchen-run';
import type { RestaurantCheckpoint } from './kitchen-run';
import {
    isDayLost,
    lostLimit,
    lostLimitReached,
    runDay,
    runIdOf,
    runSeedOf,
    upgradeMax,
    upgradePrice,
    upgradeRow,
} from './kitchen-run';

/**
 * Spinda's Café as one pure, seeded, integer-maths state machine (doc 45 §3.1).
 *
 * `(initKitchen(setup), frames[]) → state` is the whole game. The host orders
 * everyone's intents into tick-stamped frames and every client runs this same
 * reducer on the same frames, so every client holds the whole state — which
 * is why customers cost zero bandwidth and a host can leave mid-service.
 *
 * The rules that make that true, each of which a spec holds:
 *
 * - **Time is `tick`.** No `Date`, no `performance.now()`, no `Math.random`.
 *   Wall time becomes ticks only in `kitchen-runner.ts`, outside the state.
 * - **The RNG is in the state** (`rng`, §3.1.1) — a snapshot carries the
 *   stream, so a new host continues it exactly.
 * - **Integers only.** Positions are 1/16-pixel units (a cell is 256); speeds
 *   come from a table, never from trig. Every number in the state is an
 *   integer (`kitchen-machine.spec.ts` walks the state to prove it), because
 *   two engines disagreeing in the 15th digit is a desync.
 * - **Inputs apply in frame order.** Two chefs grabbing one counter item in
 *   one tick: the first entry wins, the second is a bonk. That ordered verdict
 *   IS the arbitration; no reply message is needed.
 * - **Chefs collide with walls only** — not with each other, not with
 *   customers (who never share a cell with them anyway). That is what makes
 *   own-movement prediction exact (§3.5).
 *
 * `stepKitchen` never mutates its argument: it returns a new state.
 */

// ─── setup ───

/** Assist settings as INDICES into `BALANCE.restaurant.assist.*` (§6.4). */
export interface KitchenAssists {
    patience: number;
    speed: number;
    burn: number;
}

export interface KitchenChefSeat {
    /** Peer id (the roster; index = chef id on the wire). */
    peer: string;
    /** Leader species, for the view. */
    species: string;
}

/** What the lobby's `start` carries into the machine (§3.8). */
export interface KitchenSetup {
    seed: number;
    blueprintId: string;
    menu: readonly string[];
    chefs: readonly KitchenChefSeat[];
    assists?: KitchenAssists;
    /** Upgrades installed from the start (R1's appliances; a run buys its own, §15.1). */
    appliances?: readonly string[];
    /** Today's special (§1.5), if it is on the menu. */
    special?: string;
    /** Customer species pool: the palette dungeon's spawn table. Regulars are added. */
    species?: readonly string[];
    /** Override the blueprint's length (the tutorial shift is one minute). */
    serviceSeconds?: number;
    /** Override the 3-2-1. */
    countdownSeconds?: number;
    /**
     * A new RUN of up to ten days (§13) — day 1 opens straight into its
     * countdown, exactly as a one-day service does. Absent: one service,
     * `ended` is final, and the state carries none of the run's fields.
     */
    run?: KitchenRunSetup;
    /**
     * Continue a run from its checkpoint (§13.4): the machine lands in the
     * checkpoint's planning phase with its RNG, so the day it opens next is
     * the day that was saved. Wins over `blueprintId`, `menu`, `appliances`
     * and `assists`; `chefs` is whoever sits now.
     */
    resume?: RestaurantCheckpoint;
}

/** What a run fixes at `start` beyond a one-day setup (§13, §16.1). */
export interface KitchenRunSetup {
    /** Days 2–9 shuffled by the run seed (§14). */
    remix?: boolean;
    /** The café's unlocked dishes: the menu tab's pool and the Off-the-Menu day's. */
    dishes?: readonly string[];
    /** The radio's playlist: the ten day tracks, then the host's earned records. */
    playlist?: readonly string[];
    /** The dealer's café name (R18); one `checkCafeName` refuses reads as the default. */
    sign?: string;
}

export const NO_ASSISTS: KitchenAssists = { patience: 0, speed: 0, burn: 0 };

// ─── state ───

/**
 * `planning` is a run's between-days room (§13.3): chefs walk, the radio
 * plays, stations are inert and customers absent. `over` is a run that has
 * ended — lost, completed or retired — and is terminal, as `ended` is for a
 * one-day service.
 */
export type KitchenPhase = 'countdown' | 'service' | 'lastOrders' | 'ended' | 'planning' | 'over';

export interface ChefState {
    peer: string;
    species: string;
    /** Body centre, units. */
    x: number;
    y: number;
    /** Last non-zero direction (1–8): what the view faces and `ia` aims from. */
    face: KitchenDir;
    /** Current movement direction; 0 = standing. */
    move: KitchenDir;
    /**
     * Sprinting (`mv.r`, owner 2026-11-26): the walk at `chefSprintMult`.
     * Absent when walking or standing, never 0, so a service nobody sprints
     * in hashes exactly as before the field existed.
     */
    run?: 1;
    /** Item id in hand, or -1. */
    held: number;
    /** Grid index of the board/sink being worked, or -1. */
    work: number;
    /** Dropped peer: stands still and its intents are ignored (§3.6). */
    parked: boolean;
    /** Refused interacts so far — the view plays a bonk when this goes up. */
    bonk: number;
    /** The knife while chopping by strokes (§16.2, `kitchen-work.ts`); absent otherwise. */
    stroke?: StrokeState;
}

export type KitchenItemKind = 'ing' | 'plate' | 'pot' | 'pan' | 'bottle' | 'mix' | 'dirty' | 'mop';

/**
 * A token in the machine, not a bag item (§2.3). `itemId` names an
 * `item-registry.ts` row for art and identity only.
 */
export interface KitchenItem {
    id: number;
    kind: KitchenItemKind;
    /** `ing`: the ingredient. */
    itemId?: string;
    /** `ing`: what it went through, in order. */
    via?: IngredientProcess[];
    /** `plate` / `pot` / `pan` / `bottle` / `mix`: item ids inside. */
    contents?: number[];
    /** `mix` / `bottle`: which vessel made it. */
    vessel?: VesselKind;
    /** `ing`: chop work so far, in quarter-ticks (`kitchen-work.ts`). `pot`/`pan`: cook ticks so far. */
    progress: number;
    /** `pot` / `pan`: charred — only the bin fixes it. */
    burnt?: boolean;
    /** `mix` of a timed dish: the doneness band (0–2) it came off the heat in. */
    done?: number;
    /** `dirty`: plates in the stack. */
    count?: number;
}

/**
 * One interactive cell, parallel to `KitchenGrid.stations`.
 *
 * - counter / pass / board / stove: `holds` ≤ 1 item.
 * - press: `holds` = its ingredients; `progress` = press ticks.
 * - rack: `count` = clean plates.  sink: `count` = dirty plates, `progress` = wash ticks.
 * - table: `holds` = served dishes; `count` = dirty plates left behind.
 * - crate: `count` = stock left on a Short Supply day (0 and unrationed otherwise).
 * - hatch: `holds` ≤ 1 dish; `progress` = ticks toward serving it.
 * - radio / bell: `progress` = cooldown ticks left.  mop: `count` = 1 while the mop is home.
 */
export interface CellState {
    c: number;
    holds: number[];
    count: number;
    progress: number;
    /** Chef working this board/sink, or -1 (two chefs cannot work one board). */
    worker: number;
}

export interface Arrival {
    tick: number;
    size: number;
    species: string[];
    /** One dish per member. */
    order: string[];
    // The day's modifiers (§14), absent on an ordinary group.
    /** Chatot the critic: pay × the day's `payMult`, fixed patience, lost counts double. */
    critic?: true;
    /** One of the rush's groups: queue patience × `queuePatienceMult`. */
    rush?: true;
    /** Picky: member `m` changes to `dish`, `after` ticks into waiting for food. */
    change?: { m: number; dish: string; after: number };
    /** Big Appetites: each member's second course. */
    courses?: string[];
    /** Off the Menu: member 0 asks for this instead, until `declineSeconds` pass unserved. */
    request?: string;
}

export type CustomerPhase = 'queue' | 'walking' | 'waiting' | 'ordered' | 'eating' | 'leaving';

export interface CustomerMember {
    species: string;
    dish: string;
    x: number;
    y: number;
    /** Cells still to walk, next first. */
    path: number[];
    /** Seat cell once seated, or -1. */
    seat: number;
    /** Picky: the change still to come. */
    change?: { dish: string; after: number };
    /** Big Appetites: the second course still to order. */
    next?: string;
    /** Off the Menu: the menu dish to fall back on once the request is declined. */
    fallback?: string;
}

/** A group of one or two customers — they arrive, sit, order and leave together. */
export interface CustomerState {
    id: number;
    phase: CustomerPhase;
    members: CustomerMember[];
    /** Station index of their table, or -1. */
    table: number;
    /** Patience left and its full value for the CURRENT stage, ticks. */
    patience: number;
    patienceMax: number;
    /** Eating ticks left. */
    timer: number;
    /** Stormed off. */
    angry: boolean;
    critic?: true;
    rush?: true;
    /** 2 once a Big Appetites group is on its second course. */
    course?: 2;
    /** A Zosma café guest (doc 75 §3.5): the relay's order id. Never storms off, scores nothing. */
    guest?: string;
}

export interface Order {
    id: number;
    group: number;
    /** Station index of the table. */
    table: number;
    dish: string;
    placed: number;
    served: boolean;
    pay: number;
    tip: number;
    /** Pay × this (the critic's, an off-menu request's). Absent = ×1. */
    mult?: number;
    /** A timed dish: the doneness band asked for (0–2, the dish's `doneness`). Absent otherwise. */
    done?: number;
    /** A timed dish once served: how many bands off it was (0 exact, 1, 2). */
    miss?: number;
    /** A Zosma café guest's ticket: the relay's order id. Pays nothing into the shift (doc 75 §2.6). */
    guest?: string;
}

/**
 * Where a Zosma café guest is in this service (doc 75 §3.5), the state the
 * crew's clients read to move the relay's order on:
 *
 * - `in`: walked in, queued or seated, not yet fed (the relay's `cooking`);
 * - `plated`: their dish is on their table (`ready`);
 * - `ate`: they ate it and left, or the service closed while they ate (`served`);
 * - `gone`: the relay dropped the order before they were fed (`guestGone`).
 *
 * Kept for the whole service, whatever happens to the customer, so a host
 * who takes over mid-service reads what has already happened.
 */
export type GuestStage = 'in' | 'plated' | 'ate' | 'gone';

export interface GuestRecord {
    /** The relay's order id. */
    o: string;
    dish: string;
    /** The customer group carrying them. */
    group: number;
    st: GuestStage;
}

export interface ScoreState {
    /** Everything earned: pay + tips. */
    takings: number;
    tips: number;
    /** Combo multiplier in tenths (10 = ×1.0). */
    combo: number;
    bestCombo: number;
    served: number;
    /** Customers (not groups) who left unfed — stormed off or turned away. */
    lost: number;
    burnt: number;
    perDish: Record<string, number>;
    /** 0–3, settled at `ended`. */
    stars: number;
    /** What the day's quests count (§16.4), each client from its own replica. */
    tally: ScoreTally;
}

export interface ScoreTally {
    /** Customers fed, by species (the quest layer maps species → type). */
    species: Record<string, number>;
    /** Chop strokes (R13's stroke intent counts here; hold-to-chop does not). */
    strokes: number;
    /** Dirty plates picked up off tables. */
    bussed: number;
    /** Second courses served (§14 day 5). */
    courses: number;
    /** Critics served (§14 day 4). */
    critic: number;
}

export interface KitchenState {
    /** The only clock. */
    tick: number;
    /** mulberry32 state — IN the state (§3.1.1). */
    rng: number;
    phase: KitchenPhase;
    blueprintId: string;
    menu: readonly string[];
    appliances: readonly string[];
    special: string;
    assists: KitchenAssists;
    /** Tick the lights come up, last orders, and the doors close. */
    clock: { start: number; lastOrders: number; end: number };
    /** Fixed roster: index = chef id on the wire. */
    chefs: ChefState[];
    cells: CellState[];
    items: Record<number, KitchenItem>;
    customers: CustomerState[];
    schedule: Arrival[];
    /** Index of the next `schedule` entry to walk in. */
    nextArrival: number;
    orders: Order[];
    score: ScoreState;
    /** Chef → last intent seq applied (doc 39: the ack is state). */
    seen: Record<number, number>;
    nextId: number;
    // ── a run's (§13, §16.6): absent in a one-day setup, so it hashes as R1 did ──
    run?: RunState;
    /** The re-organised room (§15.2); absent = the blueprint as authored. */
    layout?: KitchenLayout;
    radio?: RadioState;
    /** Rainy-day puddles on chef floor (§14 day 7) — state, replayed like walls. */
    puddles?: Puddle[];
    /**
     * The Zosma café's guests this service, in the order they walked in
     * (doc 75 §3.5). Absent until the first one, so a service without guests
     * hashes exactly as before (the goldens).
     */
    guests?: GuestRecord[];
}

// ─── constants, in ticks ───

const R = BALANCE.restaurant;
const U = R.cellUnits;
const HALF = U / 2;
const secs = (seconds: number) => Math.round(seconds * R.tickHz);

/** Per-direction unit deltas, wire order (0 = stop, then `DIR_ORDER`). */
const DIRS: readonly (readonly [number, number])[] = [
    [0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

export function gridOf(state: KitchenState): KitchenGrid {
    return compileKitchenGrid(state.blueprintId, state.appliances, cookMenu(state), state.layout);
}

/**
 * The dishes the kitchen's recipe rules accept today: the menu — or, on a day
 * with dishes of its own (`DayDef.dishes`, day 1's steaks), the day's list
 * instead — plus an Off-the-Menu day's requested dish (its crates follow it,
 * §14 day 9). The day's list counts from the doors opening (`run.today`) to
 * the next planning phase, which cooks nothing and shows the menu.
 */
export function cookMenu(state: Pick<KitchenState, 'menu' | 'run'>): readonly string[] {
    const today = state.run?.today;
    if (!today) return state.menu;
    const base = todayCookMenu(state.run!, state.menu);
    return today.request ? [...base, today.request] : base;
}

/** `dayCookMenu` for the run's day, memoised (null: the menu itself) — the machine asks every tick. */
const cookMenuCache = new Map<string, readonly string[] | null>();
function todayCookMenu(run: RunState, menu: readonly string[]): readonly string[] {
    const key = `${run.day}|${run.seed}|${run.remix ? 1 : 0}|${menu.join(',')}`;
    let hit = cookMenuCache.get(key);
    if (hit === undefined) {
        if (cookMenuCache.size > 256) cookMenuCache.clear();
        hit = dayCookMenu(runDay(run), menu);
        cookMenuCache.set(key, hit);
    }
    return hit ?? menu;
}

/** The day a run is playing (or planning for); null outside a run. */
export function dayOf(state: Pick<KitchenState, 'run'>): DayDef | null {
    return state.run ? runDay(state.run) : null;
}

/** Is `tick` inside a stove outage? `'warn'` in the flicker before one (§14 day 3). */
export function outageAt(state: KitchenState, tick = state.tick): 'out' | 'warn' | null {
    const windows = state.run?.today?.outages ?? [];
    const def = dayOf(state);
    const warn = def ? secs(modOf(def, 'outage')?.warnSeconds ?? 0) : 0;
    for (let i = 0; i + 1 < windows.length; i += 2) {
        if (tick >= windows[i] && tick < windows[i + 1]) return 'out';
        if (tick >= windows[i] - warn && tick < windows[i]) return 'warn';
    }
    return null;
}

export function cellOfPos(grid: { w: number }, x: number, y: number): number {
    return Math.floor(y / U) * grid.w + Math.floor(x / U);
}

function centreOf(grid: { w: number }, c: number): { x: number; y: number } {
    return { x: (c % grid.w) * U + HALF, y: Math.floor(c / grid.w) * U + HALF };
}

// ─── init ───

export function initKitchen(setup: KitchenSetup): KitchenState {
    if (setup.resume) return resumeRun(setup, setup.resume);
    if (setup.run) return startRun(setup, setup.run);

    const appliances = [...(setup.appliances ?? [])].sort();
    const menu = [...setup.menu];
    const grid = compileKitchenGrid(setup.blueprintId, appliances, menu);
    const assists = { ...NO_ASSISTS, ...setup.assists };
    const holder = { rng: setup.seed | 0 };
    const rng = kitchenRng(holder);

    const serviceSeconds = Math.max(
        R.serviceSecondsFloor,
        Math.min(R.serviceSecondsMax, setup.serviceSeconds ?? grid.blueprint.service.seconds),
    );
    const start = secs(setup.countdownSeconds ?? R.countdownSeconds);
    const end = start + secs(serviceSeconds);
    const lastOrders = end - secs(R.lastOrdersSeconds);

    const { cells, items, nextId } = furnish(grid, appliances);
    const chefs: ChefState[] = setup.chefs.map((seat, i) => chefAt(grid, seat, i));

    const special = setup.special && menu.includes(setup.special) ? setup.special : '';
    const schedule = buildSchedule(
        scheduleTools(rng, menu, special, customerSpecies(rng, setup.species ?? [])),
        { chefs: Math.max(1, chefs.length), start, lastOrders, arrivalScale: 1 },
    );

    return {
        tick: 0,
        rng: holder.rng,
        phase: start > 0 ? 'countdown' : 'service',
        blueprintId: setup.blueprintId,
        menu,
        appliances,
        special,
        assists,
        clock: { start, lastOrders, end },
        chefs,
        cells,
        items,
        customers: [],
        schedule,
        nextArrival: 0,
        orders: [],
        score: freshScore(),
        seen: {},
        nextId,
    };
}

function freshScore(): ScoreState {
    return {
        takings: 0,
        tips: 0,
        combo: R.comboStartTenths,
        bestCombo: R.comboStartTenths,
        served: 0,
        lost: 0,
        burnt: 0,
        perDish: {},
        stars: 0,
        tally: { species: {}, strokes: 0, bussed: 0, courses: 0, critic: 0 },
    };
}

/** Chef `i` of the roster, standing at its spawn. */
function chefAt(grid: KitchenGrid, seat: KitchenChefSeat, i: number): ChefState {
    const at = centreOf(grid, grid.chefSpawns[i % grid.chefSpawns.length]);
    return {
        peer: seat.peer,
        species: seat.species,
        x: at.x,
        y: at.y,
        face: 5,
        move: 0,
        held: -1,
        work: -1,
        parked: false,
        bonk: 0,
    };
}

/**
 * A room set for service: every station empty, every pot and pan on its
 * stove (a timed-only day has none: its stoves start bare, `stoveVessels`),
 * the plates on the start rack and the mop at home.
 */
function furnish(
    grid: KitchenGrid,
    appliances: readonly string[],
): { cells: CellState[]; items: Record<number, KitchenItem>; nextId: number } {
    const items: Record<number, KitchenItem> = {};
    let nextId = 1;
    const cells: CellState[] = grid.stations.map(station => ({
        c: station.c,
        holds: [],
        count: station.kind === 'mop' ? 1 : 0,
        progress: 0,
        worker: -1,
    }));
    for (const [at, vessel] of Object.entries(grid.vessels)) {
        const [x, y] = at.split(',').map(Number);
        const s = grid.stationAt[y * grid.w + x];
        if (s < 0 || grid.stations[s].kind !== 'stove') continue;
        if (vessel !== 'pot' && vessel !== 'pan') continue;
        const id = nextId++;
        items[id] = { id, kind: vessel, contents: [], progress: 0, burnt: false };
        cells[s].holds = [id];
    }
    if (grid.startRack >= 0) cells[grid.startRack].count = platesFor(appliances);
    return { cells, items, nextId };
}

/** Re-set the room after a planning change (a buy, a layout, a menu) — it is empty between shifts. */
function refurnish(s: KitchenState): void {
    const { cells, items, nextId } = furnish(gridOf(s), s.appliances);
    s.cells = cells;
    s.items = items;
    s.nextId = nextId;
    for (const chef of s.chefs) {
        chef.held = -1;
        chef.work = -1;
        clearStroke(chef);
    }
}

/** Replace `s`'s contents with `next`'s, in place (the reducer mutates its own clone). */
function become(s: KitchenState, next: KitchenState): void {
    for (const key of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[key];
    Object.assign(s, next);
}

// ─── the run (§13) ───

interface PlanningFacts {
    rng: number;
    blueprintId: string;
    menu: readonly string[];
    appliances: readonly string[];
    special: string;
    assists: KitchenAssists;
    chefs: readonly KitchenChefSeat[];
    run: RunState;
    layout: KitchenLayout;
    radio: RadioState;
}

/**
 * The café between shifts (§13.3), as a pure function of the run's facts —
 * which is the whole reason a checkpoint resumes EXACTLY: the day ending and
 * `initKitchen({ resume })` both build the planning phase here, from the same
 * facts, so they cannot differ. Its clock starts again at tick 0, its intent
 * watermarks are empty (a new session's seqs start again; the `ck` run id
 * rotates with the day so no resend of yesterday's can land), and the chefs
 * stand at their spawns.
 */
function planningState(o: PlanningFacts): KitchenState {
    const menu = [...o.menu];
    const s: KitchenState = {
        tick: 0,
        rng: o.rng | 0,
        phase: 'planning',
        blueprintId: o.blueprintId,
        menu,
        appliances: [...o.appliances].sort(),
        special: menu.includes(o.special) ? o.special : '',
        assists: { ...o.assists },
        clock: { start: 0, lastOrders: 0, end: 0 },
        chefs: [],
        cells: [],
        items: {},
        customers: [],
        schedule: [],
        nextArrival: 0,
        orders: [],
        score: freshScore(),
        seen: {},
        nextId: 1,
        run: o.run,
        layout: structuredClone(o.layout),
        radio: { playlist: [...o.radio.playlist], at: o.radio.at },
    };
    const grid = gridOf(s);
    s.chefs = o.chefs.map((seat, i) => chefAt(grid, seat, i));
    refurnish(s);
    return s;
}

function startRun(setup: KitchenSetup, run: KitchenRunSetup): KitchenState {
    const blueprint = getBlueprint(setup.blueprintId);
    if (!blueprint) throw new Error(`unknown blueprint ${setup.blueprintId}`);
    const sign = signOf(run.sign);
    const s = planningState({
        rng: setup.seed,
        blueprintId: setup.blueprintId,
        menu: setup.menu,
        appliances: setup.appliances ?? [],
        special: setup.special ?? '',
        assists: { ...NO_ASSISTS, ...setup.assists },
        chefs: setup.chefs,
        run: {
            id: runIdOf(setup.seed),
            seed: setup.seed | 0,
            day: 1,
            remix: run.remix === true,
            till: 0,
            ledger: [],
            status: 'on',
            dishes: [...(run.dishes ?? [])],
            species: [...(setup.species ?? [])],
            menuDone: false,
            ...sign,
        },
        layout: layoutOf(blueprint),
        radio: { playlist: [...(run.playlist ?? [])], at: 0 },
    });
    // Day 1 has no planning before it: the lobby's start IS its doors opening.
    openDay(s, setup.chefs, setup.countdownSeconds);
    return s;
}

function resumeRun(setup: KitchenSetup, cp: RestaurantCheckpoint): KitchenState {
    // The sign is not the checkpoint's: whoever deals the run on is its host now (§13.4).
    const sign = signOf(setup.run?.sign);
    return planningState({
        rng: cp.rng,
        blueprintId: cp.blueprintId,
        menu: cp.menu,
        appliances: cp.upgrades,
        special: setup.special ?? '',
        assists: { ...NO_ASSISTS, ...cp.assists },
        chefs: setup.chefs,
        run: {
            id: cp.runId,
            seed: runSeedOf(cp.runId),
            day: cp.day,
            remix: cp.remix,
            till: cp.till,
            ledger: structuredClone(cp.ledger),
            status: 'on',
            dishes: [...(setup.run?.dishes ?? [])],
            species: [...(setup.species ?? [])],
            menuDone: false,
            ...sign,
        },
        layout: cp.layout,
        radio: cp.radio,
    });
}

/**
 * *Open the doors* (§13.2): the roster that sits, the day's schedule and its
 * modifiers from the state's RNG, a fresh room. Arrivals and modifiers scale
 * to the chefs seated NOW (§13.3).
 */
function openDay(s: KitchenState, roster: readonly KitchenChefSeat[], countdownSeconds?: number): void {
    const run = s.run!;
    const def = runDay(run);
    let grid = gridOf(s);

    // Seats may change between days: intent watermarks follow the peer, not the index.
    const seen: Record<number, number> = {};
    roster.forEach((seat, i) => {
        const was = s.chefs.findIndex(chef => chef.peer === seat.peer);
        if (was >= 0 && s.seen[was] !== undefined) seen[i] = s.seen[was];
    });
    s.chefs = roster.map((seat, i) => chefAt(grid, seat, i));
    s.seen = seen;

    const seconds = Math.max(
        R.serviceSecondsFloor,
        Math.min(R.serviceSecondsMax, def.serviceSeconds ?? grid.blueprint.service.seconds),
    );
    const start = s.tick + secs(countdownSeconds ?? R.countdownSeconds);
    const end = start + secs(seconds);
    const lastOrders = end - secs(R.lastOrdersSeconds);
    s.clock = { start, lastOrders, end };

    const rng = kitchenRng(s);
    const chefs = Math.max(1, s.chefs.length);
    const species = customerSpecies(rng, run.species);
    // The critic is a town regular, and on its day always one of the six (§14 day 4).
    if (modOf(def, 'critic') && !species.includes('Chatot')) species[Math.max(0, species.length - 1)] = 'Chatot';
    // An early day orders from the menu's simplest dishes only (`DayDef.orders`).
    const ordered = dayDishes(def, s.menu);
    const tools = scheduleTools(rng, ordered, s.special, species);
    const schedule = buildSchedule(tools, { chefs, start, lastOrders, arrivalScale: def.arrivalScale });
    run.today = applyDay(
        rng,
        {
            def,
            chefs,
            start,
            lastOrders,
            end,
            menu: ordered,
            runSeed: run.seed,
            day: run.day,
            blueprintId: s.blueprintId,
            appliances: s.appliances,
            layout: s.layout,
            dishes: run.dishes,
            grid,
            groupAt: tools.groupAt,
            pickDish: tools.pickDish,
        },
        schedule,
    );
    s.schedule = schedule;
    s.nextArrival = 0;
    s.customers = [];
    s.orders = [];
    s.score = freshScore();

    // The room, with today's crates (an off-menu request brings its own).
    grid = gridOf(s);
    refurnish(s);
    const short = run.today.short;
    if (short) {
        grid.stations.forEach((station, at) => {
            if (station.kind === 'crate' && station.crate === short) s.cells[at].count = shortageStock(def, chefs);
        });
    }
    if (modOf(def, 'spills')) s.puddles = [];
    else delete s.puddles;
    s.phase = start > s.tick ? 'countdown' : 'service';
}

/**
 * The day's close (§13.1): a ledger row, the takings into the till, and the
 * lost-day rule — 0★, or `3 + chefs` customers lost.
 */
function settleDay(s: KitchenState): void {
    const run = s.run!;
    const def = runDay(run);
    const chefs = s.chefs.length;
    run.ledger.push({
        day: run.day,
        takings: s.score.takings,
        served: s.score.served,
        lost: s.score.lost,
        limit: lostLimit(chefs),
        stars: s.score.stars,
        mods: def.mods.map(mod => mod.kind),
    });
    run.till += s.score.takings;
    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    if (isDayLost(s.score.stars, s.score.lost, chefs, relaxed)) run.status = 'lost';
    else if (run.day >= R.run.days) run.status = 'complete';
}

/** *Continue* on the day's results: the next planning phase, or the run's end. */
function nextDay(s: KitchenState): void {
    const run = s.run!;
    if (run.status !== 'on') {
        s.phase = 'over';
        return;
    }
    become(
        s,
        planningState({
            rng: s.rng,
            blueprintId: s.blueprintId,
            menu: s.menu,
            appliances: s.appliances,
            special: s.special,
            assists: s.assists,
            chefs: s.chefs,
            run: {
                id: run.id,
                seed: run.seed,
                day: run.day + 1,
                remix: run.remix,
                till: run.till,
                ledger: run.ledger,
                status: 'on',
                dishes: run.dishes,
                species: run.species,
                menuDone: false,
                ...signOf(run.sign),
            },
            layout: s.layout!,
            radio: s.radio!,
        }),
    );
}

/**
 * A name as the run carries it: `{ sign }` when it is one a sign would hang
 * and not the default, else nothing — spread into a `RunState`, so an
 * unnamed café adds no key and hashes as it always did.
 */
function signOf(raw: string | undefined): { sign?: string } {
    if (raw === undefined) return {};
    const check = checkCafeName(raw);
    return check.ok && check.name !== '' ? { sign: check.name } : {};
}

/** The host hangs a new sign (R18): refused (a no-op everywhere) unless `checkCafeName` takes it. */
function hangSign(run: RunState, raw: string): void {
    const check = checkCafeName(raw);
    if (!check.ok) return;
    if (check.name === '') delete run.sign;
    else run.sign = check.name;
}

/** Buy an upgrade from the till (§15.1). One of each, but for the capped rows. */
function buy(s: KitchenState, u: string): void {
    const run = s.run!;
    if (!upgradeRow(u) || owned(s.appliances, u) >= upgradeMax(u)) return;
    const price = upgradePrice(u, runDay(run));
    if (run.till < price) return;
    run.till -= price;
    s.appliances = [...s.appliances, u].sort();
    refurnish(s);
}

/** The host's *Done* in the layout editor (§15.2) — refused unless it validates. */
function commitLayout(s: KitchenState, layout: KitchenLayout): void {
    const blueprint = getBlueprint(s.blueprintId)!;
    if (!validateLayout(blueprint, layout, s.menu, s.appliances).ok) return;
    s.layout = { rows: [...layout.rows], vessels: { ...layout.vessels } };
    refurnish(s);
    // A chef standing where a station now is steps back onto their spawn.
    const grid = gridOf(s);
    s.chefs.forEach((chef, i) => {
        if (boxFree(grid, chef.x, chef.y)) return;
        const at = centreOf(grid, grid.chefSpawns[i % grid.chefSpawns.length]);
        chef.x = at.x;
        chef.y = at.y;
        chef.move = 0;
        delete chef.run;
    });
}

/** One menu change a planning phase: add a dish, drop one, or both (a swap). */
function changeMenu(s: KitchenState, add?: string, drop?: string): void {
    const run = s.run!;
    if (run.menuDone || (add === undefined && drop === undefined)) return;
    let menu = [...s.menu];
    if (drop !== undefined) {
        if (!menu.includes(drop)) return;
        menu = menu.filter(id => id !== drop);
    }
    if (add !== undefined) {
        if (!getDish(add) || menu.includes(add) || add === drop) return;
        if (run.dishes.length > 0 && !run.dishes.includes(add)) return;
        menu.push(add);
    }
    if (menu.length < 1 || menu.length > R.run.menuMax) return;
    if (!validateLayout(getBlueprint(s.blueprintId)!, s.layout!, menu, s.appliances).ok) return;
    s.menu = menu;
    if (!menu.includes(s.special)) s.special = '';
    run.menuDone = true;
    refurnish(s);
}

/**
 * At most `maxSpeciesPerService` distinct species: the pool first, then the
 * regulars. Exported for the café's idle crowd (`ambience/cafe-crowd.ts`),
 * which draws its cast exactly as a service does.
 */
export function customerSpecies(rng: () => number, pool: readonly string[]): string[] {
    const candidates: string[] = [];
    for (const species of [...pool, ...R.townRegulars]) {
        if (!candidates.includes(species)) candidates.push(species);
    }
    const out: string[] = [];
    while (out.length < R.maxSpeciesPerService && candidates.length > 0) {
        out.push(candidates.splice(randInt(candidates.length, rng), 1)[0]);
    }
    return out;
}

/** Groups per minute at `seconds` into the service, before the chef scale. */
export function arrivalRate(seconds: number): number {
    const curve = R.arrivalCurve;
    if (seconds <= curve[0].atSeconds) return curve[0].groupsPerMinute;
    for (let i = 1; i < curve.length; i++) {
        const a = curve[i - 1];
        const b = curve[i];
        if (seconds <= b.atSeconds) {
            const f = (seconds - a.atSeconds) / (b.atSeconds - a.atSeconds);
            return a.groupsPerMinute + (b.groupsPerMinute - a.groupsPerMinute) * f;
        }
    }
    return curve[curve.length - 1].groupsPerMinute;
}

/** The bounds on one gap between groups, ticks (`arrivalMinGapSeconds`, `arrivalMaxGapSeconds`). */
const MIN_GAP = Math.max(1, secs(R.arrivalMinGapSeconds));
const MAX_GAP = Math.max(MIN_GAP, secs(R.arrivalMaxGapSeconds));

/**
 * The whole service's arrivals, generated ONCE from the seed (§2.6): every
 * client derives the same list, which is why customers never travel. The
 * floats here are spent before the first tick and only integers are kept.
 * Each gap is clamped to `arrivalMinGapSeconds`…`arrivalMaxGapSeconds`, so
 * however low a day's scale takes the curve, the next group is never more
 * than the cap away (owner playtest 2026-11-15).
 */
function buildSchedule(
    tools: ScheduleTools,
    o: { chefs: number; start: number; lastOrders: number; arrivalScale: number },
): Arrival[] {
    const scale = R.arrivalChefBase + R.arrivalChefPer * o.chefs;
    const out: Arrival[] = [];
    if (tools.empty) return out;
    let t = o.start + secs(R.firstArrivalSeconds);
    while (t < o.lastOrders) {
        out.push(tools.groupAt(t));
        const gpm = arrivalRate((t - o.start) / R.tickHz) * scale * o.arrivalScale;
        const jitter = 1 - R.arrivalJitter + 2 * R.arrivalJitter * tools.rng();
        const gap = Math.round(((60 * R.tickHz) / gpm) * jitter);
        t += Math.max(MIN_GAP, Math.min(MAX_GAP, gap));
    }
    return out;
}

interface ScheduleTools {
    rng: () => number;
    /** No menu or no species: nobody comes. */
    empty: boolean;
    /** A menu dish, the special weighted (one draw). */
    pickDish(): string;
    /** One group of one or two arriving at `tick` — a rush group is built by the same hands. */
    groupAt(tick: number): Arrival;
}

function scheduleTools(
    rng: () => number,
    menu: readonly string[],
    special: string,
    species: readonly string[],
): ScheduleTools {
    const weights = menu.map(id => (id === special ? R.specialOrderWeight : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    const pickDish = (): string => {
        let roll = rng() * total;
        for (let i = 0; i < menu.length; i++) {
            roll -= weights[i];
            if (roll < 0) return menu[i];
        }
        return menu[menu.length - 1];
    };
    const groupAt = (tick: number): Arrival => {
        const size = chance(R.pairChance, rng) ? 2 : 1;
        const who: string[] = [];
        const order: string[] = [];
        for (let m = 0; m < size; m++) {
            who.push(species[randInt(species.length, rng)]);
            order.push(pickDish());
        }
        return { tick, size, species: who, order };
    };
    return { rng, empty: menu.length === 0 || species.length === 0, pickDish, groupAt };
}

// ─── step ───

/**
 * A deep copy of plain data (the state is JSON-shaped by contract): what
 * `structuredClone` returns for it — `undefined` fields and holes kept, key
 * order kept — at a sixth of the cost, and it runs on every tick of every
 * client (`cloneState`, below).
 */
function clonePlain<T>(value: T): T {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
        const out: unknown[] = new Array(value.length);
        for (let i = 0; i < value.length; i++) if (i in value) out[i] = clonePlain(value[i]);
        return out as T;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) out[key] = clonePlain((value as Record<string, unknown>)[key]);
    return out as T;
}

/**
 * The fields a step never edits in place — each is replaced whole when it
 * changes (`s.schedule = …` at the doors' opening, `s.layout = …` by a
 * layout commit) — so every tick SHARES them with the one before rather
 * than copying them. `kitchen-run.golden.spec.ts` deep-freezes both
 * through a three-day run: an in-place edit there throws. A shared layout also
 * keeps its grid-cache key (`layoutHash`) computed once.
 */
const SHARED_FIELDS: ReadonlySet<string> = new Set<keyof KitchenState>(['schedule', 'layout']);

function cloneState(state: KitchenState): KitchenState {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(state)) {
        const value = (state as unknown as Record<string, unknown>)[key];
        out[key] = SHARED_FIELDS.has(key) ? value : clonePlain(value);
    }
    return out as unknown as KitchenState;
}

/**
 * One tick: apply `inputs` in the order given, then advance every timer by
 * one tick (movement, work, stoves, the press), then customers, then the
 * floor. Returns a new state; `state` is not touched.
 *
 * An `ended` one-day service and an `over` run are returned as they are. A
 * run's `ended` (the day's results) is frozen too, but for the host inputs
 * that move it on — and a chef's press there does nothing but is still ACKED
 * (its seq lands in `seen`): frames keep flowing through the results (doc 45
 * §16.6), and an intent the watermark never reached would be retried by its
 * sender until the sync chip gave up on it. `planning` is the room between
 * shifts: chefs walk and the radio turns; nothing else moves.
 */
export function stepKitchen(state: KitchenState, inputs: readonly TickInput[]): KitchenState {
    if (state.phase === 'over') return state;
    if (state.phase === 'ended') {
        if (!state.run || inputs.length === 0) return state;
        const s = cloneState(state);
        for (const input of inputs) {
            if (isHostInput(input)) applyHostInput(s, gridOf(s), input.h);
            else if (s.phase !== 'ended') applyInput(s, gridOf(s), input);
            else if (input.q > (s.seen[input.c] ?? 0) && s.chefs[input.c]) s.seen[input.c] = input.q;
        }
        return s;
    }
    const s = cloneState(state);
    s.tick += 1;
    if (s.phase === 'planning') {
        for (const input of inputs) applyInput(s, gridOf(s), input);
        if (s.phase === 'planning') {
            const grid = gridOf(s);
            moveChefs(s, grid);
            coolDown(s, grid);
        }
        return s;
    }

    const grid = gridOf(s);
    if (s.tick >= s.clock.start && s.phase === 'countdown') s.phase = 'service';
    if (s.tick >= s.clock.lastOrders && s.phase === 'service') s.phase = 'lastOrders';

    for (const input of inputs) applyInput(s, grid, input);
    // Dev tools' `devClose` shut the service on this tick: nothing moves after it.
    if (s.phase === 'ended') return s;

    if (s.phase !== 'countdown') {
        moveChefs(s, grid);
        advanceWork(s, grid);
        advanceStations(s, grid);
        advanceCustomers(s, grid);
        advanceFloor(s);
    }
    coolDown(s, grid);

    if (dayLostNow(s) || roomEmptied(s)) closeService(s, grid);
    return s;
}

/**
 * The doors close at `clock.end`, and the service closes once the last
 * group has walked out of them (owner playtest 2026-11-15: a day no longer
 * ends with customers mid-meal). Arrivals already stopped at last orders;
 * the phase stays `lastOrders` while the room empties, which takes at most
 * `closingMaxSeconds` (`closingCall`) and a walk to the door.
 */
function roomEmptied(s: KitchenState): boolean {
    return s.tick >= s.clock.end && s.customers.length === 0;
}

/**
 * `closingMaxSeconds` after the doors closed: every group not yet eating
 * leaves the normal storm-off way (a lost customer, the combo broken), and a
 * group that is eating finishes this course and skips any second one. The
 * relaxed-patience assist never lets a customer go, so without this cap the
 * service could wait for them forever. A Zosma café guest goes too, but as
 * nobody's loss (doc 75 §3.5): their order stays `in`, and the next service
 * takes it again.
 */
function closingCall(s: KitchenState, grid: KitchenGrid): void {
    if (s.tick < s.clock.end + secs(R.closingMaxSeconds)) return;
    for (const group of s.customers) {
        if (group.phase === 'leaving') continue;
        if (group.phase === 'eating') {
            for (const member of group.members) delete member.next;
            continue;
        }
        if (group.guest !== undefined) {
            s.orders = s.orders.filter(order => order.group !== group.id || order.served);
            leaveTable(s, grid, group);
        } else stormOff(s, grid, group);
    }
}

/**
 * A run's day ends on the tick its lost customers reach the limit (R19): the
 * day is lost then and nothing after it can save it, so the service does not
 * play on to the clock. Here, in the reducer, so every client closes on the
 * same tick. A one-day service has no lost-day rule: it runs its clock, then
 * serves on until the room is empty (`roomEmptied`).
 */
function dayLostNow(s: KitchenState): boolean {
    if (!s.run || s.phase === 'countdown') return false;
    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    return lostLimitReached(s.score.lost, s.chefs.length, relaxed);
}

/** FNV-1a over the canonical (key-sorted) state — every 20 ticks on the wire. */
export function kitchenHash(state: KitchenState): number {
    return hashSerializable(state);
}

function applyInput(s: KitchenState, grid: KitchenGrid, input: TickInput): void {
    if (isHostInput(input)) {
        applyHostInput(s, grid, input.h);
        return;
    }
    const chef = s.chefs[input.c];
    if (!chef) return;
    if (input.q > 0) {
        if (input.q <= (s.seen[input.c] ?? 0)) return;
        s.seen[input.c] = input.q;
    }
    if (chef.parked) return;
    applyIntent(s, grid, input.c, input.i);
}

function applyHostInput(s: KitchenState, grid: KitchenGrid, h: KitchenHostInput): void {
    switch (h.kind) {
        case 'park': {
            const chef = s.chefs[h.c];
            if (!chef) return;
            chef.parked = true;
            chef.move = 0;
            delete chef.run;
            stopWork(s, grid, h.c);
            return;
        }
        case 'resume': {
            const chef = s.chefs[h.c];
            if (chef) chef.parked = false;
            return;
        }
        case 'release':
            releaseHeld(s, grid, h.c);
            return;
        case 'hostChanged':
        case 'handoff':
        case 'paused':
            return;
        case 'radio':
            if (s.radio && Number.isInteger(h.at) && h.at >= 0 && h.at <= s.radio.playlist.length) {
                s.radio.at = h.at;
            }
            return;
        case 'next':
            if (s.phase === 'ended' && s.run) nextDay(s);
            return;
        case 'guest':
            admitGuest(s, grid, h.o, h.dish, h.sp);
            return;
        case 'guestGone':
            dismissGuest(s, grid, h.o);
            return;
        case 'devSpawn':
            devSpawn(s, grid, h.order);
            return;
        case 'devClose':
            if (s.phase === 'countdown' || s.phase === 'service' || s.phase === 'lastOrders') closeService(s, grid);
            return;
    }
    // Everything else is a planning change, and only a run plans.
    if (s.phase !== 'planning' || !s.run) return;
    switch (h.kind) {
        case 'buy':
            buy(s, h.u);
            return;
        case 'layout':
            commitLayout(s, { rows: h.rows, vessels: h.vessels });
            return;
        case 'menu':
            changeMenu(s, h.add, h.drop);
            return;
        case 'sign':
            hangSign(s.run, h.name);
            return;
        case 'open': {
            const peers = h.roster.map(seat => seat.peer);
            if (h.roster.length < 1 || h.roster.length > R.maxChefs || new Set(peers).size !== peers.length) return;
            openDay(s, h.roster);
            return;
        }
        case 'retire':
            s.run.status = 'retired';
            s.phase = 'over';
            return;
    }
}

function applyIntent(s: KitchenState, grid: KitchenGrid, c: number, intent: KitchenIntent): void {
    const chef = s.chefs[c];
    switch (intent.kind) {
        case 'mv':
            chef.move = intent.d;
            if (intent.d !== 0) chef.face = intent.f ?? intent.d;
            else if (intent.f !== undefined) chef.face = intent.f;
            // A stop is never a sprint; a walk is one only while it says so.
            if (intent.d !== 0 && intent.r === 1) chef.run = 1;
            else delete chef.run;
            return;
        case 'ia':
            if (s.phase === 'countdown') return;
            if (!interact(s, grid, c, intent.c)) chef.bonk += 1;
            return;
        case 'wk':
            if (intent.on === 0) stopWork(s, grid, c);
            else if (s.phase !== 'countdown' && s.phase !== 'planning') startWork(s, grid, c, intent.c, intent.on);
            return;
        case 'st':
            // A stroke counts only at the board this chef is engaged on (§16.2).
            if (chef.work === intent.c && grid.stations[grid.stationAt[intent.c]]?.kind === 'board') {
                receiveStroke(chef, s.tick, intent.d, intent.g);
            }
            return;
    }
}

// ─── movement ───

/** One movement step after run upgrades, kept here with the reducer rule the bot predicts. */
export function chefMoveSpeed(appliances: readonly string[], diagonal: boolean): number {
    const base = diagonal ? R.chefSpeedDiagonal : R.chefSpeedStraight;
    return appliances.includes('running_shoes')
        ? Math.floor(base * R.upgrades.running_shoes.speedMult)
        : base;
}

function moveChefs(s: KitchenState, grid: KitchenGrid): void {
    // A puddle is a slow row in the movement table, not a force: prediction stays exact.
    const def = s.puddles && s.puddles.length > 0 ? dayOf(s) : null;
    const wet = def ? (modOf(def, 'spills')?.speedTenths ?? 10) : 10;
    s.chefs.forEach((chef, c) => {
        if (chef.parked || chef.move === 0) return;
        if (chef.work >= 0) stopWork(s, grid, c);
        const [dx, dy] = DIRS[chef.move];
        let speed = chefMoveSpeed(s.appliances, dx !== 0 && dy !== 0);
        if (chef.run === 1) speed = Math.floor(speed * R.chefSprintMult);
        if (wet !== 10 && s.puddles!.some(p => p.c === chefCell(grid, chef))) {
            speed = Math.floor((speed * wet) / 10);
        }
        if (chef.run !== 1) {
            stepChef(grid, chef, dx, dy, speed);
            return;
        }
        // A sprint is two half-steps, each no longer than a walking step, so
        // it meets every wall and gap a walk would (`chefSprintMult`).
        const first = Math.floor(speed / 2);
        stepChef(grid, chef, dx, dy, first);
        stepChef(grid, chef, dx, dy, speed - first);
    });
}

/** One step of `speed` units in direction (dx, dy): axis-separated, with the straight press's lane slip. */
function stepChef(grid: KitchenGrid, chef: ChefState, dx: number, dy: number, speed: number): void {
    if (dx !== 0 && dy !== 0) {
        chef.x = slide(grid, chef.x, chef.y, dx * speed, 'x');
        chef.y = slide(grid, chef.y, chef.x, dy * speed, 'y');
    } else if (dx !== 0) {
        const x = slide(grid, chef.x, chef.y, dx * speed, 'x');
        if (x !== chef.x) chef.x = x;
        else chef.y = slipOntoLane(grid, chef.x, chef.y, dx, speed, 'x');
    } else {
        const y = slide(grid, chef.y, chef.x, dy * speed, 'y');
        if (y !== chef.y) chef.y = y;
        else chef.x = slipOntoLane(grid, chef.y, chef.x, dy, speed, 'y');
    }
}

/**
 * A straight press that got nowhere: if the cell ahead of the one the chef's
 * centre is in is walkable, it was the body's overhang into the next lane
 * that snagged, so ease the OTHER axis toward this lane's centre instead —
 * by at most a step. Returns the new cross-axis coordinate.
 *
 * A straight step with Running Shoes (160) is wider than the window a body
 * fits a one-cell gap through (129, `chefHalfBody`), so without this a
 * straight walker could step back and forth over the gap forever. Only the
 * chef's OWN lane, and only on a press that moved nothing: sliding along a
 * wall, a counter ahead, a diagonal — all unchanged.
 */
function slipOntoLane(
    grid: KitchenGrid,
    at: number,
    across: number,
    sign: number,
    speed: number,
    axis: 'x' | 'y',
): number {
    const cellAt = Math.floor(at / U) + sign;
    const cellAcross = Math.floor(across / U);
    const ahead = axis === 'x' ? cellAcross * grid.w + cellAt : cellAt * grid.w + cellAcross;
    if (cellAt < 0 || cellAt >= (axis === 'x' ? grid.w : grid.h) || !isChefWay(grid.kinds[ahead])) return across;
    const off = cellAcross * U + HALF - across;
    if (off === 0) return across;
    const next = across + Math.sign(off) * Math.min(speed, Math.abs(off));
    return (axis === 'x' ? boxFree(grid, at, next) : boxFree(grid, next, at)) ? next : across;
}

/** Can a body centred at (x, y) stand here? Every cell its box touches is a chef's way. */
function boxFree(grid: KitchenGrid, x: number, y: number): boolean {
    const hb = R.chefHalfBody;
    const x0 = Math.floor((x - hb) / U);
    const x1 = Math.floor((x + hb - 1) / U);
    const y0 = Math.floor((y - hb) / U);
    const y1 = Math.floor((y + hb - 1) / U);
    if (x0 < 0 || y0 < 0 || x1 >= grid.w || y1 >= grid.h) return false;
    for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
            if (!isChefWay(grid.kinds[cy * grid.w + cx])) return false;
        }
    }
    return true;
}

/**
 * Move one axis by `delta`, stopping flush against the first wall
 * (axis-separated, §3.1). `along` is the other axis's fixed coordinate.
 */
function slide(grid: KitchenGrid, at: number, along: number, delta: number, axis: 'x' | 'y'): number {
    const free = (v: number) => (axis === 'x' ? boxFree(grid, v, along) : boxFree(grid, along, v));
    const target = at + delta;
    if (free(target)) return target;
    const hb = R.chefHalfBody;
    // Flush against the blocking cell edge: the furthest position short of it.
    const flush =
        delta > 0
            ? Math.floor((target + hb - 1) / U) * U - hb
            : (Math.floor((target - hb) / U) + 1) * U + hb;
    return (delta > 0 ? flush > at : flush < at) && free(flush) ? flush : at;
}

export function chefCell(grid: { w: number }, chef: { x: number; y: number }): number {
    return cellOfPos(grid, chef.x, chef.y);
}

function inReach(grid: KitchenGrid, chef: ChefState, c: number): boolean {
    return cellChebyshev(grid, chefCell(grid, chef), c) <= R.reachCells;
}

// ─── items ───

function newItem(s: KitchenState, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item };
    return id;
}

/** Delete an item and everything inside it. */
function destroy(s: KitchenState, id: number): void {
    const item = s.items[id];
    if (!item) return;
    for (const inner of item.contents ?? []) destroy(s, inner);
    delete s.items[id];
}

/** The key a thing on a plate is judged by (§2.4). Exported for the views that ask the same question (R23). */
export function componentKey(s: KitchenState, id: number): string {
    const item = s.items[id];
    if (item.kind === 'mix' || item.kind === 'bottle') {
        return vesselKey(item.vessel!, (item.contents ?? []).map(inner => componentKey(s, inner)));
    }
    return ingredientKey(item.itemId ?? '', item.via ?? []);
}

function contentKeys(s: KitchenState, item: KitchenItem): string[] {
    return (item.contents ?? []).map(id => componentKey(s, id));
}

function isVessel(item: KitchenItem | undefined): boolean {
    return item?.kind === 'pot' || item?.kind === 'pan';
}

/**
 * The timed dish this ingredient IS, cooked on the stove's own griddle
 * (#4264 item 3, owner: "just let people cook using the stove
 * immediately"): a steak or the hotcakes' batter, raw, the whole of a timed
 * dish's one cooked step. Null for anything else — a Sitrus for the Sizzle
 * still needs its pan.
 *
 * The griddle is part of the stove and can never be carried, so it is no
 * item at all: the food sits straight on the stove (`cell.holds`), and its
 * own `progress` and `burnt` are the cook clock a pan's would be. Nothing on
 * the wire or in `KitchenItemKind` changes for it.
 */
export function griddleDish(item: KitchenItem | undefined): string | null {
    if (item?.kind !== 'ing') return null;
    return timedDishIn('pan', [ingredientKey(item.itemId ?? '', item.via ?? [])])?.id ?? null;
}

/**
 * What cooks on a stove's heat: a pot, a pan, or food on the stove's own
 * griddle (`griddleDish`). The vessel helpers below (`vesselTimer`,
 * `vesselBand`, `vesselStage`, `isCooked`, `vesselDoneAt`) all take any of
 * the three — pass them what is ON a stove.
 */
export function isHeatHolder(item: KitchenItem | undefined): item is KitchenItem {
    return isVessel(item) || griddleDish(item) !== null;
}

/** Item ids cooking in a heat holder: a vessel's contents, or the griddle food itself. */
function heatContents(item: KitchenItem): readonly number[] {
    return isVessel(item) ? (item.contents ?? []) : griddleDish(item) !== null ? [item.id] : [];
}

/** How far this kitchen's burn assist and plate warmer stretch a timed dish's last band (0: it never burns). */
export function donenessMult(s: Pick<KitchenState, 'appliances' | 'assists'>): number {
    const warmer = s.appliances.includes('plate_warmer') ? R.upgrades.plate_warmer.doneWindowMult : 1;
    return (R.assist.burn[s.assists.burn] ?? 1) * warmer;
}

/**
 * The timed dish a pot, pan or griddle is cooking and its bands in ticks,
 * for the burn assist and the plate warmer this kitchen has — null for any
 * other vessel. Needs the item table: a vessel's contents are ids.
 */
export function vesselTimer(
    s: Pick<KitchenState, 'items' | 'appliances' | 'assists'>,
    item: KitchenItem,
): { dish: string; ticks: DonenessTicks } | null {
    if (!isHeatHolder(item) || heatContents(item).length === 0) return null;
    const keys = heatContents(item).map(id => {
        const inner = s.items[id];
        return inner ? ingredientKey(inner.itemId ?? '', inner.via ?? []) : '';
    });
    const dish = timedDishIn(isVessel(item) ? (item.kind as VesselKind) : 'pan', keys);
    if (!dish) return null;
    const ticks = donenessTicks(dish.id, donenessMult(s));
    return ticks ? { dish: dish.id, ticks } : null;
}

/** The doneness band a vessel's timed dish is in now: -1 raw, 0–2, 3 burnt; null when it holds no timed dish. */
export function vesselBand(s: Pick<KitchenState, 'items' | 'appliances' | 'assists'>, item: KitchenItem): -1 | 0 | 1 | 2 | 3 | null {
    const timer = vesselTimer(s, item);
    if (!timer) return null;
    return item.burnt ? 3 : donenessBand(timer.ticks, item.progress);
}

/** Ticks until done, for a vessel's CURRENT contents (a timed dish: its first band). */
function doneAt(item: KitchenItem, timer?: { ticks: DonenessTicks } | null): number {
    if (timer) return timer.ticks.bands[0];
    if (!isVessel(item)) {
        // Griddle food with no state to hand: the bands as they stand with no assist.
        const dish = griddleDish(item);
        const ticks = dish ? donenessTicks(dish, 1) : null;
        if (ticks) return ticks.bands[0];
    }
    return cookTicks(isVessel(item) ? (item.kind as VesselKind) : 'pan', heatContents(item).length);
}

export function isCooked(item: KitchenItem, s?: Pick<KitchenState, 'items' | 'appliances' | 'assists'>): boolean {
    if (!isHeatHolder(item) || item.burnt || heatContents(item).length === 0) return false;
    return item.progress >= doneAt(item, s ? vesselTimer(s, item) : null);
}

/** Warn and burn offsets past done, in ticks — the done window (§16.2); null = the burn assist is off. */
export function burnOffsets(
    s: Pick<KitchenState, 'appliances' | 'assists'>,
    kind: 'pot' | 'pan',
): { warn: number; burn: number } | null {
    return doneWindow(kind, s.appliances, R.assist.burn[s.assists.burn] ?? 1);
}

/** Ticks a vessel takes to be done, for its current contents (the stove ring's cooking arc). */
export function vesselDoneAt(item: KitchenItem, s?: Pick<KitchenState, 'items' | 'appliances' | 'assists'>): number {
    return doneAt(item, s ? vesselTimer(s, item) : null);
}

export type VesselStage = 'empty' | 'cooking' | 'done' | 'warning' | 'burnt';

/**
 * What the view draws over a pot or pan (flame / ✓ / ! / smoke, §6.3). A
 * timed dish is `done` in any of its three bands and `warning` in the last
 * `doneWarnFraction` of the last one, before it burns.
 */
export function vesselStage(s: KitchenState, item: KitchenItem): VesselStage {
    if (item.burnt) return 'burnt';
    if (heatContents(item).length === 0) return 'empty';
    const timer = vesselTimer(s, item);
    if (timer) {
        const { bands, burn } = timer.ticks;
        if (item.progress < bands[0]) return 'cooking';
        const warn = burn === null ? null : bands[2] + Math.round((burn - bands[2]) * R.doneWarnFraction);
        return warn !== null && item.progress >= warn ? 'warning' : 'done';
    }
    const done = doneAt(item);
    if (item.progress < done) return 'cooking';
    const offsets = burnOffsets(s, item.kind as 'pot' | 'pan');
    return offsets && item.progress >= done + offsets.warn ? 'warning' : 'done';
}

// ─── interact (§2.2, §2.3) ───

/** One `ia`. Returns false for a refusal (a bonk, no state change). */
function interact(s: KitchenState, grid: KitchenGrid, c: number, cell: number): boolean {
    const chef = s.chefs[c];
    const at = grid.stationAt[cell];
    if (at === undefined || at < 0) return false;
    if (!inReach(grid, chef, cell)) return false;
    const station = grid.stations[at];
    const state = s.cells[at];
    // Between shifts the stations are inert; only the radio plays (§13.3).
    if (s.phase === 'planning' && station.kind !== 'radio') return false;
    switch (station.kind) {
        case 'crate':
            return takeFromCrate(s, chef, station, state);
        case 'radio':
            return turnRadio(s, state);
        case 'bell':
            return ringBell(s, grid, state);
        case 'mop':
            return useMopStand(s, chef, state);
        case 'hatch':
            return useSurface(s, grid, c, state, 'hatch');
        case 'rack':
            return useRack(s, chef, state);
        case 'sink':
            return useSink(s, chef, state);
        case 'bin':
            return useBin(s, chef);
        case 'press':
            return usePress(s, chef, state);
        case 'table':
            return useTable(s, chef, at);
        case 'board':
            if (state.worker >= 0 && state.worker !== c) return false;
            return useSurface(s, grid, c, state, 'board');
        case 'stove':
            return useSurface(s, grid, c, state, 'stove');
        case 'counter':
        case 'pass':
            return useSurface(s, grid, c, state, 'counter');
    }
}

function takeFromCrate(s: KitchenState, chef: ChefState, station: StationDef, cell: CellState): boolean {
    if (chef.held >= 0 || station.crate === '') return false;
    // Short Supply (§14 day 8): the rationed crate counts down to "sold out".
    if (s.run?.today?.short === station.crate) {
        if (cell.count <= 0) return false;
        cell.count -= 1;
    }
    chef.held = newItem(s, { kind: 'ing', itemId: station.crate, via: [], progress: 0 });
    return true;
}

/** The dial (§16.1): the next track, 0 = today's. One turn a second, whoever turns it. */
function turnRadio(s: KitchenState, cell: CellState): boolean {
    if (!s.radio || cell.progress > 0) return false;
    s.radio.at = (s.radio.at + 1) % (s.radio.playlist.length + 1);
    cell.progress = secs(R.run.radioCooldownSeconds);
    return true;
}

/** The call bell (§15.1): the next scheduled group walks in now. */
function ringBell(s: KitchenState, grid: KitchenGrid, cell: CellState): boolean {
    if (s.phase !== 'service' || cell.progress > 0 || s.nextArrival >= s.schedule.length) return false;
    arrive(s, grid, s.schedule[s.nextArrival]);
    s.nextArrival += 1;
    cell.progress = secs(R.upgrades.call_bell.cooldownSeconds);
    return true;
}

/** Take the mop from its stand, or put it back. */
function useMopStand(s: KitchenState, chef: ChefState, cell: CellState): boolean {
    const held = s.items[chef.held];
    if (held?.kind === 'mop') {
        destroy(s, held.id);
        chef.held = -1;
        cell.count = 1;
        return true;
    }
    if (held || cell.count <= 0) return false;
    chef.held = newItem(s, { kind: 'mop', progress: 0 });
    cell.count = 0;
    return true;
}

function useRack(s: KitchenState, chef: ChefState, cell: CellState): boolean {
    const held = s.items[chef.held];
    if (!held) {
        if (cell.count <= 0) return false;
        cell.count -= 1;
        chef.held = newItem(s, { kind: 'plate', contents: [], progress: 0 });
        return true;
    }
    // A clean, empty plate goes back on the rack.
    if (held.kind === 'plate' && (held.contents ?? []).length === 0) {
        destroy(s, held.id);
        chef.held = -1;
        cell.count += 1;
        return true;
    }
    // A cooked dish lifted off the griddle (#6134) goes onto a plate from the rack.
    if (held.kind === 'mix' && cell.count > 0) {
        if (!plateFits(cookMenu(s), [componentKey(s, held.id)])) return false;
        cell.count -= 1;
        chef.held = newItem(s, { kind: 'plate', contents: [held.id], progress: 0 });
        return true;
    }
    return false;
}

function useSink(s: KitchenState, chef: ChefState, cell: CellState): boolean {
    const held = s.items[chef.held];
    if (held?.kind !== 'dirty') return false;
    cell.count += held.count ?? 0;
    destroy(s, held.id);
    chef.held = -1;
    return true;
}

/** Empty what you hold. A pot, pan or plate keeps itself; its contents go. */
function useBin(s: KitchenState, chef: ChefState): boolean {
    const held = s.items[chef.held];
    if (!held || held.kind === 'dirty' || held.kind === 'mop') return false;
    if (held.kind === 'plate' || isVessel(held)) {
        if ((held.contents ?? []).length === 0 && !held.burnt) return false;
        for (const inner of held.contents ?? []) destroy(s, inner);
        held.contents = [];
        held.progress = 0;
        if (isVessel(held)) held.burnt = false;
        return true;
    }
    destroy(s, held.id);
    chef.held = -1;
    return true;
}

function usePress(s: KitchenState, chef: ChefState, cell: CellState): boolean {
    const held = s.items[chef.held];
    if (held?.kind === 'ing') {
        if (cell.holds.length >= R.vesselCapacity) return false;
        const keys = [...cell.holds.map(id => componentKey(s, id)), componentKey(s, held.id)];
        if (!vesselFits(cookMenu(s), 'press', keys)) return false;
        cell.holds.push(held.id);
        cell.progress = 0;
        chef.held = -1;
        return true;
    }
    if (!held && cell.holds.length > 0 && cell.progress >= cookTicks('press', cell.holds.length)) {
        chef.held = newItem(s, {
            kind: 'bottle',
            vessel: 'press',
            contents: cell.holds,
            progress: 0,
        });
        cell.holds = [];
        cell.progress = 0;
        return true;
    }
    return false;
}

/**
 * Counters, passes, boards, stoves and the serving hatch: one slot each.
 * Empty hands take, full hands put down, and both full is a combine (§2.3).
 */
function useSurface(
    s: KitchenState,
    grid: KitchenGrid,
    c: number,
    cell: CellState,
    as: 'counter' | 'board' | 'stove' | 'hatch',
): boolean {
    const chef = s.chefs[c];
    const held = s.items[chef.held];
    const top = s.items[cell.holds[0]];
    if (!held) {
        if (!top) return false;
        // The griddle is the stove's own. Cooked food comes off as the cooked
        // dish in its band (#6134, owner reversal of #4264 item 3's "only onto
        // a plate"), the same dish a plate pressed on it takes; burnt food
        // comes off as it is, for the bin. Never raw or cooking.
        if (as === 'stove' && !isVessel(top) && griddleDish(top) !== null && !top.burnt) {
            if (!isCooked(top, s)) return false;
            chef.held = dishFromGriddle(s, top);
            cell.holds = [];
            return true;
        }
        chef.held = top.id;
        cell.holds = [];
        if (as === 'hatch') cell.progress = 0;
        releaseWorker(s, cell);
        return true;
    }
    if (held.kind === 'mop') return false;
    if (!top) {
        if (as === 'board' && held.kind !== 'ing') return false;
        if (as === 'stove' && !isVessel(held) && !griddleTakes(s, held)) return false;
        if (as === 'hatch' && held.kind !== 'plate' && held.kind !== 'bottle') return false;
        // Raw food on the griddle starts its clock as it goes down.
        if (as === 'stove' && !isVessel(held)) held.progress = 0;
        cell.holds = [held.id];
        chef.held = -1;
        return true;
    }
    if (as === 'stove' && held.kind === 'plate' && !isVessel(top) && griddleDish(top) !== null) {
        return plateFromGriddle(s, cell, held, top);
    }
    return combine(s, chef, cell, held, top);
}

/**
 * Raw timed food a bare stove takes straight onto its griddle: today's menu
 * cooks that dish. Exported for the views that ask the same question (R23).
 */
export function griddleTakes(s: KitchenState, item: KitchenItem): boolean {
    if (item.burnt || griddleDish(item) === null) return false;
    return vesselFits(cookMenu(s), 'pan', [componentKey(s, item.id)]);
}

function combine(
    s: KitchenState,
    chef: ChefState,
    cell: CellState,
    held: KitchenItem,
    top: KitchenItem,
): boolean {
    // An ingredient, or a cooked dish lifted off the griddle (#6134), onto a
    // plate (either one in hand).
    if ((held.kind === 'ing' || held.kind === 'mix') && top.kind === 'plate') {
        return addToPlate(s, top, held.id, () => (chef.held = -1));
    }
    if (held.kind === 'plate' && (top.kind === 'ing' || top.kind === 'mix')) {
        return addToPlate(s, held, top.id, () => {
            cell.holds = [];
            releaseWorker(s, cell);
        });
    }
    // A plate onto a finished pot, or the pot onto the plate (§2.3: both directions).
    if (held.kind === 'plate' && isVessel(top)) return plateFromVessel(s, held, top);
    if (isVessel(held) && top.kind === 'plate') return plateFromVessel(s, top, held);
    // An ingredient into a pot or pan.
    if (held.kind === 'ing' && isVessel(top)) return addToVessel(s, top, held, () => (chef.held = -1));
    return false;
}

function addToPlate(s: KitchenState, plate: KitchenItem, id: number, done: () => void): boolean {
    const keys = [...contentKeys(s, plate), componentKey(s, id)];
    if (!plateFits(cookMenu(s), keys)) return false;
    plate.contents = [...(plate.contents ?? []), id];
    done();
    return true;
}

function addToVessel(s: KitchenState, vessel: KitchenItem, ing: KitchenItem, done: () => void): boolean {
    const contents = vessel.contents ?? [];
    if (vessel.burnt || contents.length >= R.vesselCapacity) return false;
    const keys = [...contentKeys(s, vessel), componentKey(s, ing.id)];
    if (!vesselFits(cookMenu(s), vessel.kind as VesselKind, keys)) return false;
    vessel.contents = [...contents, ing.id];
    const timer = vesselTimer(s, vessel);
    // A timed dish starts its clock as it goes in; anything else, a cold
    // ingredient winds the cook back: never less than the last stretch to go.
    if (timer) vessel.progress = 0;
    else vessel.progress = Math.min(vessel.progress, Math.max(0, doneAt(vessel) - secs(R.cookAfterAddSeconds)));
    done();
    return true;
}

/**
 * A plate pressed on griddle food: it comes off in the band it is in, as the
 * same dish a pan would make (`vessel: 'pan'`), and the stove is bare again.
 */
function plateFromGriddle(s: KitchenState, cell: CellState, plate: KitchenItem, food: KitchenItem): boolean {
    if (!isCooked(food, s)) return false;
    const mixKey = vesselKey('pan', [componentKey(s, food.id)]);
    if (!plateFits(cookMenu(s), [...contentKeys(s, plate), mixKey])) return false;
    plate.contents = [...(plate.contents ?? []), dishFromGriddle(s, food)];
    cell.holds = [];
    return true;
}

/**
 * The cooked dish griddle food becomes as it comes off the heat, onto a
 * plate or into empty hands (#6134): the same dish a pan makes
 * (`vessel: 'pan'`), keeping the band it is in. The caller has checked it is
 * cooked and clears the stove. Returns the new dish's id.
 */
function dishFromGriddle(s: KitchenState, food: KitchenItem): number {
    const band = vesselBand(s, food);
    food.progress = 0;
    return newItem(s, {
        kind: 'mix',
        vessel: 'pan',
        contents: [food.id],
        progress: 0,
        ...(band !== null && band >= 0 && band <= 2 ? { done: band } : {}),
    });
}

function plateFromVessel(s: KitchenState, plate: KitchenItem, vessel: KitchenItem): boolean {
    if (!isCooked(vessel, s)) return false;
    const mixKey = vesselKey(vessel.kind as VesselKind, contentKeys(s, vessel));
    if (!plateFits(cookMenu(s), [...contentKeys(s, plate), mixKey])) return false;
    // A timed dish keeps the band it came off the heat in: that is what it IS now.
    const band = vesselBand(s, vessel);
    const mix = newItem(s, {
        kind: 'mix',
        vessel: vessel.kind as VesselKind,
        contents: vessel.contents ?? [],
        progress: 0,
        ...(band !== null && band >= 0 && band <= 2 ? { done: band } : {}),
    });
    plate.contents = [...(plate.contents ?? []), mix];
    vessel.contents = [];
    vessel.progress = 0;
    return true;
}

// ─── tables (§1.3) ───

function useTable(s: KitchenState, chef: ChefState, at: number): boolean {
    const cell = s.cells[at];
    const group = s.customers.find(g => g.table === at && g.phase !== 'leaving');
    const held = s.items[chef.held];

    // 1. Take the order — the deliberate beat (§1.3 step 3).
    if (group?.phase === 'waiting') {
        let tier = 0;
        const def = dayOf(s);
        for (const member of group.members) {
            const order: Order = {
                id: s.nextId++,
                group: group.id,
                table: at,
                dish: member.dish,
                placed: s.tick,
                served: false,
                pay: 0,
                tip: 0,
            };
            if (group.guest !== undefined) {
                guestOrderDish(order, member.dish);
                order.guest = group.guest;
                s.orders.push(order);
                tier = Math.max(tier, getDish(member.dish)?.tier ?? 0);
                continue;
            }
            orderDish(s, order, member.dish);
            const mult = group.critic
                ? modOf(def!, 'critic')?.payMult
                : member.fallback !== undefined
                  ? modOf(def!, 'offMenu')?.payMult
                  : undefined;
            if (mult !== undefined) order.mult = mult;
            s.orders.push(order);
            tier = Math.max(tier, getDish(member.dish)?.tier ?? 0);
        }
        group.phase = 'ordered';
        // The critic's patience is fixed: no upgrade lengthens it — the assist still does (§14 day 4).
        const critic = group.critic ? modOf(def!, 'critic') : undefined;
        if (critic) setPatience(s, group, critic.patienceSeconds, false);
        else setPatience(s, group, R.patience.food + R.patience.foodPerTier * tier);
        return true;
    }

    // 2. Serve a finished dish — a timed one to the ticket asking for its band, if any does.
    if (group?.phase === 'ordered' && (held?.kind === 'plate' || held?.kind === 'bottle')) {
        const served = held.kind === 'bottle' ? 'bottle' : 'plate';
        const keys = served === 'bottle' ? [componentKey(s, held.id)] : contentKeys(s, held);
        const dish = dishFor(cookMenu(s), served, keys);
        const order = dish ? openOrderFor(s, dish, platedBand(s, held), o => o.group === group.id) : undefined;
        if (order) {
            deliver(s, group, order, held.id);
            chef.held = -1;
            return true;
        }
    }

    // 3. Sold out (§14 day 8): a ticket that can no longer be cooked re-orders from what is left.
    if (group?.phase === 'ordered' && reorderSoldOut(s, group)) return true;

    // 4. Bus the dirty plates.
    if (cell.count > 0) {
        if (!held) {
            const take = Math.min(cell.count, R.dirtyStackMax);
            chef.held = newItem(s, { kind: 'dirty', count: take, progress: 0 });
            cell.count -= take;
            s.score.tally.bussed += take;
            return true;
        }
        if (held.kind === 'dirty' && (held.count ?? 0) < R.dirtyStackMax) {
            const take = Math.min(cell.count, R.dirtyStackMax - (held.count ?? 0));
            held.count = (held.count ?? 0) + take;
            cell.count -= take;
            s.score.tally.bussed += take;
            return true;
        }
    }
    return false;
}

/**
 * Set an order's dish — and, for a timed dish, the band the customer wants,
 * one draw from the state's RNG (`donenessOrderWeights`). Every place a
 * ticket's dish is written goes through here: taking the order, a picky
 * change, a sold-out re-order, an off-menu request falling back.
 */
function orderDish(s: KitchenState, order: Order, dish: string): void {
    order.dish = dish;
    if (!isTimedDish(getDish(dish))) {
        delete order.done;
        return;
    }
    const weights = R.donenessOrderWeights;
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = kitchenRng(s)() * total;
    let band = weights.length - 1;
    for (let i = 0; i < weights.length; i++) {
        roll -= weights[i];
        if (roll < 0) {
            band = i;
            break;
        }
    }
    order.done = band;
}

/** The doneness band of the timed dish on a plate, if there is one. */
export function platedBand(s: Pick<KitchenState, 'items'>, item: KitchenItem): number | undefined {
    for (const id of item.contents ?? []) {
        const inner = s.items[id];
        if (inner?.kind === 'mix' && inner.done !== undefined) return inner.done;
    }
    return undefined;
}

/**
 * The open order a finished `dish` goes to among those passing `where`,
 * oldest first: one asking for exactly its band when there is one, else the
 * oldest — a wrong band still feeds the customer, for less (§ timed dishes).
 */
function openOrderFor(s: KitchenState, dish: string, band: number | undefined, where: (o: Order) => boolean): Order | undefined {
    const open = s.orders.filter(o => !o.served && o.dish === dish && where(o));
    return open.find(o => o.done === undefined || o.done === band) ?? open[0];
}

/** A served dish lands on its table; a group with nothing left to wait for starts eating. */
function deliver(s: KitchenState, group: CustomerState, order: Order, itemId: number): void {
    const item = s.items[itemId];
    serve(s, group, order, item ? platedBand(s, item) : undefined);
    s.cells[order.table].holds.push(itemId);
    if (s.orders.every(o => o.group !== group.id || o.served)) {
        group.phase = 'eating';
        group.timer = secs(R.eatSeconds);
        if (group.guest !== undefined) {
            setGuestStage(s, group.guest, 'plated');
        } else if (group.course !== 2) {
            for (const member of group.members) {
                s.score.tally.species[member.species] = (s.score.tally.species[member.species] ?? 0) + 1;
            }
        }
    }
}

/** Does `dishId` need `item` from a crate? */
function dishUses(dishId: string, item: string): boolean {
    const dish = getDish(dishId);
    return !!dish && dishIngredients(dish).some(step => step.item === item);
}

function reorderSoldOut(s: KitchenState, group: CustomerState): boolean {
    const short = s.run?.today?.short;
    if (!short) return false;
    const grid = gridOf(s);
    const crate = grid.stations.findIndex(st => st.kind === 'crate' && st.crate === short);
    if (crate < 0 || s.cells[crate].count > 0) return false;
    const order = s.orders.find(o => o.group === group.id && !o.served && dishUses(o.dish, short));
    if (!order) return false;
    const left = s.menu.filter(id => !dishUses(id, short));
    if (left.length === 0) return false;
    const dish = left[randInt(left.length, kitchenRng(s))];
    const member = group.members.find(m => m.dish === order.dish);
    if (member) member.dish = dish;
    orderDish(s, order, dish);
    order.placed = s.tick;
    delete order.mult;
    return true;
}

/**
 * Pay a served order (§7.2) and move the combo. A timed dish served in a
 * band other than the ticket's (`band`) pays `donenessPayByMiss` of it: a
 * band off holds the combo, the far end breaks it.
 */
function serve(s: KitchenState, group: CustomerState, order: Order, band?: number): void {
    const dish = getDish(order.dish);
    const basePay = dish?.basePay ?? 0;
    const special = order.dish === s.special ? R.specialPayMult : 1;
    const left = group.patienceMax > 0 ? group.patience / group.patienceMax : 1;
    const miss = order.done === undefined ? 0 : donenessMiss(order.done, band ?? order.done);
    const share = R.donenessPayByMiss[miss] ?? 0;
    order.served = true;
    if (order.done !== undefined) order.miss = miss;
    // A guest scores nothing (doc 75 §2.6, §4.2): no pay, no tip, no combo,
    // no dish count, so a shift's stars and takings are its NPCs' alone.
    if (order.guest !== undefined) return;
    const base = (basePay * s.score.combo * special * (order.mult ?? 1) * share) / 10;
    order.pay = Math.round(base);
    order.tip = Math.round(base * R.tipFraction * left);
    s.score.takings += order.pay + order.tip;
    s.score.tips += order.tip;
    s.score.served += 1;
    s.score.perDish[order.dish] = (s.score.perDish[order.dish] ?? 0) + 1;
    if (miss === 0) s.score.combo = Math.min(R.comboMaxTenths, s.score.combo + R.comboStepTenths);
    else if (miss === 2) s.score.combo = R.comboStartTenths;
    s.score.bestCombo = Math.max(s.score.bestCombo, s.score.combo);
    if (group.course === 2) s.score.tally.courses += 1;
    if (group.critic) s.score.tally.critic += 1;
}

// ─── work (boards and sinks) ───

/** `on` 1 = hold-to-chop (and every sink / mop), 2 = grip the knife: the board moves on strokes (§16.2). */
function startWork(s: KitchenState, grid: KitchenGrid, c: number, cell: number, on: 1 | 2 = 1): void {
    const chef = s.chefs[c];
    const at = grid.stationAt[cell];
    if (at === undefined || !inReach(grid, chef, cell)) return;
    if (at < 0) {
        // Mopping (§14 day 7): the mop in hand, a puddle in reach.
        if (!canMop(s, chef, cell)) return;
        if (chef.work >= 0 && chef.work !== cell) stopWork(s, grid, c);
        chef.work = cell;
        return;
    }
    const station = grid.stations[at];
    const state = s.cells[at];
    if (state.worker >= 0 && state.worker !== c) return;
    if (!canWork(s, station, state)) return;
    if (chef.work >= 0 && chef.work !== cell) stopWork(s, grid, c);
    chef.work = cell;
    state.worker = c;
    if (station.kind !== 'board') return;
    if (on === 2) gripStroke(chef);
    else clearStroke(chef);
}

function canWork(s: KitchenState, station: StationDef, cell: CellState): boolean {
    if (station.kind === 'sink') return cell.count > 0;
    if (station.kind !== 'board') return false;
    const item = s.items[cell.holds[0]];
    return item?.kind === 'ing' && chopFits(cookMenu(s), item.itemId ?? '', item.via ?? []);
}

function canMop(s: KitchenState, chef: ChefState, cell: number): boolean {
    return s.items[chef.held]?.kind === 'mop' && !!s.puddles?.some(p => p.c === cell);
}

/** Ticks one plate takes at the sink — the bigger sink is quicker (§15.1). */
function washTicks(s: KitchenState): number {
    const mult = s.appliances.includes('big_sink') ? R.upgrades.big_sink.washMult : 1;
    return secs(R.washSecondsPerPlate * mult);
}

function stopWork(s: KitchenState, grid: KitchenGrid, c: number): void {
    const chef = s.chefs[c];
    if (chef.work < 0) return;
    const at = grid.stationAt[chef.work];
    if (at >= 0 && s.cells[at].worker === c) s.cells[at].worker = -1;
    chef.work = -1;
    clearStroke(chef);
}

function releaseWorker(s: KitchenState, cell: CellState): void {
    if (cell.worker < 0) return;
    const chef = s.chefs[cell.worker];
    if (chef) {
        chef.work = -1;
        clearStroke(chef);
    }
    cell.worker = -1;
}

function advanceWork(s: KitchenState, grid: KitchenGrid): void {
    s.chefs.forEach((chef, c) => {
        if (chef.work < 0) return;
        const at = grid.stationAt[chef.work];
        if (at < 0) {
            mop(s, grid, c);
            return;
        }
        const station = grid.stations[at];
        const cell = s.cells[at];
        if (!station || !inReach(grid, chef, chef.work) || !canWork(s, station, cell)) {
            stopWork(s, grid, c);
            return;
        }
        if (station.kind === 'board') {
            const item = s.items[cell.holds[0]];
            if (workBoard(chef, item, s.tick, s.appliances, s.score.tally)) {
                item.via = [...(item.via ?? []), 'chop'];
                item.progress = 0;
                stopWork(s, grid, c);
            }
            return;
        }
        cell.progress += 1;
        if (cell.progress >= washTicks(s)) {
            washOne(s, grid, cell);
            if (cell.count === 0) stopWork(s, grid, c);
        }
    });
}

/** One tick of mopping; the puddle is gone after `mopSeconds` of it. */
function mop(s: KitchenState, grid: KitchenGrid, c: number): void {
    const chef = s.chefs[c];
    const puddle = s.puddles?.find(p => p.c === chef.work);
    const def = dayOf(s);
    const mod = def ? modOf(def, 'spills') : undefined;
    if (!puddle || !mod || !inReach(grid, chef, chef.work) || !canMop(s, chef, chef.work)) {
        stopWork(s, grid, c);
        return;
    }
    puddle.mop += 1;
    if (puddle.mop >= secs(mod.mopSeconds)) {
        s.puddles = s.puddles!.filter(p => p !== puddle);
        stopWork(s, grid, c);
    }
}

/** Puddles land on their ticks and dry on theirs (§14 day 7). */
function advanceFloor(s: KitchenState): void {
    const today = s.run?.today;
    if (!s.puddles || !today) return;
    const mod = modOf(dayOf(s)!, 'spills');
    if (!mod) return;
    while (today.nextSpill * 2 + 1 < today.spills.length && today.spills[today.nextSpill * 2] <= s.tick) {
        const c = today.spills[today.nextSpill * 2 + 1];
        const dry = s.tick + secs(mod.drySeconds);
        const wet = s.puddles.find(p => p.c === c);
        if (wet) wet.dry = dry;
        else s.puddles.push({ c, dry, mop: 0 });
        today.nextSpill += 1;
    }
    if (s.puddles.some(p => p.dry <= s.tick)) s.puddles = s.puddles.filter(p => p.dry > s.tick);
}

/** Radio and bell cooldowns — they tick in planning too. */
function coolDown(s: KitchenState, grid: KitchenGrid): void {
    grid.stations.forEach((station, at) => {
        if ((station.kind === 'radio' || station.kind === 'bell') && s.cells[at].progress > 0) {
            s.cells[at].progress -= 1;
        }
    });
}

/** One plate from a sink onto the drying rack (or wherever plates start). */
function washOne(s: KitchenState, grid: KitchenGrid, sink: CellState): void {
    sink.count -= 1;
    sink.progress = 0;
    const rack = grid.dryingRack >= 0 ? grid.dryingRack : grid.startRack;
    if (rack >= 0) s.cells[rack].count += 1;
}

// ─── stations on their own ───

function advanceStations(s: KitchenState, grid: KitchenGrid): void {
    const chansey = s.appliances.includes('chansey_dishwasher')
        ? secs(R.upgrades.chansey_dishwasher.washSeconds)
        : 0;
    // Power Cut (§14 day 3): pots and pans freeze — no cooking, no burning — then resume.
    const out = s.run?.today ? outageAt(s) === 'out' : false;
    const today = s.run?.today;
    grid.stations.forEach((station, at) => {
        const cell = s.cells[at];
        if (station.kind === 'crate') {
            if (today?.short && station.crate === today.short && s.tick === today.restockAt) {
                cell.count += today.restock;
            }
            return;
        }
        if (station.kind === 'hatch') {
            advanceHatch(s, cell);
            return;
        }
        if (station.kind === 'stove') {
            if (out) return;
            const vessel = s.items[cell.holds[0]];
            if (!isHeatHolder(vessel) || vessel.burnt || heatContents(vessel).length === 0) return;
            vessel.progress += 1;
            const timer = vesselTimer(s, vessel);
            const offsets = timer || !isVessel(vessel) ? null : burnOffsets(s, vessel.kind as 'pot' | 'pan');
            const burnAt = timer ? timer.ticks.burn : offsets ? doneAt(vessel) + offsets.burn : null;
            if (burnAt !== null && vessel.progress >= burnAt) {
                vessel.burnt = true;
                s.score.burnt += 1;
            }
            return;
        }
        if (station.kind === 'press') {
            if (cell.holds.length > 0 && cell.progress < cookTicks('press', cell.holds.length)) {
                cell.progress += 1;
            }
            return;
        }
        // Chansey at the sink washes on her own clock, beside any chef (§1.5).
        if (station.kind === 'sink' && chansey > 0 && cell.count > 0 && s.tick % chansey === 0) {
            const progress = cell.progress;
            washOne(s, grid, cell);
            cell.progress = progress;
        }
    });
}

/**
 * The serving hatch (§15.1): a finished dish on it goes to the OLDEST open
 * order for that dish after `carrySeconds` (a Wingull carries it). With no
 * order for it, it waits.
 */
function advanceHatch(s: KitchenState, cell: CellState): void {
    const item = s.items[cell.holds[0]];
    const kind = item?.kind;
    if (kind !== 'plate' && kind !== 'bottle') {
        cell.progress = 0;
        return;
    }
    const keys = kind === 'bottle' ? [componentKey(s, item.id)] : contentKeys(s, item);
    const dish = dishFor(cookMenu(s), kind, keys);
    const order = dish
        ? openOrderFor(s, dish, platedBand(s, item), o => s.customers.some(g => g.id === o.group && g.phase === 'ordered'))
        : undefined;
    if (!order) {
        cell.progress = 0;
        return;
    }
    cell.progress += 1;
    if (cell.progress < secs(R.upgrades.serving_hatch.carrySeconds)) return;
    const group = s.customers.find(g => g.id === order.group)!;
    deliver(s, group, order, item.id);
    cell.holds = [];
    cell.progress = 0;
}

// ─── customers (§1.3, §2.6) ───

/**
 * Patience × the assist × the day's grace (`DayDef.patienceMult`, the early
 * days of a run). No upgrade lengthens patience (§15.1: `call_bell` replaced
 * `pass_bell`).
 */
function patienceMult(s: KitchenState, grace = true): number {
    const assist = R.assist.patience[s.assists.patience] ?? 1;
    return (assist === 0 ? 1 : assist) * (grace ? (dayOf(s)?.patienceMult ?? 1) : 1);
}

/** `grace: false` — the critic's fixed patience: the assist lengthens it, the day's grace does not. */
function setPatience(s: KitchenState, group: CustomerState, seconds: number, grace = true): void {
    group.patienceMax = Math.max(1, secs(seconds * patienceMult(s, grace)));
    group.patience = group.patienceMax;
}

function advanceCustomers(s: KitchenState, grid: KitchenGrid): void {
    // Arrivals: the schedule stops before last orders by construction.
    while (s.nextArrival < s.schedule.length && s.schedule[s.nextArrival].tick <= s.tick) {
        arrive(s, grid, s.schedule[s.nextArrival]);
        s.nextArrival += 1;
    }
    closingCall(s, grid);
    seatQueue(s, grid);

    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    for (const group of s.customers) {
        for (const member of group.members) walkCustomer(grid, member);
        const arrived = group.members.every(member => member.path.length === 0);
        switch (group.phase) {
            case 'walking':
                if (arrived) {
                    group.phase = 'waiting';
                    setPatience(s, group, R.patience.order);
                }
                break;
            case 'ordered':
                if (s.run?.today) changeOrders(s, group);
                // A guest never storms off (doc 75 §3.5): they wait for their dish.
                if (group.guest !== undefined) break;
                group.patience -= 1;
                if (group.patience <= 0) {
                    if (relaxed) group.patience = 1;
                    else stormOff(s, grid, group);
                }
                break;
            case 'queue':
            case 'waiting':
                if (group.guest !== undefined) break;
                group.patience -= 1;
                if (group.patience <= 0) {
                    if (relaxed) group.patience = 1;
                    else stormOff(s, grid, group);
                }
                break;
            case 'eating':
                group.timer -= 1;
                if (group.timer <= 0) {
                    if (group.members.some(m => m.next !== undefined)) secondCourse(s, group);
                    else {
                        if (group.guest !== undefined) setGuestStage(s, group.guest, 'ate');
                        leaveTable(s, grid, group);
                    }
                }
                break;
            case 'leaving':
                break;
        }
    }
    // Gone out of the door: forget them and their tickets.
    const gone = new Set(
        s.customers
            .filter(g => g.phase === 'leaving' && g.members.every(m => m.path.length === 0))
            .map(g => g.id),
    );
    if (gone.size > 0) {
        s.customers = s.customers.filter(g => !gone.has(g.id));
        s.orders = s.orders.filter(o => !gone.has(o.group));
    }
}

function arrive(s: KitchenState, grid: KitchenGrid, arrival: Arrival): void {
    const queued = s.customers.filter(g => g.phase === 'queue').length;
    const freeTable = grid.tables.some(t => tableFree(s, grid, t, arrival.size));
    if (queued >= grid.queue.length && !freeTable) {
        // Turned away at a full door: a lost customer, like any other.
        loseCustomers(s, arrival.size * lostWeight(s, arrival.critic === true));
        return;
    }
    const door = centreOf(grid, grid.door);
    const group: CustomerState = {
        id: s.nextId++,
        phase: 'queue',
        members: arrival.species.map((species, i) => {
            const member: CustomerMember = {
                species,
                dish: arrival.order[i],
                x: door.x,
                y: door.y,
                path: [],
                seat: -1,
            };
            if (arrival.change?.m === i) member.change = { dish: arrival.change.dish, after: arrival.change.after };
            if (arrival.courses?.[i] !== undefined) member.next = arrival.courses[i];
            if (arrival.request !== undefined && i === 0) {
                member.fallback = member.dish;
                member.dish = arrival.request;
            }
            return member;
        }),
        table: -1,
        patience: 0,
        patienceMax: 0,
        timer: 0,
        angry: false,
    };
    if (arrival.critic) group.critic = true;
    if (arrival.rush) group.rush = true;
    const rush = arrival.rush ? modOf(dayOf(s)!, 'rush')?.queuePatienceMult ?? 1 : 1;
    setPatience(s, group, R.patience.queue * rush);
    s.customers.push(group);
    requeue(s, grid);
}

/** A lost critic counts this many times (§14 day 4). */
function lostWeight(s: KitchenState, critic: boolean): number {
    const def = critic ? dayOf(s) : null;
    return def ? (modOf(def, 'critic')?.lostWeight ?? 1) : 1;
}

/**
 * While a group waits for food: a picky member changes their order once
 * (§14 day 2), and an ignored off-menu request falls back to the menu
 * (§14 day 9). Both are free of penalty; the change tops patience up.
 */
function changeOrders(s: KitchenState, group: CustomerState): void {
    const def = dayOf(s)!;
    const since = Math.min(...s.orders.filter(o => o.group === group.id && !o.served).map(o => o.placed), s.tick);
    for (const member of group.members) {
        if (member.change && s.tick - since >= member.change.after) {
            const change = member.change;
            delete member.change;
            const old = s.orders.find(o => o.group === group.id && !o.served && o.dish === member.dish);
            if (!old) continue;
            // The old ticket strikes through; a new one takes its place at the back of the rail.
            s.orders = s.orders.filter(o => o !== old);
            const fresh: Order = {
                id: s.nextId++,
                group: group.id,
                table: old.table,
                dish: change.dish,
                placed: s.tick,
                served: false,
                pay: 0,
                tip: 0,
            };
            orderDish(s, fresh, change.dish);
            s.orders.push(fresh);
            member.dish = change.dish;
            delete member.fallback;
            const refill = modOf(def, 'picky')?.patienceRefill ?? 0;
            group.patience = Math.min(group.patienceMax, group.patience + Math.round(group.patienceMax * refill));
        }
        if (member.fallback !== undefined) {
            const offMenu = modOf(def, 'offMenu');
            const order = s.orders.find(o => o.group === group.id && !o.served && o.dish === member.dish);
            if (!order || !offMenu) {
                delete member.fallback;
                continue;
            }
            if (s.tick - order.placed >= secs(offMenu.declineSeconds)) {
                orderDish(s, order, member.fallback);
                order.placed = s.tick;
                delete order.mult;
                member.dish = member.fallback;
                delete member.fallback;
            }
        }
    }
}

/**
 * Big Appetites (§14 day 5): the first course eaten, its plates go dirty on
 * the table and the group waves again for the second.
 */
function secondCourse(s: KitchenState, group: CustomerState): void {
    const cell = s.cells[group.table];
    for (const id of cell.holds) {
        if (s.items[id]?.kind === 'plate') cell.count += 1;
        destroy(s, id);
    }
    cell.holds = [];
    for (const member of group.members) {
        if (member.next !== undefined) member.dish = member.next;
        delete member.next;
    }
    group.course = 2;
    group.phase = 'waiting';
    setPatience(s, group, R.patience.order);
}

function tableFree(s: KitchenState, grid: KitchenGrid, t: number, size: number): boolean {
    const cell = s.cells[t];
    return (
        grid.stations[t].seats.length >= size &&
        cell.holds.length === 0 &&
        cell.count === 0 &&
        !s.customers.some(g => g.table === t)
    );
}

/** The queue head takes a free table, chosen by one seeded draw (FIFO; the RNG is the state's). */
function seatQueue(s: KitchenState, grid: KitchenGrid): void {
    let seated = false;
    for (;;) {
        const head = s.customers.find(g => g.phase === 'queue');
        if (!head) break;
        const free = grid.tables.filter(t => tableFree(s, grid, t, head.members.length));
        if (free.length === 0) break;
        const table = free[randInt(free.length, kitchenRng(s))];
        const seats = grid.stations[table].seats;
        head.table = table;
        head.phase = 'walking';
        head.members.forEach((member, i) => {
            member.seat = seats[i];
            member.path = [...(grid.route(cellOfPos(grid, member.x, member.y), seats[i]) ?? [])];
        });
        seated = true;
    }
    if (seated) requeue(s, grid);
}

/** Point every queued group at its queue slot (arrival order). */
function requeue(s: KitchenState, grid: KitchenGrid): void {
    let slot = 0;
    for (const group of s.customers) {
        if (group.phase !== 'queue') continue;
        const target = grid.queue[Math.min(slot, grid.queue.length - 1)];
        slot += 1;
        for (const member of group.members) {
            const from = cellOfPos(grid, member.x, member.y);
            const last = member.path[member.path.length - 1] ?? from;
            if (last === target) continue;
            member.path = [...(grid.route(from, target) ?? [])];
        }
    }
}

/**
 * Walk one member toward its next cell centre, one axis at a time; exact
 * landing. Exported for the café's idle crowd, so a guest outside a service
 * walks exactly as a customer in one does.
 */
export function walkCustomer(grid: Pick<KitchenGrid, 'w'>, member: Pick<CustomerMember, 'x' | 'y' | 'path'>): void {
    let budget = R.customerSpeed;
    while (budget > 0 && member.path.length > 0) {
        const to = centreOf(grid, member.path[0]);
        const dx = to.x - member.x;
        const dy = to.y - member.y;
        if (dx === 0 && dy === 0) {
            member.path.shift();
            continue;
        }
        if (dx !== 0) {
            const step = Math.min(budget, Math.abs(dx));
            member.x += Math.sign(dx) * step;
            budget -= step;
        } else {
            const step = Math.min(budget, Math.abs(dy));
            member.y += Math.sign(dy) * step;
            budget -= step;
        }
        if (member.x === to.x && member.y === to.y) member.path.shift();
    }
}

function loseCustomers(s: KitchenState, count: number): void {
    s.score.lost += count;
    s.score.combo = R.comboStartTenths;
}

/** Patience ran out: no pay, the combo breaks, and they walk out (§1.3 step 6). */
function stormOff(s: KitchenState, grid: KitchenGrid, group: CustomerState): void {
    loseCustomers(s, group.members.length * lostWeight(s, group.critic === true));
    group.angry = true;
    s.orders = s.orders.filter(o => o.group !== group.id || o.served);
    leaveTable(s, grid, group);
}

/** Done (or cross): what was served becomes dirty plates, and the group heads for the door. */
function leaveTable(s: KitchenState, grid: KitchenGrid, group: CustomerState): void {
    if (group.table >= 0) {
        const cell = s.cells[group.table];
        for (const id of cell.holds) {
            if (s.items[id]?.kind === 'plate') cell.count += 1;
            destroy(s, id);
        }
        cell.holds = [];
    }
    group.table = -1;
    group.phase = 'leaving';
    for (const member of group.members) {
        member.seat = -1;
        member.path = [...(grid.route(cellOfPos(grid, member.x, member.y), grid.door) ?? [])];
    }
}

// ─── the Zosma café's guests (doc 75 §3.5) ───

/** The doneness band a guest asks for: the middle one, with no draw (doc 75 §3.5). */
const GUEST_BAND = 1;

/** A guest's ticket: the dish, and for a timed dish the middle band, taking nothing from the RNG. */
function guestOrderDish(order: Order, dish: string): void {
    order.dish = dish;
    if (isTimedDish(getDish(dish))) order.done = GUEST_BAND;
    else delete order.done;
}

function setGuestStage(s: KitchenState, o: string, st: GuestStage): void {
    const record = s.guests?.find(guest => guest.o === o);
    if (record) record.st = st;
}

/**
 * A visitor's order walks in as a group of one (doc 75 §3.5), through
 * `arrive()` as any customer does, so they queue when no table is free.
 * Refused (a no-op on every client) outside a one-day service's `service`
 * phase, for a dish today's recipes cannot cook, for an order already seen
 * this service, past `guestsMax`, and at a door so full that a customer
 * would be turned away: a guest is never a lost customer, and the host
 * simply offers them again on a later tick.
 */
function admitGuest(s: KitchenState, grid: KitchenGrid, o: string, dish: string, species: string): void {
    if (s.run || s.phase !== 'service') return;
    if (!cookMenu(s).includes(dish)) return;
    const guests = s.guests ?? [];
    if (guests.length >= R.guestsMax || guests.some(guest => guest.o === o)) return;
    const queued = s.customers.filter(g => g.phase === 'queue').length;
    if (queued >= grid.queue.length && !grid.tables.some(t => tableFree(s, grid, t, 1))) return;
    arrive(s, grid, { tick: s.tick, size: 1, species: [species], order: [dish] });
    const group = s.customers[s.customers.length - 1];
    group.guest = o;
    s.guests = [...guests, { o, dish, group: group.id, st: 'in' }];
}

/**
 * The relay no longer lists order `o`: a guest not yet fed gets up and
 * leaves, counted as nobody's loss and breaking no combo. A plate already
 * made for them stays wherever it is; one already on their table means they
 * are eating, and they finish.
 */
function dismissGuest(s: KitchenState, grid: KitchenGrid, o: string): void {
    const record = s.guests?.find(guest => guest.o === o);
    if (!record || record.st !== 'in') return;
    record.st = 'gone';
    const group = s.customers.find(g => g.id === record.group);
    if (!group || group.phase === 'leaving') return;
    s.orders = s.orders.filter(order => order.group !== group.id || order.served);
    leaveTable(s, grid, group);
    requeue(s, grid);
}

// ─── Dev tools → Café (#4264 item 13) ───

/** Why a Dev tools group cannot walk in now (`devSpawn`); null when it can. */
export type DevSpawnBlock = 'closed' | 'dish' | 'full';

/**
 * The rule `devSpawn` applies on every client, exported so the host's scene
 * can say why a press did nothing before it sends one. A group walks in only
 * while the service takes customers (service or last orders, before the
 * doors close), only for dishes today's recipes cook (`cookMenu`; `''` is the
 * kitchen's own pick), and never at a door so full that a scheduled group
 * would be turned away: a dev group is never a lost customer.
 */
export function devSpawnBlocked(s: KitchenState, order: readonly string[], grid = gridOf(s)): DevSpawnBlock | null {
    if ((s.phase !== 'service' && s.phase !== 'lastOrders') || s.tick >= s.clock.end) return 'closed';
    const menu = cookMenu(s);
    if (order.length < 1 || order.length > 2 || menu.length === 0) return 'dish';
    if (order.some(dish => dish !== '' && !menu.includes(dish))) return 'dish';
    const queued = s.customers.filter(g => g.phase === 'queue').length;
    if (queued >= grid.queue.length && !grid.tables.some(t => tableFree(s, grid, t, order.length))) return 'full';
    return null;
}

/**
 * A Dev tools group walks in now (`devSpawn`), through `arrive()` as a
 * scheduled one does, so it queues, takes a table and orders by the same
 * rules (and the same seating draw). Choosing the group draws nothing: the
 * species come from today's arrivals (the town regulars when nobody is
 * scheduled), and a member with no dish named takes one from the cook menu,
 * both picked by the group's id.
 */
function devSpawn(s: KitchenState, grid: KitchenGrid, order: readonly string[]): void {
    if (devSpawnBlocked(s, order, grid) !== null) return;
    const menu = cookMenu(s);
    const scheduled: string[] = [];
    for (const arrival of s.schedule) for (const species of arrival.species) if (!scheduled.includes(species)) scheduled.push(species);
    const pool: readonly string[] = scheduled.length > 0 ? scheduled : R.townRegulars;
    const at = s.nextId;
    arrive(s, grid, {
        tick: s.tick,
        size: order.length,
        species: order.map((_, m) => pool[(at + m) % pool.length]),
        order: order.map((dish, m) => dish || menu[(at + m) % menu.length]),
    });
}

// ─── parking (§3.6) ───

/** The grace ran out: whatever the chef held goes to the nearest free counter. */
function releaseHeld(s: KitchenState, grid: KitchenGrid, c: number): void {
    const chef = s.chefs[c];
    if (!chef || chef.held < 0) return;
    const from = chefCell(grid, chef);
    let best = -1;
    let bestDist = Infinity;
    grid.stations.forEach((station, at) => {
        if (station.kind !== 'counter' && station.kind !== 'pass') return;
        if (s.cells[at].holds.length > 0) return;
        const dist = cellChebyshev(grid, from, station.c);
        if (dist < bestDist) {
            best = at;
            bestDist = dist;
        }
    });
    // No free counter: it stays in hand — a plate is never lost.
    if (best < 0) return;
    s.cells[best].holds = [chef.held];
    chef.held = -1;
    stopWork(s, grid, c);
}

// ─── the end (§1.4, §7.2) ───

function closeService(s: KitchenState, grid: KitchenGrid): void {
    s.phase = 'ended';
    // A guest whose dish reached the table has had their meal, eaten or not.
    for (const guest of s.guests ?? []) if (guest.st === 'plated') guest.st = 'ate';
    s.chefs.forEach((chef, c) => {
        chef.move = 0;
        delete chef.run;
        stopWork(s, grid, c);
    });
    s.score.stars = starsFor(s);
    if (s.run) settleDay(s);
}

/**
 * Stars (§7.2): the blueprint's thresholds, scaled for team size, lifted by
 * assists — and, in a run, scaled with the day's `arrivalScale`, so a busier
 * day does not also move the goalposts (§14). A day whose orders are capped
 * to cheap dishes scales its TAKINGS ladder by its `payScale` too; the
 * relaxed assist's dish ladder needs no such help.
 */
export function starsFor(s: KitchenState): number {
    const service = gridOf(s).blueprint.service;
    const day = dayOf(s);
    const team =
        (R.starTeamBase + (R.starTeamPer * s.chefs.length) / R.maxChefs) * (day?.arrivalScale ?? 1);
    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    const pay = relaxed ? 1 : (day?.payScale ?? 1);
    const lift =
        (R.assist.patienceStarLift[s.assists.patience] ?? 1) *
        (R.assist.speedStarLift[s.assists.speed] ?? 1) *
        (R.assist.burnStarLift[s.assists.burn] ?? 1);
    const thresholds = relaxed ? service.starDishes : service.stars;
    const measure = relaxed ? s.score.served : s.score.takings;
    return thresholds.filter(t => measure >= Math.round(t * team * lift * pay)).length;
}

/** Patience stage for the view (§1.3 step 6, §6.3): 0 content, 1 impatient, 2 cross. */
export function patienceStage(group: Pick<CustomerState, 'patience' | 'patienceMax'>): 0 | 1 | 2 {
    const [content, impatient] = R.patienceStages;
    const left = group.patienceMax > 0 ? group.patience / group.patienceMax : 1;
    return left >= content ? 0 : left >= impatient ? 1 : 2;
}
