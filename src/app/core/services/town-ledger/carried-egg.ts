import { InjectionToken } from '@angular/core';
import type { EggItemBinding } from '../../../shared/lib/items/egg-item-binding';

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
 * The bag the Egg waits in while a run walks it: the run's own, which took
 * the town bag's items with it, or the town bag a seeded run left behind
 * (doc 87 §10.2).
 */
export type EggBag = 'run' | 'town';

/**
 * What the dungeon sees of the player's Egg (doc 91 §2.2, §8): the steps a
 * run walks with it in the bag.
 *
 * The dungeon comes before the town in `FEATURE_ORDER`, so it cannot import
 * the egg service. It asks through this token, which the town fills
 * (`provideCarriedEgg()` in `app.config.ts`). Without a provider there is no
 * Egg, which is a run that walks none and binds no egg item.
 */
export interface CarriedEgg {
    /**
     * The waiting Egg in `bag`. `'run'` reads it as being there: ask only
     * while the run's bag holds an `egg` item, since that item is what says
     * so. `'town'` looks in the town bag itself, and answers null for an Egg
     * in the Eggs tab or in a parked run's bag.
     */
    walking(bag: EggBag): Promise<EggWalk | null>;
    /**
     * Add `steps` dungeon steps to the waiting Egg named `id`, kept at or
     * under its goal. The count after, or null when that Egg is not waiting
     * in the bag.
     */
    addSteps(id: string, steps: number): Promise<number | null>;
    /**
     * Every egg item bound to the Pokémon it hatched with (doc 91 §6): what
     * the run's exclusive set (`exclusiveBagEntries`) needs to name an egg
     * item with its roster id. A binding helps only while its item is in the
     * bag and its Pokémon is on the team, which the set's builder checks.
     */
    itemBindings(): Promise<EggItemBinding[]>;
}

export const CARRIED_EGG = new InjectionToken<CarriedEgg>('CARRIED_EGG', {
    providedIn: 'root',
    factory: () => ({
        walking: () => Promise.resolve(null),
        addSteps: () => Promise.resolve(null),
        itemBindings: () => Promise.resolve([]),
    }),
});
