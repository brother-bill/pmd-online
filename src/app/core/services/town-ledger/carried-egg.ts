import { InjectionToken } from '@angular/core';

/** The waiting Egg a run carries, as the walk needs it (doc 91 §2.2). */
export interface EggWalk {
    /** The Egg's grant id, which `addSteps` names. */
    id: string;
    /** Steps walked so far. */
    steps: number;
    /** Steps it needs (`BALANCE.eggs.hatchSteps`). */
    goal: number;
}

/**
 * What the dungeon sees of the player's Egg (doc 91 §2.2, §8): the steps a
 * run walks with it in the bag.
 *
 * The dungeon comes before the town in `FEATURE_ORDER`, so it cannot import
 * the egg service. It asks through this token, which the town fills
 * (`provideCarriedEgg()` in `app.config.ts`). Without a provider there is no
 * Egg, which is a run that walks none.
 */
export interface CarriedEgg {
    /**
     * The waiting Egg, read as being in the bag. Ask only while the run's bag
     * holds an `egg` item: that item is what says the Egg is there.
     */
    walking(): Promise<EggWalk | null>;
    /**
     * Add `steps` dungeon steps to the waiting Egg named `id`, kept at or
     * under its goal. The count after, or null when that Egg is not waiting
     * in the bag.
     */
    addSteps(id: string, steps: number): Promise<number | null>;
}

export const CARRIED_EGG = new InjectionToken<CarriedEgg>('CARRIED_EGG', {
    providedIn: 'root',
    factory: () => ({
        walking: () => Promise.resolve(null),
        addSteps: () => Promise.resolve(null),
    }),
});
