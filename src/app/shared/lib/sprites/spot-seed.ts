import { hashString } from '@singularity/pmd-contracts';
import { SPOT_SEED_MAX, isSpotSeed } from './spinda-spots/spot-pattern';

/**
 * A Spinda's spot seed (doc 94 §7): the 32-bit number its own spot pattern
 * is painted from (`spinda-spots/`). Stored on the roster as `spotSeed`
 * (schema v17), rolled once when a Spinda joins (`SaveService.addToRoster`),
 * and carried to every render path as `SpriteVariant.spots`.
 *
 * Pure: no Angular, Phaser or DOM.
 */

export { SPOT_SEED_MAX, isSpotSeed };

/** Whether a species wears a spot pattern of its own: Spinda, and nothing else. */
export function hasSpotPattern(species: string | null | undefined): boolean {
    return species === 'Spinda';
}

/**
 * A fresh seed, 1 to 0xFFFFFFFF, from `crypto.getRandomValues`. Never the
 * gameplay stream (`rng.ts`): rolling a recruit's spots must not move what
 * happens next in a run, or a party's clients would disagree. A 0 (stock
 * art, not a seed) is rolled again.
 */
export function rollSpotSeed(): number {
    const word = new Uint32Array(1);
    for (;;) {
        crypto.getRandomValues(word);
        if (isSpotSeed(word[0])) return word[0];
    }
}

/**
 * The seed a roster Pokémon's spots are painted from: its stored `spotSeed`,
 * else, for a Spinda saved before v17, `hashString(id)` (a hash of 0 reads
 * as 1, since 0 is not a seed), else null: not a Spinda, or a Spinda with no
 * id to derive one from.
 */
export function spotSeedOf(entry: { species: string; id?: string; spotSeed?: number | null }): number | null {
    if (!hasSpotPattern(entry.species)) return null;
    if (isSpotSeed(entry.spotSeed)) return entry.spotSeed;
    if (typeof entry.id !== 'string' || entry.id === '') return null;
    return hashString(entry.id) || 1;
}
