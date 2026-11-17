import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileKitchenGrid } from '../../../features/restaurant/lib/kitchen/kitchen-grid';
import {
    dishCookableOn,
    dishFor,
    dishKeys,
    dishMinWorkSeconds,
    dishStations,
    plateFits,
    vesselFits,
} from '../../../features/restaurant/lib/kitchen/kitchen-recipes';
import { BALANCE } from '../balance.config';
import { getItemDef } from '../item-registry';
import {
    KITCHEN_INGREDIENTS,
    RECIPES,
    dishIngredients,
    dishTexture,
    getDish,
    ingredientName,
    isCookedStep,
    isKitchenIngredient,
    isTimedDish,
} from './recipes.config';
import { BLUEPRINTS } from '../../../features/restaurant/config/restaurant/blueprints';

/**
 * The dish catalogue (doc 45 §2.5): the eleven launch dishes and the two
 * timed pan dishes, every ingredient a real `item-registry.ts` row or one of
 * the kitchen's own, every dish cookable on at least one launch layout, and
 * every name keyed in all three language packs.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');

describe('recipes.config', () => {
    it('ships the eleven launch dishes and the two timed ones, with unique ids and keys', () => {
        expect(RECIPES).toHaveLength(13);
        expect(new Set(RECIPES.map(d => d.id)).size).toBe(13);
        expect(RECIPES.filter(isTimedDish).map(d => d.id)).toEqual(['steak', 'hotcakes']);
        for (const dish of RECIPES) {
            expect(dish.nameKey).toBe(`story.restaurant.dish.${dish.id}`);
            expect(getDish(dish.id)).toBe(dish);
        }
    });

    it('names only ingredients the item registry already has, or the kitchen\'s own', () => {
        for (const dish of RECIPES) {
            for (const step of dishIngredients(dish)) {
                expect(getItemDef(step.item) !== undefined || isKitchenIngredient(step.item), `${dish.id}: ${step.item}`).toBe(true);
            }
        }
        // The kitchen's own are never a bag item: no registry row shares an id.
        for (const id of Object.keys(KITCHEN_INGREDIENTS)) expect(getItemDef(id), id).toBeUndefined();
        expect(ingredientName('steak')).toBe('Steak');
        expect(ingredientName('apple_red')).toBe('Apple');
    });

    it('makes every timed dish the template: one ingredient into a pan, three bands, a row of seconds', () => {
        const rows = BALANCE.restaurant.doneness;
        for (const dish of RECIPES.filter(isTimedDish)) {
            expect(dish.components, dish.id).toHaveLength(1);
            const component = dish.components[0];
            expect(isCookedStep(component) && component.vessel, dish.id).toBe('pan');
            expect(isCookedStep(component) && component.of.length, dish.id).toBe(1);
            expect(dishIngredients(dish).every(step => step.via.length === 0), `${dish.id}: no chopping`).toBe(true);
            expect(dish.doneness).toHaveLength(3);
            const row = rows[dish.id];
            expect(row, `${dish.id}: BALANCE.restaurant.doneness`).toBeDefined();
            const [rare, medium, well] = row.bandSeconds;
            expect(0 < rare && rare < medium && medium < well && well < row.burnSeconds, dish.id).toBe(true);
            // Each band is wide enough to walk to the pan and plate it in.
            expect(Math.min(medium - rare, well - medium, row.burnSeconds - well), dish.id).toBeGreaterThanOrEqual(4);
        }
        // …and no orphan rows of numbers.
        for (const id of Object.keys(rows)) expect(isTimedDish(getDish(id)), id).toBe(true);
    });

    it("gives every dish its own icon, never an ingredient's", () => {
        // The CDN names them by the dish id in Pascal_Snake; `audit:items`
        // HEAD-checks each one.
        expect(dishTexture(getDish('apple_slices')!)).toBe('Dish_Apple_Slices.None');
        expect(dishTexture(getDish('wonder_parfait')!)).toBe('Dish_Wonder_Parfait.None');
        const textured = RECIPES.filter(dish => !dish.drawn);
        const textures = textured.map(dishTexture);
        expect(new Set(textures).size).toBe(textured.length);
        for (const texture of textures) expect(texture).toMatch(/^Dish_[A-Z][a-z]+(_[A-Z][a-z]+)*\.None$/);
        // The timed dishes have no CDN icon yet (the café art redo): nothing asks for one.
        for (const dish of RECIPES.filter(dish => dish.drawn)) expect(dishTexture(dish), dish.id).toBeNull();
    });

    it('serves press dishes in a bottle and everything else on a plate', () => {
        for (const dish of RECIPES) {
            const pressed = dish.components.some(c => isCookedStep(c) && c.vessel === 'press');
            expect(dish.served).toBe(pressed ? 'bottle' : 'plate');
            if (pressed) expect(dish.components).toHaveLength(1);
        }
    });

    it('matches the §2.5 table: stations, pay and tier', () => {
        const table: Record<string, [string[], number, number]> = {
            apple_slices: [['board'], 20, 0],
            oran_stew: [['board', 'stove'], 45, 0],
            sitrus_sizzle: [['board', 'stove'], 35, 0],
            dream_juice: [['press'], 30, 0],
            gummi_salad: [['board'], 35, 1],
            cheri_chili: [['board', 'stove'], 55, 1],
            blaze_fritter: [['board', 'stove'], 55, 1],
            aspear_sorbet: [['board'], 40, 1],
            leppa_smoothie: [['press'], 40, 2],
            lum_soup: [['stove'], 60, 2],
            wonder_parfait: [['board'], 80, 3],
            steak: [['stove'], 40, 0],
            hotcakes: [['stove'], 35, 0],
        };
        for (const dish of RECIPES) {
            const [stations, pay, tier] = table[dish.id];
            expect(dishStations(dish).sort(), dish.id).toEqual(stations);
            expect(dish.basePay).toBe(pay);
            expect(dish.tier).toBe(tier);
        }
    });

    it('is cookable, every dish, on at least one launch layout (and the tier-0 set on the Diner)', () => {
        for (const dish of RECIPES) {
            const layouts = BLUEPRINTS.filter(blueprint => {
                const grid = compileKitchenGrid(blueprint.id, ['second_stove', 'second_board'], [dish.id]);
                return dishCookableOn(dish, grid, Object.values(blueprint.vessels));
            });
            expect(layouts.length, dish.id).toBeGreaterThan(0);
        }
        const tier0 = RECIPES.filter(d => d.tier === 0);
        const diner = compileKitchenGrid('diner', [], tier0.map(d => d.id));
        expect(diner.missingCrates).toEqual([]);
        const vessels = Object.values(BLUEPRINTS.find(b => b.id === 'diner')!.vessels);
        for (const dish of tier0) expect(dishCookableOn(dish, diner, vessels), dish.id).toBe(true);
    });

    it('recognises every finished dish, and only as itself', () => {
        const menu = RECIPES.map(d => d.id);
        for (const dish of RECIPES) {
            expect(dishFor(menu, dish.served, dishKeys(dish))).toBe(dish.id);
        }
    });

    it('judges the menu prefix: partial plates and pots that could still become a menu dish', () => {
        const menu = ['oran_stew', 'wonder_parfait'];
        expect(plateFits(menu, ['pecha_berry>chop'])).toBe(true);
        expect(plateFits(menu, ['pecha_berry>chop', 'wonder_gummi'])).toBe(true);
        expect(plateFits(menu, ['pecha_berry'])).toBe(false);
        expect(plateFits(menu, ['wonder_gummi', 'wonder_gummi'])).toBe(false);
        expect(vesselFits(menu, 'pot', ['oran_berry', 'oran_berry'])).toBe(true);
        expect(vesselFits(menu, 'pot', ['oran_berry', 'oran_berry', 'oran_berry'])).toBe(false);
        expect(vesselFits(menu, 'pan', ['oran_berry'])).toBe(false);
    });

    it('estimates a positive minimum work time for every dish', () => {
        for (const dish of RECIPES) expect(dishMinWorkSeconds(dish)).toBeGreaterThan(0);
        expect(dishMinWorkSeconds(getDish('apple_slices')!)).toBe(1.5);
        expect(dishMinWorkSeconds(getDish('oran_stew')!)).toBe(1.5 + 16);
    });

    it('keys every dish name in en, es and ja', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8'));
            for (const dish of RECIPES) {
                expect(typeof pack.story?.restaurant?.dish?.[dish.id], `${lang}: ${dish.id}`).toBe('string');
            }
        }
    });
});
