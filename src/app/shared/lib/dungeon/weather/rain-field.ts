import type { RainProfile, ScreenVelocity } from '../../../config/weather-overlays.config';

/**
 * Rain as single drops (design doc 17, 2026-11-10): the simulation half,
 * with no Phaser in it, so the spec can step it and read where every drop is.
 *
 * Coordinates are the canvas's own px, origin top-left, `+y` down: what the
 * player sees, whatever the camera zoom. The layer draws them through one
 * `Graphics` object scaled by `1 / zoom`, so a drop is the same size on
 * screen at every zoom, as the tiled skies are.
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
}

export interface RainSplash {
    x: number;
    y: number;
    /** ms since the drop landed. */
    ageMs: number;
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

export class RainField {
    readonly drops: RainDrop[] = [];
    readonly splashes: RainSplash[] = [];
    private width = 0;
    private height = 0;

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
        return {
            x: -margin + random() * (this.width + 2 * margin),
            y: -margin + random() * (this.height + margin),
            length,
            vx: velocity.x * speed,
            vy: velocity.y * speed,
            alpha: lerp(profile.alpha),
            age: 0,
            life,
        };
    }
}
