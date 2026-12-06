import type { HiddenPlace } from './mechanics-types';

/**
 * Out of view on a two-turn move's charge turn (doc 83 §3.8, Explorers of
 * Sky's Flying, Bouncing, Digging, Diving and Shadow Force statuses): where
 * each such move keeps its user, which moves still reach it there, and which
 * hit it twice as hard. A leaf, so `pmd-move-power.ts` reads it without the
 * rule files (`deferred.ts` re-exports it).
 */

/**
 * Where each out-of-view move keeps its user for the charge turn. The EoS
 * five are Fly, Bounce, Dig, Dive and Shadow Force. Phantom Force is Shadow
 * Force's later twin (Rescue Team DX gives it the same status), and Sky
 * Drop takes its user into the sky as Fly does. The foe it would carry up
 * in the mainline stays where it is: nothing here moves a second body.
 */
const HIDDEN_PLACE: Readonly<Record<string, HiddenPlace>> = {
    Fly: 'sky',
    Bounce: 'sky',
    'Sky Drop': 'sky',
    Dig: 'underground',
    Dive: 'underwater',
    'Shadow Force': 'vanished',
    'Phantom Force': 'vanished',
};

/**
 * The moves that reach a body in each place. EoS: Gust, Twister, Thunder
 * and Sky Uppercut reach the sky; Earthquake and Magnitude reach
 * underground (Fissure does not, unlike the mainline); Surf and Whirlpool
 * reach underwater; nothing reaches a body Shadow Force took away. Hurricane,
 * Smack Down and Thousand Arrows are the mainline's later moves that reach
 * the sky, kept for a move EoS never had (doc 83 §2).
 */
const HIDDEN_PLACE_REACHED_BY: Readonly<Record<HiddenPlace, ReadonlySet<string>>> = {
    sky: new Set(['Gust', 'Twister', 'Thunder', 'Sky Uppercut', 'Hurricane', 'Smack Down', 'Thousand Arrows']),
    underground: new Set(['Earthquake', 'Magnitude']),
    underwater: new Set(['Surf', 'Whirlpool']),
    vanished: new Set(),
};

/**
 * The moves that hit a body in that place twice as hard, as each one's
 * shipped description says (`pmd-move-descriptions.ts`): Gust and Twister
 * on a flying or bouncing target, Earthquake and Magnitude on one
 * underground, Surf and Whirlpool on one under the water. Thunder and Sky
 * Uppercut reach the sky at their usual damage. The factor is
 * `PMD_VARIABLE_DAMAGE.hiddenBodyScalar`.
 */
const HIDDEN_PLACE_DOUBLED_BY: Readonly<Record<HiddenPlace, ReadonlySet<string>>> = {
    sky: new Set(['Gust', 'Twister']),
    underground: new Set(['Earthquake', 'Magnitude']),
    underwater: new Set(['Surf', 'Whirlpool']),
    vanished: new Set(),
};

/** Where a body charging this move is for the turn, or `null` when the charge leaves it in view. */
export function hiddenPlaceOf(chargingMove: string | null | undefined): HiddenPlace | null {
    return chargingMove ? (HIDDEN_PLACE[chargingMove] ?? null) : null;
}

/** Whether a move reaches a body in that place. */
export function reachesHiddenPlace(moveName: string, place: HiddenPlace): boolean {
    return HIDDEN_PLACE_REACHED_BY[place].has(moveName);
}

/** Whether a move hits a body in that place twice as hard. */
export function doublesOnHiddenPlace(moveName: string, place: HiddenPlace | null | undefined): boolean {
    return !!place && HIDDEN_PLACE_DOUBLED_BY[place].has(moveName);
}
