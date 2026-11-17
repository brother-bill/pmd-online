import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import { blueprintKinds, cellChebyshev, compileKitchenGrid, crateCount, isChefFloor, isChefWay } from '../../lib/kitchen/kitchen-grid';
import { layoutOf } from '../../lib/kitchen/kitchen-layout';
import { validateLayout } from '../../lib/kitchen/kitchen-layout-validator';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { chefCell, initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenDir } from '../../lib/kitchen/kitchen-protocol';
import { dishCookableOn } from '../../lib/kitchen/kitchen-recipes';
import {
    BLUEPRINTS,
    BLUEPRINT_MAX_H,
    BLUEPRINT_MAX_W,
    CELL_KINDS,
    DEFAULT_BLUEPRINT_ID,
} from './blueprints';

/**
 * The three launch layouts are PLAYABLE (doc 45 §4.2): `validateLayout` —
 * the same rule the planning editor greys *Done* with and the reducer checks
 * the host's layout with (§15.2) — accepts each as authored, the customers'
 * path never shares a cell with chef floor, every dish of the layout's
 * quick-start menu can be cooked on it, and a chef on shift can walk to every
 * table — across the customers' aisle, which chefs share (playtest
 * 2026-09-27).
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');
const ALL_APPLIANCES = ['second_stove', 'second_board'];
const U = BALANCE.restaurant.cellUnits;

/** Shortest 4-neighbour walk from `from` to a cell in reach of `target`, over `walkable`; null = none. */
function route(grid: KitchenGrid, from: number, target: number, walkable: (c: number) => boolean): number[] | null {
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        if (cellChebyshev(grid, at, target) <= BALANCE.restaurant.reachCells) {
            const path: number[] = [];
            for (let p = at; p !== from; p = prev.get(p)!) path.push(p);
            return path.reverse();
        }
        for (const next of [at - grid.w, at + 1, at + grid.w, at - 1]) {
            if (next < 0 || next >= grid.kinds.length || prev.has(next)) continue;
            if (Math.abs((next % grid.w) - (at % grid.w)) > 1 || !walkable(next)) continue;
            prev.set(next, at);
            queue.push(next);
        }
    }
    return null;
}

/** Walk chef 0 through `cells` with the machine's own movement, centre to centre. */
function walkCells(s: KitchenState, grid: KitchenGrid, cells: readonly number[]): KitchenState {
    const slack = Math.floor(BALANCE.restaurant.chefSpeedStraight / 2);
    let q = 0;
    const mv = (d: KitchenDir) => [{ c: 0, q: ++q, i: { kind: 'mv' as const, d, x: 0, y: 0 } }];
    for (const cell of cells) {
        const tx = (cell % grid.w) * U + U / 2;
        const ty = Math.floor(cell / grid.w) * U + U / 2;
        for (let tick = 0; tick < 20; tick++) {
            const dx = tx - s.chefs[0].x;
            const dy = ty - s.chefs[0].y;
            if (Math.abs(dx) <= slack && Math.abs(dy) <= slack) break;
            s = stepKitchen(s, mv(Math.abs(dx) > slack ? (dx > 0 ? 3 : 7) : dy > 0 ? 5 : 1));
        }
    }
    return stepKitchen(s, mv(0));
}

