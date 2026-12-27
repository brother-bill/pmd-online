/**
 * Explorers of Sky's Monster House chance on each floor of the dungeons this
 * game shares with it, in percent, in floor order (owner, 2026-12-22:
 * "original Monster House rates").
 *
 * Source: Explorers of Sky's floor data (each floor's Monster House spawn
 * chance), read 2026-12-22. Numbers only: no game file is part of this
 * repository, and nothing here is regenerated from one.
 *
 * Keyed by OUR dungeon id. A row is as long as the ORIGINAL dungeon, which
 * is rarely as long as ours, so a floor of ours reads the row by relative
 * depth (`eosMonsterHouseChance`). A dungeon with no row plays the
 * dungeon-level rule instead (`BALANCE.floorHazardsByDL`), and so do the
 * Pit, a raid and a seeded run, whose floors carry ids of their own.
 *
 * A number changed here changes generated floors: bump `GENERATOR_VERSION`
 * (`generator-version.ts`) with it.
 */
import { bandFloorFor } from './dungeon-registry';

export const EOS_MONSTER_HOUSE_CHANCES: Readonly<Record<string, readonly number[]>> = {
    'deep-dark-crater': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'surrounded-sea': [0, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'foggy-forest': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'quicksand-cave': [0, 0, 0, 0, 0, 0, 0, 8, 8, 8],
    'crystal-crossing': [0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'temporal-tower': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'spacial-rift': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 6, 6, 6, 40],
    'concealed-ruins': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'world-abyss': [7, 7, 7, 7, 7, 7, 7, 7, 10, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 10, 7, 7],
    'the-nightmare': [0, 0, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
    'miracle-sea': [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    'dark-crater': [0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'sky-peak-summit': [6],
    'hidden-land': [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    'lush-prairie': [0, 0, 0, 0, 0, 0],
    'amp-plains': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'far-amp-plains': [5, 5, 5, 5, 5, 5, 5, 5, 5],
    'northern-desert': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'vast-ice-mountain': [0, 0, 0, 0, 0, 0, 0, 0, 0],
    'craggy-coast': [0, 0, 0, 0, 0, 0, 0, 0, 0],
    'mystifying-forest': [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
    'treeshroud-forest': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'dark-wasteland': [0, 0, 0, 0],
    'crystal-cave': [0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'deep-sealed-ruin': [5, 5, 5, 5, 5, 5],
    'steam-cave': [0, 0, 0, 0, 0, 0, 0, 0],
    'spacial-cliffs': [0, 0, 0, 0, 0, 5, 5, 5, 5, 5],
    'southern-jungle': [0, 0, 0, 0, 0, 5, 5, 5, 5, 5],
    'mystery-jungle': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    'hidden-highland': [3, 3, 3, 3, 3, 3, 3, 3],
    'dark-hill': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'murky-forest': [0, 0, 0, 0, 0, 5, 5],
    'chasm-cave': [0, 0, 0, 0, 0, 0, 0, 0],
    'deep-boulder-quarry': [5, 5, 5, 5, 5],
    'barren-valley': [0, 0, 0, 0, 0],
    'mt-travail': [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
    'mt-horn': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'sealed-ruin': [5, 5, 5, 5, 5, 5, 5, 5],
    'dusk-forest': [0, 0, 0, 0, 0, 0, 0, 0],
    'apple-woods': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'tiny-meadow': [0, 0, 0, 0, 0],
    'deep-dusk-forest': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'deep-limestone-cavern': [5, 5, 5, 5, 5],
    'rock-path': [0, 0, 0, 0, 0],
    'side-path': [0, 0, 0, 0, 0],
    'forest-path': [0, 0, 0, 0, 0],
};

/**
 * The original's Monster House chance (percent) on floor `floor` of our
 * dungeon `dungeonId`, which has `floors` regular floors: our first floor
 * reads the original's first, our last its last, and the floors between read
 * the nearest at the same depth. `undefined` for a dungeon with no row.
 *
 * `floors` is the dungeon's full length in the registry, never a run's: a
 * story descent stops early on floors a rescue code still names by dungeon,
 * floor and seed, and the rescuer's run is the full length.
 */
export function eosMonsterHouseChance(dungeonId: string, floor: number, floors: number): number | undefined {
    if (!Object.hasOwn(EOS_MONSTER_HOUSE_CHANCES, dungeonId)) return undefined;
    const row = EOS_MONSTER_HOUSE_CHANCES[dungeonId];
    return row[bandFloorFor(floor, floors, row.length) - 1];
}
