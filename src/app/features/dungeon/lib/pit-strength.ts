import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_BOSS_INTERVAL } from '../../../shared/config/pit-config';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { baseExpOf } from '../../../shared/lib/xp-engine/xp-engine';
import { PIT_GUARDIAN_STRENGTH } from '../config/pit-guardian-strength.config';
import type { FoeStrength } from './turn-system/entity-types';

/**
 * How strong a Pit floor's Pokémon are when any dungeon can stand on it (doc
 * 106 §3): the floor sets the average, and the dungeon keeps who is strong or
 * weak among its own. Which runs have it is `DungeonRunService`'s
 * (`foeStrengthOn`, `guardianStrength`), and what a factor does to a body is
 * `applyFoeStrength`.
 *
 * Every answer comes from the floor number and the floor's own spawn table,
 * so each client of a party works out the same one with nothing sent.
 */

/** A species' base stats, added up; 0 for a name the dex does not know. */
export function baseStatTotal(species: string): number {
    const stats = getPMDSpecies(species)?.baseStats;
    return stats ? Object.values(stats).reduce((sum, value) => sum + value, 0) : 0;
}

/** One row of a floor's spawn table, as the spawner weighs it. */
export interface StrengthPoolEntry {
    species: string;
    weight: number;
}

/** The mean of `of` over a pool, each entry as often as the spawner draws it (`pickSpecies`: never under weight 1). */
export function poolMean(pool: readonly StrengthPoolEntry[], of: (species: string) => number): number {
    const total = pool.reduce((sum, entry) => sum + Math.max(1, entry.weight), 0);
    return pool.reduce((sum, entry) => sum + Math.max(1, entry.weight) * of(entry.species), 0) / Math.max(1, total);
}

/** What an average wild Pokémon of a floor has in base stats and is worth in base EXP. */
export interface PitFloorStrength {
    wild: number;
    exp: number;
}

/** Straight lines through `points` (`[x, y]`, x going up), read at `x`: flat before the first and past the last. */
export function lineThrough(points: readonly (readonly [number, number])[], x: number): number {
    const at = Math.min(Math.max(points[0][0], x), points[points.length - 1][0]);
    const next = Math.max(1, points.findIndex(([px]) => px >= at));
    const [[x0, y0], [x1, y1]] = [points[next - 1], points[next]];
    return y0 + ((at - x0) / (x1 - x0)) * (y1 - y0);
}

/** `BALANCE.pitOrder.floorStrength` on `floor`: straight lines between its rows, and the last row below them. */
export function pitFloorStrength(floor: number): PitFloorStrength {
    const rows = BALANCE.pitOrder.floorStrength;
    return {
        wild: lineThrough(rows.map(row => [row.floor, row.wild]), floor),
        exp: lineThrough(rows.map(row => [row.floor, row.exp]), floor),
    };
}

/**
 * What every wild Pokémon of `floor` is multiplied by, so that the average of
 * its `pool` is the floor's. Undefined for a floor with nobody on it.
 */
export function pitWildStrength(floor: number, pool: readonly StrengthPoolEntry[]): FoeStrength | undefined {
    const stats = poolMean(pool, baseStatTotal);
    const exp = poolMean(pool, baseExpOf);
    if (!(stats > 0) || !(exp > 0)) return undefined;
    const floorStrength = pitFloorStrength(floor);
    return { stats: floorStrength.wild / stats, exp: floorStrength.exp / exp };
}

/**
 * What the guardian of `dungeonId` is multiplied by on the trial of `floor`
 * (`PIT_GUARDIAN_STRENGTH`): the column of floor 50, of 100, or of 150 and
 * below. It pays the EXP it always did. Undefined for a dungeon with no row,
 * whose guardian is a pack and never stands on a trial.
 */
export function pitGuardianStrength(dungeonId: string, floor: number): FoeStrength | undefined {
    const row = PIT_GUARDIAN_STRENGTH[dungeonId];
    if (!row) return undefined;
    const trial = Math.min(row.length, Math.max(1, Math.round(floor / PIT_BOSS_INTERVAL)));
    return { stats: row[trial - 1], exp: 1 };
}
