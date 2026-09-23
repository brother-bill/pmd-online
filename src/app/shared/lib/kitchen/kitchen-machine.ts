import { BALANCE } from '../../config/balance.config';
import type { IngredientProcess, VesselKind } from '../../config/recipes.config';
import { getDish } from '../../config/recipes.config';
import { chance, randInt } from '../dungeon/rng';
import { hashSerializable } from '../minigames/minigame-def';
import type { KitchenGrid, StationDef } from './kitchen-grid';
import { cellChebyshev, compileKitchenGrid, isChefFloor, platesFor } from './kitchen-grid';
import type { KitchenDir, KitchenHostInput, KitchenIntent, TickInput } from './kitchen-protocol';
import { isHostInput } from './kitchen-protocol';
import {
    chopFits,
    chopTicks,
    cookTicks,
    dishFor,
    ingredientKey,
    plateFits,
    vesselFits,
    vesselKey,
} from './kitchen-recipes';
import { kitchenRng } from './kitchen-rng';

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
    /** The HOST's installed appliances (it is their café, §1.5). */
    appliances?: readonly string[];
    /** Today's special (§1.5), if it is on the menu. */
    special?: string;
    /** Customer species pool: the palette dungeon's spawn table. Regulars are added. */
    species?: readonly string[];
    /** Override the blueprint's length (the tutorial shift is one minute). */
    serviceSeconds?: number;
    /** Override the 3-2-1. */
    countdownSeconds?: number;
}

export const NO_ASSISTS: KitchenAssists = { patience: 0, speed: 0, burn: 0 };

// ─── state ───

export type KitchenPhase = 'countdown' | 'service' | 'lastOrders' | 'ended';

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
    /** Item id in hand, or -1. */
    held: number;
    /** Grid index of the board/sink being worked, or -1. */
    work: number;
    /** Dropped peer: stands still and its intents are ignored (§3.6). */
    parked: boolean;
    /** Refused interacts so far — the view plays a bonk when this goes up. */
    bonk: number;
}

export type KitchenItemKind = 'ing' | 'plate' | 'pot' | 'pan' | 'bottle' | 'mix' | 'dirty';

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
    /** `ing`: chop ticks so far. `pot`/`pan`: cook ticks so far. */
    progress: number;
    /** `pot` / `pan`: charred — only the bin fixes it. */
    burnt?: boolean;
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
    return compileKitchenGrid(state.blueprintId, state.appliances, state.menu);
}

export function cellOfPos(grid: { w: number }, x: number, y: number): number {
    return Math.floor(y / U) * grid.w + Math.floor(x / U);
}

function centreOf(grid: { w: number }, c: number): { x: number; y: number } {
    return { x: (c % grid.w) * U + HALF, y: Math.floor(c / grid.w) * U + HALF };
}

// ─── init ───

export function initKitchen(setup: KitchenSetup): KitchenState {
    const appliances = [...(setup.appliances ?? [])].sort();
    const menu = [...setup.menu];
    const grid = compileKitchenGrid(setup.blueprintId, appliances, menu);
    const assists = { ...NO_ASSISTS, ...setup.assists };
    const holder = { rng: setup.seed | 0 };
    const rng = kitchenRng(holder);

    const serviceSeconds = Math.max(
        30,
        Math.min(R.serviceSecondsMax, setup.serviceSeconds ?? grid.blueprint.service.seconds),
    );
    const start = secs(setup.countdownSeconds ?? R.countdownSeconds);
    const end = start + secs(serviceSeconds);
    const lastOrders = end - secs(R.lastOrdersSeconds);

    const items: Record<number, KitchenItem> = {};
    let nextId = 1;
    const cells: CellState[] = grid.stations.map(station => ({
        c: station.c,
        holds: [],
        count: 0,
        progress: 0,
        worker: -1,
    }));
    for (const [at, vessel] of Object.entries(grid.blueprint.vessels)) {
        const [x, y] = at.split(',').map(Number);
        const s = grid.stationAt[y * grid.w + x];
        if (s < 0 || grid.stations[s].kind !== 'stove') continue;
        if (vessel !== 'pot' && vessel !== 'pan') continue;
        const id = nextId++;
        items[id] = { id, kind: vessel, contents: [], progress: 0, burnt: false };
        cells[s].holds = [id];
    }
    if (grid.startRack >= 0) cells[grid.startRack].count = platesFor(appliances);

    const chefs: ChefState[] = setup.chefs.map((seat, i) => {
        const spawn = grid.chefSpawns[i % grid.chefSpawns.length];
        const at = centreOf(grid, spawn);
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
    });

    const special = setup.special && menu.includes(setup.special) ? setup.special : '';
    const schedule = buildSchedule(rng, {
        chefs: Math.max(1, chefs.length),
        start,
        lastOrders,
        menu,
        special,
        species: speciesFor(rng, setup.species ?? []),
    });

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
        score: {
            takings: 0,
            tips: 0,
            combo: R.comboStartTenths,
            bestCombo: R.comboStartTenths,
            served: 0,
            lost: 0,
            burnt: 0,
            perDish: {},
            stars: 0,
        },
        seen: {},
        nextId,
    };
}

