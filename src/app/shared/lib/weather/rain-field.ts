/**
 * Rain as single drops (design doc 17, 2026-11-10): the simulation half,
 * with no Phaser in it, so the spec can step it and read where every drop is.
 * The dungeon's weather, the square's two weathers and a story scene's rain
 * all draw one of these (`RainLayer`, beside it).
 *
 * Coordinates are the canvas's own px, origin top-left, `+y` down: what the
 * player sees, whatever the camera zoom. The layer draws them through one
 * `Graphics` object scaled by `1 / zoom`, so a drop is the same size on
 * screen at every zoom, as the tiled skies are.
 *
 * **The rain belongs to the world, not the camera** (owner playtest
 * 2026-11-29: "the rain moves with the camera"). Every frame the layer hands
 * the field the camera's view (`follow`), and the field moves every drop and
 * every ring by what the camera did since the last frame, so a drop keeps its
 * own path over the ground and a ring stays where its drop landed while the
 * camera follows the leader. The field still only covers the view plus a
 * margin: a drop the camera leaves behind wraps round to the far side of that
 * margin, off screen, so the count is constant and the cost does not grow
 * with the map. Most drops ride at parallax 1 (on the ground); the nearest
 * share (`RainProfile.nearLayer`) ride a little faster than the ground, never
 * slower, and never at 0, which was the fault.
 *
 * The floor is seen from above at a slant, so rain cannot fall from the top
 * of the screen to the bottom. Each drop appears anywhere, falls a short way
 * along `velocity` for its own `fallSeconds`, and lands where it is, now
 * and then leaving a flat ring. Every drop has a depth: a near drop is
 * longer, faster and brighter than a far one, and that spread is the
 * parallax.
 *
 * Presentation only. The random stream is this field's own and never the
 * gameplay RNG (`rng.ts`), whose draws peers must agree on.
 */

/**
 * On-screen velocity in canvas px per second, `+x` right and `+y` DOWN,
 * as the player sees it. For a tiled sky it is the drift of the art. For
 * rain it is the fall of a drop at middle depth.
 */
export interface ScreenVelocity {
    x: number;
    y: number;
}

/**
 * Rain as a field of single drops. Lengths are in ART px, the same unit a
 * `bg/` sheet's pixels are in, so a streak is drawn at the overlays' one
 * pixel scale and never looks finer or coarser than the snow beside it.
 */
export interface RainProfile {
    /** Drops per 10,000 canvas px² of screen. The field scales to the canvas. */
    density: number;
    /** Hard cap on drops, whatever the screen size: the cost bound on a big canvas. */
    maxDrops: number;
    /** Streak length, far drop → near drop (art px). */
    length: readonly [number, number];
    /** Fall speed as a multiple of `velocity`, far → near. This is the parallax. */
    speed: readonly [number, number];
    /** Per-drop opacity, far → near (times the layer's `weatherOverlayAlpha`). */
    alpha: readonly [number, number];
    /** How long a drop falls before it lands, in seconds. */
    fallSeconds: readonly [number, number];
    /** Streak width (art px). */
    thickness: number;
    color: number;
    /** Share of landings that leave a ring. A few, not every drop. */
    splashChance: number;
    splashMs: number;
    /** A ring's final half-width (art px). Rings are drawn flat (half height). */
    splashRadius: number;
    /**
     * The nearest drops, nearer the camera than the ground: the `share` of
     * drops with the greatest depth move by `parallax` times the camera's
     * scroll (more than 1, so they slide past a little faster than the
     * ground). Every other drop, and every ring, is at 1.
     */
    nearLayer: { share: number; parallax: number };
    /**
     * `prefers-reduced-motion`: the same rain, calmer. Fewer drops falling
     * slower, shorter streaks, no splashes. The rain does not freeze,
     * because a still sheet of streaks over the floor reads as scratches,
     * not weather.
     */
    reducedMotion: {
        densityScale: number;
        speedScale: number;
        lengthScale: number;
    };
}

