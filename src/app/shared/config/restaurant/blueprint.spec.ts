import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../balance.config';
import { getDish } from '../recipes.config';
import {
    blueprintKinds,
    cellChebyshev,
    compileKitchenGrid,
    crateCount,
    isChefFloor,
} from '../../lib/kitchen/kitchen-grid';
import { dishCookableOn } from '../../lib/kitchen/kitchen-recipes';
import {
    BLUEPRINTS,
    BLUEPRINT_MAX_H,
    BLUEPRINT_MAX_W,
    CELL_KINDS,
} from './blueprints';

/**
 * The three launch layouts are PLAYABLE (doc 45 §4.2): every station can be
 * walked to from every chef spawn, every seat can be walked to from the
 * door, the customers' path never shares a cell with chef floor, and every
 * dish of the layout's quick-start menu can be cooked on it.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');
const ALL_APPLIANCES = ['second_stove', 'second_board'];

/** Chef floor reachable from `from`, 4-neighbour, over `.` cells. */
function chefFlood(kinds: readonly string[], w: number, from: number): Set<number> {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length > 0) {
        const at = queue.shift()!;
        for (const next of [at - w, at + 1, at + w, at - 1]) {
            if (next < 0 || next >= kinds.length || seen.has(next)) continue;
            if (Math.abs((next % w) - (at % w)) > 1) continue;
            if (!isChefFloor(kinds[next] as never)) continue;
            seen.add(next);
            queue.push(next);
        }
    }
    return seen;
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

    it('reaches every station from every chef spawn', () => {
        expect(grid.chefSpawns.length).toBe(BALANCE.restaurant.maxChefs);
        for (const spawn of grid.chefSpawns) {
            expect(isChefFloor(grid.kinds[spawn]), `${id} spawn ${spawn}`).toBe(true);
            const floor = chefFlood(grid.kinds, grid.w, spawn);
            for (const station of grid.stations) {
                const reachable = [...floor].some(c => cellChebyshev(grid, c, station.c) <= 1);
                expect(reachable, `${id}: ${station.kind} at ${station.c} from ${spawn}`).toBe(true);
            }
        }
    });

    it('seats every table from the door, and the customer path never touches chef floor', () => {
        for (const t of grid.tables) {
            const seats = grid.stations[t].seats;
            expect(seats.length, `${id} table ${grid.stations[t].c}`).toBeGreaterThanOrEqual(2);
            for (const seat of seats) expect(grid.route(grid.door, seat), `${id} seat ${seat}`).not.toBeNull();
        }
        for (const cell of grid.queue) {
            expect(grid.kinds[cell]).toBe('path');
            expect(grid.route(grid.door, cell)).not.toBeNull();
        }
        // A cell is chef floor or customer ground, never both — the path is
        // its own character, so this is a statement about the route cells.
        for (const t of grid.tables) {
            for (const seat of grid.stations[t].seats) {
                for (const cell of grid.route(grid.door, seat) ?? []) {
                    expect(['path', 'seat', 'door']).toContain(grid.kinds[cell]);
                }
            }
        }
        // Every seat belongs to exactly one table.
        const owners = new Map<number, number>();
        for (const t of grid.tables) for (const seat of grid.stations[t].seats) owners.set(seat, (owners.get(seat) ?? 0) + 1);
        expect([...owners.values()].every(n => n === 1)).toBe(true);
    });

    it('has what a service needs: a sink with a drying rack, a start rack, a bin, crates, a pot and a pan', () => {
        const kinds = new Set(grid.stations.map(s => s.kind));
        for (const kind of ['sink', 'rack', 'bin', 'crate', 'board', 'stove', 'press', 'counter', 'table'] as const) {
            expect(kinds.has(kind), `${id} has a ${kind}`).toBe(true);
        }
        expect(grid.dryingRack).toBeGreaterThanOrEqual(0);
        expect(grid.startRack).toBeGreaterThanOrEqual(0);
        const vessels = Object.values(blueprint.vessels);
        expect(vessels).toContain('pot');
        expect(vessels).toContain('pan');
        for (const at of Object.keys(blueprint.vessels)) {
            const [x, y] = at.split(',').map(Number);
            expect(['stove', 'stoveSlot']).toContain(blueprintKinds(blueprint)[y * grid.w + x]);
        }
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
    it('opens the Diner at tier 0, the Split Kitchen at café level 3 and the Terrace at 5', () => {
        expect(Object.fromEntries(BLUEPRINTS.map(b => [b.id, b.unlockLevel]))).toEqual({
            diner: 0,
            split: 3,
            terrace: 5,
        });
    });
});
