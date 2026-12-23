import type { PokemonConfig } from '../../../shared/config/pokemon.config';
import { topSpawnLevelFor, type SpawnOptions } from './turn-system/enemy-spawner';

/** A foe as an EXP award reads it. */
export interface FoeWorth {
    speciesName: string;
    level: number;
}

/** One kind of foe a floor can hold: its species, and the highest level it stands at there. */
export interface FloorFoe {
    species: string;
    level: number;
}

/**
 * The wild Pokémon of a floor's own spawn table, each at the highest level the
 * spawner gives it there. A Monster House, a Summon Trap, a reinforcement and
 * a boss's call for help all draw from this table at these levels, and so do
 * a raid's floors and the Pit's, each on a ramp of its own (`SpawnOptions`).
 */
export function wildFoes(pool: readonly PokemonConfig[], options: SpawnOptions | undefined): FloorFoe[] {
    return pool.map(entry => ({ species: entry.name, level: topSpawnLevelFor(entry, options) }));
}

/**
 * What a felled foe pays as in a party (doc 100 §4.8, #7153): itself, but
 * never above the highest level this floor could hold its species at, and
 * nothing (null) for a species the floor could not hold. In a party another
 * game says which foes stand on the floor and at what level, so each game
 * asks this of its own floor before it takes the EXP.
 */
export function partyFoeWorth(foe: FoeWorth, floor: readonly FloorFoe[]): FoeWorth | null {
    let top = 0;
    for (const { species, level } of floor) {
        if (species === foe.speciesName) top = Math.max(top, level);
    }
    return top > 0 ? { speciesName: foe.speciesName, level: Math.min(foe.level, top) } : null;
}
