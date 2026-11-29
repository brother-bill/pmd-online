/**
 * How big an actor's pixel sprite is drawn in a stage set (the camp, the
 * home room): a size that holds STEADY while it walks (owner film,
 * 2026-11-27: "when pikachu is walking to the right, his sprite gets smaller
 * slightly which is jarring"). No three.js: plain numbers.
 *
 * A billboard is drawn at a whole number of screen pixels a texel, so the
 * art stays crisp (`integerTexelScale`, D7). Rounded from the actor's OWN
 * distance to the camera, that whole number flips whenever the distance
 * crosses a rounding boundary: a walker three texel-pixels big jumps to
 * four, a third bigger in one frame, for a few percent of real depth. The
 * camp's camera follows the walker with a dead zone and an ease, the room's
 * does not follow in depth at all, so the walker's distance is always
 * moving, and so the sprite kept popping between sizes.
 *
 * The rule here (`ActorSteadyScale`), for every actor a view draws, so they
 * stay consistent with each other:
 *
 *  1. **One reference depth a view**: the camera's distance to its pivot
 *     (what the player's zoom sets). The view's whole scale is the
 *     perspective size of a texel THERE, rounded.
 *  2. **Sticky** (`stickyTexelScale`): the whole number changes only once
 *     the unrounded size has passed the boundary by `hysteresisPx`, so a
 *     zoom easing to rest on a boundary never dithers between two sizes.
 *  3. **How much depth still counts** (`depthShare`): 0, every actor is
 *     drawn at the view's scale wherever it stands; 1, each at its own
 *     perspective size (the old rule). In between, an actor's distance is
 *     pulled that share of the way (geometrically) from the reference to its
 *     own (`steadyScaleDistance`).
 *  4. **Eased** (`TexelScaleEase`, owner playtest 2026-11-29): when the
 *     whole scale does change (a zoom, the camera's arm pulled in, a turn
 *     that moves the lens), the size drawn moves from the old whole scale to
 *     the new one on a critically damped spring over `settleMs`, and lands
 *     on the new one exactly. Each billboard eases its own drawn scale (so
 *     its shadow, its hand and its reach follow it), and the view eases its
 *     own the same way (so what hangs over a head follows it too).
 *     Reduced motion snaps, as it always did.
 *
 * A sprite drawn bigger or smaller than perspective says is still anchored
 * at its feet (the billboard lays it out from the projected feet), its
 * contact shadow is sized off the size it is drawn at, and what hangs over
 * its head is lifted by `worldScaleAt`, so all three stay on the body.
 */

/** A view's steady-size numbers (`HOME_3D.actorSteadySize`). */
export interface ActorSteadySizeConfig {
    /** 0 to 1: the share of an actor's own depth its size still follows. 0 is one size for the whole view. */
    readonly depthShare: number;
    /** How far past a rounding boundary, in screen px a texel, the unrounded size must go before the whole scale changes. */
    readonly hysteresisPx: number;
}

/**
 * How a change of whole scale is eased onto the screen
 * (`HOME_3D.actorScaleEase`; owner playtest 2026-11-29: "when zoom
 * levels/perspectives change, the sprite of our pokemon scales too, but its
 * very abrupt/jarring/not smooth"). Absent, or `settleMs` 0, the drawn
 * scale snaps to the new whole number in one frame, which is what reduced
 * motion asks for.
 */
export interface ActorScaleEaseConfig {
    /** How long a step from rest takes to come within 2% of the new size, ms (`criticalSpringRate`). */
    readonly settleMs: number;
    /** Once its distance from the whole scale plus its speed over one spring time constant is within this (screen px a texel), the drawn scale lands on it exactly. */
    readonly snapPx: number;
}

/**
 * `ωt` at which a critically damped spring released from rest has 2% of its
 * step left: the root of `(1 + x)e^-x = 0.02`.
 */
const SETTLE_OMEGA_T = 5.8339;

/** A critically damped spring's rate (1/s) that settles a step from rest to 2% in `settleMs`. */
export function criticalSpringRate(settleMs: number): number {
    return (SETTLE_OMEGA_T * 1000) / settleMs;
}