describe.each(BLUEPRINTS.map(b => [b.id, b] as const))('blueprint %s', (id, blueprint) => {
    const grid = compileKitchenGrid(id, ALL_APPLIANCES, blueprint.defaultMenu);

    it('is a closed grid inside v1 bounds, every character in the legend', () => {
        const [w, h] = blueprint.size;
        expect(blueprint.rows).toHaveLength(h);
        for (const row of blueprint.rows) expect(row).toHaveLength(w);
        expect(w).toBeLessThanOrEqual(BLUEPRINT_MAX_W);
        expect(h).toBeLessThanOrEqual(BLUEPRINT_MAX_H);
        for (const kind of Object.values(blueprint.legend)) expect(CELL_KINDS).toContain(kind);
        const kinds = blueprintKinds(blueprint);
        const edge = (c: number) => c < w || c >= w * (h - 1) || c % w === 0 || c % w === w - 1;
        kinds.forEach((kind, c) => {
            if (edge(c)) expect(['wall', 'door'], `${id} edge cell ${c}`).toContain(kind);
        });
        expect(kinds.filter(k => k === 'door')).toHaveLength(1);
    });

    it('validates as authored — `validateLayout`, the editor\'s and the reducer\'s own rule (§15.2)', () => {
        // Floor connected with every spawn on it, every station in reach,
        // every seat one table's and routable from the door, a sink with its
        // rack, a bin, crates for the menu, and exactly the pieces it owns.
        for (const upgrades of [[], ALL_APPLIANCES]) {
            const verdict = validateLayout(blueprint, layoutOf(blueprint), blueprint.defaultMenu, upgrades);
            expect(verdict.errors, `${id} with [${upgrades.join(', ')}]`).toEqual([]);
            expect(verdict.ok).toBe(true);
        }
        expect(grid.chefSpawns.length).toBe(BALANCE.restaurant.maxChefs);
    });

    it('gives every station a chef-floor cell straight beside it, never only a diagonal one (#4264 item 5)', () => {
        // A corner station reached only diagonally works (cafe-targeting's
        // diagonal rule covers a player's own layout), but the rooms we ship
        // let a chef walk up and face every station square on. Not a
        // `validateLayout` rule on purpose: it runs on checkpoint load, and a
        // player's saved corner sink must keep loading.
        for (const upgrades of [[], ALL_APPLIANCES]) {
            const g = compileKitchenGrid(id, upgrades, blueprint.defaultMenu);
            const boxedIn = g.stations
                .filter(station => {
                    const x = station.c % g.w;
                    const y = Math.floor(station.c / g.w);
                    return ![[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => {
                        const nx = x + dx;
                        const ny = y + dy;
                        return nx >= 0 && nx < g.w && ny >= 0 && ny < g.h && isChefFloor(g.kinds[ny * g.w + nx]);
                    });
                })
                .map(station => `${station.kind} at ${station.c % g.w},${Math.floor(station.c / g.w)}`);
            expect(boxedIn, `${id} with [${upgrades.join(', ')}]`).toEqual([]);
        }
    });

    it('walks a chef from every spawn to every table, across the customers\' aisle where that is shorter', () => {
        const floorOnly = (c: number) => isChefFloor(grid.kinds[c]);
        const way = (c: number) => isChefWay(grid.kinds[c]);
        for (const [sx, sy] of blueprint.chefSpawns) {
            for (const t of grid.tables) {
                const table = grid.stations[t].c;
                const s = initKitchen({
                    seed: 1,
                    blueprintId: id,
                    menu: blueprint.defaultMenu,
                    chefs: [{ peer: 'a', species: '0001' }],
                    countdownSeconds: 0,
                });
                s.schedule = [];
                s.chefs[0].x = sx * U + U / 2;
                s.chefs[0].y = sy * U + U / 2;
                const cells = route(grid, sy * grid.w + sx, table, way);
                expect(cells, `${id}: spawn ${sx},${sy} → table ${table}`).not.toBeNull();
                const end = walkCells(s, grid, cells!);
                expect(cellChebyshev(grid, chefCell(grid, end.chefs[0]), table), `${id}: reached table ${table}`).toBeLessThanOrEqual(
                    BALANCE.restaurant.reachCells,
                );
                const before = route(grid, sy * grid.w + sx, table, floorOnly);
                expect(cells!.length).toBeLessThanOrEqual(before?.length ?? Infinity);
            }
        }
        // The owner's complaint, in so many words: a row-9 table is reached
        // straight over the aisle, not round it.
        const [sx, sy] = blueprint.chefSpawns[0];
        const rowNine = grid.tables.map(t => grid.stations[t].c).filter(c => Math.floor(c / grid.w) === 9);
        if (id !== 'terrace') expect(rowNine.length, id).toBeGreaterThan(0);
        for (const table of rowNine) {
            const cells = route(grid, sy * grid.w + sx, table, way)!;
            expect(cells.some(c => grid.kinds[c] === 'path'), `${id}: ${table} crosses the aisle`).toBe(true);
            expect(cells.length).toBeLessThan(route(grid, sy * grid.w + sx, table, floorOnly)?.length ?? Infinity);
        }
    });

    it('seats customers over path, seat and door only: every route is one of those', () => {
        for (const cell of grid.queue) {
            expect(grid.kinds[cell]).toBe('path');
            expect(grid.route(grid.door, cell)).not.toBeNull();
        }
        for (const t of grid.tables) {
            for (const seat of grid.stations[t].seats) {
                for (const cell of grid.route(grid.door, seat) ?? []) {
                    expect(['path', 'seat', 'door']).toContain(grid.kinds[cell]);
                }
            }
        }
    });

    it('has a pot and a pan on its stoves, one radio, and room for a ten-ingredient menu', () => {
        const vessels = Object.values(blueprint.vessels);
        expect(vessels).toContain('pot');
        expect(vessels).toContain('pan');
        for (const at of Object.keys(blueprint.vessels)) {
            const [x, y] = at.split(',').map(Number);
            expect(['stove', 'stoveSlot']).toContain(blueprintKinds(blueprint)[y * grid.w + x]);
        }
        expect(grid.stations.filter(s => s.kind === 'radio')).toHaveLength(1);
        expect(crateCount(id)).toBeGreaterThanOrEqual(10);
    });

    it('cooks every dish of its quick-start menu', () => {
        expect(blueprint.defaultMenu).toHaveLength(3);
        const base = compileKitchenGrid(id, [], blueprint.defaultMenu);
        expect(base.missingCrates).toEqual([]);
        for (const dishId of blueprint.defaultMenu) {
            const dish = getDish(dishId)!;
            expect(dish.tier, dishId).toBe(0);
            expect(dishCookableOn(dish, base, Object.values(blueprint.vessels)), dishId).toBe(true);
        }
    });

    it('has a sane service and star ladder', () => {
        const { seconds, stars, starDishes } = blueprint.service;
        expect(seconds).toBeGreaterThanOrEqual(BALANCE.restaurant.serviceSecondsMin);
        expect(seconds).toBeLessThanOrEqual(BALANCE.restaurant.serviceSecondsMax);
        for (const ladder of [stars, starDishes]) {
            expect(ladder).toHaveLength(3);
            expect([...ladder].sort((a, b) => a - b)).toEqual([...ladder]);
        }
    });

    it('keys its name in en, es and ja', () => {
        expect(blueprint.nameKey).toBe(`story.restaurant.blueprint.${id}`);
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8'));
            expect(typeof pack.story?.restaurant?.blueprint?.[id], `${lang}: ${id}`).toBe('string');
        }
    });
});

