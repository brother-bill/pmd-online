import { rollGender } from '../../pokemon-data';
import type { DungeonEntity } from './entity-types';

/**
 * Gender, for the one mechanic that has a gender rule: Infatuation (doc 30
 * §1.1, G4b). Nothing else in the dungeon engine asks.
 *
 * Party members carry a REAL gender — the roster rolled it once, at
 * recruitment, and persisted it (`PmdRosterEntry.gender`, doc 16) because
 * gender evolutions depend on it. The dungeon scene copies that onto
 * `stats.gender` when it builds the leader and the allies.
 *
 * Wild spawns have no roster row, so theirs is derived here instead of
 * rolled, for two reasons that both matter more than the variety a draw
 * would buy:
 *
 *  - **Determinism.** A spawn-time `chance()` would consume a seeded draw,
 *    and every replay recorded before this change — the combat golden
 *    included — would step a different stream from the first enemy onward.
 *    `hashUnit` reads nothing but the id, so the stream is untouched.
 *  - **Agreement across the wire.** Entity ids are replicated (doc 10 §2),
 *    so every client derives the SAME gender for the same Rattata without a
 *    byte of extra netcode. A local draw would have let an Attract land on
 *    the host and fail on a puppet.
 */

/**
 * FNV-1a over the id, murmur3-finalised, folded into [0,1). Any stable
 * string→unit hash would do; this one is here rather than borrowed because
 * the trap-identity hash next door is salted per FLOOR, and a gender that
 * changed when you took the stairs would be a worse bug than no gender at
 * all.
 *
 * The finalizer is not decoration. Plain FNV-1a barely avalanches its HIGH
 * bits across short, near-identical strings, and the high bits are exactly
 * what a `/ 2^32` fold reads: `enemy-0` … `enemy-39` all landed in
 * [0.56, 0.76), so every wild Pokémon in the game came out female. The
 * fmix32 rounds spread that back across the whole range — the
 * "derived genders are not all the same" spec is the guard.
 */
function hashUnit(id: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35);
    hash ^= hash >>> 16;
    // >>> 0 first: Math.imul yields a SIGNED 32-bit result, and a negative
    // numerator here would hand back a negative "unit" that compares below
    // every gender ratio — i.e. every enemy in the game would be male.
    return (hash >>> 0) / 0x100000000;
}

/**
 * This entity's gender, or null for a genderless species (Magnemite, the
 * legendary birds) — which is a real answer, not a missing one: genderless
 * can never be infatuated, in either direction.
 *
 * Memoised onto `stats.gender` so the same entity always answers the same
 * way even if its id is somehow reused; genderless stays unwritten (there is
 * no 'N' in the stats type) and re-derives to null every time, which costs a
 * dex lookup and nothing else.
 */
export function genderOf(entity: DungeonEntity): 'M' | 'F' | null {
    if (entity.stats.gender) return entity.stats.gender;
    const rolled = rollGender(entity.speciesName, () => hashUnit(entity.id));
    if (!rolled) return null;
    entity.stats.gender = rolled;
    return rolled;
}

/**
 * Can `source` infatuate `target`? Opposite genders only, both sides
 * gendered. Genderless on EITHER side is a flat no — an Attract from a
 * Magnemite has nobody to charm, and nobody can charm one.
 */
export function isOppositeGender(source: DungeonEntity, target: DungeonEntity): boolean {
    const a = genderOf(source);
    const b = genderOf(target);
    return a !== null && b !== null && a !== b;
}
