import { BALANCE } from '../../../../shared/config/balance.config';
import type { BlueprintDef, CellKind } from '../../config/restaurant/blueprints';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { dishIngredients, getDish, isCookedStep, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import type { KitchenLayout } from './kitchen-layout';
import { layoutHash } from './kitchen-layout';

/**
 * A blueprint compiled into what the machine walks (doc 45 §2.1, §4.2).
 *
 * Everything here is DERIVED — from the layout, the run's upgrades and the
 * menu — so none of it lives in `KitchenState` and none of it travels: two
 * clients holding the same state derive the same grid. Compiling is cached
 * per (blueprint, layout hash, upgrades, menu), because the machine asks for
 * it every tick. A run's re-organised room (§15.2) is `KitchenState.layout`;
 * without one, the blueprint's own rows.
 *
 * Cell indices are `y * width + x` everywhere, on the wire included (`ia.c`).
 */

/** The kinds a chef can interact with. Slots have resolved to what they are. */
export type StationKind =
    | 'crate'
    | 'stove'
    | 'board'
    | 'counter'
    | 'rack'
    | 'sink'
    | 'bin'
    | 'press'
    | 'pass'
    | 'table'
    /** Cycles the run's playlist on `ia` (§16.1). */
    | 'radio'
    /** Serving hatch: a finished dish put here serves itself (§15.1). */
    | 'hatch'
    /** Call bell: ring for the next group now (§15.1). */
    | 'bell'
    /** Where the mop lives (§14 day 7). */
    | 'mop';

export interface StationDef {
    /** Grid index. */
    c: number;
    kind: StationKind;
    /** A crate's ingredient, assigned from the menu (§4.2); '' = an empty crate. */
    crate: string;
    /** Tables: the seat cells, in scan order. */
    seats: readonly number[];
}

export interface KitchenGrid {
    blueprint: BlueprintDef;
    /** `"x,y"` → the pot or pan that starts on that stove: the layout's, else the blueprint's (none on a timed-only day). */
    vessels: Readonly<Record<string, string>>;
    w: number;
    h: number;
    /** Per grid cell, what it is (slots resolved). */
    kinds: readonly CellKind[];
    /** Every interactive cell, in scan order — `KitchenState.cells` is parallel to this. */
    stations: readonly StationDef[];
    /** Grid index → index into `stations`, or -1. */
    stationAt: readonly number[];
    /** Indices into `stations` of the tables. */
    tables: readonly number[];
    door: number;
    /** Queue cells, head first. */
    queue: readonly number[];
    /** Chef spawn cells, chef order. */
    chefSpawns: readonly number[];
    /** Station index of the rack washed plates land on (beside a sink), or -1. */
    dryingRack: number;
    /** Station index of the rack clean plates start on. */
    startRack: number;
    /**
     * The customer route between two cells over path/door cells (`to` may be
     * a seat), excluding `from`; null when there is none. Cached.
     */
    route(from: number, to: number): readonly number[] | null;
    /** Ingredients the menu needs that no crate could be given (the lobby greys these out). */
    missingCrates: readonly string[];
}

const LEGEND_KINDS: ReadonlySet<string> = new Set<CellKind>([
    'wall', 'floor', 'crate', 'stove', 'board', 'counter', 'rack', 'sink', 'bin',
    'press', 'pass', 'table', 'seat', 'door', 'path', 'stoveSlot', 'boardSlot',
    'radio', 'hatch', 'bell', 'mop', 'partition',
]);

const STATION_KINDS: ReadonlySet<CellKind> = new Set<CellKind>([
    'crate', 'stove', 'board', 'counter', 'rack', 'sink', 'bin', 'press', 'pass', 'table',
    'radio', 'hatch', 'bell', 'mop',
]);

/** 4-neighbour order for every BFS here: up, right, down, left. Fixed = deterministic. */
const ORTHO: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function cellXY(grid: { w: number }, c: number): { x: number; y: number } {
    return { x: c % grid.w, y: Math.floor(c / grid.w) };
}

export function cellChebyshev(grid: { w: number }, a: number, b: number): number {
    const pa = cellXY(grid, a);
    const pb = cellXY(grid, b);
    return Math.max(Math.abs(pa.x - pb.x), Math.abs(pa.y - pb.y));
}

/**
 * The chefs' own floor: where they spawn, where spills land, and what a
 * layout has to keep in one piece. Chefs WALK wider than this — `isChefWay`.
 */
export function isChefFloor(kind: CellKind | undefined): boolean {
    return kind === 'floor';
}

/**
 * Where a chef's body may stand during a service: their floor, the
 * customers' aisle and the doorway — everything the lobby walker walks bar
 * the seats (`lobbyWalkable` is this plus the seats) (playtest 2026-09-27: the aisle used to be a wall on shift that
 * you had to walk round to reach a table across it). Customers never look at
 * chefs, so sharing the aisle cannot hold one up: chefs and customers pass
 * through each other, exactly as chefs already pass through chefs.
 */
export function isChefWay(kind: CellKind | undefined): boolean {
    return kind === 'floor' || isCustomerWay(kind);
}

/** Walls, and the inside wall segments a layout may move (R21): drawn and walked as one. */
export function isWallKind(kind: CellKind | undefined): boolean {
    return kind === 'wall' || kind === 'partition';
}

/** Customers walk here (seats are destinations, not thoroughfares — see `route`). */
function isCustomerWay(kind: CellKind | undefined): boolean {
    return kind === 'path' || kind === 'door';
}

/**
 * Parse a blueprint's rows — or a layout's, in the blueprint's legend —
 * through its legend, then stand the blueprint's potted plants on it
 * (`withPlants`). Throws on a character the legend lacks.
 *
 * This is THE room: the machine walks it (`compileKitchenGrid`), the lobby
 * walker's colliders are built from it (`restaurantLayout`) and the room is
 * drawn from it (`room-art.ts`), so nothing drawn can be walked through and
 * nothing solid can be invisible (`room-art.spec.ts` holds both).
 */
export function blueprintKinds(blueprint: BlueprintDef, rows: readonly string[] = blueprint.rows): CellKind[] {
    const kinds: CellKind[] = [];
    for (const row of rows) {
        for (const ch of row) {
            const kind = blueprint.legend[ch];
            if (kind === undefined || !LEGEND_KINDS.has(kind)) {
                throw new Error(`blueprint ${blueprint.id}: no legend kind for '${ch}'`);
            }
            kinds.push(kind as CellKind);
        }
    }
    return withPlants(blueprint, rows[0]?.length ?? 0, kinds);
}

/**
 * A `plant` on each of the blueprint's plant cells that is still floor.
 * Never a legend character, so a run's saved layout (rows only) never
 * carries one: a layout from before the plants were solid that put a piece
 * on a plant's cell keeps the piece there, and the plant simply is not
 * there. The planning editor refuses to put anything new on one.
 */
export function withPlants(blueprint: Pick<BlueprintDef, 'plants'>, w: number, kinds: CellKind[]): CellKind[] {
    for (const [x, y] of blueprint.plants ?? []) {
        const c = y * w + x;
        if (x >= 0 && x < w && kinds[c] === 'floor') kinds[c] = 'plant';
    }
    return kinds;
}

/**
 * Shortest customer route from `from` to `to`, over path/door cells, with
 * `to` itself allowed to be a seat. Breadth-first in a fixed neighbour
 * order, so every client derives the same route. Excludes `from`.
 */
function route(
    w: number,
    kinds: readonly CellKind[],
    from: number,
    to: number,
): number[] | null {
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        if (at === to) break;
        const x = at % w;
        const y = Math.floor(at / w);
        for (const [dx, dy] of ORTHO) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny * w >= kinds.length) continue;
            const next = ny * w + nx;
            if (prev.has(next)) continue;
            if (next !== to && !isCustomerWay(kinds[next])) continue;
            prev.set(next, at);
            queue.push(next);
        }
    }
    if (!prev.has(to)) return null;
    const path: number[] = [];
    for (let at = to; at !== from; at = prev.get(at)!) path.push(at);
    return path.reverse();
}

