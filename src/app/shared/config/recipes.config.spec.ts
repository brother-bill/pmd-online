import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileKitchenGrid } from '../lib/kitchen/kitchen-grid';
import {
    dishCookableOn,
    dishFor,
    dishKeys,
    dishMinWorkSeconds,
    dishStations,
    plateFits,
    vesselFits,
} from '../lib/kitchen/kitchen-recipes';
import { getItemDef } from './item-registry';
import { RECIPES, dishIngredients, dishTexture, getDish, isCookedStep } from './recipes.config';
import { BLUEPRINTS } from './restaurant/blueprints';

/**
 * The dish catalogue (doc 45 §2.5): eleven dishes, every ingredient a real
 * `item-registry.ts` row, every dish cookable on at least one launch layout,
 * and every name keyed in all three language packs.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');

describe('recipes.config', () => {
    it('ships the eleven launch dishes with unique ids and keys', () => {
        expect(RECIPES).toHaveLength(11);
        expect(new Set(RECIPES.map(d => d.id)).size).toBe(11);
        for (const dish of RECIPES) {
            expect(dish.nameKey).toBe(`story.restaurant.dish.${dish.id}`);
            expect(getDish(dish.id)).toBe(dish);
        }
    });

    it('names only ingredients the item registry already has', () => {
        for (const dish of RECIPES) {
            for (const step of dishIngredients(dish)) expect(getItemDef(step.item), `${dish.id}: ${step.item}`).toBeDefined();
        }
    });

    it("gives every dish its own icon, never an ingredient's", () => {
        // The CDN names them by the dish id in Pascal_Snake; `audit:items`
        // HEAD-checks each one.
        expect(dishTexture(getDish('apple_slices')!)).toBe('Dish_Apple_Slices.None');
        expect(dishTexture(getDish('wonder_parfait')!)).toBe('Dish_Wonder_Parfait.None');
        const textures = RECIPES.map(dishTexture);
        expect(new Set(textures).size).toBe(RECIPES.length);
        for (const texture of textures) expect(texture).toMatch(/^Dish_[A-Z][a-z]+(_[A-Z][a-z]+)*\.None$/);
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
