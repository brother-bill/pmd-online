import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';

/**
 * Lamp lights: posts that come on at dusk, one by one, ease up as they light
 * and breathe once lit (owner 2026-10-22, square v4: "more lamp posts along the
 * paths, so that we can animate them lighting up/flickering").
 *
 * Reusable, not the square's: any map hands `LampSchedule` its lamps and the
 * town's dusk each frame, and `LampLightLayer` (`lamp-light-layer.ts`) draws
 * what it answers. Everything here is Phaser-free and a pure function of
 * (lamp id, dusk, time), so a spec pins the whole behaviour and every player
 * sees the same lamp light first.
 *
 * Why it does not draw darkness: the town already has night
 * (`TownLighting`: the painting's dusk bake and the evening grade on every
 * actor, on New York civil time). A second multiply layer would darken the
 * square twice. A lamp only ADDS light, over whatever the town's own night
 * already shows.
 *
 * Square v5 is the other way round (`light-map-layer.ts`): there the light
 * map IS the night, so `TownLighting` runs with `lightMap` (no bake, no
 * tint) and the lamps hand the map their levels instead of drawing pools.
 * Either way, exactly one thing darkens the square.
 */

export interface LampLightDef {
    readonly id: string;
    /** The post's foot, world px. */
    readonly x: number;
    readonly y: number;
    /** The lantern: where the light comes from, world px. */
    readonly light: { readonly x: number; readonly y: number };
}

export interface LampLightState {
    readonly id: string;
    /** On (or coming on): its dusk threshold is passed. */
    readonly lit: boolean;
    /** Still sputtering into life. */
    readonly igniting: boolean;
    /** 0..~1.05: how much of its glow shows this frame. */
    readonly level: number;
    /**
     * Its light's reach this frame, around 1: the radius its pool and glow
     * are drawn at, over the def's own. It breathes with the flame
     * (`flickerReach`) and grows in as the lamp lights (`igniteReachFrom`).
     */
    readonly reach: number;
}

/**
 * The numbers a schedule runs on: `BALANCE.lampLights` for lamps,
 * `BALANCE.windowLights` for lit windows (square v5),
 * `BALANCE.lanternWall.candles` for the Landing's lantern wall, or a map's own.
 */
export type LampTuning = typeof BALANCE.lampLights | typeof BALANCE.windowLights | typeof BALANCE.lanternWall.candles;

const tuning = (): LampTuning => BALANCE.lampLights;

/** A lamp's seed: its id, hashed — the same on every client. */
export function lampSeed(id: string): number {
    return hashString(`lamp:${id}`);
}

/** The dusk at which this lamp comes on: seeded inside `onDusk`. */
export function lampThreshold(id: string, t: LampTuning = tuning()): number {
    const { from, to } = t.onDusk;
    return from + (to - from) * mulberry32(lampSeed(id))();
}

/** A lamp's own copy of the tuning's ignition: its steps and ramp, jittered. */
interface IgniteShape {
    readonly steps: readonly { ms: number; level: number }[];
    readonly rampMs: number;
    readonly delayMs: number;
}

function igniteShape(seed: number, t: LampTuning): IgniteShape {
    const draw = mulberry32(seed ^ 0x5bd1e995);
    const jitter = t.igniteJitter;
    const scale = () => 1 - jitter + 2 * jitter * draw();
    // Half the lamps catch on the first try: they skip the second step.
    const steps = (draw() < 0.5 ? t.ignite.slice(0, 2) : t.ignite).map(step => ({ ms: step.ms * scale(), level: step.level }));
    return { steps, rampMs: t.igniteRampMs * scale(), delayMs: t.igniteDelayMs * draw() };
}

/** The ignition's whole length for this lamp: its stagger, any steps, then the ramp. */
export function igniteDurationMs(seed: number, t: LampTuning = tuning()): number {
    const shape = igniteShape(seed, t);
    return shape.delayMs + shape.steps.reduce((sum, step) => sum + step.ms, 0) + shape.rampMs;
}

/** 0..1, the ease every ignition ramp and fade runs on: a smoothstep (no corner at either end). */
export function lampEase(progress: number): number {
    const p = clamp01(progress);
    return p * p * (3 - 2 * p);
}

