import { getPMDMove, userMoveEffect, type PMDMove } from '../../../../shared/lib/pokemon-data';
import { REGULAR_ATTACK_MOVE } from './combat-resolver';
import type { MoveVfxHit } from './combat-vfx';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { RangeResolver } from './range-resolver';
import { strikeUser } from './strike-inputs';

/**
 * The particles a swing will play, before anybody has rolled it (doc 55
 * §4.4). A non-host attacker on a host-combat floor sends its `strike` at
 * decision time and the outcome comes back from the floor host, so at its own
 * hit frame it knows WHERE the move goes and nothing else: the tiles a move
 * reaches are a function of the board (`RangeResolver`), while whether it
 * lands, and for how much, is the host's roll.
 *
 * One entry per body in range, or one aimed at nothing when the swing meets
 * nobody (it ends where the board stopped it, as a real miss does). Empty for
 * a move with nothing to draw. The fields match `vfxHitsFromResults` exactly,
 * so the same `emitMoveVfx` plays them.
 *
 * Reads the board only: no RNG, no state written.
 */
export function predictStrikeVfx(
    attacker: DungeonEntity,
    action: Pick<EntityAction, 'moveName' | 'confused'>,
    context: TurnEngineContext,
): MoveVfxHit[] {
    const moveName = action.moveName ?? REGULAR_ATTACK_MOVE;
    let move: PMDMove | null = null;
    try {
        move = getPMDMove(moveName);
        move = userMoveEffect(move, strikeUser(attacker, move, context));
    } catch {
        move = null;
    }
    if (!move?.particleKey && !move?.beamKey) return [];
    const drawn: MoveVfxHit = {
        particleKey: move.particleKey,
        fallbackKey: move.particleFallbackKey,
        animationType: move.animationType,
        beamKey: move.beamKey,
        beamFallbackKey: move.beamFallbackKey,
        beamShape: move.beamShape,
        ...(move.vfxAnchor === 'user' ? { anchor: 'user' as const } : {}),
        attacker: { ...attacker.position },
    };
    const { targets, end } = RangeResolver.findStrikeReach(attacker, moveName, context, action.confused);
    if (targets.length === 0) return [end ? { ...drawn, end } : drawn];
    return targets.map(target => ({ ...drawn, target: { ...target.position } }));
}
