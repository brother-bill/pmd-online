import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../config/recipes.config';
import type { BlueprintDef, CellKind } from '../../config/restaurant/blueprints';
import { BLUEPRINT_MAX_H, BLUEPRINT_MAX_W, CELL_KINDS } from '../../config/restaurant/blueprints';
import { hashSerializable } from '../../../../shared/lib/minigames/minigame-def';
import { cellChebyshev, compileKitchenGrid, isChefFloor, isChefWay, withPlants } from './kitchen-grid';
import { dishStations, dishVessels } from './kitchen-recipes';

/**
 * A re-organised café (doc 45 §15.2): the blueprint's own rows, in its own
 * legend, with the stations and tables moved about — and the validator that
 * says whether a layout can run a service.
 *
 * `validateLayout` is THE rule. The planning editor (R11) greys out *Done*
 * with its reasons, every client re-checks the host's `layout` input with it
 * in the reducer, a checkpoint is re-validated with it on load, and
 * `blueprint.spec.ts` calls it for the three launch layouts — so the editor,
 * the machine and the spec can never disagree about what "playable" means.
 *
 * What may move: every station (crate, stove WITH its pot or pan, board,
 * counter, rack, sink, bin, press, radio, the stove and board slots, and the
 * placeable upgrades), every table with its seats, and the inside wall
 * segments (`partition`, R21) — which may also be put away, never added.
 * What may not: the outer walls, the door, the customer path and queue, the
 * Split Kitchen's passes, the chef spawns, and the potted plants (the
 * blueprint's `plants`, which no layout row carries). Customers only walk the
 * authored `,` cells, so fixing them is what keeps every customer route
 * valid by construction; a partition moved into the kitchen is checked by
 * the same floor and reach rules as any other piece.
 */

export interface KitchenLayout {
    /** The room, one character per cell, in the blueprint's legend. */
    rows: string[];
    /** `"x,y"` → the pot or pan standing on that stove (or stove slot). */
    vessels: Record<string, 'pot' | 'pan'>;
}

/** Why a layout cannot open (`story.restaurant.layout.error.<code>`). */
export type LayoutErrorCode =
    | 'size'
    | 'legend'
    | 'fixed'
    | 'spawn'
    | 'floor'
    | 'reach'
    | 'seat'
    | 'route'
    | 'count'
    | 'sink'
    | 'crates'
    | 'station'
    | 'vessel'
    | 'hatch';

/** Literal keys, so `validate:story-keys` sees every one. */
export const LAYOUT_ERROR_KEYS: Readonly<Record<LayoutErrorCode, string>> = {
    size: 'story.restaurant.layout.error.size',
    legend: 'story.restaurant.layout.error.legend',
    fixed: 'story.restaurant.layout.error.fixed',
    spawn: 'story.restaurant.layout.error.spawn',
    floor: 'story.restaurant.layout.error.floor',
    reach: 'story.restaurant.layout.error.reach',
    seat: 'story.restaurant.layout.error.seat',
    route: 'story.restaurant.layout.error.route',
    count: 'story.restaurant.layout.error.count',
    sink: 'story.restaurant.layout.error.sink',
    crates: 'story.restaurant.layout.error.crates',
    station: 'story.restaurant.layout.error.station',
    vessel: 'story.restaurant.layout.error.vessel',
    hatch: 'story.restaurant.layout.error.hatch',
};

export interface LayoutError {
    code: LayoutErrorCode;
    /** The i18n key the editor shows. */
    key: string;
    /** The grid cell at fault, when there is one — the editor highlights it. */
    cell?: number;
    /** The cell kind involved (`count`, `station`), for the message's `{{kind}}`. */
    kind?: string;
}

export interface LayoutVerdict {
    ok: boolean;
    errors: LayoutError[];
}

/** Kinds that never move. */
const FIXED: ReadonlySet<CellKind> = new Set<CellKind>(['wall', 'door', 'path', 'pass']);

/** Placeable upgrades: a layout may hold one only once the run owns it (§15.1). */
const PLACEABLE: Readonly<Partial<Record<CellKind, string>>> = {
    hatch: 'serving_hatch',
    bell: 'call_bell',
    mop: 'mop',
};

/** The blueprint as authored, as a layout. */
export function layoutOf(blueprint: BlueprintDef): KitchenLayout {
    const vessels: Record<string, 'pot' | 'pan'> = {};
    for (const [at, vessel] of Object.entries(blueprint.vessels)) {
        if (vessel === 'pot' || vessel === 'pan') vessels[at] = vessel;
    }
    return { rows: [...blueprint.rows], vessels };
}

