import { describe, expect, it } from 'vitest';
import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDish, isTimedDish } from '../../../shared/config/cafe/recipes.config';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { KitchenBot } from '../lib/kitchen/kitchen-bot';
import { compileKitchenGrid } from '../lib/kitchen/kitchen-grid';
import { layoutOf } from '../lib/kitchen/kitchen-layout';
import { validateLayout } from '../lib/kitchen/kitchen-layout-validator';
import { NO_ASSISTS, initKitchen, stepKitchen } from '../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import { dishCookableOn } from '../lib/kitchen/kitchen-recipes';
import { UPGRADE_IDS } from '../lib/kitchen/kitchen-run';
import { weeklyShiftSetup } from '../lib/kitchen/weekly-shift';
import { BLUEPRINTS, getBlueprint } from './restaurant/blueprints';
import { WEEKLY_SHIFTS, weeklyShiftFor } from './weekly-shift.config';

/**
 * The Weekly Shift's rotation (doc 45 §20.2): every row is a service its
 * layout can cook, and a week is a pure function of its key.
 */

const CHEF = { peer: 'me', species: 'Pikachu' };
/** Upgrades a run places on the floor (§15.1): a one-day service has no planning to place them in. */
const PLACED = ['serving_hatch', 'call_bell', 'mop', 'extra_table', 'extra_counter'];
/** One rotation of weeks, so each row is dealt once with a seed it will really play. */
const WEEKS = Array.from({ length: WEEKLY_SHIFTS.length }, (_, i) => `2027-W${String(i + 1).padStart(2, '0')}`);
const ROWS = WEEKS.map(week => weeklyShiftFor(week)!).map(shift => [shift.id, shift] as const);

describe('the Weekly Shift rotation', () => {
    it('deals every row once in a rotation, on every layout, under ids of their own', () => {
        expect(ROWS.map(([id]) => id).sort()).toEqual(WEEKLY_SHIFTS.map(row => row.id).sort());
        expect(new Set(ROWS.map(([id]) => id)).size).toBe(WEEKLY_SHIFTS.length);
        expect(new Set(WEEKLY_SHIFTS.map(row => row.blueprintId))).toEqual(new Set(BLUEPRINTS.map(b => b.id)));
    });

    it.each(ROWS)('%s can be cooked on its layout, with its upgrades in', (_id, shift) => {
        const blueprint = getBlueprint(shift.blueprintId)!;
        expect(validateLayout(blueprint, layoutOf(blueprint), shift.menu, shift.upgrades).errors).toEqual([]);
        const grid = compileKitchenGrid(shift.blueprintId, shift.upgrades, shift.menu);
        for (const id of shift.menu) {
            expect(dishCookableOn(getDish(id)!, grid, Object.values(blueprint.vessels)), id).toBe(true);
        }
    });

    it.each(ROWS)('%s keeps the authoring rules', (_id, shift) => {
        expect(shift.menu.length).toBeGreaterThanOrEqual(BALANCE.restaurantLobby.menuMin);
        expect(shift.menu.length).toBeLessThanOrEqual(BALANCE.restaurantLobby.menuMax);
        expect(new Set(shift.menu).size).toBe(shift.menu.length);
        expect(shift.menu.filter(id => isTimedDish(getDish(id)))).toEqual([]);
        expect(shift.menu).toContain(shift.special);
        for (const id of shift.upgrades) expect(UPGRADE_IDS).toContain(id);
        expect(shift.upgrades.filter(id => PLACED.includes(id))).toEqual([]);
        const townsfolk = new Set(Object.values(DUNGEON_SPAWN_TABLES).flatMap(table => table.map(entry => entry.species)));
        expect(shift.species.filter(species => !townsfolk.has(species))).toEqual([]);
        expect(shift.species.length).toBeGreaterThanOrEqual(BALANCE.restaurant.maxSpeciesPerService);
    });

    it.each(ROWS)('%s is really cooked: the solo bot serves most of the week’s own customers', (_id, shift) => {
        const bot = new KitchenBot();
        let s: KitchenState = initKitchen(weeklyShiftSetup(shift, CHEF, NO_ASSISTS));
        expect(s.special).toBe(shift.special);
        while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
        expect(s.score.served).toBeGreaterThan(s.score.lost);
        expect(s.score.takings).toBeGreaterThan(0);
    });
});

describe('weeklyShiftFor', () => {
    it('gives the same week the same setup, whoever cooks it', () => {
        const a = weeklyShiftSetup(weeklyShiftFor('2026-W52')!, CHEF, NO_ASSISTS);
        const b = weeklyShiftSetup(weeklyShiftFor('2026-W52')!, CHEF, NO_ASSISTS);
        expect(b).toEqual(a);
        expect(initKitchen(b)).toEqual(initKitchen(a));
        expect(a.seed).toBe(hashString('2026-W52'));
        const other = initKitchen(weeklyShiftSetup(weeklyShiftFor('2026-W52')!, { peer: 'you', species: 'Eevee' }, NO_ASSISTS));
        expect(other.schedule).toEqual(initKitchen(a).schedule);
    });

    it('gives a new week a new one, across a year’s end too', () => {
        const weeks = ['2026-W51', '2026-W52', '2026-W53', '2027-W01', '2027-W02'].map(week => weeklyShiftFor(week)!);
        expect(new Set(weeks.map(shift => shift.seed)).size).toBe(weeks.length);
        weeks.slice(1).forEach((shift, i) => expect(shift.id).not.toBe(weeks[i].id));
    });

    it('has no shift for a key that is not a week', () => {
        for (const key of ['', '2026-12-23', '2026-W54', '2025-W53']) expect(weeklyShiftFor(key), key).toBeNull();
    });
});

describe('weeklyShiftSetup', () => {
    it('is one chef’s one-day service, with only the assists the player’s own', () => {
        const assists = { patience: 2, speed: 1, burn: 1 };
        const setup = weeklyShiftSetup(weeklyShiftFor('2026-W52')!, CHEF, assists);
        expect(setup.run).toBeUndefined();
        expect(setup.chefs).toEqual([CHEF]);
        expect(setup.assists).toEqual(assists);
        expect({ ...setup, assists: NO_ASSISTS }).toEqual(weeklyShiftSetup(weeklyShiftFor('2026-W52')!, CHEF, NO_ASSISTS));
    });
});
