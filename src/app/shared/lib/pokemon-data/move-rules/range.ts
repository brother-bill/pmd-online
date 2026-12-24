import type { Move } from '@pkmn/data';
import { getCanonMoveRange } from '../pmd-canon-ranges';
import { getChosenMoveRange } from '../pmd-chosen-ranges';
import { pmdGenerations } from '../pmd-generations';
import type { PMDMoveRange, PMDMoveTarget } from '../pmd-types';
import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Priority and area reach (doc 83 §3.5, §3.13, §4.2, §4.3).
 *
 * The adapter resolves a move's reach in doc 83 §2's order: the override
 * row, then the Explorers of Sky row (`CANON_MOVE_RANGES`, which holds
 * every EoS move), then the owner's hand choices (`CHOSEN_MOVE_RANGES`), then
 * the two rules below, then `classifyMove`'s shape heuristics. So these rules
 * only ever answer for a move EoS never had.
 *
 * - **Priority to the dash (§4.2).** The dungeon has no in-turn order to
 *   move up, so priority becomes reach: a damaging move with priority above
 *   zero is `front-2`, physical and special alike, with a row that does not
 *   cut corners, as EoS's own dash group's does not (used, it passes a wall
 *   corner anyway; the row only steers the AI, `passesWallCorner`). +1, +2 and above all map the same way
 *   (§6(d)'s default). A negative priority means nothing and is dropped.
 * - **Field-wide to the room or the floor (§4.3).** A floor state (a
 *   weather, a terrain, a room such as Trick Room) is `floor` with target
 *   `all`, which touches no body. Anything that touches a body is `room`
 *   (§6(e)'s default): hazards are laid in the user's room, team moves reach
 *   the teammates in it, and a damaging or status move aimed at everyone
 *   reaches everyone in it.
 *
 * Neither rule reaches through a wall: `RangeResolver` walks and floods only
 * the tiles the user could stand on, and drops a body inside a wall unless
 * the user could stand there too (doc 83 §5.2).
 */

/** A move's dungeon reach: its range, who it is aimed at, and whether it cuts corners. */
export interface MoveReach {
    readonly range: PMDMoveRange;
    readonly target: PMDMoveTarget;
    readonly cutsCorners: boolean;
}

/** §4.2: the dash. Two tiles, a row without corner cutting (EoS's dash group). */
export const DASH_REACH: MoveReach = Object.freeze({ range: 'front-2', target: 'enemy', cutsCorners: false });

/** §4.3: a weather, terrain or room. One floor state; no body is a target. */
export const FLOOR_STATE_REACH: MoveReach = Object.freeze({ range: 'floor', target: 'all', cutsCorners: true });

/** §4.3: everyone in the user's room, allies included (Earthquake's reach, doc 07 §3.5). */
const ROOM_ALL_REACH: MoveReach = Object.freeze({ range: 'room', target: 'all', cutsCorners: true });

/**
 * §4.3: the foes in the user's room (a hazard's room, a status move aimed at
 * every foe, and Expanding Force spread by Psychic Terrain, `floorMoveReach`).
 */
export const ROOM_FOES_REACH: MoveReach = Object.freeze({ range: 'room', target: 'enemy', cutsCorners: true });

/** §4.3: the user and its teammates in the room (a screen, Tailwind, a team heal). */
const ROOM_PARTY_REACH: MoveReach = Object.freeze({ range: 'room', target: 'party', cutsCorners: true });

/**
 * The dex targets a status move uses on itself or one teammate. A sound
 * move aimed this way (Clangorous Soul) is not a room move.
 */
const SELF_OR_ALLY_TARGETS: ReadonlySet<string> = new Set(['self', 'adjacentAlly', 'adjacentAllyOrSelf']);

/** §4.2: a damaging move with priority above zero is the dash. */
export function priorityReach(move: Move): MoveReach | undefined {
    if (move.category === 'Status' || (move.priority ?? 0) <= 0) return undefined;
    return DASH_REACH;
}

/** Whether a field-wide move sets one floor state rather than touching bodies. */
function setsFloorState(move: Move): boolean {
    return !!(move.weather || move.terrain || move.pseudoWeather);
}

/** §4.3: a field-wide or side-wide move's room or floor. */
export function fieldReach(move: Move): MoveReach | undefined {
    if (move.category !== 'Status') {
        // A damaging move aimed at everyone (the dex's Earthquake shape).
        return move.target === 'all' ? ROOM_ALL_REACH : undefined;
    }
    switch (move.target) {
        case 'all':
            // Snowscape, Psychic Terrain: one floor state. Teatime and Court
            // Change act on bodies, so they reach the room instead.
            return setsFloorState(move) ? FLOOR_STATE_REACH : ROOM_ALL_REACH;
        case 'foeSide':
            // Sticky Web: traps on tiles in the user's room.
            return ROOM_FOES_REACH;
        case 'allySide':
        case 'allyTeam':
        case 'allies':
            // Aurora Veil, Gear Up, Life Dew: the user's side in its room.
            // Missing `allies` let Life Dew fall to the single-target rule,
            // the foe in front, which it then healed (#chat 2026-12-05).
            return ROOM_PARTY_REACH;
        case 'allAdjacent':
        case 'allAdjacentFoes':
            // A status move that harms bodies: every foe in the room.
            return ROOM_FOES_REACH;
    }
    const isSound = !!(move.flags as Record<string, number | boolean> | undefined)?.['sound'];
    // A sound status move is heard by every foe in the room (Noble Roar).
    if (isSound && !SELF_OR_ALLY_TARGETS.has(move.target)) return ROOM_FOES_REACH;
    return undefined;
}

/** The category rules' reach for a move with no override or EoS row: the dash first, then the field. */
export function ruleReach(move: Move): MoveReach | undefined {
    return priorityReach(move) ?? fieldReach(move);
}

/** The ranges that reach past the tiles around the user. */
const AREA_RANGES: ReadonlySet<PMDMoveRange> = new Set<PMDMoveRange>(['around-2', 'room', 'floor']);

/** The dex priority: override, then the dex. */
export function resolvePriority(input: MoveRuleInput): Resolved<number> {
    return resolveLayers({ override: input.mechanics?.priority, dex: input.dex?.priority ?? 0 });
}

/**
 * The adapter's range, with the layer it came from: the override row's
 * `range`, the EoS row (`CANON_MOVE_RANGES`), a hand choice
 * (`CHOSEN_MOVE_RANGES`, an override too), one of this file's rules, or
 * `classifyMove`'s shape heuristics (the dex).
 */
export function resolveRange(input: MoveRuleInput): Resolved<PMDMoveRange> {
    let source: Resolved<PMDMoveRange>['source'] = 'dex';
    if (input.override?.range !== undefined) source = 'override';
    else if (getCanonMoveRange(input.id)) source = 'eos';
    else if (getChosenMoveRange(input.id)) source = 'override';
    else {
        const classified = classifiedDex(input);
        if (classified && ruleReach(classified)) source = 'rule';
    }
    return { value: input.range, source };
}

/**
 * The dex entry the adapter classified: gen 9, else the newest generation
 * that has the move, the same walk back `getPMDMove` takes (Corrosive Gas
 * is gen 8 only).
 */
function classifiedDex(input: MoveRuleInput): Move | undefined {
    if (input.dex) return input.dex;
    for (let gen = 8; gen >= 3; gen--) {
        const found = pmdGenerations.get(gen).moves.get(input.id);
        if (found) return found;
    }
    return undefined;
}

export const rangeRule: MoveCategoryRule = {
    category: 'range',
    matches: (input, fields) =>
        AREA_RANGES.has(fields.range) || (fields.priority > 0 && input.dex !== undefined && input.dex.category !== 'Status'),
};