/** The menu's ingredients in first-appearance order — the order crates are filled in. */
export function menuIngredients(menu: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of menu) {
        const dish = getDish(id);
        if (!dish) continue;
        for (const step of dishIngredients(dish)) {
            if (!out.includes(step.item)) out.push(step.item);
        }
    }
    return out;
}

const cache = new Map<string, KitchenGrid>();

/**
 * Compile a blueprint for a service. Throws on an unknown blueprint id or a
 * layout character its legend lacks — `kitchen-parse.ts` and
 * `validateLayout` refuse both long before either can get here.
 */
export function compileKitchenGrid(
    blueprintId: string,
    appliances: readonly string[],
    menu: readonly string[],
    layout?: KitchenLayout,
): KitchenGrid {
    const shape = layout ? layoutHash(layout) : '-';
    const key = `${blueprintId}|${shape}|${[...appliances].sort().join(',')}|${menu.join(',')}`;
    const hit = cache.get(key);
    if (hit) return hit;

    const blueprint = getBlueprint(blueprintId);
    if (!blueprint) throw new Error(`unknown blueprint ${blueprintId}`);
    const rows = layout?.rows ?? blueprint.rows;
    const w = rows[0].length;
    const h = rows.length;
    const kinds = blueprintKinds(blueprint, rows).map((kind): CellKind => {
        if (kind === 'stoveSlot') return appliances.includes('second_stove') ? 'stove' : 'counter';
        if (kind === 'boardSlot') return appliances.includes('second_board') ? 'board' : 'counter';
        return kind;
    });

    const ingredients = menuIngredients(menu);
    let nextCrate = 0;
    const stations: StationDef[] = [];
    const stationAt: number[] = kinds.map(() => -1);
    const tables: number[] = [];
    kinds.forEach((kind, c) => {
        if (!STATION_KINDS.has(kind)) return;
        const station: StationDef = {
            c,
            kind: kind as StationKind,
            crate: kind === 'crate' ? (ingredients[nextCrate++] ?? '') : '',
            seats: kind === 'table' ? seatsOf(w, kinds, c) : [],
        };
        stationAt[c] = stations.length;
        if (kind === 'table') tables.push(stations.length);
        stations.push(station);
    });

    const door = kinds.indexOf('door');
    const at = ([x, y]: readonly number[]) => y * w + x;
    const queue = blueprint.queue.map(at);
    const routes = new Map<number, readonly number[] | null>();
    const routeFn = (from: number, to: number): readonly number[] | null => {
        const k = from * kinds.length + to;
        if (!routes.has(k)) routes.set(k, route(w, kinds, from, to));
        return routes.get(k)!;
    };

    const racks = stations.map((s, i) => (s.kind === 'rack' ? i : -1)).filter(i => i >= 0);
    const sinks = stations.filter(s => s.kind === 'sink');
    const besideSink = (i: number) => sinks.some(s => cellChebyshev({ w }, s.c, stations[i].c) === 1);
    const dryingRack = racks.find(besideSink) ?? -1;
    const startRack = racks.find(i => !besideSink(i)) ?? racks[0] ?? -1;

    const grid: KitchenGrid = {
        blueprint,
        vessels: stoveVessels(layout?.vessels ?? blueprint.vessels, menu),
        w,
        h,
        kinds,
        stations,
        stationAt,
        tables,
        door,
        queue,
        chefSpawns: blueprint.chefSpawns.map(at),
        dryingRack,
        startRack,
        route: routeFn,
        missingCrates: ingredients.slice(nextCrate),
    };
    cache.set(key, grid);
    return grid;
}

