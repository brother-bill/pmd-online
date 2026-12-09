/**
 * Where a wild Pokémon's moveset draws come from (owner 2026-12-09, phase 2
 * of docs/audit/wild-move-variance.md).
 *
 * Explorers of Sky gives each spawn a random moveset (`rollEosMoveset`).
 * Here that randomness has to be the FLOOR's, the same on every client and
 * on every visit:
 *
 * - every member of a party builds a host's enemy itself (its own floor
 *   build, the roster repair, a reinforcement it is told about), so each one
 *   must roll the same moves for the same body;
 * - a rescue or a resume walks the seed's floor with the seed's wild
 *   Pokémon, movesets included (`floor-contents.ts`: they must NOT reroll),
 *   so the contents salt plays no part;
 * - and nothing may draw from the gameplay stream, whose order the enemy
 *   roster, the floor items and every combat golden are pinned on.
 *
 * So each body gets a stream of its own: the floor's layout seed mixed with
 * a salt, then with a hash of the enemy's id. The id is the one every client
 * shares for that body (`enemy-3`, `enemy-r2-…`), so the order bodies are
 * built in, which differs between a host and a follower, cannot change a
 * moveset. A floor built from a fixed `(dungeon, floor, seed)` gives each id
 * the same moves, which is why `floor-fingerprint.ts` pins these seeds and
 * a change here moves `GENERATOR_VERSION`.
 *
 * Free of Phaser and of Angular.
 */
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { mixSeed } from '../../../shared/lib/util/rng';

/** Salt for the wild-moveset streams, so they never replay another stream off the floor seed. */
const WILD_MOVESET_STREAM_SALT = 0x3d0e5e7;

/** The seed of one wild body's moveset stream on a floor. */
export function wildMovesetSeed(floorSeed: number, enemyId: string): number {
    return mixSeed(mixSeed(floorSeed, WILD_MOVESET_STREAM_SALT), hashString(enemyId));
}

/** That body's stream, ready for `getWildMoveset`. */
export function wildMovesetRng(floorSeed: number, enemyId: string): () => number {
    return mulberry32(wildMovesetSeed(floorSeed, enemyId));
}
