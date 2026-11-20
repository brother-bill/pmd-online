import { InjectionToken } from '@angular/core';

import { HOME_3D_WALK } from '../config/home-3d-walk.config';

/**
 * The ways the home room's or the camp's 3D view can fail, as the walk
 * services hear them (`Home3dWalkService.fail`, `Camp3dWalkService.fail`).
 * Every one ends the same way: the 2D view, one notice, and no 3D again
 * this session until the player toggles (owner 2026-11-19: 2D is the last
 * resort, and only that). The reason is for the console line and the
 * handoff table (`docs/handoffs/view-3d-fallback.md`), never for the player.
 *
 *  - `chunk`: the lazy 3D chunk did not download (offline, a stale deploy's
 *    404): the host's `@defer` reached `@error`.
 *  - `context-lost`: the view's `lostContext`: the browser took the WebGL
 *    context, the renderer could not be created, the scene's build threw,
 *    a frame threw, or required art never came.
 *  - `timeout`: the view never reported itself ready within the mount
 *    deadline (a chunk or a heightmap that hangs, never failing).
 */
export type View3dFailure = 'chunk' | 'context-lost' | 'timeout';

/**
 * How long a 3D view may take to report itself ready
 * (`HOME_3D_WALK.mountDeadlineMs`). A token so a spec can run the deadline
 * on the real clock in milliseconds; the app never provides it.
 */
export const VIEW_3D_MOUNT_DEADLINE_MS = new InjectionToken<number>('VIEW_3D_MOUNT_DEADLINE_MS', {
    providedIn: 'root',
    factory: () => HOME_3D_WALK.mountDeadlineMs,
});

/**
 * One timer: armed when a walk service puts its 3D view up, disarmed when
 * the view reports itself ready or the view closes. Fired, it calls
 * `onTimeout` once. Re-arming restarts it.
 */
export class View3dMountDeadline {
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly ms: number,
        private readonly onTimeout: () => void,
    ) {}

    get armed(): boolean {
        return this.timer !== null;
    }

    arm(): void {
        this.disarm();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.onTimeout();
        }, Math.max(0, this.ms));
    }

    disarm(): void {
        if (this.timer === null) return;
        clearTimeout(this.timer);
        this.timer = null;
    }
}