describe('blueprint unlocks (doc 45 §4.2)', () => {
    it('opens the Open Kitchen and the Diner at tier 0, the Split Kitchen at café level 3 and the Terrace at 5', () => {
        expect(Object.fromEntries(BLUEPRINTS.map(b => [b.id, b.unlockLevel]))).toEqual({
            open: 0,
            diner: 0,
            split: 3,
            terrace: 5,
        });
    });
});

/**
 * The room a player walks into (R21, playtest 2026-09-24: "the restaurant
 * being split by a horizontal wall across the whole building seems weird").
 * The default reads as ONE room: no inside walls, the kitchen along the back,
 * a pass that stops well short of either side wall, and the door in the
 * street wall.
 */
describe('the default room (R21)', () => {
    const open = BLUEPRINTS.find(b => b.id === DEFAULT_BLUEPRINT_ID)!;
    const kinds = blueprintKinds(open);
    const [w, h] = open.size;

    it('is the Open Kitchen, first in the lobby and unlocked from the start', () => {
        expect(DEFAULT_BLUEPRINT_ID).toBe('open');
        expect(BLUEPRINTS[0]).toBe(open);
        expect(open.unlockLevel).toBe(0);
    });

    it('has no wall inside its ring, and its door in the street (bottom) wall', () => {
        kinds.forEach((kind, c) => {
            const x = c % w;
            const y = Math.floor(c / w);
            const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
            if (!edge) expect(['wall', 'partition'], `${x},${y}`).not.toContain(kind);
        });
        expect(Math.floor(kinds.indexOf('door') / w)).toBe(h - 1);
    });

    it('never runs a solid line across the room: the pass leaves the floor open at both ends', () => {
        const interior = w - 2;
        for (let y = 2; y < h - 1; y++) {
            let run = 0;
            let longest = 0;
            for (let x = 1; x < w - 1; x++) {
                const kind = kinds[y * w + x];
                run = kind === 'floor' || kind === 'path' || kind === 'seat' ? 0 : run + 1;
                longest = Math.max(longest, run);
            }
            expect(longest, `row ${y}`).toBeLessThanOrEqual(interior / 2);
        }
    });
});
