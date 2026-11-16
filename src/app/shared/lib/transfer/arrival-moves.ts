import { pmdGenerations } from '../pokemon-data';
import { isMoveImplemented } from '../../../features/dungeon/lib/turn-system/move-support';
import { getDefaultMoveset } from '../../../features/dungeon/lib/turn-system/entity-stats-factory';

/** A roster moveset holds four. */
const MOVE_SLOTS = 4;

/**
 * The moveset a brobot Pokémon arrives in PMD with (brobot migration plan §4,
 * doc 46 §3).
 *
 * brobot stores `@pkmn` move ids (`thunderbolt`); a roster stores the move's
 * NAME (`Thunderbolt`), which is what every dungeon lookup keys on. So each
 * id is resolved through the dex first, and then held to the same rule every
 * other moveset in the game is held to: a move PMD does not implement is
 * never offered (`isMoveImplemented`, the no-mislabel rule).
 *
 * A move that fails either test is not simply dropped — its slot is filled
 * from the species' own default moveset at that level, the same fallback a
 * wild recruit of that species would have been given. The slot count is
 * kept (a three-move brobot Pokémon arrives with three; an empty one gets the
 * whole default), and a moveset that ends up empty is `getDefaultMoveset`'s
 * own answer, which bottoms out at Tackle. brobot's verbatim moveset is kept
 * server-side in the register's provenance, so nothing here is lost:
 * send-back restores it there.
 *
 * Idempotent on its own output — a returning Pokémon's mirror already holds
 * PMD names, and a name resolves through the dex exactly as its id does.
 */
export async function arrivalMoves(
    species: string,
    level: number,
    moves: readonly string[],
): Promise<string[]> {
    const dex = pmdGenerations.get(9).moves;
    const kept: string[] = [];
    const seen = new Set<string>();
    // An empty moveset is an unknown one, and gets the species' whole default.
    const wanted = moves.length === 0 ? MOVE_SLOTS : Math.min(MOVE_SLOTS, moves.length);
    for (const raw of moves) {
        if (kept.length >= MOVE_SLOTS) break;
        const name = dex.get(raw)?.name;
        if (!name || seen.has(name) || !isMoveImplemented(name)) continue;
        seen.add(name);
        kept.push(name);
    }
    if (kept.length >= wanted) return kept;

    const fallback = await getDefaultMoveset(species, level);
    for (const name of fallback) {
        if (kept.length >= wanted) break;
        if (seen.has(name)) continue;
        seen.add(name);
        kept.push(name);
    }
    return kept.length > 0 ? kept : fallback.slice(0, MOVE_SLOTS);
}
