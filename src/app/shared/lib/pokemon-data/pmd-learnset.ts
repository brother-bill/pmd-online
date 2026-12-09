import { PMD_LEARNSET } from './pmd-learnset.generated';
import { getPMDSpecies } from './pmd-species-adapter';

/**
 * PMD (Explorers of Sky) level-up learnsets (doc 16). The generated table
 * covers gen 1-4; for gen 5+ mons (and the few unmapped alt-forms) these helpers
 * return null so the caller falls back to @pkmn/data learnsets — the same
 * "PMD-authentic where we have it, @pkmn otherwise" pattern as moves/abilities.
 *
 * Static per-species data — deterministic, identical on every peer, no netcode
 * concern (it feeds starting movesets and level-up learning, both owner-local).
 */

/** Ordered [level, moveName] pairs from the EoS table, or null (fall back). */
export function pmdLevelUpMoves(speciesName: string): readonly [number, string][] | null {
    const sp = getPMDSpecies(speciesName);
    return sp ? PMD_LEARNSET[sp.id] ?? null : null;
}

/** Moves learned at EXACTLY `level`, or null when the species isn't in the table. */
export function pmdMovesLearnedAt(speciesName: string, level: number): string[] | null {
    const ls = pmdLevelUpMoves(speciesName);
    if (!ls) return null;
    return ls.filter(([lv]) => lv === level).map(([, m]) => m);
}

/** @pkmn's `toID`: the identity a move name is compared by. */
function moveId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Starting moveset: the most-recently-learned DISTINCT level-up moves at or
 * below `level` (up to `keep`), matching getDefaultMoveset's selection. Null
 * when the species isn't in the EoS table, or has no moves by this level →
 * fall back.
 *
 * The EoS table relists a move a species already knows (Charmeleon learns
 * Ember at 1 and again at 13, Cascoon learns Harden four times). Taking the
 * last `keep` verbatim spent real move slots on the repeat — a Lv-15
 * Charmeleon fought with Scratch / Ember / Ember / Smokescreen, i.e. three
 * moves. So the walk runs most-recent-first, skips a move already kept, and
 * keeps reaching back through earlier levels until `keep` distinct moves are
 * found (or the learnset runs out). Ordering is unchanged — ascending learn
 * level, a repeated move sitting at its LATEST occurrence — so a moveset only
 * moves where a duplicate used to be.
 */
/**
 * A WILD Pokémon's moveset the way Explorers of Sky builds one at spawn
 * (`GetMonsterMoves`, pmdsky-debug overlay29; docs/audit/wild-move-variance.md
 * §1): walk the level-up list in order, fill the four slots, and once they
 * are full let each newer move overwrite a RANDOM slot. The latest move is
 * always kept; the other three are whatever survived the overwrites, so two
 * Pokémon of one species and level rarely share a set.
 *
 * `learnset` is ascending `[level, move]` pairs, already cut to the moves
 * this game implements (an unimplemented move never takes a slot, so it
 * never leaves one empty). A move the list relists while it is still held
 * takes no draw and no slot, as `pmdDefaultMoveset` skips it too; pmdsky-debug
 * does not say what EoS does there. `rand` is called once per overwrite and
 * nowhere else, so a learnset of four moves or fewer draws nothing. Slot
 * order is the fill order, with an overwrite landing in the slot it took.
 */
export function rollEosMoveset(
    learnset: readonly (readonly [number, string])[],
    level: number,
    rand: () => number,
    slots = 4,
): string[] {
    const held: string[] = [];
    for (const [learnLevel, move] of learnset) {
        if (learnLevel > level) break;
        if (held.some(m => moveId(m) === moveId(move))) continue;
        if (held.length < slots) held.push(move);
        else held[Math.min(slots - 1, Math.floor(rand() * slots))] = move;
    }
    return held;
}

export function pmdDefaultMoveset(speciesName: string, level: number, keep = 4): string[] | null {
    const ls = pmdLevelUpMoves(speciesName);
    if (!ls) return null;
    const moves = ls.filter(([lv]) => lv <= level).map(([, m]) => m);
    if (!moves.length) return null;

    const kept: string[] = [];
    const seen = new Set<string>();
    for (let i = moves.length - 1; i >= 0 && kept.length < keep; i--) {
        const id = moveId(moves[i]);
        if (seen.has(id)) continue;
        seen.add(id);
        kept.push(moves[i]);
    }
    return kept.reverse();
}
