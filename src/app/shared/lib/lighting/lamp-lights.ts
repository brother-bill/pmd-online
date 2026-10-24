import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';

/**
 * Lamp lights: posts that come on at dusk, one by one, sputter as they light
 * and waver once lit (owner 2026-10-22, square v4: "more lamp posts along the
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
}

/**
 * The numbers a schedule runs on: `BALANCE.lampLights` for lamps,
 * `BALANCE.windowLights` for lit windows (square v5), or a map's own.
 */
export type LampTuning = typeof BALANCE.lampLights | typeof BALANCE.windowLights;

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

/** How long a lamp's sputter lasts, before its ramp (jittered per lamp). */
function ignitePattern(seed: number, t: LampTuning): { ms: number; level: number }[] {
    const draw = mulberry32(seed ^ 0x5bd1e995);
    const jitter = t.igniteJitter;
    // Half the lamps catch on the first try: they skip the second blink.
    const steps = draw() < 0.5 ? t.ignite.slice(0, 2) : t.ignite;
    return steps.map(step => ({ ms: step.ms * (1 - jitter + 2 * jitter * draw()), level: step.level }));
}

/** The sputter's whole length for this lamp, ramp included. */
export function igniteDurationMs(seed: number, t: LampTuning = tuning()): number {
    return ignitePattern(seed, t).reduce((sum, step) => sum + step.ms, 0) + t.igniteRampMs;
}

/**
 * How lit a lamp is `elapsedMs` after it caught: its sputter's steps, then a
 * ramp from the last step's level to full. 1 from then on.
 */
export function igniteLevel(elapsedMs: number, seed: number, t: LampTuning = tuning()): number {
    if (!(elapsedMs >= 0)) return 0;
    const steps = ignitePattern(seed, t);
    let at = 0;
    for (const step of steps) {
        if (elapsedMs < at + step.ms) return step.level;
        at += step.ms;
    }
    const ramp = t.igniteRampMs;
    const from = steps[steps.length - 1]?.level ?? 0;
    return elapsedMs >= at + ramp ? 1 : from + (1 - from) * ((elapsedMs - at) / ramp);
}

/**
 * A lit flame's waver, around 1: two sines at incommensurate rates inside
 * `flickerHz`, phased by the lamp's seed, times the odd short dip. A dip is
 * decided per `dipWindowMs` window from (seed, window), so it is the same
 * dip on every client and in every replay.
 */
export function lampFlame(timeMs: number, seed: number, t: LampTuning = tuning()): number {
    const { slow, fast, phase } = flameShape(seed, t);
    const seconds = timeMs / 1000;
    const wave = 0.6 * Math.sin(2 * Math.PI * slow * seconds + phase) + 0.4 * Math.sin(2 * Math.PI * fast * seconds + phase * 1.7);
    return (1 + t.flickerAmount * wave) * (1 - t.dipDepth * lampDip(timeMs, seed, t));
}

/**
 * A lamp's two waver rates and its phase: drawn from its seed once, then
 * remembered (a few lamps a map, read every frame). Keyed on the tuning too,
 * so a re-tune in a spec draws them again.
 */
const flameShapes = new Map<number, { hz: object; slow: number; fast: number; phase: number }>();
function flameShape(seed: number, t: LampTuning): { slow: number; fast: number; phase: number } {
    const hz = t.flickerHz;
    const known = flameShapes.get(seed);
    if (known && known.hz === hz) return known;
    const draw = mulberry32(seed ^ 0x27d4eb2d);
    const slow = hz.low + (hz.high - hz.low) * 0.25 * draw();
    const fast = hz.high - (hz.high - hz.low) * 0.25 * draw();
    const shape = { hz, slow, fast, phase: draw() * Math.PI * 2 };
    flameShapes.set(seed, shape);
    return shape;
}

/** 0..1: how deep into one of its rare dips this lamp is now. */
export function lampDip(timeMs: number, seed: number, t: LampTuning = tuning()): number {
    const { dipWindowMs, dipChance, dipMs } = t;
    const window = Math.floor(timeMs / dipWindowMs);
    const draw = mulberry32((seed ^ Math.imul(window + 1, 0x9e3779b1)) >>> 0);
    if (draw() >= dipChance) return 0;
    const start = window * dipWindowMs + draw() * (dipWindowMs - dipMs);
    const into = (timeMs - start) / dipMs;
    if (into < 0 || into >= 1) return 0;
    // A triangle: down and back up, never a hard cut.
    return 1 - Math.abs(into * 2 - 1);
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
}

/**
 * Which lamps are on, and how bright, frame by frame. One per map visit.
 *
 * The first `update` settles the scene as it is found: arriving after dark
 * finds the lamps already burning, not all sputtering at once. Every later
 * crossing of a lamp's threshold plays its sputter (lighting) or its fade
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
            track.level = this.levelOf(track, timeMs, reducedMotion, t);
            const igniting = !reducedMotion && track.lit && timeMs - track.litAt < track.igniteMs;
            states.push({ id: track.def.id, lit: track.lit, igniting, level: track.level });
        }
        return states;
    }

    private levelOf(track: LampTrack, timeMs: number, reducedMotion: boolean, t: LampTuning): number {
        if (reducedMotion) return track.lit ? 1 : 0;
        if (track.lit) {
            const since = timeMs - track.litAt;
            const ignite = since >= track.igniteMs ? 1 : igniteLevel(since, track.seed, t);
            return ignite * lampFlame(timeMs, track.seed, t);
        }
        const fade = (timeMs - track.outAt) / t.fadeOutMs;
        return fade >= 1 || !(fade >= 0) ? 0 : track.outFrom * (1 - fade);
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
