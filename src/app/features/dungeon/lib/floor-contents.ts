/**
 * A floor's ITEMS and its shiny luck, seeded apart from the rest of it
 * (owner 2026-12-06, corrected the same day on PR #2485; every run since
 * 2026-12-10, epic #84).
 *
 * A run seed replays its floors byte for byte (doc 10 §2), and a rescue
 * relies on that: the rescuer walks the fallen team's floors to reach them
 * (doc 05 §4). It used to replay the floor's items and its shiny rolls as
 * well, so a player who fainted beside a shiny, or beside a box at the
 * spawn, got the same shiny and the same box back on every rescue and every
 * resume, and so did the rescuer. Players fainted on purpose to farm both.
 * The same went for an expedition code (`RescueCodeService.startMissionRun`):
 * players read the seeds that gave a shiny or a vitamin on floor 1 and
 * passed the codes around (Discord, 2026-12-09). The owner's rule
 * (2026-12-07): a shared seed guarantees the layout and the Pokémon, and
 * nothing else. Widened on 2026-12-12 (the Discord thread on sharing seeds):
 * a seed also fixes which POOL each item tile draws from (a Poké pile, a
 * treasure row, the floor's own pool), so a seed shared for its rare drops
 * still has them, but the item inside each pool is always rolled again,
 * as a shiny coat is, so a seed can never be used to farm or copy an item.
 *
 * So every run start rolls a CONTENTS SALT of its own
 * (`DungeonRunService.seedForNewRun`), which no code carries and nothing
 * derives from the run seed. Everything else is still the seed's: the
 * layout (terrain, rooms, stairs, traps, the bonus Wonder Tile, the seal,
 * which tiles hold items) and the wild Pokémon (species, levels, tiles and
 * movesets; the owner's correction: the Pokémon must NOT reroll). Rolled
 * on `floorContentsSeed(floorSeed, salt)` instead:
 *
 * - what lies on each item tile, floor and Monster House alike
 *   (`DungeonStateManager.rerollFloorItems`), on a stream of its own after
 *   the seed's items have spent the gameplay stream as always. The tile's
 *   pool stays the seed's: a pile is still a pile (its amount rerolled),
 *   a treasure still a Key or a box, a floor item still one of the floor's
 *   theme × band pool;
 * - the buried items (`buryItems`), the Kecleon stall's wares, a sealed
 *   chamber's box and the Secret Bazaar's shelves;
 * - each wild Pokémon's shiny coat (`contentsShinyRoll`): the spawner still
 *   takes its shiny draw off the gameplay stream, so every roll after it
 *   (the next species, the next level) is the seed's, and only the coat
 *   comes from the salted stream;
 * - a story boss's shiny coat (`BossFloor`, off
 *   `DungeonRunService.contentsRunSeed`).
 *
 * A parked run's resume (a Rest, a reload, an SOS answered) is the same
 * visit for its COATS (owner 2026-12-19, epic #85, reversing 2026-12-06 for
 * coats only): a reroll on every resume was the farm, a park and a resume
 * until a shiny showed. So the shiny rolls go on a COAT salt
 * (`DungeonRunService.coatSalt`): the server's number for the run when it
 * has one (doc 28 §3.1.4), the contents salt otherwise. The park records it
 * (`PmdRunState.coatSalt`, and the number's `numberKey`) and the resume puts
 * it back, with the draws whose shiny was already knocked out on the parked
 * floor (`coatsTaken`), which come back plain. Items still roll again on a
 * resume (`floor-gains.ts` is built on that).
 *
 * A run with no salt (`null`) is an authored one, the tutorial or a dojo
 * bout or spar, or a party run whose starter predates per-run salts: its
 * contents seed IS its floor seed and none of the rerolls run, so those
 * floors and the combat goldens are unchanged. In a party the run's starter
 * picks the salt and the run start carries it
 * (`RunStartPayload.contentsSalt` and `coatSalt`, and `describeForParty` for
 * a rejoiner), so every member rolls the same items and coats.
 *
 * Free of Phaser and of Angular.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { freshSeed, mixSeed } from '../../../shared/lib/util/rng';

/** Salt for the stream a salted floor's shiny coats are rolled on. */
const SHINY_STREAM_SALT = 0x5a1e7c;

/**
 * The seed a floor's contents roll from: the layout seed itself when the
 * run has no contents salt (so nothing moves), a sub-seed of it otherwise.
 */
export function floorContentsSeed(layoutSeed: number, salt: number | null): number {
    return salt === null ? layoutSeed : mixSeed(layoutSeed, salt);
}

/**
 * A new visit's contents salt: never 0, so a salt is never mistaken for a
 * missing one by a reader that tests it for truth.
 */
export function freshContentsSalt(random: () => number = Math.random): number {
    return freshSeed({ nonZero: 'shift', random });
}

/**
 * A floor's coat roll (`SpawnOptions.shinyRoll`): true when the spawn it is
 * asked for wears the shiny coat. `drawn` is how many coats the floor has
 * rolled so far, so the draw just taken is `drawn - 1`: the spawner stamps
 * that on a shiny body (`EnemyEntity.coatDraw`), and a knocked-out shiny's
 * draw is what a park records (`coatsTaken`).
 */
export interface ShinyRoll {
    (legendary?: boolean): boolean;
    readonly drawn?: number;
}

/** What a salted floor's coats roll at, and which of its draws are spent. */
export interface ContentsShinyRollOptions {
    /** A wild Pokémon's odds; `BALANCE.shinySpawnChance` by default. */
    odds?: number;
    /** A legendary or mythical's odds; `BALANCE.legendaryShinyChance` by default. */
    legendaryOdds?: number;
    /**
     * Draws whose shiny was knocked out before the run was parked (a
     * resume's `coatsTaken`): the draw is still taken, so every later coat
     * is the one it was, and comes back plain.
     */
    taken?: ReadonlySet<number>;
}

/**
 * The shiny roll for a salted floor's wild Pokémon: one draw of its own
 * stream per spawn, at `BALANCE.shinySpawnChance`, or at
 * `BALANCE.legendaryShinyChance` for a legendary (the spawner says which).
 * Built once per floor build and called in spawn order, which every member
 * of a party walks identically, so every client rolls the same coats.
 *
 * The seed is the floor's COAT seed (`DungeonRunService.floorCoatSeed`),
 * which a parked run keeps (owner 2026-12-19, epic #85): a resume puts the
 * same shinies back on the floor, never fresh ones, and one already knocked
 * out stays gone (`taken`).
 *
 * The formula is pmd-contracts' `wildCoatRoll` too, and changes only with it
 * (`coat-roll-vectors.spec.ts`).
 */
export function contentsShinyRoll(contentsSeed: number, options: ContentsShinyRollOptions = {}): ShinyRoll {
    const odds = options.odds ?? BALANCE.shinySpawnChance;
    const legendaryOdds = options.legendaryOdds ?? BALANCE.legendaryShinyChance;
    const taken = options.taken;
    const rng = mulberry32(mixSeed(contentsSeed, SHINY_STREAM_SALT));
    let drawn = 0;
    const roll = (legendary = false): boolean => {
        const draw = drawn++;
        const shiny = rng() < (legendary ? legendaryOdds : odds);
        return shiny && !taken?.has(draw);
    };
    return Object.defineProperty(roll, 'drawn', { get: () => drawn }) as ShinyRoll;
}
