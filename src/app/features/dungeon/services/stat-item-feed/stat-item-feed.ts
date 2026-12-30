import { ITEM_REGISTRY, getItemDef, type PermanentStat } from '../../../../shared/config/item-registry';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { movesLearnedAtLevel, ppAfterTm } from '../../lib/progression';

/**
 * The rules of Spinda's Café juice bar (owner, 2026-12-09, #6030): a
 * vitamin, the Life Seed, a Joy Seed or a Golden Seed fed to a roster
 * Pokémon outside a dungeon gives exactly what eating it in one gives
 * (`ItemUseHandler.executeSync`'s `permanent-stat` and `level-change`
 * cases). Only items already in the game, the same caps, and the save
 * change is checked by the server like any other.
 *
 * Pure: nothing here writes. `StatItemFeedService` applies it to the roster.
 */

/** What a juice bar item does, read off the registry row. */
export type JuiceBarEffect =
    | { kind: 'permanent-stat'; stat: PermanentStat; amount: number }
    | { kind: 'level-change'; delta: number };

/**
 * The juice bar's effect for `itemId`, or null when the bar will not serve
 * it. Every `permanent-stat` row (Protein, Iron, Calcium, Zinc, the Life
 * Seed) and every `level-change` row that RAISES the level (the Joy and
 * Golden Seeds). A Doom Seed lowers it, and is not on the menu.
 */
export function juiceBarEffect(itemId: string): JuiceBarEffect | null {
    const effect = getItemDef(itemId)?.effect;
    if (effect?.kind === 'permanent-stat') return { kind: 'permanent-stat', stat: effect.stat, amount: effect.amount };
    if (effect?.kind === 'level-change' && effect.delta > 0) return { kind: 'level-change', delta: effect.delta };
    return null;
}

/** Will the juice bar feed this item? */
export function isJuiceBarItem(itemId: string): boolean {
    return juiceBarEffect(itemId) !== null;
}

/** Every item the juice bar serves, by id, in registry order: the dialog's list. */
export const eligibleItems: readonly string[] = Object.keys(ITEM_REGISTRY).filter(isJuiceBarItem);

/**
 * The level a raising seed takes `level` to: `delta` up, never past
 * `MAX_LEVEL` (a Golden Seed at 98 gives 100, as `applyLevelUps` stops
 * there in a dungeon).
 */
export function seedLevel(level: number, delta: number): number {
    return Math.min(MAX_LEVEL, level + delta);
}

/** One move the keep-4 prompt swapped in: the slot it took, and the move it forgot. */
export interface SeedMoveReplacement {
    slot: number;
    forgot: string;
    move: string;
}

/** What a seed's levels taught, before anything is written. */
export interface SeedMoveWalk {
    /** The moveset after every level crossed. */
    moves: string[];
    /** Moves that went into a free slot, in the order learned. */
    learned: string[];
    /** Moves swapped in through the keep-4 prompt, in the order asked. */
    replaced: SeedMoveReplacement[];
    /** Moves offered to a full moveset and turned down. */
    kept: string[];
}

/**
 * Which move to forget for `move`, asked with the moveset as it stands at
 * that point in the walk; null keeps the moveset.
 */
export type SeedForget = (moves: readonly string[], move: string) => Promise<string | null>;

/**
 * The dungeon's level-up learnset walk (`learnLevelUpMoves`), over a copy
 * of the moveset: every level from `fromLevel + 1` to `toLevel`, each move
 * the species learns there (`movesLearnedAtLevel`), in order. A move it
 * knows is skipped, a free slot takes it, and a full moveset asks `forget`
 * once per move. A null, or a move it no longer has, keeps the set.
 */
export async function walkSeedMoves(
    species: string,
    moves: readonly string[],
    fromLevel: number,
    toLevel: number,
    forget: SeedForget,
): Promise<SeedMoveWalk> {
    const offered: string[] = [];
    for (let level = fromLevel + 1; level <= toLevel; level++) {
        offered.push(...(await movesLearnedAtLevel(species, level)));
    }
    return walkOfferedMoves(moves, offered, forget);
}

/**
 * Offers `offered` to a copy of a moveset, in order, by the rule above: a
 * known move is skipped, a free slot takes it, a full moveset asks. The
 * Luminous Spring offers the moves of an evolution through it too.
 */
export async function walkOfferedMoves(
    moves: readonly string[],
    offered: readonly string[],
    forget: SeedForget,
): Promise<SeedMoveWalk> {
    const walk: SeedMoveWalk = { moves: [...moves], learned: [], replaced: [], kept: [] };
    for (const move of offered) {
        if (walk.moves.includes(move)) continue;
        if (walk.moves.length < 4) {
            walk.moves.push(move);
            walk.learned.push(move);
            continue;
        }
        const forgot = await forget([...walk.moves], move);
        const slot = forgot ? walk.moves.indexOf(forgot) : -1;
        if (!forgot || slot === -1) {
            walk.kept.push(move);
            continue;
        }
        walk.moves[slot] = move;
        walk.replaced.push({ slot, forgot, move });
    }
    return walk;
}

/**
 * The roster entry's PP after a walk (`pp` absent stays absent: fully
 * rested). Each replaced slot starts at its new move's own PP, in the order
 * it was replaced, as a TM's does (`ppAfterTm`); an appended slot is left
 * off the end, which every reader takes as full.
 */
export function ppAfterSeedMoves(
    pp: readonly number[] | undefined,
    replaced: readonly SeedMoveReplacement[],
    movePp: (move: string) => number,
): number[] | undefined {
    let next = pp ? [...pp] : undefined;
    for (const { slot, move } of replaced) next = ppAfterTm(next, slot, movePp(move));
    return next;
}