/** FNV-1a of the canonical layout — the grid cache's key (§15.2). */
export function layoutHash(layout: KitchenLayout): number {
    let hash = layoutHashes.get(layout);
    if (hash === undefined) {
        hash = hashSerializable({ rows: layout.rows, vessels: layout.vessels });
        layoutHashes.set(layout, hash);
    }
    return hash;
}

/**
 * By object: a state's layout is replaced whole, never edited (the machine
 * shares it from tick to tick), and the grid cache asks for its hash
 * several times a tick.
 */
const layoutHashes = new WeakMap<KitchenLayout, number>();

/** How many of `id` the run owns (the two capped rows may repeat). */
export function owned(upgrades: readonly string[], id: string): number {
    return upgrades.filter(u => u === id).length;
}

function tally(kinds: readonly (CellKind | undefined)[]): Map<CellKind | undefined, number> {
    const out = new Map<CellKind | undefined, number>();
    for (const kind of kinds) out.set(kind, (out.get(kind) ?? 0) + 1);
    return out;
}

/**
 * Can this layout open (§15.2's five rules)? Every error is reported, not
 * just the first, so the editor can show them all; `ok` is `errors.length ===
 * 0`. Never throws — a peer's layout arrives through here.
 *
 * 1. Chef floor stays connected, and every chef spawn is on it (walking the
 *    aisle and the doorway as well, as a chef on shift does).
 * 2. Every station is within reach (Chebyshev ≤ 1) of where chefs can walk.
 * 3. Every seat belongs to one table and is routable from the door; no piece
 *    covers a wall, the door, a path or queue cell, or a pass.
 * 4. The kitchen can still cook the menu: a sink with a rack beside it, a
 *    bin, enough crates, a stove / press / board if a dish needs one, every
 *    pot and pan on a stove; the serving hatch touches the dining floor.
 * 5. The room does not grow, and holds exactly the pieces the café owns.
 */
