/**
 * An RGB light rig, as arithmetic — a hue ring that ROTATES, cones that
 * SWEEP, and a swell that BREATHES (doc 32 §7).
 *
 * The Stadium's interior grew all three of these inside
 * `features/rhythm/scenes/club-stage.ts`, and the Guild Grounds' marquee needs the
 * same family of motion outside the door. `shared/` may not import `core/`
 * (the rule `district-plumbing.ts` states), so the exterior could not have
 * reached into the club's module even if the club were standing still —
 * which, with two agents in this tree, it is not. This is therefore the
 * NEUTRAL home: nothing here knows about a club, a district or a Phaser
 * scene. The interior has since moved onto it: the club's floor ring and its
 * spotlight cones are `hueRing` and `coneTriangle`, and only the floor's own
 * geometry and the beat stay in `club-stage.ts`.
 *
 * ## Why every one of these is a rotation and not a flash
 *
 * WCAG 2.2 AA, 2.3.1 Three Flashes: a *general flash* is a pair of opposing
 * changes in relative luminance of 10% or more of the maximum, inside a
 * window of 1/3 of a second, over a large enough area. An RGB rig is exactly
 * the shape that fails it, so the arithmetic below is built so the rule is
 * unreachable rather than tuned until it happens to pass:
 *
 * - A surface never jumps between colours. It sits at a fixed offset on a
 *   `ringSize`-step hue ring and the whole ring turns underneath it, so the
 *   biggest colour change it can make inside the rule's window is
 *   `ringStepsPerWindow` steps — a fraction of one step's worth of hue, not
 *   a cut to an unrelated colour.
 * - Whatever luminance that fraction IS worth is then scaled down again by
 *   the alpha the surface is drawn at: these are washes over a painted map,
 *   not the map. `compositeWindowDelta` is that product, and it is the number
 *   a spec should assert against `FLASH_LUMINANCE_LIMIT`.
 * - The sweep and the breath change GEOMETRY and ALPHA continuously. A
 *   continuous ramp is not a flash at any rate, and both are slow enough
 *   (well under three a second) that the rule's own frequency test never
 *   engages either.
 * - Under the reduced-motion opt-out everything PARKS rather than going
 *   dark, which is the club's idiom: a rig that switches off does not read as
 *   a calmer club, it reads as a closed one.
 */

/** 0..1 for any input, including negatives. */
export function wrap01(value: number): number {
    return ((value % 1) + 1) % 1;
}

/**
 * HSV (all 0..1) → packed 0xRRGGBB.
 *
 * Local arithmetic rather than Phaser's `HSVToRGB` on purpose: that
 * allocates a `Color` per call, and a ring is built by calling this once per
 * step. It also keeps this module importable by a jsdom spec.
 */
export function hsvToInt(hue: number, saturation: number, value: number): number {
    const h = wrap01(hue) * 6;
    const c = value * saturation;
    const x = c * (1 - Math.abs((h % 2) - 1));
    const m = value - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 1) [r, g, b] = [c, x, 0];
    else if (h < 2) [r, g, b] = [x, c, 0];
    else if (h < 3) [r, g, b] = [0, c, x];
    else if (h < 4) [r, g, b] = [0, x, c];
    else if (h < 5) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const to8 = (v: number): number => Math.max(0, Math.min(255, Math.round((v + m) * 255)));
    return (to8(r) << 16) | (to8(g) << 8) | to8(b);
}

/**
 * The hue ring, precomputed once as packed colours.
 *
 * Precomputed because the alternative is an HSV conversion per lit surface
 * per frame, and a rig that allocates is a rig that stutters. The ring's SIZE
 * is also the flash-safety knob: more steps is a smaller change per step.
 */
export function hueRing(size: number, saturation: number, value: number): number[] {
    const count = Math.max(1, Math.floor(size));
    const ring: number[] = [];
    for (let i = 0; i < count; i++) ring.push(hsvToInt(i / count, saturation, value));
    return ring;
}

/**
 * How far the ring has turned at `elapsedMs`, as an INDEX into it.
 *
 * An index rather than a colour so a caller can compare it with last frame's
 * and skip work entirely. Frozen at 0 under reduced motion: every surface
 * keeps its own `offset`, so the rig stays multicoloured and stops moving.
 */
export function ringStep(
    elapsedMs: number,
    periodMs: number,
    ringSize: number,
    reducedMotion: boolean,
): number {
    const size = Math.max(1, Math.floor(ringSize));
    if (reducedMotion) return 0;
    const period = Math.max(1, periodMs);
    return Math.floor(wrap01(elapsedMs / period) * size) % size;
}

/** The colour of a surface sitting at `offset` (0..1) of a ring turned to `step`. */
export function ringColour(ring: readonly number[], offset: number, step: number): number {
    const size = ring.length;
    if (size === 0) return 0xffffff;
    return ring[(Math.floor(wrap01(offset) * size) + step) % size]!;
}

/** One sweeping head: where it points, and how long there-and-back takes. */
export interface SweepDef {
    /** Degrees from straight down; positive is to the right. */
    fromDeg: number;
    toDeg: number;
    periodMs: number;
}

/**
 * Where a sweeping head points at `elapsedMs`, in degrees from straight down.
 *
 * A triangle wave, not a sine — a moving head turning at a constant rate with
 * a hard turn at each end is what a real rig does, and the constant rate is
 * what lets the motion be felt without ever being the thing you watch.
 *
 * Reduced motion PARKS it at `fromDeg`: the light stays on, it stops moving.
 */
