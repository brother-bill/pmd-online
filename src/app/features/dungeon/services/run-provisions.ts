import { InjectionToken } from '@angular/core';

/**
 * What a run takes with it from town: the café meal eaten before setting
 * out, and a night's sleep at home.
 *
 * The run spends each once, on its first floor. It does not know where they
 * are kept: the café and the town say so (`provideRunMeal()`,
 * `provideRunRest()` in `app.config.ts`). Without a provider there is nothing
 * to take, which is a run with no meal and no rest.
 */
export interface RunMeal {
    /** The dish eaten before this run, spent by the call; `null` with none. */
    takeMeal(): Promise<string | null>;
}
export interface RunRest {
    /** Whether the team slept at home, spent by the call. */
    takeRested(): Promise<boolean>;
}

export const RUN_MEAL = new InjectionToken<RunMeal>('RUN_MEAL', {
    providedIn: 'root',
    factory: () => ({ takeMeal: () => Promise.resolve(null) }),
});

export const RUN_REST = new InjectionToken<RunRest>('RUN_REST', {
    providedIn: 'root',
    factory: () => ({ takeRested: () => Promise.resolve(false) }),
});
