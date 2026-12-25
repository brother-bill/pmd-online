import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { dayDishes } from '../../config/restaurant/days.config';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { lostLimit, runDay } from '../../lib/kitchen/kitchen-run';
import type { RestaurantPayout } from '../../lib/economy/restaurant-records';

/**
 * What the results dialog shows (doc 45 §1.4, as §13.2 turns it into a DAY
 * result) — derived from the machine's final state and the payout the
 * records service actually made, so the dialog never recomputes a number.
 */

export type RestaurantResultsMode = 'service' | 'run' | 'tutorial' | 'weekly';

/** How the dialog closes: back to the lobby / on to planning, or out of the door. */
export type RestaurantResultsChoice = 'continue' | 'leave';

export interface RestaurantResultsData {
    mode: RestaurantResultsMode;
    summary: RestaurantResultsSummary;
    payout: RestaurantPayout;
    /** Continue drives the run on for everyone — only the host's does. */
    host: boolean;
}

export interface RestaurantResultsSummary {
    blueprintKey: string;
    /** Served per dish: what the day had on order, in menu order with zero rows kept (a dish nobody ordered says so), then anything else served. */
    dishes: { id: string; nameKey: string; count: number }[];
    served: number;
    lost: number;
    burnt: number;
    /** `×1.4`. */
    bestCombo: string;
    tips: number;
    takings: number;
    stars: number;
    chefs: number;
    run: RestaurantResultsRun | null;
}

export interface RestaurantResultsRun {
    day: number;
    titleKey: string;
    limit: number;
    status: 'on' | 'lost' | 'complete' | 'retired';
    /** Tomorrow's day and its title — the line that makes planning planning. */
    tomorrow: { day: number; titleKey: string } | null;
}

/**
 * The day's dishes, not the run's menu: day 1 serves steaks, which are on no
 * menu, and nothing of the three dishes that are (`dayDishes`).
 */
function servedDishes(state: KitchenState): string[] {
    const onOrder = state.run ? dayDishes(runDay(state.run), state.menu) : state.menu;
    const extra = Object.keys(state.score.perDish).filter(id => state.score.perDish[id] > 0 && !onOrder.includes(id));
    return [...onOrder, ...extra];
}

export function resultsSummary(state: KitchenState, blueprintKey: string): RestaurantResultsSummary {
    const combo = Math.max(10, state.score.bestCombo);
    const run = state.run;
    let runRow: RestaurantResultsRun | null = null;
    if (run) {
        const today = runDay(run);
        const nextDay = run.day + 1;
        runRow = {
            day: run.day,
            titleKey: today.titleKey,
            limit: lostLimit(state.chefs.length),
            status: run.status,
            tomorrow:
                run.status === 'on'
                    ? { day: nextDay, titleKey: runDay({ ...run, day: nextDay }).titleKey }
                    : null,
        };
    }
    return {
        blueprintKey,
        dishes: servedDishes(state).map(id => ({
            id,
            nameKey: getDish(id)?.nameKey ?? id,
            count: state.score.perDish[id] ?? 0,
        })),
        served: state.score.served,
        lost: state.score.lost,
        burnt: state.score.burnt,
        bestCombo: `×${Math.floor(combo / 10)}.${combo % 10}`,
        tips: state.score.tips,
        takings: state.score.takings,
        stars: state.score.stars,
        chefs: state.chefs.length,
        run: runRow,
    };
}
