import { getBlueprint } from '../../config/restaurant/blueprints';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';

/**
 * The café's title card (doc 45 §13.1, §16.5): what walking in offers. Pure
 * over the save's newest checkpoint, so the card's *Continue — Day N* is
 * exactly the run the scene would load.
 */

export type RestaurantTitleChoice = 'new' | 'continue' | 'together' | 'weekly' | 'recipes' | 'juiceBar' | 'records' | 'settings';

export interface RestaurantTitleData {
    /** The newest checkpoint's day to play next, or null with nothing to continue. */
    continueDay: number | null;
    /** Its layout's name key, for the button's second line. */
    continueLayoutKey: string | null;
    /** The first visit: Spinda has not had her tutorial shift yet. */
    firstVisit: boolean;
    /**
     * Poké Spinda holds for the run *Continue* picks up (§16.4): its days'
     * banked shares, paid when that run ends. 0 or absent with none.
     */
    continueHeld?: number;
}

export interface RestaurantTitleOption {
    choice: RestaurantTitleChoice;
    labelKey: string;
    params?: Record<string, string | number>;
    /** A second line under the label (the continued run's layout). */
    detailKey?: string;
    /** A third line: what the continued run has banked and not paid yet (§16.4). */
    noteKey?: string;
    noteParams?: Record<string, string | number>;
}

export function titleDataOf(
    runs: readonly RestaurantCheckpoint[] | undefined,
    tutorialDone: boolean,
    held = 0,
): RestaurantTitleData {
    const newest = runs?.[0];
    return {
        continueDay: newest ? newest.day : null,
        continueLayoutKey: newest ? getBlueprint(newest.blueprintId)?.nameKey ?? null : null,
        firstVisit: !tutorialDone,
        continueHeld: newest ? held : 0,
    };
}

/**
 * The card's rows, top to bottom. *Continue* leads when there is a run to
 * continue — it is what a returning player came back for — and is absent,
 * not disabled, when there is none. The Juice Bar (owner 2026-12-09,
 * #6030, option B) sits above Records: it is not cooking, so it is never
 * the lead row and the kitchen's first-visit tutorial does not gate it.
 * The Weekly Shift (doc 45 §20) is cooking, so it is there only once
 * Spinda's tutorial shift has been worked. Recipes (Discord 2026-12-24)
 * closes the cooking rows, and is there from the first visit.
 */
export function titleOptions(data: RestaurantTitleData): RestaurantTitleOption[] {
    const rows: RestaurantTitleOption[] = [];
    if (data.continueDay !== null) {
        rows.push({
            choice: 'continue',
            labelKey: 'story.restaurant.title.continue',
            params: { day: data.continueDay },
            detailKey: data.continueLayoutKey ?? undefined,
            ...(data.continueHeld
                ? { noteKey: 'story.restaurant.title.held', noteParams: { money: data.continueHeld } }
                : {}),
        });
    }
    rows.push(
        { choice: 'new', labelKey: data.firstVisit ? 'story.restaurant.title.firstShift' : 'story.restaurant.title.newRun' },
        { choice: 'together', labelKey: 'story.restaurant.title.together' },
        ...(data.firstVisit ? [] : [{ choice: 'weekly' as const, labelKey: 'story.restaurant.weekly.title' }]),
        { choice: 'recipes', labelKey: 'story.restaurant.recipes.title' },
        { choice: 'juiceBar', labelKey: 'story.restaurant.title.juiceBar' },
        { choice: 'records', labelKey: 'story.restaurant.title.records' },
        { choice: 'settings', labelKey: 'story.restaurant.title.settings' },
    );
    return rows;
}
