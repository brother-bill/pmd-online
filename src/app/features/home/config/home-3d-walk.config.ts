import { BALANCE } from '../../../shared/config/balance.config';

/** How long the camp's 3D walk waits for its parts (doc 58 §1.4). */
export const HOME_3D_WALK = {
    /**
     * The camp's door waits this long (ms) for the camp's first 3D frame,
     * which is held until its house stands (`Camp3dWalkService.holdFirstFrame`,
     * owner: no pop-in at arrival). A six-second wait lifted the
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
     * How long the camp's 3D view may take from going up to reporting itself ready before the walk
     * service calls it failed and the 2D view takes over for the session
     * (`View3dMountDeadline`, owner 2026-11-19). It covers the lazy chunk
     * and the camp's heightmap, either of which can hang without failing.
     * Generous on purpose: the 2D view stays live underneath while the
     * chunk loads, so a slow line loses nothing by waiting.
     */
    mountDeadlineMs: 30_000,
    /**
     * How long a door waits (ms) for a 3D view to go before it hands the
     * walker on: `Camp3dWalkService.leavePlot` resolves only once its
     * overlay has unmounted (`FullViewHost.close`), and nothing else bounds
     * that. Past it the walk is called failed and the player gets the room
     * (or the camp) back, unlocked, to press the door again: a wait that
     * never settled held the walker for good until a reload (Discord
     * 2026-12-07, #6016). A disposal takes a frame or two; six seconds,
     * so a slow phone is not failed for being slow.
     */
    leaveViewMs: 6000,
} as const;