export function validateLayout(
    blueprint: BlueprintDef,
    layout: KitchenLayout,
    menu: readonly string[],
    upgrades: readonly string[],
): LayoutVerdict {
    const errors: LayoutError[] = [];
    const fail = (code: LayoutErrorCode, extra: Omit<LayoutError, 'code' | 'key'> = {}) => {
        errors.push({ code, key: LAYOUT_ERROR_KEYS[code], ...extra });
    };
    const verdict = () => ({ ok: errors.length === 0, errors });

    // ── 5a. the room does not grow ──
    const w = blueprint.rows[0].length;
    const h = blueprint.rows.length;
    if (
        !Array.isArray(layout.rows) ||
        layout.rows.length !== h ||
        layout.rows.some(row => typeof row !== 'string' || row.length !== w) ||
        w > BLUEPRINT_MAX_W ||
        h > BLUEPRINT_MAX_H
    ) {
        fail('size');
        return verdict();
    }

    // ── the legend ──
    const known = new Set<string>(CELL_KINDS);
    const kindOf = (ch: string): CellKind | undefined => {
        const kind = blueprint.legend[ch];
        return kind !== undefined && known.has(kind) ? (kind as CellKind) : undefined;
    };
    const legendKinds = layout.rows.join('').split('').map(kindOf);
    legendKinds.forEach((kind, c) => {
        if (kind === undefined) fail('legend', { cell: c });
    });
    if (errors.length > 0) return verdict();
    // The room the machine will walk, potted plants and all (`withPlants`).
    const kinds = withPlants(blueprint, w, legendKinds as CellKind[]);
    const base = withPlants(blueprint, w, blueprint.rows.join('').split('').map(kindOf) as CellKind[]);

    // ── 3a. the fixed cells stay put, and nothing new becomes one ──
    kinds.forEach((kind, c) => {
        const was = base[c]!;
        if (FIXED.has(was) ? kind !== was : FIXED.has(kind!)) fail('fixed', { cell: c });
    });

    // ── 5b. the pieces the café owns, no more and no fewer ──
    const have = tally(kinds);
    const had = tally(base);
    const tables = { min: had.get('table') ?? 0, extra: owned(upgrades, 'extra_table') };
    const counters = { min: had.get('counter') ?? 0, extra: owned(upgrades, 'extra_counter') };
    const placedTables = have.get('table') ?? 0;
    for (const kind of CELL_KINDS) {
        // A plant is the room's, not a piece: one a layout covers is simply not there.
        if (FIXED.has(kind) || kind === 'floor' || kind === 'plant') continue;
        const n = have.get(kind) ?? 0;
        const was = had.get(kind) ?? 0;
        let ok: boolean;
        if (kind === 'table') ok = n >= tables.min && n <= tables.min + tables.extra;
        else if (kind === 'counter') ok = n >= counters.min && n <= counters.min + counters.extra;
        else if (kind === 'seat') ok = n === was + 2 * Math.max(0, placedTables - tables.min);
        else if (PLACEABLE[kind]) ok = n <= owned(upgrades, PLACEABLE[kind]!);
        // An inside wall may come down; a layout never builds a new one.
        else if (kind === 'partition') ok = n <= was;
        else ok = n === was;
        if (!ok) fail('count', { kind });
    }

    // ── 1. chef floor: every spawn on it, and one piece — joined the way a
    //    chef walks it, so the customers' aisle and the doorway count (a
    //    chef on shift crosses them; see `isChefWay`) ──
    const spawns = blueprint.chefSpawns.map(([x, y]) => y * w + x);
    for (const spawn of spawns) if (!isChefFloor(kinds[spawn])) fail('spawn', { cell: spawn });
    const floor = new Set<number>();
    if (isChefFloor(kinds[spawns[0]])) {
        const queue = [spawns[0]];
        floor.add(spawns[0]);
        for (let head = 0; head < queue.length; head++) {
            const at = queue[head];
            const x = at % w;
            for (const next of [at - w, at + 1, at + w, at - 1]) {
                if (next < 0 || next >= kinds.length || floor.has(next)) continue;
                if (Math.abs((next % w) - x) > 1 || !isChefWay(kinds[next])) continue;
                floor.add(next);
                queue.push(next);
            }
        }
        const stray = kinds.findIndex((kind, c) => isChefFloor(kind) && !floor.has(c));
        if (stray >= 0) fail('floor', { cell: stray });
    }

    // Now the grid compiles: every character is known and the shape is the blueprint's.
    const grid = compileKitchenGrid(blueprint.id, upgrades, menu, layout);

    // ── 2. every station within reach of the floor (unless spawn 0 has none to reach from) ──
    for (const station of floor.size > 0 ? grid.stations : []) {
        let reachable = false;
        for (const c of floor) {
            if (cellChebyshev(grid, c, station.c) <= BALANCE.restaurant.reachCells) {
                reachable = true;
                break;
            }
        }
        if (!reachable) fail('reach', { cell: station.c });
    }

    // ── 3b. seats: one table each, two per table, and a route from the door ──
    const owners = new Map<number, number>();
    for (const t of grid.tables) {
        const station = grid.stations[t];
        if (station.seats.length < 2) fail('seat', { cell: station.c });
        for (const seat of station.seats) owners.set(seat, (owners.get(seat) ?? 0) + 1);
    }
    kinds.forEach((kind, c) => {
        if (kind !== 'seat') return;
        if (owners.get(c) !== 1) fail('seat', { cell: c });
        else if (grid.route(grid.door, c) === null) fail('route', { cell: c });
    });

    // ── 4. the kitchen can still cook ──
    if (grid.dryingRack < 0 || grid.startRack < 0) fail('sink');
    const stationKinds = new Set(grid.stations.map(s => s.kind));
    if (!stationKinds.has('bin')) fail('station', { kind: 'bin' });
    if (grid.missingCrates.length > 0) fail('crates');
    const vesselsPlaced = Object.values(layout.vessels ?? {});
    for (const id of menu) {
        const dish = getDish(id);
        if (!dish) continue;
        for (const kind of dishStations(dish)) if (!stationKinds.has(kind)) fail('station', { kind });
        for (const vessel of dishVessels(dish)) if (!vesselsPlaced.includes(vessel)) fail('vessel');
    }
    // Every pot and pan stands on a stove (or its slot), and they are the blueprint's own.
    const authored = Object.values(blueprint.vessels).sort().join(',');
    if (vesselsPlaced.slice().sort().join(',') !== authored) fail('vessel');
    for (const [at, vessel] of Object.entries(layout.vessels ?? {})) {
        const match = /^(\d+),(\d+)$/.exec(at);
        const c = match ? Number(match[2]) * w + Number(match[1]) : -1;
        const onStove =
            match !== null &&
            Number(match[1]) < w &&
            Number(match[2]) < h &&
            (kinds[c] === 'stove' || kinds[c] === 'stoveSlot');
        if (!onStove || (vessel !== 'pot' && vessel !== 'pan')) fail('vessel', { cell: c >= 0 ? c : undefined });
    }
    // The hatch is a window onto the dining room.
    kinds.forEach((kind, c) => {
        if (kind !== 'hatch') return;
        const dining = kinds.some(
            (other, o) =>
                (other === 'path' || other === 'seat' || other === 'door') && cellChebyshev(grid, c, o) <= 1,
        );
        if (!dining) fail('hatch', { cell: c });
    });

    return verdict();
}