/**
 * One step of a critically damped spring towards `target`, `dtSec` long,
 * worked in closed form (`x(t) = target + (c1 + c2 t)e^-ωt`): two steps of
 * 8 ms land exactly where one of 16 ms does, so the ease is the same at any
 * frame rate. The velocity carries over a change of `target`, so a step
 * that comes in mid-ease bends the motion rather than restarting it.
 */
export function stepCriticalSpring(
    value: number,
    velocity: number,
    target: number,
    dtSec: number,
    omega: number,
): { readonly value: number; readonly velocity: number } {
    const c1 = value - target;
    const c2 = velocity + omega * c1;
    const decay = Math.exp(-omega * dtSec);
    const along = c1 + c2 * dtSec;
    return { value: target + along * decay, velocity: (c2 - omega * along) * decay };
}

/**
 * The drawn scale of one sprite (or one view), eased between whole scales.
 * At rest it IS the whole scale, so the art is pixel-exact there; for the
 * `settleMs` after the whole scale changes it moves through the sizes in
 * between, texels a little uneven for those few frames, instead of jumping
 * a third of its size in one. `step` is handed the clock it is drawn on,
 * so a spec drives it with made-up times.
 */
export class TexelScaleEase {
    private value = 0;
    private velocity = 0;
    private target = 0;
    private lastMs = 0;

    /** The scale to draw, screen px a texel (0 before the first `step`). */
    get shown(): number {
        return this.value;
    }

    /**
     * Ease towards the whole scale `target` at `nowMs` and return the scale
     * to draw. Without `ease` (reduced motion), on the first step, or when
     * the clock went backwards, it snaps. A long gap (a hidden view, a
     * stalled tab) simply finishes the ease.
     */
    step(target: number, nowMs: number, ease?: ActorScaleEaseConfig): number {
        const dtMs = nowMs - this.lastMs;
        // No history before the first step (target 0), whatever the clock says.
        const history = this.target > 0 && dtMs >= 0;
        this.lastMs = nowMs;
        this.target = target;
        if (!ease || !(ease.settleMs > 0) || !history) return this.snap();
        const omega = criticalSpringRate(ease.settleMs);
        const next = stepCriticalSpring(this.value, this.velocity, target, dtMs / 1000, omega);
        this.value = Math.max(1, next.value);
        this.velocity = next.velocity;
        if (Math.abs(this.value - target) + Math.abs(this.velocity) / omega <= ease.snapPx) return this.snap();
        return this.value;
    }

    private snap(): number {
        this.value = this.target;
        this.velocity = 0;
        return this.value;
    }
}

/** The perspective size of one texel `distance` away, screen px, unrounded (`integerTexelScale` rounds it). */
export function texelScreenPx(worldPerTexel: number, distance: number, fovYRad: number, viewportHeightPx: number): number {
    const worldPerScreen = 2 * Math.max(distance, 1e-3) * Math.tan(fovYRad / 2);
    return (worldPerTexel / worldPerScreen) * viewportHeightPx;
}

/**
 * `px` as a whole scale that does not dither: `previous` for as long as
 * `px` is within half a step plus `hysteresisPx` of it, else `px` rounded.
 * Never below 1 (a sprite smaller than its art drops texels). A `previous`
 * that is not a whole number of at least 1 is no history: plain rounding.
 */
export function stickyTexelScale(px: number, previous: number, hysteresisPx: number): number {
    const rounded = Math.max(1, Math.round(px));
    if (!Number.isFinite(px)) return Number.isInteger(previous) && previous >= 1 ? previous : 1;
    if (!Number.isInteger(previous) || previous < 1) return rounded;
    const hold = 0.5 + Math.max(0, hysteresisPx);
    return Math.abs(px - previous) <= hold ? previous : rounded;
}

/**
 * The distance an actor `actual` away is SCALED as, with the view's
 * reference at `reference`: the reference itself at a `depthShare` of 0,
 * its own at 1, and between them along the geometric mean (so "half" is
 * half of the size ratio, near or far).
 */
