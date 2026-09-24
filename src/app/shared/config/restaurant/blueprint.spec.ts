import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../balance.config';
import { getDish } from '../recipes.config';
import { blueprintKinds, compileKitchenGrid, crateCount } from '../../lib/kitchen/kitchen-grid';
import { layoutOf, validateLayout } from '../../lib/kitchen/kitchen-layout';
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
 * path never shares a cell with chef floor, and every dish of the layout's
 * quick-start menu can be cooked on it.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');
const ALL_APPLIANCES = ['second_stove', 'second_board'];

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

    it('keeps customers and chefs apart: every route is path, seat or door', () => {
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