export function sweepAngleDeg(def: SweepDef, elapsedMs: number, reducedMotion: boolean): number {
    if (reducedMotion) return def.fromDeg;
    const period = Math.max(1, def.periodMs);
    const cycle = wrap01(elapsedMs / period);
    const wave = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
    return def.fromDeg + (def.toDeg - def.fromDeg) * wave;
}

/** The three corners of the cone a head throws, in the caller's own pixels. */
export interface ConeTriangle {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
}

/**
 * The cone a head at (`apexX`, `apexY`) throws, as a triangle.
 *
 * `spreadDeg` is the HALF-angle, and the base is computed from `length`
 * rather than clipped to any floor line: a cone that stops short reads as a
 * hole in the light rather than as light.
 */
export function coneTriangle(
    apexX: number,
    apexY: number,
    angleDeg: number,
    length: number,
    spreadDeg: number,
): ConeTriangle {
    const rad = (deg: number): number => (deg * Math.PI) / 180;
    const left = rad(angleDeg - spreadDeg);
    const right = rad(angleDeg + spreadDeg);
    return {
        x1: apexX,
        y1: apexY,
        x2: apexX + Math.sin(left) * length,
        y2: apexY + Math.cos(left) * length,
        x3: apexX + Math.sin(right) * length,
        y3: apexY + Math.cos(right) * length,
    };
}

/**
 * The rig's breath, 0..1 — a slow sinusoid, NOT a beat.
 *
 * The club's interior swells on the chart's own grid because the room's
 * ambience IS that track. Outdoors there is no such clock: the Guild Grounds
 * play `NORTH_BGM` (Wigglytuff's Guild), so a rig claiming to be on the beat
 * would be on nothing at all. A slow breath says "something in there is
 * running" without asserting a tempo it cannot know.
 *
 * Sinusoidal rather than a decay for the same reason: a decay has an attack,
 * and an attack is the one shape that could be read as a pulse.
 */
export function breathSwell(elapsedMs: number, periodMs: number, reducedMotion: boolean): number {
    if (reducedMotion) return 0;
    const period = Math.max(1, periodMs);
    return (1 - Math.cos(wrap01(elapsedMs / period) * Math.PI * 2)) / 2;
}

// ───────────────────────────────────────────── the flash-safety arithmetic

/**
 * The window 2.3.1 measures in, seconds. A "flash" is a pair of opposing
 * luminance changes inside one of these.
 */
export const FLASH_WINDOW_SEC = 1 / 3;

/**
 * The general-flash threshold: a change of 10% of maximum relative luminance.
 * A rig whose worst window is under this cannot produce a general flash at
 * any rate, so the frequency half of the rule never has to be argued.
 */
export const FLASH_LUMINANCE_LIMIT = 0.1;

/**
 * The saturated-red ceiling. 2.3.1's second clause catches transitions to or
 * from a saturated red — R / (R + G + B) >= 0.8 — regardless of luminance.
 */
export const SATURATED_RED_LIMIT = 0.8;

/** WCAG relative luminance of a packed 0xRRGGBB colour. */
export function relativeLuminance(colour: number): number {
    const channel = (value: number): number => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const r = channel((colour >> 16) & 0xff);
    const g = channel((colour >> 8) & 0xff);
    const b = channel(colour & 0xff);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A colour's red fraction, the quantity `SATURATED_RED_LIMIT` bounds. */
export function redFraction(colour: number): number {
    const r = (colour >> 16) & 0xff;
    const g = (colour >> 8) & 0xff;
    const b = colour & 0xff;
    const total = r + g + b;
    return total === 0 ? 0 : r / total;
}

/**
 * How many ring steps a rotation covers inside the 1/3-second window —
 * rounded UP, because the worst case is the window that straddles a step.
 */
export function ringStepsPerWindow(periodMs: number, ringSize: number): number {
    return Math.ceil((Math.max(1, Math.floor(ringSize)) * FLASH_WINDOW_SEC * 1000) / Math.max(1, periodMs));
}

/**
 * The WORST luminance change any surface on this ring can make inside one
 * flash window, before alpha.
 *
 * Every pair `ringStepsPerWindow` apart is tried rather than assuming the
 * ring's luminance is monotonic — an HSV hue sweep is emphatically not (green
 * is seven times the luminance of blue), and the peak lives wherever it
 * lives.
 */
export function ringWindowLuminanceDelta(
    ring: readonly number[],
    periodMs: number,
): number {
    const size = ring.length;
    if (size < 2) return 0;
    const stride = ringStepsPerWindow(periodMs, size);
    let worst = 0;
    for (let i = 0; i < size; i++) {
        const delta = Math.abs(
            relativeLuminance(ring[i]!) - relativeLuminance(ring[(i + stride) % size]!),
        );
        if (delta > worst) worst = delta;
    }
    return worst;
}

/**
 * What that change actually is ON SCREEN, for a wash drawn at `alpha`.
 *
 * An additive wash composites as `base + alpha * colour`, so the base cancels
 * out of a frame-to-frame DIFFERENCE and the change the eye sees is exactly
 * `alpha` times the ring's own. Clamping at white only ever shrinks it, so
 * this is an upper bound — which is the direction a safety argument has to
 * err in.
 */
export function compositeWindowDelta(
    ring: readonly number[],
    periodMs: number,
    alpha: number,
): number {
    return ringWindowLuminanceDelta(ring, periodMs) * Math.max(0, alpha);
}
