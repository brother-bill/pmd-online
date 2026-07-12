import type { Move, TypeName } from '@pkmn/data';

import type { PMDMove, PMDMoveRange, PMDMoveTarget, PMDAnimationType } from './pmd-types';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { pmdGenerations as gens } from './pmd-generations';

/** The default fallback move when a move isn't found */
const TACKLE_DEFAULTS: Pick<
    PMDMove,
    'range' | 'target' | 'cutsCorners' | 'isTypeless' | 'animationType' | 'isLinked' | 'isSealable'
> = {
    range: 'front-1',
    target: 'enemy',
    cutsCorners: false,
    isTypeless: false,
    animationType: 'melee',
    isLinked: false,
    isSealable: true,
};

/**
 * Infer default PMD range from the mainline move's category and target.
 *
 * Most Special moves are ranged projectiles in PMD (Ember, Water Gun, etc.),
 * so single-target Special moves default to front-10.
 * Physical moves default to melee (front-1).
 * Status moves default to front-2 (single-target) or room/self.
 */
function inferRange(move: Move): PMDMoveRange {
    if (move.category === 'Status') {
        if (move.target === 'self' || move.target === 'allySide' || move.target === 'allyTeam') {
            return 'self';
        }
        if (move.target === 'all' || move.target === 'allAdjacent' || move.target === 'foeSide') {
            return 'room';
        }
        // Single-target status: short range, not sniper range
        return 'front-2';
    }

    if (move.category === 'Physical') {
        // Most physical moves are melee
        if (move.target === 'allAdjacent' || move.target === 'allAdjacentFoes') {
            return 'around-1';
        }
        return 'front-1';
    }

    // Special moves: AoE variants
    if (move.target === 'allAdjacent' || move.target === 'allAdjacentFoes') {
        return 'around-1';
    }
    if (move.target === 'all') {
        return 'room';
    }
    // Single-target Special moves are ranged projectiles in PMD
    return 'front-10';
}

/**
 * Infer default PMD target from the mainline move's target.
 */
function inferTarget(move: Move): PMDMoveTarget {
    if (move.target === 'self' || move.target === 'allySide' || move.target === 'allyTeam') {
        return 'self';
    }
    if (move.target === 'adjacentAlly' || move.target === 'adjacentAllyOrSelf') {
        return 'ally';
    }
    if (move.target === 'all' || move.target === 'allAdjacent') {
        return 'all';
    }
    return 'enemy';
}

/**
 * Infer animation type from move category and range.
 */
function inferAnimationType(category: string, range: PMDMoveRange): PMDAnimationType {
    if (category === 'Status') return 'status';
    if (range === 'front-1' || range === 'front-1-wide' || range === 'front-2') return 'melee';
    if (
        range === 'front-area' ||
        range === 'room' ||
        range === 'floor' ||
        range === 'around-1' ||
        range === 'around-2'
    ) {
        return 'special';
    }
    return 'projectile';
}

/**
 * Resolve a move name to a full PMDMove.
 * Falls back to Tackle behavior if the move is not found in @pkmn/data.
 *
 * @param moveName - The move name to look up
 * @param genNum - Generation number (default: 9 for latest)
 */
export function getPMDMove(moveName: string, genNum = 9): PMDMove {
    const gen = gens.get(genNum);
    const moveData = gen.moves.get(moveName);

    if (!moveData) {
        // Unknown move → Tackle fallback
        return createTackleFallback(moveName);
    }

    return adaptMove(moveData);
}

/**
 * Get all PMD moves for a given generation.
 */
export function getAllPMDMoves(genNum = 9): PMDMove[] {
    const gen = gens.get(genNum);
    const moves: PMDMove[] = [];
    for (const move of gen.moves) {
        moves.push(adaptMove(move));
    }
    return moves;
}

/**
 * Look up PMD move override data by move ID.
 */
export function getPMDMoveOverride(
    moveId: string,
): typeof PMD_MOVE_OVERRIDES extends Record<string, infer V> ? V | undefined : never {
    return PMD_MOVE_OVERRIDES[moveId.toLowerCase().replace(/[\s-]/g, '')];
}

/**
 * Infer a particle key from the move's display name.
 * Converts "Ember" → "Ember", "Air Slash" → "Air_Slash".
 * The particle resolver will try suffixes (.None, .Dir8, etc.)
 * and silently skip if no matching asset exists.
 */
function inferParticleKey(move: Move): string {
    return move.name.replace(/ /g, '_');
}

/**
 * Convert a @pkmn/data Move into a PMDMove.
 */
function adaptMove(move: Move): PMDMove {
    const override = PMD_MOVE_OVERRIDES[move.id];

    const range = override?.range ?? inferRange(move);
    const target = override?.target ?? inferTarget(move);
    const animationType = override?.animationType ?? inferAnimationType(move.category, range);

    return {
        id: move.id,
        name: move.name,
        type: (override?.isTypeless ? 'Normal' : move.type) as TypeName,
        category: move.category,
        basePower: override?.pmdPower ?? move.basePower,
        accuracy: override?.pmdAccuracy ?? (move.accuracy === true ? 100 : move.accuracy),
        pp: override?.pmdPp ?? move.pp,
        maxPp: override?.pmdPp ?? move.pp,
        ginseng: 0,

        range,
        target,
        cutsCorners: override?.cutsCorners ?? false,
        isTypeless: override?.isTypeless ?? false,

        animationType,
        particleKey: override?.particleKey ?? inferParticleKey(move),

        isLinked: false,
        isSealable: true,
    };
}

/**
 * Create a Tackle-like fallback for unknown moves.
 */
function createTackleFallback(moveName: string): PMDMove {
    return {
        id: moveName.toLowerCase().replace(/[\s-]/g, ''),
        name: moveName,
        type: 'Normal' as TypeName,
        category: 'Physical',
        basePower: 40,
        accuracy: 100,
        pp: 35,
        maxPp: 35,
        ginseng: 0,
        ...TACKLE_DEFAULTS,
        particleKey: 'Hit_Neutral',
    };
}

/**
 * Human-readable move info (doc 08 Info panels): PMD-adapted numbers plus
 * the mainline short description for the effect.
 */
export function describeMove(moveName: string, genNum = 9): string {
    const m = getPMDMove(moveName, genNum);
    const stats =
        m.category === 'Status'
            ? `${m.type} · Status`
            : `${m.type} · ${m.category} · ${m.basePower} power · ${m.accuracy}% accuracy`;
    const shortDesc = gens.get(genNum).moves.get(moveName)?.shortDesc;
    return [`${stats} · range: ${m.range}`, shortDesc].filter(Boolean).join(' — ');
}

/** Re-export the Generations instance for use elsewhere */
export { gens as pmdGenerations };
