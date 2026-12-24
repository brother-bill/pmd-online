import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RECIPES, dishIngredients, getDish, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import { enText } from '../../../../../testing/en-pack';
import { initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';
import { emptyRestaurantRecord } from '../../lib/economy/restaurant-records';
import { CAFE_DISH_TABLE } from '../../../wiki/wiki.content';
import { pauseRecipesOf, recipeSections, recipeSteps, titleRecipesOf } from './restaurant-recipes.model';

const MENU = ['sitrus_sizzle', 'oran_stew'];
const stages = (id: string) => recipeSteps(getDish(id)!).map(step => step.stage);
const ids = (cards: readonly { id: string }[]) => cards.map(card => card.id);

describe('how a dish is made, a step per station', () => {
    it('makes Oran Stew: chop the apple, boil it with two Oran Berries, plate it', () => {
        const [board, pot, plate, ...rest] = recipeSteps(getDish('oran_stew')!);
        expect(rest).toEqual([]);
        expect(board).toMatchObject({ stage: 'board', ingredients: [{ item: 'apple_red', count: 1, chopped: false }] });
        expect(pot.stage).toBe('pot');
        expect(pot.ingredients).toMatchObject([
            { item: 'oran_berry', count: 2, chopped: false },
            { item: 'apple_red', count: 1, chopped: true },
        ]);
        expect(plate).toMatchObject({ stage: 'plate', ingredients: [] });
    });

    it('ends a pressed drink at the press, and puts loose ingredients on the plate', () => {
        expect(stages('dream_juice')).toEqual(['press']);
        expect(stages('wonder_parfait')).toEqual(['board', 'plate']);
        expect(recipeSteps(getDish('wonder_parfait')!)[1].ingredients).toMatchObject([
            { item: 'pecha_berry', chopped: true }, { item: 'rainbow_gummi', chopped: true }, { item: 'wonder_gummi', chopped: false },
        ]);
    });

    it('times a timed dish by this kitchen: its bands, then burnt, or never burnt', () => {
        const times = BALANCE.restaurant.doneness['steak'];
        const bands = recipeSteps(getDish('steak')!)[0].bands;
        expect(bands.map(band => band.seconds)).toEqual([...times.bandSeconds, times.burnSeconds]);
        expect(bands.map(band => enText(band.wordKey))).toEqual(['Rare', 'Medium', 'Well done', 'Burnt']);
        expect(recipeSteps(getDish('steak')!, 0)[0].bands).toHaveLength(3);
    });

    it('shows every ingredient of every dish, each on a labeled step', () => {
        for (const dish of RECIPES) {
            const steps = recipeSteps(dish);
            const shown = new Set(steps.flatMap(step => step.ingredients.map(food => food.item)));
            expect([...shown].sort(), dish.id).toEqual([...new Set(dishIngredients(dish).map(step => step.item))].sort());
            for (const step of steps) expect(enText(step.labelKey), dish.id).not.toBe(step.labelKey);
            expect(steps.some(step => step.bands.length > 0), dish.id).toBe(isTimedDish(dish));
        }
    });
});

describe('the page', () => {
    it('lists the same dishes as the wiki, at the same level and pay', () => {
        const sections = recipeSections(titleRecipesOf(emptyRestaurantRecord()));
        expect(sections.map(section => section.id)).toEqual(['unlocked', 'locked']);
        const cards = sections.flatMap(section => section.cards);
        expect(cards.map(card => enText(card.nameKey))).toEqual(CAFE_DISH_TABLE.rows.map(row => row[0]));
        expect(cards.map(card => [String(card.opensAt ?? 0), `${card.pay} P`])).toEqual(CAFE_DISH_TABLE.rows.map(row => [row[1], row[5]]));
    });

    it('leads with the saved run\'s menu from the title card', () => {
        const run = { runId: 'rn1', day: 4, menu: MENU } as RestaurantCheckpoint;
        const [first, others] = recipeSections(titleRecipesOf({ ...emptyRestaurantRecord(), runs: [run] }));
        expect(first.headingKey).toBe('story.restaurant.recipes.savedRun');
        expect(ids(first.cards)).toEqual(MENU);
        expect(others.headingKey).toBe('story.restaurant.recipes.others');
        for (const id of MENU) expect(ids(others.cards)).not.toContain(id);
    });

    it('leads with today\'s menu from the pause, open whatever this café has unlocked', () => {
        const menu = ['wonder_parfait', 'steak'];
        const state = initKitchen({ seed: 3, blueprintId: 'diner', menu, chefs: [{ peer: 'aaa', species: 'Pikachu' }] });
        const [first] = recipeSections(pauseRecipesOf(state, emptyRestaurantRecord()));
        expect(first.headingKey).toBe('story.restaurant.recipes.today');
        expect(first.cards.map(card => [card.id, card.opensAt])).toEqual([['wonder_parfait', null], ['steak', null]]);
    });

    it('leads on day 1 with what day 1 cooks, not with the run\'s whole menu', () => {
        let state = initKitchen({ seed: 3, blueprintId: 'diner', menu: MENU, chefs: [{ peer: 'aaa', species: 'Pikachu' }], run: { dishes: MENU } });
        for (let i = 0; i < 200 && !state.run?.today; i++) state = stepKitchen(state, []);
        const [first, others] = recipeSections(pauseRecipesOf(state, emptyRestaurantRecord()));
        expect(ids(first.cards)).toEqual(['steak']);
        expect(ids(others.cards)).toEqual(expect.arrayContaining(MENU));
    });

    it('times the steak by the paused kitchen\'s burn assist', () => {
        const state = initKitchen({ seed: 3, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'aaa', species: 'Pikachu' }] });
        const off = BALANCE.restaurant.assist.burn.indexOf(0 as never);
        expect(off).toBeGreaterThanOrEqual(0);
        const data = pauseRecipesOf({ ...state, assists: { ...state.assists, burn: off as never } }, emptyRestaurantRecord());
        expect(recipeSections(data)[0].cards[0].steps[0].bands.map(band => enText(band.wordKey))).not.toContain('Burnt');
    });
});