export interface RainDrop {
    /** The HEAD of the streak (its lowest point), in canvas px. */
    x: number;
    y: number;
    /** Streak length, canvas px. */
    length: number;
    /** Velocity, canvas px per second. */
    vx: number;
    vy: number;
    /** Peak opacity, 0..1 (before the layer's own alpha). */
    alpha: number;
    /** Seconds since this drop appeared, and how long it falls. */
    age: number;
    life: number;
    /** How far it moves with the camera's scroll: 1 on the ground, a little more when near. */
    parallax: number;
}

export interface RainSplash {
    x: number;
    y: number;
    /** ms since the drop landed. */
    ageMs: number;
}

/**
 * What the field needs of the camera to keep its rain on the world: the
 * canvas it draws over, the zoom about that canvas's middle (Phaser's main
 * camera zooms about its center) and the scroll, in world px.
 */
export interface RainView {
    width: number;
    height: number;
    zoom: number;
    scrollX: number;
    scrollY: number;
}

export interface RainFieldOptions {
    profile: RainProfile;
    /** The fall of a middle-depth drop, canvas px per second. */
    velocity: ScreenVelocity;
    /** Canvas px per art px: the overlays' one pixel scale. */
    pixelScale: number;
    /** A [0, 1) stream. Its own, never the gameplay RNG. */
    random: () => number;
    reducedMotion?: boolean;
}

/** A frame longer than this is a stall (a hidden tab, a floor build), not rain. */
const MAX_STEP_SECONDS = 0.1;
/** A drop fades in over this share of its fall, so none pops into being. */
const FADE_IN_SHARE = 0.2;
/** The step `prewarm` runs the rain at: one 60 Hz frame. */
const PREWARM_STEP_MS = 1000 / 60;

/**
 * Where a world point is drawn on the canvas, for something at `parallax`
 * (1: on the ground). Phaser's camera: `(world - scroll * parallax - center)
 * * zoom + center`, the zoom about the middle of the canvas.
 */
export function worldToCanvas(
    view: RainView,
    world: { x: number; y: number },
    parallax = 1,
): { x: number; y: number } {
    const zoom = view.zoom || 1;
    const cx = view.width / 2;
    const cy = view.height / 2;
    return {
        x: (world.x - view.scrollX * parallax - cx) * zoom + cx,
        y: (world.y - view.scrollY * parallax - cy) * zoom + cy,
    };
}

/** The world point under a canvas point: `worldToCanvas`'s inverse. */
export function canvasToWorld(
    view: RainView,
    canvas: { x: number; y: number },
    parallax = 1,
): { x: number; y: number } {
    const zoom = view.zoom || 1;
    const cx = view.width / 2;
    const cy = view.height / 2;
    return {
        x: (canvas.x - cx) / zoom + cx + view.scrollX * parallax,
        y: (canvas.y - cy) / zoom + cy + view.scrollY * parallax,
    };
}

/** `value` wrapped into `[low, low + period)`. */
export function wrapInto(value: number, low: number, period: number): number {
    if (!(period > 0)) return low;
    return low + ((((value - low) % period) + period) % period);
}

/** The view a Phaser camera shows, as the field reads it (a spec's double may lack a scroll). */
export function rainViewOf(camera: {
    width: number;
    height: number;
    zoom?: number;
    scrollX?: number;
    scrollY?: number;
}): RainView {
    return {
        width: camera.width,
        height: camera.height,
        zoom: camera.zoom || 1,
        scrollX: camera.scrollX ?? 0,
        scrollY: camera.scrollY ?? 0,
    };
}

export class RainField {
    readonly drops: RainDrop[] = [];
    readonly splashes: RainSplash[] = [];
    private width = 0;
    private height = 0;
    /** The view the drops were last placed under; undefined until the first `follow`. */
    private view?: RainView;

    constructor(private readonly options: RainFieldOptions) {}

    /** How many drops a `width × height` canvas gets: density, capped. */
    static dropCount(
        profile: RainProfile,
        width: number,
        height: number,
        reducedMotion = false,
    ): number {
        const scale = reducedMotion ? profile.reducedMotion.densityScale : 1;
        const cap = Math.round(profile.maxDrops * scale);
        const wanted = Math.round(((width * height) / 10_000) * profile.density * scale);
        return Math.max(0, Math.min(cap, wanted));
    }