/** At most `maxSpeciesPerService` distinct species: the pool first, then the regulars. */
function speciesFor(rng: () => number, pool: readonly string[]): string[] {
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

/**
 * The whole service's arrivals, generated ONCE from the seed (§2.6): every
 * client derives the same list, which is why customers never travel. The
 * floats here are spent before the first tick and only integers are kept.
 */
function buildSchedule(
    rng: () => number,
    o: {
        chefs: number;
        start: number;
        lastOrders: number;
        menu: readonly string[];
        special: string;
        species: readonly string[];
    },
): Arrival[] {
    const scale = R.arrivalChefBase + R.arrivalChefPer * o.chefs;
    const weights = o.menu.map(id => (id === o.special ? R.specialOrderWeight : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    const pickDish = (): string => {
        let roll = rng() * total;
        for (let i = 0; i < o.menu.length; i++) {
            roll -= weights[i];
            if (roll < 0) return o.menu[i];
        }
        return o.menu[o.menu.length - 1];
    };
    const out: Arrival[] = [];
    if (o.menu.length === 0 || o.species.length === 0) return out;
    let t = o.start + secs(R.firstArrivalSeconds);
    while (t < o.lastOrders) {
        const size = chance(R.pairChance, rng) ? 2 : 1;
        const species: string[] = [];
        const order: string[] = [];
        for (let m = 0; m < size; m++) {
            species.push(o.species[randInt(o.species.length, rng)]);
            order.push(pickDish());
        }
        out.push({ tick: t, size, species, order });
        const gpm = arrivalRate((t - o.start) / R.tickHz) * scale;
        const jitter = 1 - R.arrivalJitter + 2 * R.arrivalJitter * rng();
        t += Math.max(1, Math.round(((60 * R.tickHz) / gpm) * jitter));
    }
    return out;
}

// ─── step ───

/**
 * One tick: apply `inputs` in the order given, then advance every timer by
 * one tick (movement, work, stoves, the press), then customers, then the
 * score. Returns a new state; `state` is not touched. An `ended` state is
 * returned as it is.
 */
export function stepKitchen(state: KitchenState, inputs: readonly TickInput[]): KitchenState {
    if (state.phase === 'ended') return state;
    const s = structuredClone(state) as KitchenState;
    const grid = gridOf(s);
    s.tick += 1;
    if (s.tick >= s.clock.start && s.phase === 'countdown') s.phase = 'service';
    if (s.tick >= s.clock.lastOrders && s.phase === 'service') s.phase = 'lastOrders';

    for (const input of inputs) applyInput(s, grid, input);

    if (s.phase !== 'countdown') {
        moveChefs(s, grid);
        advanceWork(s, grid);
        advanceStations(s, grid);
        advanceCustomers(s, grid);
    }

    if (s.tick >= s.clock.end) closeService(s, grid);
    return s;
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
            return;
    }
}

function applyIntent(s: KitchenState, grid: KitchenGrid, c: number, intent: KitchenIntent): void {
    const chef = s.chefs[c];
    switch (intent.kind) {
        case 'mv':
            chef.move = intent.d;
            if (intent.d !== 0) chef.face = intent.d;
            return;
        case 'ia':
            if (s.phase === 'countdown') return;
            if (!interact(s, grid, c, intent.c)) chef.bonk += 1;
            return;
        case 'wk':
            if (intent.on === 0) stopWork(s, grid, c);
            else if (s.phase !== 'countdown') startWork(s, grid, c, intent.c);
            return;
    }
}

// ─── movement ───

function moveChefs(s: KitchenState, grid: KitchenGrid): void {
    s.chefs.forEach((chef, c) => {
        if (chef.parked || chef.move === 0) return;
        if (chef.work >= 0) stopWork(s, grid, c);
        const [dx, dy] = DIRS[chef.move];
        const speed = dx !== 0 && dy !== 0 ? R.chefSpeedDiagonal : R.chefSpeedStraight;
        if (dx !== 0) chef.x = slide(grid, chef.x, chef.y, dx * speed, 'x');
        if (dy !== 0) chef.y = slide(grid, chef.y, chef.x, dy * speed, 'y');
    });
}

/** Can a body centred at (x, y) stand here? Every cell its box touches is floor. */
function boxFree(grid: KitchenGrid, x: number, y: number): boolean {
    const hb = R.chefHalfBody;
    const x0 = Math.floor((x - hb) / U);
    const x1 = Math.floor((x + hb - 1) / U);
    const y0 = Math.floor((y - hb) / U);
    const y1 = Math.floor((y + hb - 1) / U);
    if (x0 < 0 || y0 < 0 || x1 >= grid.w || y1 >= grid.h) return false;
    for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
            if (!isChefFloor(grid.kinds[cy * grid.w + cx])) return false;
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

/** The key a thing on a plate is judged by (§2.4). */
function componentKey(s: KitchenState, id: number): string {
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

/** Ticks until done, for a vessel's CURRENT contents. */
function doneAt(item: KitchenItem): number {
    return cookTicks(item.kind as VesselKind, (item.contents ?? []).length);
}

export function isCooked(item: KitchenItem): boolean {
    return (
        isVessel(item) && !item.burnt && (item.contents ?? []).length > 0 && item.progress >= doneAt(item)
    );
}

/** Warn and burn offsets past done, in ticks; null = the burn assist is off. */
function burnOffsets(s: KitchenState, kind: 'pot' | 'pan'): { warn: number; burn: number } | null {
    const mult = R.assist.burn[s.assists.burn] ?? 1;
    if (mult === 0) return null;
    return kind === 'pot'
        ? { warn: secs(R.potWarnSeconds * mult), burn: secs(R.potBurnSeconds * mult) }
        : { warn: secs(R.panWarnSeconds * mult), burn: secs(R.panBurnSeconds * mult) };
}

export type VesselStage = 'empty' | 'cooking' | 'done' | 'warning' | 'burnt';

/** What the view draws over a pot or pan (flame / ✓ / ! / smoke, §6.3). */
export function vesselStage(s: KitchenState, item: KitchenItem): VesselStage {
    if (item.burnt) return 'burnt';
    if ((item.contents ?? []).length === 0) return 'empty';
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
    switch (station.kind) {
        case 'crate':
            return takeFromCrate(s, chef, station);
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

function takeFromCrate(s: KitchenState, chef: ChefState, station: StationDef): boolean {
    if (chef.held >= 0 || station.crate === '') return false;
    chef.held = newItem(s, { kind: 'ing', itemId: station.crate, via: [], progress: 0 });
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
    if (!held || held.kind === 'dirty') return false;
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
        if (!vesselFits(s.menu, 'press', keys)) return false;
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
 * Counters, passes, boards and stoves: one slot each. Empty hands take,
 * full hands put down, and both full is a combine (§2.3).
 */
function useSurface(
    s: KitchenState,
    grid: KitchenGrid,
    c: number,
    cell: CellState,
    as: 'counter' | 'board' | 'stove',
): boolean {
    const chef = s.chefs[c];
    const held = s.items[chef.held];
    const top = s.items[cell.holds[0]];
    if (!held) {
        if (!top) return false;
        chef.held = top.id;
        cell.holds = [];
        releaseWorker(s, cell);
        return true;
    }
    if (!top) {
        if (as === 'board' && held.kind !== 'ing') return false;
        if (as === 'stove' && !isVessel(held)) return false;
        cell.holds = [held.id];
        chef.held = -1;
        return true;
    }
    return combine(s, chef, cell, held, top);
}

function combine(
    s: KitchenState,
    chef: ChefState,
    cell: CellState,
    held: KitchenItem,
    top: KitchenItem,
): boolean {
    // Ingredient onto a plate (either one in hand).
    if (held.kind === 'ing' && top.kind === 'plate') return addToPlate(s, top, held.id, () => (chef.held = -1));
    if (held.kind === 'plate' && top.kind === 'ing') {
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
    if (!plateFits(s.menu, keys)) return false;
    plate.contents = [...(plate.contents ?? []), id];
    done();
    return true;
}

function addToVessel(s: KitchenState, vessel: KitchenItem, ing: KitchenItem, done: () => void): boolean {
    const contents = vessel.contents ?? [];
    if (vessel.burnt || contents.length >= R.vesselCapacity) return false;
    const keys = [...contentKeys(s, vessel), componentKey(s, ing.id)];
    if (!vesselFits(s.menu, vessel.kind as VesselKind, keys)) return false;
    vessel.contents = [...contents, ing.id];
    // A cold ingredient winds the cook back: never less than the last stretch to go.
    vessel.progress = Math.min(vessel.progress, Math.max(0, doneAt(vessel) - secs(R.cookAfterAddSeconds)));
    done();
    return true;
}

function plateFromVessel(s: KitchenState, plate: KitchenItem, vessel: KitchenItem): boolean {
    if (!isCooked(vessel)) return false;
    const mixKey = vesselKey(vessel.kind as VesselKind, contentKeys(s, vessel));
    if (!plateFits(s.menu, [...contentKeys(s, plate), mixKey])) return false;
    const mix = newItem(s, {
        kind: 'mix',
        vessel: vessel.kind as VesselKind,
        contents: vessel.contents ?? [],
        progress: 0,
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
        for (const member of group.members) {
            s.orders.push({
                id: s.nextId++,
                group: group.id,
                table: at,
                dish: member.dish,
                placed: s.tick,
                served: false,
                pay: 0,
                tip: 0,
            });
            tier = Math.max(tier, getDish(member.dish)?.tier ?? 0);
        }
        group.phase = 'ordered';
        setPatience(s, group, R.patience.food + R.patience.foodPerTier * tier);
        return true;
    }

    // 2. Serve a finished dish.
    if (group?.phase === 'ordered' && (held?.kind === 'plate' || held?.kind === 'bottle')) {
        const served = held.kind === 'bottle' ? 'bottle' : 'plate';
        const keys = served === 'bottle' ? [componentKey(s, held.id)] : contentKeys(s, held);
        const dish = dishFor(s.menu, served, keys);
        const order = dish && s.orders.find(o => o.group === group.id && !o.served && o.dish === dish);
        if (!order) return false;
        serve(s, group, order);
        cell.holds.push(held.id);
        chef.held = -1;
        if (s.orders.every(o => o.group !== group.id || o.served)) {
            group.phase = 'eating';
            group.timer = secs(R.eatSeconds);
        }
        return true;
    }

    // 3. Bus the dirty plates.
    if (cell.count > 0) {
        if (!held) {
            const take = Math.min(cell.count, R.dirtyStackMax);
            chef.held = newItem(s, { kind: 'dirty', count: take, progress: 0 });
            cell.count -= take;
            return true;
        }
        if (held.kind === 'dirty' && (held.count ?? 0) < R.dirtyStackMax) {
            const take = Math.min(cell.count, R.dirtyStackMax - (held.count ?? 0));
            held.count = (held.count ?? 0) + take;
            cell.count -= take;
            return true;
        }
    }
    return false;
}

/** Pay a served order (§7.2) and move the combo. */
function serve(s: KitchenState, group: CustomerState, order: Order): void {
    const dish = getDish(order.dish);
    const basePay = dish?.basePay ?? 0;
    const special = order.dish === s.special ? R.specialPayMult : 1;
    const left = group.patienceMax > 0 ? group.patience / group.patienceMax : 1;
    const base = (basePay * s.score.combo * special) / 10;
    order.served = true;
    order.pay = Math.round(base);
    order.tip = Math.round(base * R.tipFraction * left);
    s.score.takings += order.pay + order.tip;
    s.score.tips += order.tip;
    s.score.served += 1;
    s.score.perDish[order.dish] = (s.score.perDish[order.dish] ?? 0) + 1;
    s.score.combo = Math.min(R.comboMaxTenths, s.score.combo + R.comboStepTenths);
    s.score.bestCombo = Math.max(s.score.bestCombo, s.score.combo);
}

// ─── work (boards and sinks) ───

function startWork(s: KitchenState, grid: KitchenGrid, c: number, cell: number): void {
    const chef = s.chefs[c];
    const at = grid.stationAt[cell];
    if (at === undefined || at < 0 || !inReach(grid, chef, cell)) return;
    const station = grid.stations[at];
    const state = s.cells[at];
    if (state.worker >= 0 && state.worker !== c) return;
    if (!canWork(s, station, state)) return;
    if (chef.work >= 0 && chef.work !== cell) stopWork(s, grid, c);
    chef.work = cell;
    state.worker = c;
}

function canWork(s: KitchenState, station: StationDef, cell: CellState): boolean {
    if (station.kind === 'sink') return cell.count > 0;
    if (station.kind !== 'board') return false;
    const item = s.items[cell.holds[0]];
    return item?.kind === 'ing' && chopFits(s.menu, item.itemId ?? '', item.via ?? []);
}

function stopWork(s: KitchenState, grid: KitchenGrid, c: number): void {
    const chef = s.chefs[c];
    if (chef.work < 0) return;
    const at = grid.stationAt[chef.work];
    if (at >= 0 && s.cells[at].worker === c) s.cells[at].worker = -1;
    chef.work = -1;
}

function releaseWorker(s: KitchenState, cell: CellState): void {
    if (cell.worker < 0) return;
    const chef = s.chefs[cell.worker];
    if (chef) chef.work = -1;
    cell.worker = -1;
}

function advanceWork(s: KitchenState, grid: KitchenGrid): void {
    s.chefs.forEach((chef, c) => {
        if (chef.work < 0) return;
        const at = grid.stationAt[chef.work];
        const station = grid.stations[at];
        const cell = s.cells[at];
        if (!station || !inReach(grid, chef, chef.work) || !canWork(s, station, cell)) {
            stopWork(s, grid, c);
            return;
        }
        if (station.kind === 'board') {
            const item = s.items[cell.holds[0]];
            item.progress += 1;
            if (item.progress >= chopTicks(item.itemId ?? '', s.appliances)) {
                item.via = [...(item.via ?? []), 'chop'];
                item.progress = 0;
                stopWork(s, grid, c);
            }
            return;
        }
        cell.progress += 1;
        if (cell.progress >= secs(R.washSecondsPerPlate)) {
            washOne(s, grid, cell);
            if (cell.count === 0) stopWork(s, grid, c);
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
    const chansey = s.appliances.includes('chansey_sink')
        ? secs(R.appliances.chansey_sink.washSeconds)
        : 0;
    grid.stations.forEach((station, at) => {
        const cell = s.cells[at];
        if (station.kind === 'stove') {
            const vessel = s.items[cell.holds[0]];
            if (!isVessel(vessel) || vessel.burnt || (vessel.contents ?? []).length === 0) return;
            vessel.progress += 1;
            const offsets = burnOffsets(s, vessel.kind as 'pot' | 'pan');
            if (offsets && vessel.progress >= doneAt(vessel) + offsets.burn) {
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

// ─── customers (§1.3, §2.6) ───

function patienceMult(s: KitchenState): number {
    const assist = R.assist.patience[s.assists.patience] ?? 1;
    const bell = s.appliances.includes('pass_bell') ? R.appliances.pass_bell.patienceMult : 1;
    return (assist === 0 ? 1 : assist) * bell;
}

function setPatience(s: KitchenState, group: CustomerState, seconds: number): void {
    group.patienceMax = Math.max(1, secs(seconds * patienceMult(s)));
    group.patience = group.patienceMax;
}

function advanceCustomers(s: KitchenState, grid: KitchenGrid): void {
    // Arrivals: the schedule stops before last orders by construction.
    while (s.nextArrival < s.schedule.length && s.schedule[s.nextArrival].tick <= s.tick) {
        arrive(s, grid, s.schedule[s.nextArrival]);
        s.nextArrival += 1;
    }
    seatQueue(s, grid);

    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    for (const group of s.customers) {
        for (const member of group.members) walk(grid, member);
        const arrived = group.members.every(member => member.path.length === 0);
        switch (group.phase) {
            case 'walking':
                if (arrived) {
                    group.phase = 'waiting';
                    setPatience(s, group, R.patience.order);
                }
                break;
            case 'queue':
            case 'waiting':
            case 'ordered':
                group.patience -= 1;
                if (group.patience <= 0) {
                    if (relaxed) group.patience = 1;
                    else stormOff(s, grid, group);
                }
                break;
            case 'eating':
                group.timer -= 1;
                if (group.timer <= 0) leaveTable(s, grid, group);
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
        loseCustomers(s, arrival.size);
        return;
    }
    const door = centreOf(grid, grid.door);
    const group: CustomerState = {
        id: s.nextId++,
        phase: 'queue',
        members: arrival.species.map((species, i) => ({
            species,
            dish: arrival.order[i],
            x: door.x,
            y: door.y,
            path: [],
            seat: -1,
        })),
        table: -1,
        patience: 0,
        patienceMax: 0,
        timer: 0,
        angry: false,
    };
    setPatience(s, group, R.patience.queue);
    s.customers.push(group);
    requeue(s, grid);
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

/** Walk one member toward its next cell centre, one axis at a time; exact landing. */
function walk(grid: KitchenGrid, member: CustomerMember): void {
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
    loseCustomers(s, group.members.length);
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
    s.chefs.forEach((chef, c) => {
        chef.move = 0;
        stopWork(s, grid, c);
    });
    s.score.stars = starsFor(s);
}

/** Stars (§7.2): the blueprint's thresholds, scaled for team size and lifted by assists. */
export function starsFor(s: KitchenState): number {
    const service = gridOf(s).blueprint.service;
    const team = R.starTeamBase + (R.starTeamPer * s.chefs.length) / R.maxChefs;
    const relaxed = (R.assist.patience[s.assists.patience] ?? 1) === 0;
    const lift =
        (R.assist.patienceStarLift[s.assists.patience] ?? 1) *
        (R.assist.speedStarLift[s.assists.speed] ?? 1) *
        (R.assist.burnStarLift[s.assists.burn] ?? 1);
    const thresholds = relaxed ? service.starDishes : service.stars;
    const measure = relaxed ? s.score.served : s.score.takings;
    return thresholds.filter(t => measure >= Math.round(t * team * lift)).length;
}

/**
 * One chef's pay for a finished service (D2): the takings ÷ chefs × the party
 * bonus, halved past the day's full-pay services. Assists never reduce it.
 */
export function chefPay(takings: number, chefs: number, paidServicesToday: number): number {
    const n = Math.max(1, Math.min(R.maxChefs, chefs));
    const bonus = R.partyBonus[n - 1];
    const cap = paidServicesToday >= R.fullPayServicesPerDay ? R.softCapPayMult : 1;
    return Math.round((takings / n) * bonus * cap);
}

/** Patience stage for the view (§1.3 step 6, §6.3): 0 content, 1 impatient, 2 cross. */
export function patienceStage(group: Pick<CustomerState, 'patience' | 'patienceMax'>): 0 | 1 | 2 {
    const [content, impatient] = R.patienceStages;
    const left = group.patienceMax > 0 ? group.patience / group.patienceMax : 1;
    return left >= content ? 0 : left >= impatient ? 1 : 2;
}