/**
 * How lit a lamp is `elapsedMs` after its threshold passed: nothing for its
 * seeded stagger (`igniteDelayMs`, so a row of lamps crossing together still
 * comes on one after another), then its steps if the tuning has any (the
 * windows' one half-lit beat), then an eased ramp from there to full over
 * `igniteRampMs`. 1 from then on. Lamps have no steps (owner 2026-10-24: no
 * strobing): theirs is one soft rise.
 */
export function igniteLevel(elapsedMs: number, seed: number, t: LampTuning = tuning()): number {
    return igniteProgress(elapsedMs, seed, t).level;
}

/** `igniteLevel`, and how far along the ramp it is (0..1, which the reach grows in on). */
function igniteProgress(elapsedMs: number, seed: number, t: LampTuning): { level: number; ramp: number } {
    if (!(elapsedMs >= 0)) return { level: 0, ramp: 0 };
    const { steps, rampMs, delayMs } = igniteShape(seed, t);
    let at = delayMs;
    if (elapsedMs < at) return { level: 0, ramp: 0 };
    for (const step of steps) {
        if (elapsedMs < at + step.ms) return { level: step.level, ramp: 0 };
        at += step.ms;
    }
    const from = steps[steps.length - 1]?.level ?? 0;
    const ramp = rampMs > 0 ? lampEase((elapsedMs - at) / rampMs) : 1;
    return { level: from + (1 - from) * ramp, ramp };
}

/**
 * Smooth 1D value noise, -1..1: seeded values on whole numbers of `x`,
 * smoothstepped between (so it has no corners: a flame that drifts, never
 * jumps). The same on every client for the same (seed, x).
 */
