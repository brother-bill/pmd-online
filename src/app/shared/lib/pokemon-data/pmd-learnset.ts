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
