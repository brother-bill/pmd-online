import type { Move, TypeName } from '@pkmn/data';

import type { PMDMove, PMDMoveRange, PMDMoveTarget, PMDAnimationType, PMDVfxAnchor } from './pmd-types';
import { assertMovePower } from './pmd-move-power';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { PMD_MOVE_DESCRIPTIONS } from './pmd-move-descriptions';
import { formeMoveType, type MoveUser } from './battle-formes';
import { getCanonMoveRange } from './pmd-canon-ranges';
import { getChosenMoveRange } from './pmd-chosen-ranges';
import { moveRangeShortKey } from './move-range-tiles';
import { ruleReach } from './move-rules/range';
import { eosStatusMoveAccuracy } from './move-rules/status-chance';
import { rampageStrikePower } from './move-rules/multi-hit';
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
 * Classify a move the canon table doesn't know (moves Explorers of Sky never
 * had: the canon table holds every EoS move) into PMD range/target/corner
 * data, using the mainline dex signals. Doc 83's category rules answer
 * first (`move-rules/range.ts`):
 *
 * - Damaging, priority above zero → front-2 dash (§4.2: Jet Punch, Thunderclap)
 * - Field-wide or side-wide       → room, or floor for a floor state (§4.3)
 *
 * and the rest is how the classic games shaped each family:
 *
 * - Status on self                → self
 * - Status on one teammate        → front-1 ally
 * - Status on one foe             → front-1, cuts corners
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
    const ruled = ruleReach(move);
    if (ruled) return { ...ruled };

    const flags = (move.flags ?? {}) as Record<string, number | boolean>;
    const isSound = !!flags['sound'];
    const isContact = !!flags['contact'];

    if (move.category === 'Status') {
        if (move.target === 'self') {
            return { range: 'self', target: 'self', cutsCorners: false };
        }
        if (move.target === 'adjacentAlly' || move.target === 'adjacentAllyOrSelf') {
            return { range: 'front-1', target: 'ally', cutsCorners: false };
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

    if (move.category === 'Physical') {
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

/** Ranges that are an area around (or beyond) the user rather than an aim at one tile. */
const AREA_RANGES: ReadonlySet<PMDMoveRange> = new Set<PMDMoveRange>([
    'around-1',
    'around-2',
    'front-area',
    'room',
    'floor',
]);

/**
 * Where a move's particle plays (`PMDVfxAnchor`), from its data.
 *
 * A `status`-animated move that acts on OTHERS (target `enemy` or `all`)
 * plays on its USER when either:
 * - its range is an area (room, floor, around, cone): the move goes out from
 *   the user to whoever is there — Growl, Leer, Tail Whip, Sweet Scent,
 *   Stun Spore, the weathers, terrains and hazards; or
 * - it is a sound move (dex `sound` flag): the noise comes out of the user —
 *   Screech, Sing, Supersonic, Metal Sound.
 *
 * Everything else plays on the target: an aimed status (Hypnosis, Glare),
 * any attack (melee lands, projectiles travel, specials already cast at the
 * user and land on each victim), and self/party buffs, which play on the
 * bodies they buff (Swords Dance on the user, Howl on each member).
 */
export function inferVfxAnchor(input: {
    animationType: PMDAnimationType;
    range: PMDMoveRange;
    target: PMDMoveTarget;
    isSound: boolean;
}): PMDVfxAnchor {
    if (input.animationType !== 'status') return 'target';
    if (input.target !== 'enemy' && input.target !== 'all') return 'target';
    return AREA_RANGES.has(input.range) || input.isSound ? 'user' : 'target';
}

/**
 * Real moves of the main series that `pmdGenerations` holds out of every
 * generation: Let's Go's partner moves, the Team Star Torques, and a move the
 * dex lists ahead of its game (Nihil Light). Nothing teaches one, so they
 * stay out of every move list; asked for by name, each is still itself. A
 * G-Max move and a fan-made one are not among them.
 */
const HELD_OUT: ReadonlySet<string> = new Set(['LGPE', 'Unobtainable', 'Future']);

/**
 * The dex's own row for a move by name, or undefined when no main-series game
 * has it. A move the latest generation calls 'Unobtainable' (Cut, Hold Back,
 * Burn Up, V-create) is not in that generation's list, so this walks back to
 * the newest one that knows it, then asks for the ones held out of all.
 */
export function dexMove(moveName: string, genNum = 9): Move | undefined {
    for (let g = genNum; g >= 3; g--) {
        const move = gens.get(g).moves.get(moveName);
        if (move) return move;
    }
    const heldOut = gens.get(genNum).dex.moves.get(moveName);
    return heldOut.exists && HELD_OUT.has(heldOut.isNonstandard ?? '') ? (heldOut as unknown as Move) : undefined;
}

/**
 * Resolve a move name to a full PMDMove.
 * Falls back to Tackle behavior if the dex has no such move (`dexMove`).
 *
 * @param moveName - The move name to look up
 * @param genNum - Generation number (default: 9 for latest)
 */
export function getPMDMove(moveName: string, genNum = 9): PMDMove {
    const move = dexMove(moveName, genNum);
    return move ? adaptMove(move) : createTackleFallback(moveName);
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
 * The dex layer of a move's accuracy. The dex writes `true` for a move that
 * makes no accuracy check at all, and what that becomes depends on whether
 * Explorers of Sky has the move:
 *
 * - It does not (Disarming Voice): a sure hit, 0, as in the main series
 *   (doc 83 §4.6). Not 100, which still rolls against the target's evasion
 *   and the user's accuracy stages.
 * - It does (Roar, Mean Look): 100. The Explorers import marks its own sure
 *   hits, so a row without the mark is a move that can miss there.
 */
export function dexMoveAccuracy(move: Pick<Move, 'id' | 'accuracy'>): number {
    if (move.accuracy !== true) return move.accuracy;
    return Object.hasOwn(PMD_MOVE_DATA, move.id) ? 100 : 0;
}

/**
 * Convert a @pkmn/data Move into a PMDMove.
 *
 * Range/target/corner resolution order (doc 07):
 *   1. PMD_MOVE_OVERRIDES — this game's explicit tuning
 *   2. CHOSEN_MOVE_RANGES — the owner's hand choices (pmd-chosen-ranges.ts):
 *      a later game's range over Explorers' (Hyper Voice), and moves the
 *      rules got wrong
 *   3. CANON_MOVE_RANGES — the mainline PMD games' data (wiki transcription),
 *      which holds every Explorers of Sky move
 *   4. classifyMove — doc 83's range rules (move-rules/range.ts), then
 *      dex-signal heuristics, for moves PMD never shipped
 */
function adaptMove(move: Move): PMDMove {
    // Generated EoS import (PP / sure-hit accuracy, facts only) is the base
    // layer; a hand-authored override for the same move always wins.
    const override = { ...PMD_MOVE_DATA[move.id], ...PMD_MOVE_OVERRIDES[move.id] };
    const inferred = getChosenMoveRange(move.id) ?? getCanonMoveRange(move.id) ?? classifyMove(move);

    const range = override?.range ?? inferred.range;
    const target = override?.target ?? inferred.target;
    const cutsCorners = override?.cutsCorners ?? inferred.cutsCorners;
    const category = override?.pmdCategory ?? move.category;
    const animationType = override?.animationType ?? inferAnimationType(category, range);
    const vfxAnchor =
        override?.vfxAnchor ??
        inferVfxAnchor({
            animationType,
            range,
            target,
            isSound: !!(move.flags as Record<string, unknown> | undefined)?.['sound'],
        });
    // A typeless move is cast AS Normal, so it also looks Normal — the
    // fallback follows the resolved type, not the dex one.
    const type = (override?.isTypeless ? 'Normal' : move.type) as TypeName;

    const adapted: PMDMove = {
        id: move.id,
        name: move.name,
        type,
        category,
        // A hand power wins; a rampage's strike is its share of the dex's
        // power (`rampageStrikePower`, doc 83 §3.1).
        basePower: override?.pmdPower ?? rampageStrikePower(move.id, move.basePower),
        // Override, then EoS (the generated sure hit, then the status moves'
        // transcribed accuracy, `move-rules/status-chance.ts`), then the dex.
        accuracy:
            override?.pmdAccuracy ??
            eosStatusMoveAccuracy(move.id) ??
            dexMoveAccuracy(move),
        pp: override?.pmdPp ?? move.pp,
        maxPp: override?.pmdPp ?? move.pp,
        ginseng: 0,

        range,
        target,
        cutsCorners,
        isTypeless: override?.isTypeless ?? false,

        animationType,
        particleKey: override?.particleKey ?? inferParticleKey(move),
        // `particleFallbackKey` is carried even when the key is
        // hand-authored: an authored key can rot (a renamed sheet) and the
        // cost of the extra string is nil.
        particleFallbackKey: fallbackParticleKeyForType(type),
        // Beams (doc 30 §3.3, A5). `beamKey` always draws; `beamFallbackKey`
        // only stands in for the type BURST when the move's own particle key
        // resolves to nothing — which is why the type table is the floor
        // under the hand-authored row rather than the other way round.
        beamKey: override?.beamKey,
        beamFallbackKey: override?.beamFallbackKey ?? fallbackBeamKeyForType(type),
        beamShape: override?.beamShape,
        ...(vfxAnchor === 'user' ? { vfxAnchor } : {}),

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
 * sure hit. `description` is registry English: this game's own line
 * (pmd-move-descriptions.ts) where it has one, the mainline shortDesc
 * otherwise, and undefined when neither knows the move.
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
    // Prefer this game's own line (a hand override, then the hand-written
    // table); fall back to the mainline @pkmn shortDesc for the moves the
    // table does not cover (mostly gen-5+ moves the classic PMD list never had).
    const pmdDesc = PMD_MOVE_OVERRIDES[m.id]?.pmdDescription ?? PMD_MOVE_DESCRIPTIONS[m.id];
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
 * The type `user` itself gives the move `moveId`, whatever floor it stands on:
 * its forme's or breed's (`formeMoveType`: Ivy Cudgel has the worn mask's,
 * Raging Bull the Tauros breed's), or its first type for Revelation Dance.
 * Undefined when nothing about the user decides it.
 */
function userOwnMoveType(moveId: string, user: MoveUser): TypeName | undefined {
    if (PMD_MOVE_OVERRIDES[moveId]?.damageRule === 'user-type') {
        return gens.get(9).species.get(user.formeSpecies ?? user.species)?.types[0];
    }
    return formeMoveType(user.species, user.formeSpecies, moveId);
}

/**
 * `moveDetails` as `user` uses the move. On a floor the type is the one its
 * next strike would have (`MoveUser.typeNow`: Weather Ball has the sky's,
 * Terrain Pulse the terrain's); off one it is what the user alone decides
 * (`userOwnMoveType`). With no user it is the move's own. Every screen that
 * shows a move of one Pokémon reads this.
 */
export function userMoveDetails(moveName: string, user?: MoveUser | null): MoveDetails {
    const details = moveDetails(moveName);
    if (!user) return details;
    const type = user.typeNow?.(moveName) ?? userOwnMoveType(getPMDMove(moveName).id, user);
    return type ? { ...details, type } : details;
}

/** The user of one strike: whose move it is, and the type the strike has where a floor has settled it. */
export interface StrikeUser extends MoveUser {
    /**
     * The type this use hits as (the turn system's `strikeMoveType`): the
     * weather's for Weather Ball, the terrain's for Terrain Pulse, the user's
     * live type for Revelation Dance, an ability's or Ion Deluge's for a
     * Normal move. Absent, only what the user's species decides is known.
     */
    readonly strikeType?: TypeName;
}

/**
 * `move` as it is drawn when `user` uses it: its type's effect is the one of
 * the type the strike has, so Hangry Mode's Aura Wheel is a Dark burst and not
 * a bolt, and a Fire type's Revelation Dance is embers. A move with a sheet of
 * its own still draws that sheet. Only the effect: `type` stays the dex's,
 * which the damage roll reads beside the strike's (`strikeMoveType`).
 * Everything that draws a strike asks this, so the attacker's screen and its
 * teammates' show one effect.
 */
export function userMoveEffect(move: PMDMove, user?: StrikeUser | null): PMDMove {
    // No strike to ask (a teammate's moves, fetched ahead): what the user alone decides.
    const type = user ? (user.strikeType ?? userOwnMoveType(move.id, user)) : undefined;
    if (!type) return move;
    // Weather Ball's sheets are one per sky: the plain ball, the fire, the
    // water. Its bare name plays all of them at once. A sky with no sheet
    // (rock, ice) misses on purpose and draws the type's effect.
    const drawn = move.id === 'weatherball'
        ? { ...move, particleKey: type === move.type ? 'Weather_Ball.None' : `Weather_Ball_${type}` }
        : move;
    if (type === move.type) return drawn;
    return {
        ...drawn,
        // The type's own beam, never the move's: a Thunder Shock that hits as Normal is no bolt.
        particleFallbackKey: fallbackParticleKeyForType(type),
        beamFallbackKey: fallbackBeamKeyForType(type),
    };
}

/** A screen's translate call, as `describeMove` asks for one. */
export type MoveTextTranslate = (key: string, params?: Record<string, string>) => string;

/**
 * Human-readable move info (doc 08 Info panels): PMD-adapted numbers plus
 * the mainline short description for the effect. One line, built from
 * `moveDetails`. The range is the move card's own word, tile count and all
 * ("Range: Line 10 tiles", `story.moveDetails.rangeLine` over
 * `moveRangeShortKey`), translated through the caller's `t`; the rest is
 * still registry English.
 */
export function describeMove(moveName: string, t: MoveTextTranslate, genNum = 9): string {
    const m = moveDetails(moveName, genNum);
    const stats =
        m.category === 'Status'
            ? `${m.type} · Status`
            : `${m.type} · ${m.category} · ${m.basePower} power · ${m.accuracy}% accuracy`;
    const range = t('story.moveDetails.rangeLine', { range: t(moveRangeShortKey(m.range)) });
    return [`${stats} · ${range}`, m.description].filter(Boolean).join(' — ');
}

/** Re-export the Generations instance for use elsewhere */
export { gens as pmdGenerations };
