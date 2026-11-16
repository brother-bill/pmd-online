import { botWonCheckpoint } from './kitchen-bot';
import type { KitchenSetup } from './kitchen-machine';
import { initKitchen } from './kitchen-machine';
import type { RestaurantCheckpoint } from './kitchen-run';
import { runIdOf } from './kitchen-run';

/**
 * `botWonCheckpoint` — the planted run the two-client probe continues when
 * its bots lose day 1 over a slow link (`__pmdTestApi.restaurantPlantRun`).
 * What it must never do is buy the day: the checkpoint is exactly the one a
 * day the bot won saves, and continuing it is the same day 2.
 *
 * Every call plays a whole day tick by tick (~120 ms here, many seconds on a
 * loaded CI runner), so the planted run is played ONCE and shared, and no
 * test plays more than one day: a test that played two timed out on CI.
 */

const CHEFS = [
    { peer: 'aaa', species: 'Charmander' },
    { peer: 'bbb', species: 'Piplup' },
];

/** The probe's card: the tier-0 menu under Relaxed patience, two chefs, a run. */
const CARD: KitchenSetup = {
    seed: 0,
    blueprintId: 'diner',
    menu: ['apple_slices', 'dream_juice', 'sitrus_sizzle'],
    chefs: CHEFS,
    assists: { patience: 3, speed: 0, burn: 0 },
    species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
    run: {
        dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
        playlist: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10'],
    },
};

const META = { savedAt: 1_790_000_000_000, palette: { tileset: 'tiny_woods', variant: 'a' } };
const SEEDS = [11, 12, 13];

let planted: RestaurantCheckpoint | null | undefined;
/** The run `SEEDS` plant, played on first use. */
function plantedRun(): RestaurantCheckpoint {
    if (planted === undefined) planted = botWonCheckpoint(CARD, META, SEEDS);
    expect(planted).not.toBeNull();
    return planted!;
}

describe('botWonCheckpoint', () => {
    it('keeps the day-2 checkpoint of a day 1 the crew won, and nothing it did not earn', () => {
        const cp = plantedRun();
        expect(cp.day).toBe(2);
        expect(SEEDS.map(runIdOf)).toContain(cp.runId);
        expect(cp.ledger).toHaveLength(1);
        const [day1] = cp.ledger;
        expect(day1.day).toBe(1);
        expect(day1.stars).toBeGreaterThan(0);
        // The till is day 1's takings, and nothing was bought or moved.
        expect(cp.till).toBe(day1.takings);
        expect(cp.upgrades).toEqual([]);
        expect(cp.menu).toEqual(CARD.menu);
        expect(cp.assists).toEqual(CARD.assists);
        expect(cp.cooks.map(cook => cook.peer)).toEqual(['aaa', 'bbb']);
    });

    it('is a function of its arguments — the same seeds plant the same run', () => {
        expect(botWonCheckpoint(CARD, META, SEEDS)).toEqual(plantedRun());
    });

    it('continues as that run: the party lands in its day-2 planning with the till it earned', () => {
        const cp = plantedRun();
        const s = initKitchen({ ...CARD, seed: 99, resume: cp });
        expect(s.phase).toBe('planning');
        expect(s.run?.id).toBe(cp.runId);
        expect(s.run?.day).toBe(2);
        expect(s.run?.till).toBe(cp.till);
        expect(s.chefs.map(chef => chef.peer)).toEqual(['aaa', 'bbb']);
    });

    it('plays a day rather than loading one, and plants nothing for a one-day service or no seed', () => {
        const cp = plantedRun();
        const stale = { ...cp, runId: runIdOf(4242), day: 7 };
        expect(botWonCheckpoint({ ...CARD, resume: stale }, META, SEEDS)).toEqual(cp);
        expect(botWonCheckpoint({ ...CARD, run: undefined }, META, [11])).toBeNull();
        expect(botWonCheckpoint(CARD, META, [])).toBeNull();
    });
});
