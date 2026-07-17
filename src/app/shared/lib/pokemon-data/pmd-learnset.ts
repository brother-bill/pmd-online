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

/**
 * Starting moveset: the most-recently-learned level-up moves at or below
 * `level` (last `keep`), matching getDefaultMoveset's selection. Null when the
 * species isn't in the EoS table, or has no moves by this level → fall back.
 */
export function pmdDefaultMoveset(speciesName: string, level: number, keep = 4): string[] | null {
    const ls = pmdLevelUpMoves(speciesName);
    if (!ls) return null;
    const moves = ls.filter(([lv]) => lv <= level).map(([, m]) => m);
    return moves.length ? moves.slice(-keep) : null;
}
