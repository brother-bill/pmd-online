/**
 * Walk camera (doc 58 §1.4): the follow along x. Its yaw is 0 and its pitch
 * the stage camera's (`HOME_3D_STAGE.pitch`).
 */
export const HOME_3D_WALK = {
    followDamping: 8,
    minAspect: 0.1,
    /**
     * A door's curtain waits at most this long (ms) for the next 3D view's
     * first frame (`SceneLoadingService.holdReveal`, owner 2026-11-04: no 2D
     * flash at the tent's door). Long enough for the lazy 3D chunk on a slow
     * line; past it the 2D picture shows and the 3D view lands on top.
     */
    doorHoldMs: 6000,
    /**
     * How long the walk view waits for the room's pictures and models before
     * it calls its first frame drawn anyway (`reportFirstFrame`): a model on
     * a slow line lands after the cover lifts rather than holding it.
     */
    firstFrameSettleMs: 2500,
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
