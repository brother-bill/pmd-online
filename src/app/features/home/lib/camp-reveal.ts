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
 * A gate opened once: `opened` resolves at the first `open()`, and never
 * before. Built open (`open` true) it has already resolved: a scene built
 * unstaged (a spec's, the default) asks for everything at once, as before.
 */
export class CampRevealGate {
    readonly opened: Promise<void>;
    private release: () => void = () => undefined;
    private done: boolean;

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
        this.release();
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
