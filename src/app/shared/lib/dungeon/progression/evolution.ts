import type { TypeName } from '@pkmn/data';
import { pmdGenerations } from '../../pokemon-data';

/**
 * Evolution conditions (design doc 12): PMD-faithful — never mid-dungeon,
 * only at the hub's Luminous Spring.
 *
 * - Level-up evolutions read `evoLevel` from dex data.
 * - Everything else (stones, trade, friendship, moves, locations…) maps to
 *   one catch-all item: the LUMINOUS RIBBON (doc 12's simplification of
 *   PMD1's evolution-item approach), consumed on use.
 */

export const LUMINOUS_RIBBON_ID = 'luminous_ribbon';

export interface EvolutionOption {
    /** Evolved species name (branching evolutions produce several options). */
    toSpecies: string;
    toDexNo: number;
    toTypes: TypeName[];
    /** 'level' = already satisfied by level; 'ribbon' = consumes a Luminous Ribbon. */
    condition: 'level' | 'ribbon';
    /** For level conditions: the level that gates it (informational). */
    evoLevel?: number;
}

/**
 * Evolutions available to a roster member right now.
 *
 * @param species - current species name
 * @param level - current level
 * @param ribbonsInBag - Luminous Ribbons available (gates non-level evos)
 */
export function evolutionOptionsFor(
    species: string,
    level: number,
    ribbonsInBag: number,
): EvolutionOption[] {
    const gen = pmdGenerations.get(9);
    const current = gen.species.get(species);
    if (!current) return [];

    const options: EvolutionOption[] = [];
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        if (!evolved) continue;
        // Base formes only — sprites and the roster key by dex number
        if (evolved.name !== evolved.baseSpecies) continue;

        if (evolved.evoLevel) {
            if (level >= evolved.evoLevel) {
                options.push({
                    toSpecies: evolved.name,
                    toDexNo: evolved.num,
                    toTypes: [...evolved.types] as TypeName[],
                    condition: 'level',
                    evoLevel: evolved.evoLevel,
                });
            }
        } else if (ribbonsInBag > 0) {
            // Stone/trade/friendship/move/location conditions → the ribbon
            options.push({
                toSpecies: evolved.name,
                toDexNo: evolved.num,
                toTypes: [...evolved.types] as TypeName[],
                condition: 'ribbon',
            });
        }
    }
    return options;
}