export function steadyScaleDistance(actual: number, reference: number, depthShare: number): number {
    if (!(reference > 0) || !(actual > 0)) return Math.max(actual, reference, 1e-3);
    const share = Math.min(1, Math.max(0, depthShare));
    if (share === 0) return reference;
    if (share === 1) return actual;
    return reference * Math.pow(actual / reference, share);
}

/**
 * A view's steady scale, this draw. `step` once the camera stands, then
 * every billboard is handed `distanceFor(its own distance)` as the distance
 * to size itself by (`BillboardView.scaleDistance`), and whatever hangs over
 * a head is lifted by `worldScaleAt`.
 */
export class ActorSteadyScale {
    /** The view's whole scale, screen px a texel; 0 before the first `step`. */
    private px = 0;
    /** The distance at which a texel is exactly `px` screen px: what a billboard at the reference is sized by. */
    private snapped = 0;
    private reference = 0;
    private worldPerTexel = 0;
    private fovYRad = 0;
    private viewportHeightPx = 0;
    /** The view's whole scale as it is drawn this frame: `px`, eased (`TexelScaleEase`). */
    private readonly ease = new TexelScaleEase();

    constructor(private readonly config: ActorSteadySizeConfig) {}

    /** The view's whole scale this draw, screen px a texel (0 before the first `step`). */
    get pxPerTexel(): number {
        return this.px;
    }

    /**
     * The view's scale as it is DRAWN this draw, screen px a texel: `pxPerTexel`
     * at rest, between the old whole scale and the new one while a change
     * eases in (`step`'s `ease`). 0 before the first `step`.
     */
    get shownPxPerTexel(): number {
        return this.ease.shown;
    }

    /** How far past a boundary a billboard's own rounding waits (`BillboardView.scaleHysteresisPx`). */
    get hysteresisPx(): number {
        return this.config.hysteresisPx;
    }

    /**
     * This draw's camera: one texel's world size, the camera's distance to
     * its pivot, its vertical fov and the drawing buffer's height. With
     * `nowMs` and `ease` (the same the view hands its billboards,
     * `BillboardView.scaleEase`), a change of whole scale eases in, so what
     * hangs over a head (`worldScaleAt`) rides the sprite's own ease.
     */
    step(worldPerTexel: number, referenceDistance: number, fovYRad: number, viewportHeightPx: number, nowMs = 0, ease?: ActorScaleEaseConfig): void {
        this.worldPerTexel = worldPerTexel;
        this.reference = Math.max(referenceDistance, 1e-3);
        this.fovYRad = fovYRad;
        this.viewportHeightPx = Math.max(1, viewportHeightPx);
        const raw = texelScreenPx(worldPerTexel, this.reference, fovYRad, this.viewportHeightPx);
        this.px = stickyTexelScale(raw, this.px, this.config.hysteresisPx);
        // Where the unrounded size IS the whole scale: every billboard sized by it rounds to `px` with half a step to spare.
        this.snapped = (this.reference * raw) / this.px;
        this.ease.step(this.px, nowMs, ease);
    }

    /** The distance a billboard `actual` away sizes itself by. Before the first `step`, its own. */
    distanceFor(actual: number): number {
        if (this.px === 0) return actual;
        return this.snapped * (steadyScaleDistance(actual, this.reference, this.config.depthShare) / this.reference);
    }

    /** The whole scale an actor `actual` away is drawn at (its history aside): what `distanceFor` rounds to. */
    pxAt(actual: number): number {
        if (this.px === 0) return 0;
        return Math.max(1, Math.round(texelScreenPx(this.worldPerTexel, this.distanceFor(actual), this.fovYRad, this.viewportHeightPx)));
    }

    /**
     * How many times its true size a body `actual` away is drawn: 1 where
     * the drawn scale is the perspective one. A height over its feet (a
     * chat line's, a glyph's) times this is where the drawn head is. While
     * a change of the view's scale eases in, so does this, by the same
     * share, so a name over a head moves with the head. 1 before the first
     * `step`.
     */
    worldScaleAt(actual: number): number {
        if (this.px === 0) return 1;
        return (this.pxAt(actual) * this.ease.shown) / this.px / texelScreenPx(this.worldPerTexel, Math.max(actual, 1e-3), this.fovYRad, this.viewportHeightPx);
    }
}
