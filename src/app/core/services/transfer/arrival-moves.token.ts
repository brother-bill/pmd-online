import { InjectionToken } from '@angular/core';

/**
 * The moveset a Pokémon arrives with from outside the game (brobot,
 * Minecraft, a gift): its own moves held to the dungeon's rules, the gaps
 * filled from its species' default.
 *
 * The rules are the dungeon's, so the dungeon provides this
 * (`provideArrivalMoves()` in `app.config.ts`). There is no safe default: a
 * guessed moveset would be written to the save, so asking without a provider
 * throws.
 */
export type ArrivalMoves = (species: string, level: number, moves: readonly string[]) => Promise<string[]>;

export const ARRIVAL_MOVES = new InjectionToken<ArrivalMoves>('ARRIVAL_MOVES', {
    providedIn: 'root',
    factory: () => () => {
        throw new Error('ARRIVAL_MOVES: no arrival moveset rule is provided');
    },
});
