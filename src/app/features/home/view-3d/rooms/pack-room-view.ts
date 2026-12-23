/** Where the lens stands round what it looks at, as `PmdOrbitCamera` turns it. */
export interface ViewAngle {
    readonly az: number;
    readonly polar: number;
}

/** So much of a piece out of sight is still a good look at it. */
const WELL_SEEN = 0.12;
/** What half a turn costs, as a share out of sight: the view turns no further than it gains by. */
const HALF_TURN = 0.15;
const DIRECTIONS = 12;

/**
 * The look at a piece that hides least of it: the one there is while that is
 * good, or else the nearest of a ring of others, from each height.
 * `hidden` says how much is out of sight from one, 0 to 1; past `most` it
 * need not count on.
 */
export function clearestView(now: ViewAngle, heights: readonly number[], hidden: (view: ViewAngle, most: number) => number): ViewAngle {
    const here = hidden(now, 1);
    if (here <= WELL_SEEN) return now;
    let best = now;
    let least = here;
    for (const polar of new Set([now.polar, ...heights])) {
        for (let n = 0; n < DIRECTIONS; n++) {
            // Out to both sides in turn, so the goal is never more than half a turn off.
            const by = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * ((Math.PI * 2) / DIRECTIONS);
            const view = { az: now.az + by, polar };
            const turn = (Math.abs(by) / Math.PI) * HALF_TURN;
            if (turn >= least) break;
            const cost = hidden(view, least - turn) + turn;
            if (cost < least - 1e-6) [best, least] = [view, cost];
        }
    }
    return best;
}

/** Places beside a thing as the lens sees it, then behind it, `off` meters from its middle: never between the two. */
export function besideView(at: { readonly x: number; readonly z: number }, off: number, az: number): { readonly x: number; readonly z: number }[] {
    return [90, -90, 125, -125, 180].map(degrees => {
        const angle = az + (degrees / 180) * Math.PI;
        return { x: at.x + Math.sin(angle) * off, z: at.z + Math.cos(angle) * off };
    });
}
