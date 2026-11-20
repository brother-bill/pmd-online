import { BALANCE } from '../../../../shared/config/balance.config';
import { angleToDir8 } from '../../../../shared/lib/grid/grid-util';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';

/**
 * Which way the leader faces the mouse pointer (#4540): the octant the
 * pointer sits in, seen from the leader's centre, every direction an equal
 * 45° arc (`angleToDir8`). Both points are WORLD px, so camera zoom and
 * scroll are the caller's to undo first.
 *
 * Null while the pointer is inside the leader's own tile
 * (`BALANCE.dungeonClickWalk.pointerFaceDeadZonePx` either side of its
 * centre on both axes): there is no direction to read there, and a facing
 * that spun as the pointer crossed the sprite would flicker.
 */
export function faceTowardPointer(leaderWorld: GridPosition, pointerWorld: GridPosition): Direction8 | null {
    const dx = pointerWorld.x - leaderWorld.x;
    const dy = pointerWorld.y - leaderWorld.y;
    const dead = BALANCE.dungeonClickWalk.pointerFaceDeadZonePx;
    if (Math.abs(dx) < dead && Math.abs(dy) < dead) return null;
    return angleToDir8(Math.atan2(dy, dx));
}