export function lampNoise(x: number, seed: number): number {
    const i = Math.floor(x);
    const at = (n: number) => mulberry32((seed ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0)() * 2 - 1;
    const a = at(i);
    return a + (at(i + 1) - a) * lampEase(x - i);
}

/**
 * A lit flame's drift, -1..1: two octaves of `lampNoise` at the lamp's own
 * rate (seeded inside `flickerHz`) and 2.17× it, each from its own seeded
 * phase. Low, slow and smooth (owner 2026-10-24: the old waver and its dips
 * read as jumps); `lampFlame` and the reach scale it.
 */
export function lampFlicker(timeMs: number, seed: number, t: LampTuning = tuning()): number {
    const { hz, phase } = flameShape(seed, t);
    const x = (timeMs / 1000) * hz + phase;
    return 0.7 * lampNoise(x, seed) + 0.3 * lampNoise(x * 2.17 + 17.3, seed ^ 0x68e31da4);
}

/** A lit flame's level, around 1: ±`flickerAmount` of `lampFlicker`. */
export function lampFlame(timeMs: number, seed: number, t: LampTuning = tuning()): number {
    return 1 + t.flickerAmount * lampFlicker(timeMs, seed, t);
}

/**
 * A lamp's flicker rate and phase: drawn from its seed once, then remembered
 * (a few lamps a map, read every frame). Keyed on the tuning too, so a
 * re-tune in a spec draws them again.
 */
const flameShapes = new Map<number, { hz: number; phase: number; tune: object }>();
function flameShape(seed: number, t: LampTuning): { hz: number; phase: number } {
    const range = t.flickerHz;
    const known = flameShapes.get(seed);
    if (known && known.tune === range) return known;
    const draw = mulberry32(seed ^ 0x27d4eb2d);
    const shape = { hz: range.low + (range.high - range.low) * draw(), phase: draw() * 1000, tune: range };
    flameShapes.set(seed, shape);
    return shape;
}

interface LampTrack {
    readonly def: Pick<LampLightDef, 'id'>;
    readonly seed: number;
    readonly threshold: number;
    /** `igniteDurationMs(seed)`, worked out once. */
    readonly igniteMs: number;
    lit: boolean;
    /** When it caught; -Infinity for one that was already on when we came. */
    litAt: number;
    /** When it went out, and how bright it was then (the fade's start). */
    outAt: number;
    outFrom: number;
    level: number;
    reach: number;
}

/**
 * Which lamps are on, and how bright, frame by frame. One per map visit.
 *
 * The first `update` settles the scene as it is found: arriving after dark
 * finds the lamps already burning, not all sputtering at once. Every later
 * crossing of a lamp's threshold plays its ignition (lighting) or its fade
 * (going out).
 */
export class LampSchedule {
    private readonly tracks: LampTrack[];
    private started = false;

    /** `tuning` read on every update; omitted, the lamps' (`BALANCE.lampLights`). */
    constructor(lamps: readonly Pick<LampLightDef, 'id'>[], private readonly tuneFor: () => LampTuning = tuning) {
        const t = tuneFor();
        this.tracks = lamps.map(def => ({
            def,
            seed: lampSeed(def.id),
            threshold: lampThreshold(def.id, t),
            igniteMs: igniteDurationMs(lampSeed(def.id), t),
            lit: false,
            litAt: -Infinity,
            outAt: -Infinity,
            outFrom: 0,
            level: 0,
            reach: 1,
        }));
    }

    /** The lamps, in their declared order, with their dusk thresholds. */
    thresholds(): readonly { id: string; threshold: number }[] {
        return this.tracks.map(track => ({ id: track.def.id, threshold: track.threshold }));
    }

    update(duskMix: number, timeMs: number, reducedMotion: boolean): readonly LampLightState[] {
        const t = this.tuneFor();
        const dusk = Number.isFinite(duskMix) ? clamp01(duskMix) : 0;
        const first = !this.started;
        this.started = true;
        const states: LampLightState[] = [];
        for (const track of this.tracks) {
            const on = track.lit ? dusk >= track.threshold - t.offHysteresis : dusk >= track.threshold;
            if (on && !track.lit) {
                track.lit = true;
                track.litAt = first ? -Infinity : timeMs;
            } else if (!on && track.lit) {
                track.lit = false;
                track.outAt = first ? -Infinity : timeMs;
                track.outFrom = track.level;
            }
            this.light(track, timeMs, reducedMotion, t);
            const igniting = !reducedMotion && track.lit && timeMs - track.litAt < track.igniteMs;
            states.push({ id: track.def.id, lit: track.lit, igniting, level: track.level, reach: track.reach });
        }
        return states;
    }

    /** Its level and reach now. */
    private light(track: LampTrack, timeMs: number, reducedMotion: boolean, t: LampTuning): void {
        if (reducedMotion) {
            track.level = track.lit ? 1 : 0;
            track.reach = 1;
            return;
        }
        const grownFrom = t.igniteReachFrom;
        if (track.lit) {
            const since = timeMs - track.litAt;
            const { level, ramp } = since >= track.igniteMs ? { level: 1, ramp: 1 } : igniteProgress(since, track.seed, t);
            const drift = lampFlicker(timeMs, track.seed, t);
            track.level = level * (1 + t.flickerAmount * drift);
            track.reach = (grownFrom + (1 - grownFrom) * ramp) * (1 + t.flickerReach * drift);
            return;
        }
        const fade = (timeMs - track.outAt) / t.fadeOutMs;
        const left = fade >= 1 || !(fade >= 0) ? 0 : 1 - lampEase(fade);
        track.level = track.outFrom * left;
        track.reach = grownFrom + (1 - grownFrom) * left;
    }
}

/**
 * One banded radial falloff, 0..1, for a pixel `dx, dy` from the light's
 * centre on an ellipse of radii `rx, ry`: `bands` flat steps, so the glow
 * reads as pixel art (a few hard rings) rather than an airbrush.
 */
export function bandedGlowAlpha(dx: number, dy: number, rx: number, ry: number, bands: number): number {
    const distance = Math.hypot(dx / rx, dy / ry);
    if (distance >= 1) return 0;
    const smooth = (1 - distance) ** 1.6;
    const steps = Math.max(1, Math.round(bands));
    return Math.ceil(smooth * steps) / steps;
}

/**
 * The same glow without bands, for a map whose light map is smooth (square
 * v5, owner 2026-10-24: no rings round the lamps): a smoothstep of the
 * distance in from the rim, so it has no crease at the centre and no edge at
 * the rim, raised to 0.85 so it carries the banded glow's own light (its area
 * integral, 0.337 of a full disc against the five bands' 0.337).
 */
export function smoothGlowAlpha(dx: number, dy: number, rx: number, ry: number): number {
    const distance = Math.hypot(dx / rx, dy / ry);
    if (!(distance < 1)) return 0;
    const s = 1 - distance;
    return (s * s * (3 - 2 * s)) ** 0.85;
}
