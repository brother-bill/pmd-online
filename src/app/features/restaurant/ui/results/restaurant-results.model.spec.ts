import { NO_ASSISTS, initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { resultsSummary } from './restaurant-results.model';

/** The day results' dish list: what the day had on order, not the run's menu. */
describe('resultsSummary: the dishes', () => {
    const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

    function kitchen(run: boolean): KitchenState {
        return initKitchen({
            seed: 1,
            blueprintId: 'diner',
            menu: MENU,
            chefs: [{ peer: 'aaa', species: 'Pikachu' }],
            assists: { ...NO_ASSISTS },
            ...(run ? { run: { dishes: MENU } } : {}),
        });
    }
    const listed = (state: KitchenState) =>
        resultsSummary(state, 'story.restaurant.blueprint.diner').dishes.map(row => `${row.id} ${row.count}`);

    it('day 1 lists the steaks it served, and none of the menu it never cooked', () => {
        const state = kitchen(true);
        state.score.perDish = { steak: 5 };
        expect(listed(state)).toEqual(['steak 5']);
    });

    it('a dish on order that nobody asked for keeps its zero row', () => {
        const state = kitchen(true);
        expect(listed(state)).toEqual(['steak 0']);
        const service = kitchen(false);
        service.score.perDish = { oran_stew: 2 };
        expect(listed(service)).toEqual(['apple_slices 0', 'oran_stew 2', 'sitrus_sizzle 0']);
    });

    it('a dish served off the menu is listed after it', () => {
        const state = kitchen(false);
        state.score.perDish = { cheri_chili: 1, apple_slices: 3 };
        expect(listed(state)).toEqual(['apple_slices 3', 'oran_stew 0', 'sitrus_sizzle 0', 'cheri_chili 1']);
    });
});
