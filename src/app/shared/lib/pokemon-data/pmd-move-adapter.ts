import type { Move, TypeName } from '@pkmn/data';

import type { PMDMove, PMDMoveRange, PMDMoveTarget, PMDAnimationType } from './pmd-types';
import { assertMovePower } from './pmd-move-power';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { getCanonMoveRange } from './pmd-canon-ranges';
import { pmdGenerations as gens } from './pmd-generations';
import {
    DEFAULT_PARTICLE_FALLBACK,
    fallbackBeamKeyForType,
    fallbackParticleKeyForType,
} from '../../config/type-particle-fallback';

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
 * Classify a move the canon table doesn't know (new-gen moves; PMD stopped
 * at gen 6-ish) into PMD range/target/corner data, using the mainline dex
 * signals. Mirrors how the classic games mapped each family:
 *
 * - Status on self/team           → self / room-party
 * - Status on the field/foes-wide → room or floor
 * - Priority physical             → front-2 dash (Quick Attack family)
 * - Contact physical              → front-1 melee
 * - Non-contact physical (throws) → front-1 spit, cuts corners
 * - allAdjacent(/Foes)            → around-1 burst
 * - Damaging sound                → around-1 burst (Bug Buzz family)
 * - Special, base power ≥ 70      → front-10 line (Flamethrower family)
 * - Special, weaker               → front-1 spit, cuts corners (Ember family)
 */
export function classifyMove(move: Move): {
    range: PMDMoveRange;
    target: PMDMoveTarget;
    cutsCorners: boolean;
} {
    const flags = (move.flags ?? {}) as Record<string, number | boolean>;
    const isSound = !!flags['sound'];
    const isContact = !!flags['contact'];

    if (move.category === 'Status') {
        if (move.target === 'self') {
            return { range: 'self', target: 'self', cutsCorners: false };
        }
        if (move.target === 'allySide' || move.target === 'allyTeam') {
            // Team screens/buffs read as "team members in the room" in PMD
            return { range: 'room', target: 'party', cutsCorners: true };
        }
        if (move.target === 'adjacentAlly' || move.target === 'adjacentAllyOrSelf') {
            return { range: 'front-1', target: 'ally', cutsCorners: false };
        }
        if (move.target === 'all') {
            // Field effects (weather, terrain, rooms) affect the floor
            return { range: 'floor', target: 'all', cutsCorners: true };
        }
        if (
            move.target === 'foeSide' ||
            move.target === 'allAdjacent' ||
            move.target === 'allAdjacentFoes' ||
            isSound
        ) {
            return { range: 'room', target: 'enemy', cutsCorners: true };
        }
        // Single-target status: a close-range attempt, PMD-style
        return { range: 'front-1', target: 'enemy', cutsCorners: true };
    }

    // Damaging AoE shapes first
    if (move.target === 'allAdjacent') {
        return { range: 'around-1', target: 'all', cutsCorners: true };
    }
    if (move.target === 'allAdjacentFoes' || isSound) {
        return { range: 'around-1', target: 'enemy', cutsCorners: true };
    }
    if (move.target === 'all') {
        return { range: 'room', target: 'all', cutsCorners: true };
    }

    if (move.category === 'Physical') {
        if ((move.priority ?? 0) > 0) {
            // Priority physical = the dash family (Quick Attack, Aqua Jet)
            return { range: 'front-2', target: 'enemy', cutsCorners: false };
        }
        if (isContact) {
            return { range: 'front-1', target: 'enemy', cutsCorners: false };
        }
        // Non-contact physical: thrown rocks/bones — short lob, cuts corners
        return { range: 'front-1', target: 'enemy', cutsCorners: true };
    }

    // Special: strong beams travel, weak spits stay close (the classic split —
    // Ember/Water Gun are front-tile, Flamethrower/Ice Beam are lines)
    if ((move.basePower ?? 0) >= 70) {
        return { range: 'front-10', target: 'enemy', cutsCorners: true };
    }
    return { range: 'front-1', target: 'enemy', cutsCorners: true };
}

/**
 * Infer animation type from move category and range. Special-category
 * moves at close range are still shots/spits (Water Gun), not lunges.
 */
function inferAnimationType(category: string, range: PMDMoveRange): PMDAnimationType {
    if (category === 'Status') return 'status';
    if (range === 'front-1' || range === 'front-1-wide' || range === 'front-2') {
        return category === 'Special' ? 'projectile' : 'melee';
    }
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
    // Some legacy moves are 'Unobtainable' (not 'Past') in the latest gen —
    // e.g. Cut in gen 9 — which the existence filter drops. PMD keeps every
    // real move, so walk back through generations until one knows it.
    for (let g = genNum; g >= 3; g--) {
        const moveData = gens.get(g).moves.get(moveName);
        if (moveData) return adaptMove(moveData);
    }
    // Unknown move → Tackle fallback
    return createTackleFallback(moveName);
}

/**
 * Infer a particle key from the move's display name.
 * Converts "Ember" → "Ember", "Air Slash" → "Air_Slash".
 * The particle resolver will try suffixes (.None, .Dir8, etc.)
 * and falls through to `particleFallbackKey` (this move's TYPE burst) if no
 * matching asset exists — a miss is a wrong-looking effect now, never an
 * invisible move (doc 30 §1.7).
 */
