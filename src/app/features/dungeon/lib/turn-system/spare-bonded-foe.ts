import type { Direction8 } from '../../../../shared/types/grid';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { damagingCandidate, highestStrike } from './ally-move-scoring';
import { areHostile, isWalkingPartyAlly } from './entity-queries';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { FLING_MOVE } from './move-support';
import { RangeResolver } from './range-resolver';
import { REGULAR_ATTACK_MOVE } from './regular-attack-move';
import { destinyBondedTo } from './status-engine';

/**
 * A partner leaves a foe alone while hitting it could knock a teammate out
 * through Destiny Bond (player idea, owner 2027-01-01). The foe has linked
 * somebody on the team, so what it loses to a move they lose too
 * (`CombatResolver.shareDestinyBond`).
 *
 * - **When.** The most the partner could deal that foe with ANY damaging
 *   move it may use now, or its regular attack (`highestStrike`), is at
 *   least the HP a linked teammate has left. The leader, another partner, an
 *   escort and the partner itself all count. Short of that it fights the foe
 *   as it always did.
 * - **What it does.** `EnemyAI.decide` picks another foe, aims no damaging
 *   move that would catch this one, and with nobody else to fight keeps to
 *   the leader. The turn engine asks again as each swing comes
 *   (`TurnEngine.sparesBondedFoe`): the blows before it may have cost the
 *   teammate the HP the choice was made on.
 * - **Who.** The allies this client walks. The leader's own attacks are the
 *   player's. On a party floor those allies are the shared escorts, which
 *   the floor host alone decides for, so every member sees one answer.
 *
 * Everything here reads the board only: no RNG, nothing written. With no
 * link on the floor every question is answered before any damage is worked
 * out, so a floor without one replays as it always has.
 */

/**
 * Every body `caster`'s Destiny Bond passes its damage to: the floor's
 * living bodies, and `also`, one the floor's list leaves out (a teammate's
 * mirror the floor host is resolving for). The one list, for the share
 * itself and for the partners who would rather not deal it.
 */
export function bondedOnFloor(
    caster: DungeonEntity,
    context: TurnEngineContext,
    also?: DungeonEntity,
): DungeonEntity[] {
    const bodies = context.getAllCombatants?.() ?? [];
    return destinyBondedTo(caster, also && !bodies.includes(also) ? [...bodies, also] : bodies);
}

/**
 * Does `partner` leave `foe` alone (see the file header)? `casting` is a move
 * it is about to use that is not one of its own (a Dancer's copy, a move a
 * Metronome called), weighed beside them.
 */
export function leavesBondedFoe(
    partner: DungeonEntity,
    foe: DungeonEntity,
    context: TurnEngineContext,
    casting?: string,
): boolean {
    if (context.neutralSides === true || !isWalkingPartyAlly(partner) || !areHostile(partner, foe)) return false;
    const linked = bondedOnFloor(foe, context, partner).filter(body => !areHostile(partner, body));
    if (linked.length === 0) return false;
    const weakest = Math.min(...linked.map(body => body.stats.hp));
    const fells = (moveName: string | undefined) => highestStrike(partner, foe, moveName, context) >= weakest;
    return (
        fells(undefined) ||
        (casting !== undefined && fells(casting)) ||
        partner.moves.some(moveName => damagingCandidate(partner, moveName, context) && fells(moveName))
    );
}

/**
 * Would `ally`'s strike with `moveName` (undefined: the regular attack)
 * toward `direction` reach a foe it leaves alone? It reads what the strike
 * would reach, not the AI's narrower aim, and puts the facing back. A status
 * move passes nothing on, so it is never held, except Fling, which hurts
 * the body it throws and the one it throws it at. A move of the ally's own
 * that the scorer never offers (a Comeuppance down a chain) is weighed like
 * a called one.
 */
export function allyHoldsForBond(
    ally: DungeonEntity,
    moveName: string | undefined,
    direction: Direction8,
    context: TurnEngineContext,
): boolean {
    if (context.neutralSides === true || !isWalkingPartyAlly(ally)) return false;
    const foes = (context.getAllCombatants?.() ?? []).filter(
        body => areHostile(ally, body) && bondedOnFloor(body, context, ally).length > 0,
    );
    if (foes.length === 0) return false;
    const holds = (foe: DungeonEntity) => leavesBondedFoe(ally, foe, context, moveName);
    if (moveName === FLING_MOVE) return foes.some(holds);
    const name = moveName ?? REGULAR_ATTACK_MOVE;
    try {
        if (getPMDMove(name).category === 'Status') return false;
    } catch {
        return false;
    }
    const facing = ally.direction;
    ally.direction = direction;
    try {
        const reached = RangeResolver.findTargetsInRange(ally, name, context);
        return foes.some(foe => reached.includes(foe) && holds(foe));
    } finally {
        ally.direction = facing;
    }
}