    /** The calm variant's on. */
    get reducedMotion(): boolean {
        return !!this.options.reducedMotion;
    }

    /**
     * How far past each edge of the canvas the field reaches (canvas px):
     * the longest streak, so a drop whose head is past an edge can still
     * trail into view, and a drop wrapped round lands out of sight.
     */
    get margin(): number {
        return this.options.profile.length[1] * this.options.pixelScale;
    }

    /**
     * The field's whole extent in canvas px: the view, `margin` on every
     * side, and past that as far as a drop can fall or blow in its life (a
     * drop appears anywhere over the view and falls on from there). A drop
     * the camera leaves behind wraps to the far side of it. Because a drop
     * that fell out of view on its own is still inside, only the camera's
     * move ever wraps one, and a wrapped drop lands out of sight: it comes
     * into view as the camera goes on, or falls in from above the screen.
     */
    bounds(width = this.width, height = this.height): { x: number; y: number; w: number; h: number } {
        const m = this.margin;
        const { profile, velocity } = this.options;
        // A drop's fall is `velocity * speed * life`; reduced motion slows both alike, so it is the same.
        const reach = (v: number) => v * profile.speed[1] * profile.fallSeconds[1];
        const fx = reach(velocity.x);
        const fy = reach(velocity.y);
        const left = m + Math.max(0, -fx);
        const top = m + Math.max(0, -fy);
        return {
            x: -left,
            y: -top,
            w: width + left + m + Math.max(0, fx),
            h: height + top + m + Math.max(0, fy),
        };
    }

    /**
     * Fit the field to the canvas. A size change adds or drops drops at the
     * end of the list; the rest keep falling where they were.
     */
    resize(width: number, height: number): void {
        if (width === this.width && height === this.height) return;
        this.width = width;
        this.height = height;
        const count = RainField.dropCount(this.options.profile, width, height, this.reducedMotion);
        this.drops.length = Math.min(this.drops.length, count);
        while (this.drops.length < count) {
            const drop = this.spawn();
            // Mid-fall from the start, or the first rain to show would all
            // land in the same instant.
            drop.age = this.options.random() * drop.life;
            drop.x += drop.vx * drop.age;
            drop.y += drop.vy * drop.age;
            this.drops.push(drop);
        }
    }

    /**
     * Keep the rain on the world under `view`: every drop and ring moves by
     * what the camera did since the last call (scroll, zoom, a resized
     * canvas), at its own parallax, and a drop that leaves the field wraps
     * to the far side of it, so the count never changes here. A ring that
     * leaves the field is simply done. Then the field is fitted to the
     * canvas (`resize`). The first call only records the view.
     */
    follow(view: RainView): void {
        const last = this.view;
        this.view = { ...view };
        if (last && !sameRainView(last, view)) {
            const bounds = this.bounds(view.width, view.height);
            for (const drop of this.drops) {
                const at = worldToCanvas(view, canvasToWorld(last, drop, drop.parallax), drop.parallax);
                drop.x = wrapInto(at.x, bounds.x, bounds.w);
                drop.y = wrapInto(at.y, bounds.y, bounds.h);
            }
            for (let i = this.splashes.length - 1; i >= 0; i--) {
                const splash = this.splashes[i];
                const at = worldToCanvas(view, canvasToWorld(last, splash));
                splash.x = at.x;
                splash.y = at.y;
                const outside =
                    at.x < bounds.x || at.x >= bounds.x + bounds.w || at.y < bounds.y || at.y >= bounds.y + bounds.h;
                if (outside) this.splashes.splice(i, 1);
            }
        }
        this.resize(view.width, view.height);
    }

