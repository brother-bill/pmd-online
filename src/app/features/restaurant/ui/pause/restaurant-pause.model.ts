import type { KitchenState } from '../../lib/kitchen/kitchen-machine';

/**
 * Solo pause (doc 45 §12, §16.5): Resume / Recipes / Settings / Restart
 * the day / Save & leave. Pause is a RUNNER flag, never a machine field — the scene
 * stops producing ticks, so nothing here touches the state.
 */

export type RestaurantPauseChoice = 'resume' | 'recipes' | 'settings' | 'restart' | 'leave';

export interface RestaurantPauseData {
    /** "Day 4 — The Critic", or the one-day service's layout — the card's subtitle key + params. */
    day: number | null;
    dayTitleKey: string | null;
    /** A day is being served — so there is a day to restart. */
    canRestart: boolean;
    /** The run has a checkpoint to leave on (§13.4); a one-day service or day 1 mid-service has none. */
    saved: boolean;
    /** The day a checkpoint resumes at. */
    savedDay: number | null;
}

export interface RestaurantPauseOption {
    choice: RestaurantPauseChoice;
    labelKey: string;
}

export function pauseDataOf(state: KitchenState, savedDay: number | null): RestaurantPauseData {
    const serving = state.phase === 'countdown' || state.phase === 'service' || state.phase === 'lastOrders';
    const run = state.run;
    return {
        day: run ? run.day : null,
        dayTitleKey: run ? `story.restaurant.day.${run.day}.title` : null,
        canRestart: serving,
        saved: savedDay !== null,
        savedDay,
    };
}

export function pauseOptions(data: RestaurantPauseData): RestaurantPauseOption[] {
    const rows: RestaurantPauseOption[] = [
        { choice: 'resume', labelKey: 'story.restaurant.pause.resume' },
        { choice: 'recipes', labelKey: 'story.restaurant.recipes.title' },
        { choice: 'settings', labelKey: 'story.restaurant.pause.settings' },
    ];
    if (data.canRestart) rows.push({ choice: 'restart', labelKey: 'story.restaurant.pause.restart' });
    rows.push({ choice: 'leave', labelKey: data.saved ? 'story.restaurant.pause.saveLeave' : 'story.restaurant.pause.leave' });
    return rows;
}

/** The confirm a destructive choice asks first (§16.5: `DialogService.confirm()`), as keys. */
export function pauseConfirmOf(
    choice: 'restart' | 'leave',
    data: RestaurantPauseData,
): { titleKey: string; bodyKey: string; params: Record<string, string | number>; confirmKey: string } {
    if (choice === 'restart') {
        return {
            titleKey: 'story.restaurant.pause.restartTitle',
            bodyKey: 'story.restaurant.pause.restartBody',
            params: { day: data.day ?? 1 },
            confirmKey: 'story.restaurant.pause.restartYes',
        };
    }
    return data.saved
        ? {
              titleKey: 'story.restaurant.pause.leaveTitle',
              bodyKey: 'story.restaurant.pause.leaveSavedBody',
              params: { day: data.savedDay ?? 1 },
              confirmKey: 'story.restaurant.pause.leaveYes',
          }
        : {
              titleKey: 'story.restaurant.pause.leaveTitle',
              bodyKey: 'story.restaurant.pause.leaveUnsavedBody',
              params: {},
              confirmKey: 'story.restaurant.pause.leaveYes',
          };
}