/**
 * The vessel on each stove today. As authored — but when every dish the
 * kitchen cooks on a stove is a TIMED dish (day 1's steaks, day 2's steaks
 * and hotcakes), every stove starts bare and the room holds no pans: a timed
 * dish cooks straight on the stove's own griddle (#4264 item 3, owner:
 * "using a pan for steak is too annoying"), so a pot or a pan would only be
 * in the way. Derived from the menu like the crates are, so the layout
 * itself (and what it saves) is untouched.
 */
function stoveVessels(authored: Readonly<Record<string, string>>, menu: readonly string[]): Readonly<Record<string, string>> {
    const stove = menu
        .map(getDish)
        .flatMap(dish => (dish ? dish.components.filter(isCookedStep).map(c => ({ dish, vessel: c.vessel })) : []))
        .filter(({ vessel }) => vessel !== 'press');
    if (stove.length === 0 || !stove.every(({ dish, vessel }) => vessel === 'pan' && isTimedDish(dish))) return authored;
    return NO_VESSELS;
}

const NO_VESSELS: Readonly<Record<string, string>> = Object.freeze({});

/** A table's seats: the seat cells orthogonally beside it, in neighbour order. */
function seatsOf(w: number, kinds: readonly CellKind[], c: number): number[] {
    const x = c % w;
    const y = Math.floor(c / w);
    const out: number[] = [];
    for (const [dx, dy] of ORTHO) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0) continue;
        const next = ny * w + nx;
        if (kinds[next] === 'seat') out.push(next);
    }
    return out.sort((a, b) => a - b);
}

/** Crate cells the layout offers — the ceiling on a menu's distinct ingredients. */
export function crateCount(blueprintId: string): number {
    const blueprint = getBlueprint(blueprintId);
    return blueprint ? blueprintKinds(blueprint).filter(kind => kind === 'crate').length : 0;
}

/** Plates in circulation for a service. */
export function platesFor(appliances: readonly string[]): number {
    return (
        BALANCE.restaurant.startPlates +
        (appliances.includes('plate_rack_plus')
            ? BALANCE.restaurant.upgrades.plate_rack_plus.extraPlates
            : 0)
    );
}
