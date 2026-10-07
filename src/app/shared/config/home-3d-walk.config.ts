/** Walk camera (doc 58 §1.4): room-relative movement, a narrow front arc. */
export const HOME_3D_WALK = {
    minAzimuth: -0.35,
    maxAzimuth: 0.35,
    polar: 0.85,
    followDamping: 8,
    degreesPerHalfTurn: 180,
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
