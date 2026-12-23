import { InjectionToken } from '@angular/core';

import { HOME_3D_WALK } from '../config/home-3d-walk.config';

/**
 * The ways the home room's or the camp's 3D view can fail, as the walk
 * services hear them (`Home3dWalkService.fail`, `Camp3dWalkService.fail`).
 * Every one ends the same way: the 2D view, one notice, and no 3D again
 * this session until the player tries it again (owner 2026-11-19: 2D is the last
 * resort, and only that). The reason is for the console line and the
 * handoff table (`records/handoffs/view-3d-fallback.md`), never for the player.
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
 * (`HOME_3D_WALK.mountDeadlineMs`). A token so a spec can name a short
 * deadline it then runs out on `VIEW_3D_DEADLINE_TIMER`; the app never
 * provides it.
 */
export const VIEW_3D_MOUNT_DEADLINE_MS = new InjectionToken<number>('VIEW_3D_MOUNT_DEADLINE_MS', {
    providedIn: 'root',
    factory: () => HOME_3D_WALK.mountDeadlineMs,
});

/**
 * What a mount deadline schedules on: `setTimeout` in the app. A spec
 * provides a manual one (`ManualTimer`, `src/testing/fakes/manual-timer.ts`)
 * and runs the time out itself, so no case races the real clock (a 20ms
 * deadline under a loaded full run fired late, 2026-11-19).
 */
export interface View3dDeadlineTimer {
    set(callback: () => void, ms: number): unknown;
    clear(handle: unknown): void;
}

const REAL_DEADLINE_TIMER: View3dDeadlineTimer = {
    set: (callback, ms) => setTimeout(callback, ms),
    clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** The scheduler every walk service's and the overlay's mount deadline runs on; the app never provides it. */
export const VIEW_3D_DEADLINE_TIMER = new InjectionToken<View3dDeadlineTimer>('VIEW_3D_DEADLINE_TIMER', {
    providedIn: 'root',
    factory: () => REAL_DEADLINE_TIMER,
});

/**
 * One timer: armed when a walk service puts its 3D view up, disarmed when
 * the view reports itself ready or the view closes. Fired, it calls
 * `onTimeout` once. Re-arming restarts it.
 */
export class View3dMountDeadline {
    private timer: unknown = null;

    constructor(
        private readonly ms: number,
        private readonly onTimeout: () => void,
        private readonly scheduler: View3dDeadlineTimer = REAL_DEADLINE_TIMER,
    ) {}

    get armed(): boolean {
        return this.timer !== null;
    }

    arm(): void {
        this.disarm();
        this.timer = this.scheduler.set(() => {
            this.timer = null;
            this.onTimeout();
        }, Math.max(0, this.ms));
    }

    disarm(): void {
        if (this.timer === null) return;
        this.scheduler.clear(this.timer);
        this.timer = null;
    }
}