function inferParticleKey(move: Move): string {
    return move.name.replace(/ /g, '_');
}

/**
 * Convert a @pkmn/data Move into a PMDMove.
 *
 * Range/target/corner resolution order (doc 07):
 *   1. PMD_MOVE_OVERRIDES — this game's explicit tuning
 *   2. CANON_MOVE_RANGES — the mainline PMD games' data (wiki transcription)
 *   3. classifyMove — dex-signal heuristics for moves PMD never shipped
 */
function adaptMove(move: Move): PMDMove {
    // Generated EoS import (PP / sure-hit accuracy / description) is the base
    // layer; a hand-authored override for the same move always wins.
    const override = { ...PMD_MOVE_DATA[move.id], ...PMD_MOVE_OVERRIDES[move.id] };
    const canon = getCanonMoveRange(move.id);
    const inferred = canon ?? classifyMove(move);

    const range = override?.range ?? inferred.range;
    const target = override?.target ?? inferred.target;
    const cutsCorners = override?.cutsCorners ?? inferred.cutsCorners;
    const category = override?.pmdCategory ?? move.category;
    const animationType = override?.animationType ?? inferAnimationType(category, range);
    // A typeless move is cast AS Normal, so it also looks Normal — the
    // fallback follows the resolved type, not the dex one.
    const type = (override?.isTypeless ? 'Normal' : move.type) as TypeName;

    const adapted: PMDMove = {
        id: move.id,
        name: move.name,
        type,
        category,
        basePower: override?.pmdPower ?? move.basePower,
        accuracy: override?.pmdAccuracy ?? (move.accuracy === true ? 100 : move.accuracy),
        pp: override?.pmdPp ?? move.pp,
        maxPp: override?.pmdPp ?? move.pp,
        ginseng: 0,

        range,
        target,
        cutsCorners,
        isTypeless: override?.isTypeless ?? false,

        animationType,
        particleKey: override?.particleKey ?? inferParticleKey(move),
        // Carried even when the key is hand-authored: an authored key can
        // rot (a renamed sheet) and the cost of the extra string is nil.
        particleFallbackKey: fallbackParticleKeyForType(type),
        // Beams (doc 30 §3.3, A5). `beamKey` always draws; `beamFallbackKey`
        // only stands in for the type BURST when the move's own particle key
        // resolves to nothing — which is why the type table is the floor
        // under the hand-authored row rather than the other way round.
        beamKey: override?.beamKey,
        beamFallbackKey: override?.beamFallbackKey ?? fallbackBeamKeyForType(type),
        beamShape: override?.beamShape,

        isLinked: false,
        isSealable: true,
    };
    assertMovePower(adapted);
    return adapted;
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
        particleFallbackKey: DEFAULT_PARTICLE_FALLBACK,
    };
}

/**
 * One move's facts as fields, for a panel that labels each one (the army
 * picker's move details, `app-move-details`). The numbers are the
 * PMD-adapted move's, as `getPMDMove` resolves it; an accuracy of 0 is a
 * sure hit. `description` is registry English, PMD's own line where the
 * game had one and the mainline shortDesc otherwise, and undefined when
 * neither knows the move.
 */
export interface MoveDetails {
    readonly name: string;
    readonly type: TypeName;
    readonly category: PMDMove['category'];
    readonly basePower: number;
    readonly accuracy: number;
    readonly maxPp: number;
    readonly range: PMDMoveRange;
    readonly target: PMDMoveTarget;
    readonly description: string | undefined;
}

export function moveDetails(moveName: string, genNum = 9): MoveDetails {
    const m = getPMDMove(moveName, genNum);
    // Prefer the PMD-authentic description; fall back to the mainline @pkmn
    // shortDesc (covers the J–R moves the reference truncated, and gen-5+ moves
    // the classic PMD list never had).
    const pmdDesc =
        PMD_MOVE_OVERRIDES[m.id]?.pmdDescription ?? PMD_MOVE_DATA[m.id]?.pmdDescription;
    const description = pmdDesc ?? gens.get(genNum).moves.get(moveName)?.shortDesc;
    return {
        name: m.name,
        type: m.type,
        category: m.category,
        basePower: m.basePower,
        accuracy: m.accuracy,
        maxPp: m.maxPp,
        range: m.range,
        target: m.target,
        description,
    };
}

/**
 * Human-readable move info (doc 08 Info panels): PMD-adapted numbers plus
 * the mainline short description for the effect. One English line, built
 * from `moveDetails`.
 */
export function describeMove(moveName: string, genNum = 9): string {
    const m = moveDetails(moveName, genNum);
    const stats =
        m.category === 'Status'
            ? `${m.type} · Status`
            : `${m.type} · ${m.category} · ${m.basePower} power · ${m.accuracy}% accuracy`;
    return [`${stats} · range: ${m.range}`, m.description].filter(Boolean).join(' — ');
}

/** Re-export the Generations instance for use elsewhere */
export { gens as pmdGenerations };
