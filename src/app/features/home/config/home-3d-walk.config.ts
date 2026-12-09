import { BALANCE } from '../../../shared/config/balance.config';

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
     * The camp's door waits this long (ms) for the camp's first 3D frame,
     * which is held until its house stands (`Camp3dWalkService.holdFirstFrame`,
     * owner: no pop-in at arrival). The room's `doorHoldMs` lifted the
     * curtain onto a camp whose house was still out waiting for its model
     * whenever the chunk, the build and the model together took more than
     * six seconds, as they did under load in Build Site Images run
     * 45897801567. It is the curtain's own time limit
     * (`BALANCE.sceneLoading.timeLimitMs`), which lifts it at the latest
     * anyway; the card says the wait is slow from `slowAfterMs`, and a view
     * that never gets ready is failed by `mountDeadlineMs`, which closes it
     * and so lifts the curtain onto the 2D camp.
     */
    campDoorHoldMs: BALANCE.sceneLoading.timeLimitMs,
    /**
     * How long the walk view waits for the room's pictures and models before
     * it calls its first frame drawn anyway (`reportFirstFrame`): a model on
     * a slow line lands after the cover lifts rather than holding it. The
     * camp waits this long for its yard's models, and for its house's with
     * no limit of its own (`campDoorHoldMs`).
     */
    firstFrameSettleMs: 2500,
    /**
     * Decorate in 3D swaps one 3D view for another (walk mode and the docked
     * editor's view, both ways), and the outgoing view's picture is held,
     * dimmed under the loading indicator, until the incoming one has drawn
     * (`View3dHandoverService`, owner playtest 2026-11-29: "If I am in 3d,
     * it doesn't need to load 2d sprites while 3d loads in, just have a
     * loading state"). Past this the incoming view is failed onto the 2D
     * view with the fallback notice, as a view that never gets ready is
     * (`mountDeadlineMs`): the loading curtain's own time limit, so the
     * hold and a door's curtain give a slow device the same time.
     */
    handoverHoldMs: BALANCE.sceneLoading.timeLimitMs,
    /** The held picture fades off the incoming view over this long (ms); reduced motion cuts. */
    handoverLiftMs: 150,
    /**
     * How long a 3D view (the room's walk mode, its docked editor, the camp)
     * may take from going up to reporting itself ready before the walk
     * service calls it failed and the 2D view takes over for the session
     * (`View3dMountDeadline`, owner 2026-11-19). It covers the lazy chunk
     * and the camp's heightmap, either of which can hang without failing.
     * Generous on purpose: the 2D view stays live underneath while the
     * chunk loads, so a slow line loses nothing by waiting.
     */
    mountDeadlineMs: 30_000,
    /**
     * How long a door waits (ms) for a 3D view to go before it hands the
     * walker on: the room's walk mode (`Home3dWalkService.leaveRoom`) and the
     * camp's (`Camp3dWalkService.leavePlot`) both resolve only once their
     * overlay has unmounted (`FullViewHost.close`), and nothing else bounds
     * that. Past it the walk is called failed and the player gets the room
     * (or the camp) back, unlocked, to press the door again: a wait that
     * never settled held the walker for good until a reload (Discord
     * 2026-12-07, #6016). A disposal takes a frame or two; this is the same
     * six seconds as the door's curtain hold (`doorHoldMs`), so a slow phone
     * is not failed for being slow.
     */
    leaveViewMs: 6000,
    /**
     * A friend-plot sign's words over it in a 3D view (`app-view-3d-label`,
     * owner 2026-11-20: three "For sale" boxes hung over the camp for good).
     * They show at full strength while the leader is within
     * `signLabelFullCells` cells of the sign, fade out on a straight ramp
     * to none at `signLabelGoneCells`, and step aside while the walk-up
     * prompt names the sign (it says the same words). `walkUpPromptRadiusPx`
     * is 3.5 cells, so the words are up a little before the prompt is.
     */
    signLabelFullCells: 4,
    signLabelGoneCells: 6,
    /** The fade moves in steps this big, so a walk is a few change-detection passes rather than one a frame. */
    labelFadeStep: 0.1,
    /**
     * A label hung over a thing beside the walker is raised over the
     * walker's head (`labelFootY`) when it is within this many of the
     * label's ems of that head across the screen: about half a short
     * label's width.
     */
    labelLeaderClearanceEm: 4,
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
