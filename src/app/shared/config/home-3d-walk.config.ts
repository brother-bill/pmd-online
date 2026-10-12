/**
 * Walk camera (doc 58 §1.4): the follow along x. Its yaw and pitch are the
 * stage camera's walk stops (`HOME_3D_STAGE.walk`).
 */
export const HOME_3D_WALK = {
    followDamping: 8,
    minAspect: 0.1,
} as const;

/** Clamp the follow to the room edges; when the whole room fits, keep its centre. */
export function home3dWalkFollowX(current: number, leader: number, roomHalfWidth: number,
    visibleHalfWidth: number, dtSec: number, reducedMotion: boolean): number {
    const limit = Math.max(0, roomHalfWidth - visibleHalfWidth);
    const goal = Math.min(limit, Math.max(-limit, leader));
    const blend = reducedMotion ? 1 : 1 - Math.exp(-HOME_3D_WALK.followDamping * dtSec);
    // Zooming out or widening the viewport can shrink the allowed span
    // under an already-following camera. Keep that frame inside it too.
    return Math.min(limit, Math.max(-limit, current + (goal - current) * blend));
}
