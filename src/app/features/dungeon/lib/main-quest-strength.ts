import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonDef, SpawnEntry } from '../../../shared/config/dungeon-registry';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { baseStatTotal, lineThrough, poolMean } from './pit-strength';

/**
 * The main quest's line (owner 2026-12-29, doc 01 "The main quest's line"): a
 * dungeon whose wild Pokémon are on average stronger than its place on the
 * main quest calls for is toned down to it, the way the Pit brings a floor to
 * its strength (`pitWildStrength`).
 *
 * One number for the whole dungeon and not one a floor, so its deeper floors
 * stay as much harder than its first ones as its own table makes them. It
 * never toughens anybody. Which runs have it is `DungeonRunService`'s
 * (`wildStrength`).
 */

/** What the wild Pokémon of the `index`-th main quest dungeon may have in base stats on average. */
export function mainQuestLine(index: number): number {
    return lineThrough(BALANCE.mainQuestStrength.line.map(row => [row.dungeon, row.wild]), index);
}

/**
 * What an average wild Pokémon of a dungeon has in base stats: the mean of its
 * regular floors, each as the spawner draws it. 0 for a table with nobody on
 * it. A species without a sprite never spawns (`buildEnemyPool`).
 */
export function dungeonWildAverage(def: Pick<DungeonDef, 'floors'>, table: readonly SpawnEntry[]): number {
    const spawning = table.filter(entry => getPMDSpriteInfo(entry.species).spriteId !== '0000');
    const floors: number[] = [];
    for (let floor = 1; floor <= def.floors; floor++) {
        const pool = spawning.filter(({ floors: band }) => !band || (floor >= band[0] && floor <= band[1]));
        if (pool.length > 0) floors.push(poolMean(pool, baseStatTotal));
    }
    return floors.reduce((sum, average) => sum + average, 0) / Math.max(1, floors.length);
}

/** What every wild Pokémon of a main quest dungeon's stats are multiplied by: 1 at most. */
export function mainQuestStrength(def: Pick<DungeonDef, 'index' | 'floors'>, table: readonly SpawnEntry[]): number {
    const average = dungeonWildAverage(def, table);
    return average > 0 ? Math.min(1, mainQuestLine(def.index) / average) : 1;
}
