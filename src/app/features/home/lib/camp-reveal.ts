/*
 * The camp's staged reveal (owner 2026-11-30, playing the West Road on
 * High: "it would be nice if we didn't have to wait for everything to load
 * in perfectly before showing the room ... perhaps we can save on the
 * amount we're loading initially before showing the room and have some
 * subtle popin if needed"). No three.js: the scene hands in its promises
 * and its clock, and stands what this works out. Outside the folders the
 * camp chunk's cap measures (`camp-3d-chunk.spec.ts`), as the plain math
 * the scene leans on is.
 *
 * What the reveal waits for, and what it does not, is `CAMP_REVEAL`'s two
 * lists: the scene's `revealReady` is the first, and everything in the
 * second is asked for, built or shown only once the reveal is drawn.
 */

import { CAMP_3D } from '../config/camp-3d.config';

/**
 * The two halves of a camp's arrival, by what the player stands on, walks
 * into or is lit by (the first frame waits for it) and what is set dressing
 * (it streams in after, nearest first where it can). Words for a spec and
 * the probe, and the order the scene opens the second in.
 */
export const CAMP_REVEAL = {
    /** The first frame worth showing waits for each of these. */
    required: [
        // The ground, the water, the forest's trees and rocks, the exits and the light: built with the scene, before its first frame.
        'ground',
        'lighting',
        // The house's model (its walls: what the player walks into), with no limit of its own.
        'house',
        // The yard's pieces, the road sign and the pickups, within the first frame's limit.
        'props',
        // The leader's own sprite, within the same limit: never a camp with nobody in it.
        'leader',
        // The Cliff's cloud sea: the fall never reads as ending on bare ground.
        'clouds',
        // What the first frame draws (its lens on the leader), compiled and linked first where the
        // context links off the main thread (KHR_parallel_shader_compile); nothing ahead elsewhere.
        'programs',
    ],
    /** Asked for only once the first frame is drawn, in this order. */
    deferred: [
        // The rest of what is drawn, one program a drawn frame, where the context links off the main
        // thread; on every context, what a zoom or a turn is about to draw goes first.
        'programs',
        // The blade lawn and its ground cover: built, compiled, then grown in from the leader outwards.
        'lawn',
        // The flower models growing wild.
        'wildFlowers',
        // The authored landscaping's models (its rocks stand in until each lands), each compiled before it stands.
        'scenery',
    ],
} as const;

export type CampRevealPart = (typeof CAMP_REVEAL)['required'][number] | (typeof CAMP_REVEAL)['deferred'][number];

/** Resolves true once `promise` settles, or false at `ms`, whichever is first. Never rejects. */
export function settledWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), Math.max(0, ms));
        void promise.then(() => undefined, () => undefined).then(() => {
            clearTimeout(timer);
            resolve(true);
        });
    });
}

/**
 * The gate the deferred half waits on (`CAMP_REVEAL.deferred`), opened once:
 * `opened` resolves at the first `open()`, and never before. Built open
 * (`open` true) it has already resolved: a scene built unstaged (a spec's,
 * the default) asks for everything at once, as before.
 *
 * It also keeps the scene's clock for it (`CAMP_3D.reveal`): told the
 * reveal is on screen (`shown`), it opens `afterFrames` drawn frames and
 * `afterMs` later (`drawn`), so what the deferred half builds never lands
 * under the curtain's fade; and its backstop (`backstop`, `openMs`) opens it
 * whatever the reveal is doing.
 */
export class CampRevealGate {
    readonly opened: Promise<void>;
    private release: () => void = () => undefined;
    private done: boolean;
    /** The drawn frame, and the ms on the draw clock, from which `drawn` opens; null until `shown`. */
    private atFrame: number | null = null;
    private atMs = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(open = false) {
        this.done = open;
        this.opened = open ? Promise.resolve() : new Promise<void>(resolve => (this.release = resolve));
    }

    get isOpen(): boolean {
        return this.done;
    }

    open(): void {
        if (this.done) return;
        this.done = true;
        this.dispose();
        this.release();
    }

    /** Open `CAMP_3D.reveal.openMs` from now at the latest. Once. */
    backstop(): void {
        if (!this.done) this.timer ??= setTimeout(() => this.open(), CAMP_3D.reveal.openMs);
    }

    /** The reveal is on screen as of drawn frame `frame`, at `nowMs`: open after `afterFrames` more and `afterMs`. Once. */
    shown(frame: number, nowMs: number): void {
        if (this.done || this.atFrame !== null) return;
        this.atFrame = frame + CAMP_3D.reveal.afterFrames;
        this.atMs = nowMs + CAMP_3D.reveal.afterMs;
    }

    /** Frame `frame` was drawn at `nowMs`: open if the reveal has been on screen long enough. */
    drawn(frame: number, nowMs: number): void {
        if (this.atFrame !== null && frame >= this.atFrame && nowMs >= this.atMs) this.open();
    }

    /** Let go of the backstop (the scene went). */
    dispose(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }
}

/**
 * The lawn's grow clock (`CAMP_3D.reveal.growMs`): begun when the lawn lands,
 * started on its first draw, and over once the ring has passed every plant
 * (`campGrowRadius`). Reduced motion ends it at once, whole.
 */
export class CampLawnGrow {
    /** When the grow began (ms, the draw clock), -1 until its first draw; null while nothing grows. */
    private from: number | null = null;
    private reach = 0;

    get growing(): boolean {
        return this.from !== null;
    }

    /** The lawn landed: grow out to `reach` world units, from the next draw. */
    begin(reach: number): void {
        this.reach = reach;
        this.from = -1;
    }

    /** How far the lawn has grown at `nowMs`, or null: whole, and the grow is over. */
    step(nowMs: number, reducedMotion: boolean): number | null {
        if (this.from === null) return null;
        if (this.from < 0) this.from = nowMs;
        const radius = reducedMotion ? null : campGrowRadius(nowMs - this.from, CAMP_3D.reveal.growMs, this.reach);
        if (radius === null) this.from = null;
        return radius;
    }
}

/**
 * How far the lawn has grown out from where it started, world units, at
 * `elapsedMs` of `growMs` (an ease out: quick near the leader, slowing at
 * the edge), to `reach` plus the rising band: past it every plant stands
 * whole. Null once the grow is over (or with no time to grow in): the
 * scene stands everything whole then.
 */
export function campGrowRadius(elapsedMs: number, growMs: number, reach: number): number | null {
    if (!(growMs > 0) || !(elapsedMs < growMs) || !(reach > 0)) return null;
    const t = Math.max(0, elapsedMs) / growMs;
    return reach * (1 - (1 - t) * (1 - t));
}

/**
 * How much of a plant `distance` from where the lawn grows out of stands
 * at `radius`, over a rising `band`: 0 not yet reached, 1 whole. The lawn's
 * shaders hold this same rule (`uGrow`), so a nearer plant is never shorter
 * than a farther one.
 */
export function campGrowShare(distance: number, radius: number, band: number): number {
    return Math.min(1, Math.max(0, (radius - distance) / Math.max(band, 1e-6)));
}