    /**
     * Run the rain for `ms` before anyone sees it, at 60 Hz, so the first
     * frame on screen is rain that has been falling for a while: drops at
     * every age and rings already spreading where some landed, rather than
     * a field that has only just begun.
     */
    prewarm(ms: number): void {
        // Counted, not summed, so float drift never adds a sliver of a frame.
        const steps = Math.ceil(ms / PREWARM_STEP_MS - 1e-9);
        for (let i = 0; i < steps; i++) this.step(Math.min(PREWARM_STEP_MS, ms - i * PREWARM_STEP_MS));
    }

    /** Advance every drop and ring by `dtMs`. */
    step(dtMs: number): void {
        const seconds = Math.min(Math.max(0, dtMs) / 1000, MAX_STEP_SECONDS);
        for (let i = 0; i < this.drops.length; i++) {
            const drop = this.drops[i];
            drop.age += seconds;
            drop.x += drop.vx * seconds;
            drop.y += drop.vy * seconds;
            if (drop.age >= drop.life) {
                this.land(drop);
                this.drops[i] = this.spawn();
            }
        }
        const { splashMs } = this.options.profile;
        for (let i = this.splashes.length - 1; i >= 0; i--) {
            this.splashes[i].ageMs += seconds * 1000;
            if (this.splashes[i].ageMs >= splashMs) this.splashes.splice(i, 1);
        }
    }

    /** A drop's opacity right now: a short fade-in, then full until it lands. */
    dropAlpha(drop: RainDrop): number {
        const fadeIn = drop.life * FADE_IN_SHARE;
        const ramp = fadeIn > 0 ? Math.min(1, drop.age / fadeIn) : 1;
        return drop.alpha * ramp;
    }

    /** A ring's size (half-width, canvas px) and opacity at its age. */
    splashShape(splash: RainSplash): { radius: number; alpha: number } {
        const t = Math.min(1, splash.ageMs / this.options.profile.splashMs);
        return {
            radius: this.options.pixelScale * this.options.profile.splashRadius * (0.35 + 0.65 * t),
            alpha: 1 - t,
        };
    }

    /** The tail of a streak: back along its own velocity by its length. */
    tail(drop: RainDrop): { x: number; y: number } {
        const speed = Math.hypot(drop.vx, drop.vy) || 1;
        return {
            x: drop.x - (drop.vx / speed) * drop.length,
            y: drop.y - (drop.vy / speed) * drop.length,
        };
    }

    private land(drop: RainDrop): void {
        if (this.reducedMotion) return;
        if (this.options.random() >= this.options.profile.splashChance) return;
        this.splashes.push({ x: drop.x, y: drop.y, ageMs: 0 });
    }

    private spawn(): RainDrop {
        const { profile, velocity, pixelScale, random } = this.options;
        const calm = this.reducedMotion ? profile.reducedMotion : undefined;
        const depth = random();
        const lerp = (range: readonly [number, number]) => range[0] + (range[1] - range[0]) * depth;
        const speed = lerp(profile.speed) * (calm?.speedScale ?? 1);
        const length = lerp(profile.length) * pixelScale * (calm?.lengthScale ?? 1);
        // A calm drop falls as far as any other, just slower, so fewer
        // drops appear and vanish each second as well.
        const life =
            (profile.fallSeconds[0] +
                (profile.fallSeconds[1] - profile.fallSeconds[0]) * random()) /
            (calm?.speedScale ?? 1);
        // Anywhere a streak could be seen, a little past each edge so the
        // edges are not bare: a drop that appears off the left and blows in.
        const margin = length;
        const near = depth >= 1 - profile.nearLayer.share;
        return {
            x: -margin + random() * (this.width + 2 * margin),
            y: -margin + random() * (this.height + margin),
            length,
            vx: velocity.x * speed,
            vy: velocity.y * speed,
            alpha: lerp(profile.alpha),
            age: 0,
            life,
            parallax: near ? profile.nearLayer.parallax : 1,
        };
    }
}

/** Two reads of the camera that would place every drop the same. */
export function sameRainView(a: RainView, b: RainView): boolean {
    return (
        a.width === b.width &&
        a.height === b.height &&
        a.zoom === b.zoom &&
        a.scrollX === b.scrollX &&
        a.scrollY === b.scrollY
    );
}
