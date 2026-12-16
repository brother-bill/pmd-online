import { BALANCE } from '../../../../shared/config/balance.config';
import type { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';

/** Cosmetic state only: no entity, turn, PP, or save is reachable here. */
export interface HubGhostAnimation {
    driver: Pick<PMDAnimationDriver, 'resolveAttackAnim' | 'playAttack' | 'playNamed' | 'playWalk' | 'setIdle'>;
    direction: Direction8;
    walking: boolean;
    flourishUntil: number;
}

export function playHubGhostMove(ghost: HubGhostAnimation, moveName: string, now: number): void {
    const anim = ghost.driver.resolveAttackAnim(
        getPMDMove(moveName).animationType, moveName, ghost.direction,
    );
    ghost.flourishUntil = now + BALANCE.hubMoveFlourishHoldMs;
    if (anim === 'Attack') ghost.driver.playAttack(ghost.direction);
    else ghost.driver.playNamed(anim, ghost.direction);
}

/** Presence keeps positioning the ghost, but cannot stomp a move mid-flourish. */
export function updateHubGhostAnimation(
    ghost: HubGhostAnimation, moving: boolean, direction: Direction8, now: number,
): void {
    if (now < ghost.flourishUntil) return;
    const finished = ghost.flourishUntil > 0;
    ghost.flourishUntil = 0;
    if (moving) {
        if (finished || !ghost.walking || direction !== ghost.direction) {
            ghost.driver.playWalk(direction);
        }
    } else if (finished || ghost.walking || direction !== ghost.direction) {
        ghost.driver.setIdle(direction);
    }
    ghost.walking = moving;
    ghost.direction = direction;
}

/**
 * A ghost coming back into the camera's view (`ghostInView`): its walk or
 * idle in its current facing, played now. `updateHubGhostAnimation` only
 * plays on a change, and while the ghost was out of view nothing was
 * updated, so its body could still be on the frame it was hidden on.
 */
export function showHubGhostNow(ghost: HubGhostAnimation, moving: boolean, direction: Direction8): void {
    ghost.flourishUntil = 0;
    if (moving) ghost.driver.playWalk(direction);
    else ghost.driver.setIdle(direction);
    ghost.walking = moving;
    ghost.direction = direction;
}
