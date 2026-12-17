import type Phaser from 'phaser';
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { lampNoise } from '../../../shared/lib/lighting/lamp-lights';
import { DUNGEON_ACTOR_DEPTH } from '../../../shared/lib/pokemon-sprite/dungeon-depth';

/**
 * The sky of wells (doc 70 §14 item 12, A3-6a at Hidden Land): "The camera
 * tilts up. The night sky is full of lights, and each light, close enough,
 * is the round mouth of a well, lit from inside." Arceus's scene raises it
 * with a `{ sky }` direction (`keeper-scene.ts`).
 *
 * A night drawn in code over the top of the view, down to a horizon with a
 * soft edge, under every Pokémon and their shadows (the cast stands in
 * front of the sky and keeps its ground). In it, dozens of small well
 * mouths: a stone rim round a warm inner glow that flickers slowly. Round
 * overhead and flattened toward the horizon, smaller with distance. One of
 * them, small and low on the horizon, is the player's ("That one's yours.
 * Small. Loud. Still lit."); marked, it pulses brighter with a ring.
 *
 * The sky is AUTHORED, not rolled: the wells are placed from a fixed seed
 * (`SKY_OF_WELLS_SEED`), so every client and every visit draws the same
 * sky, offline and online alike (doc 70 §15.2). It draws nothing from the
 * seeded gameplay stream.
 *
 * Online, a few of the lights pulse (doc 70 §9, doc 13 §9: "one for each
 * answerer who played today"). The count is the distinct tabs that sent a
 * heartbeat during the game day (`GET /api/pmd/population`'s `playedToday`,
 * read through `skyPulses`; a player in two tabs counts twice), or the
 * players playing now (its `online`) from a server that does not send it or
 * could not count it, capped at `BALANCE.skyOfWellsMaxPulses`. It is a
 * frame input, not another layout: the wells that pulse are the first ones
 * of the layout's own `pulseOrder`, so the same count lights the same wells
 * on every client. The player's own never pulses (it is marked instead),
 * and a count that is unknown (offline, api-time could not count, a build
 * with no server) or zero leaves the authored sky as it is. Cosmetic only:
 * no gate, no beat, nothing on the wire.
 *
 * It arrives the way the line reads: it comes down from above as it fades
 * in (the camera tilting up), and goes back up when the scene looks down
 * again. Under Reduce motion it is cut in and out with no tween at all, and
 * nothing flickers or pulses.
 *
 * The layout and the frame are pure (`skyOfWellsLayout`, `skyOfWellsFrame`),
 * so a spec pins them without a renderer.
 */

/** The sky's seed: the same wells on every client and every visit. */
export const SKY_OF_WELLS_SEED = hashString('sky-of-wells');

/**
 * Under the Pokémon AND their shadows (9), over the floor, its items and
 * traps (0 and 1): the cast stands in front of the sky, on its own ground.
 */
export const SKY_OF_WELLS_DEPTH = DUNGEON_ACTOR_DEPTH - 1.1;

/** One well mouth, placed in the sky's own frame. */
export interface SkyWell {
    /** Across the view, 0 (left) to 1 (right). */
    readonly u: number;
    /** Down the sky, 0 (the view's top) to 1 (the horizon). */
    readonly v: number;
    /** Half its width and half its height, world px. */
    readonly rx: number;
    readonly ry: number;
    /** Its own brightness at rest, 0..1. */
    readonly warmth: number;
    /** Where its flicker starts, so no two breathe together. */
    readonly phase: number;
}

export interface SkyOfWellsLayout {
    /** Every mouth but the player's. */
    readonly wells: readonly SkyWell[];
    /** The player's own: small, low on the horizon. */
    readonly yours: SkyWell;
    /**
     * Indices into `wells`, in the order they pulse for players online: a
     * count of n pulses the first n. Never the player's own (it is not in
     * `wells`).
     */
    readonly pulseOrder: readonly number[];
}

/** The pulse order's own stream, apart from the placement's, so the wells stay where they were. */
const PULSE_ORDER_SALT = 0x5ca1ab1e;

/** A shuffle of `0..n-1` from `seed` (Fisher–Yates). */
function shuffledIndices(n: number, seed: number): number[] {
    const rand = mulberry32(seed >>> 0);
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
    }
    return order;
}

/**
 * How many of `wells` lights pulse for `online` players: none for an
 * unknown count (null: offline, or api-time could not count) or a count of
 * zero or less, else the count, whole, capped at
 * `BALANCE.skyOfWellsMaxPulses` and at the wells there are.
 */
export function skyPulseCount(online: number | null | undefined, wells: number): number {
    if (online == null || !Number.isFinite(online) || online <= 0) return 0;
    return Math.min(Math.floor(online), BALANCE.skyOfWellsMaxPulses, Math.max(0, wells));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A mouth at (u, v): smaller and flatter the further off it is. */
function wellAt(u: number, v: number, rx: number, rand: () => number, warmth: number): SkyWell {
    const tune = BALANCE.skyOfWells;
    return { u, v, rx, ry: rx * lerp(tune.flatten.top, tune.flatten.horizon, v), warmth, phase: rand() * 97 };
}

/**
 * Place the sky's wells from `seed`: the player's first, low on the
 * horizon, then the rest, each at least `minGap` from every other (a draw
 * that lands too close is drawn again, a bounded number of times). The same
 * seed gives the same sky, to the bit.
 */
export function skyOfWellsLayout(seed: number = SKY_OF_WELLS_SEED): SkyOfWellsLayout {
    const tune = BALANCE.skyOfWells;
    const rand = mulberry32(seed >>> 0);
    const yours = wellAt(lerp(tune.yours.uBand[0], tune.yours.uBand[1], rand()), tune.yours.v, tune.yours.rxPx, rand, 1);
    const placed: SkyWell[] = [yours];
    const wells: SkyWell[] = [];
    const clear = (u: number, v: number) => placed.every(other => Math.hypot((u - other.u) * tune.aspect, v - other.v) >= tune.minGap);
    for (let tries = 0; wells.length < tune.wells && tries < tune.wells * 40; tries++) {
        const u = rand();
        const v = lerp(tune.vBand[0], tune.vBand[1], rand());
        const size = 0.8 + 0.4 * rand();
        const warmth = 1 - tune.glow.spread * rand();
        if (!clear(u, v)) continue;
        const well = wellAt(u, v, lerp(tune.rxPx.top, tune.rxPx.horizon, v) * size, rand, warmth);
        wells.push(well);
        placed.push(well);
    }
    return { wells, yours, pulseOrder: shuffledIndices(wells.length, seed ^ PULSE_ORDER_SALT) };
}

/** One mouth's light this frame: its brightness, and (the player's, marked) its ring. */
export interface SkyWellLight {
    /** 0..1 and over: the inner glow's and the halo's strength. */
    readonly glow: number;
    /** The halo's size, times its rest size (the player's light swells when marked). */
    readonly halo?: number;
}

export interface SkyOfWellsFrame {
    readonly wells: readonly SkyWellLight[];
    readonly yours: SkyWellLight & {
        /** The marking ring: its width as a share of the mouth's, and its alpha (0: none). */
        readonly ring: { readonly scale: number; readonly alpha: number };
    };
}

/**
 * The sky `timeMs` after it came up, with the player's light marked by
 * `mark` (0 unmarked, 1 marked; between while it comes up) and `online`
 * players' lights pulsing (`skyPulseCount`: none when it is null or zero).
 * Under Reduce motion every mouth is at rest, the mark is a steady glow and
 * ring, and an online light a steady brighter glow.
 */
export function skyOfWellsFrame(
    layout: SkyOfWellsLayout,
    timeMs: number,
    mark: number,
    reducedMotion: boolean,
    seed: number = SKY_OF_WELLS_SEED,
    online: number | null = null,
): SkyOfWellsFrame {
    const tune = BALANCE.skyOfWells;
    const t = (timeMs / 1000) * tune.glow.flickerHz;
    const light = (well: SkyWell, salt: number): number => {
        const flicker = reducedMotion ? 0 : lampNoise(t + well.phase, (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0);
        return tune.glow.base * well.warmth * (1 + tune.glow.flickerShare * flicker);
    };
    const pulsing = new Set(layout.pulseOrder.slice(0, skyPulseCount(online, layout.wells.length)));
    const pulse = tune.pulse;
    const wells = layout.wells.map((well, i): SkyWellLight => {
        const glow = light(well, i);
        if (!pulsing.has(i)) return { glow };
        // Each on its own beat (its flicker phase), so the handful never throb together.
        const p = reducedMotion ? 0.25 : (((timeMs / pulse.periodMs + well.phase / 97) % 1) + 1) % 1;
        const swell = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
        return { glow: glow * lerp(1, pulse.boost, swell), halo: lerp(1, pulse.haloSwell, swell) };
    });
    const marked = Math.min(Math.max(mark, 0), 1);
    const own = light(layout.yours, -1);
    if (marked <= 0) return { wells, yours: { glow: own, halo: 1, ring: { scale: 1, alpha: 0 } } };
    const y = tune.yours;
    if (reducedMotion) {
        // Steady: brighter, with a still ring round it.
        return {
            wells,
            yours: { glow: own * lerp(1, y.boost, marked), halo: lerp(1, y.haloSwell, marked), ring: { scale: lerp(RING_START, y.ringScale, 0.5), alpha: 0.6 * marked } },
        };
    }
    // A pulse: the light swells and a ring grows off it and fades, every `pulseMs`.
    const p = (((timeMs % y.pulseMs) + y.pulseMs) % y.pulseMs) / y.pulseMs;
    const swell = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
    return {
        wells,
        yours: {
            glow: own * lerp(1, y.boost, marked * (0.55 + 0.45 * swell)),
            halo: lerp(1, y.haloSwell, marked * (0.55 + 0.45 * swell)),
            ring: { scale: lerp(RING_START, y.ringScale, p), alpha: 0.8 * marked * (1 - p) },
        },
    };
}

/** The marking ring starts just outside the rim, never over the warm mouth it marks. */
const RING_START = 1.5;

/** Mix two 0xRRGGBB colors, `t` of the way from `a` to `b`. */
function mixColor(a: number, b: number, t: number): number {
    const channel = (shift: number) => Math.round(lerp((a >> shift) & 0xff, (b >> shift) & 0xff, t)) << shift;
    return channel(16) | channel(8) | channel(0);
}

/**
 * The part of the camera's space a scroll-factor-0 object can be seen in:
 * the camera zooms about its middle, so at zoom 4 only the middle quarter
 * of `width` by `height` is on screen.
 */
export function skyViewRect(camera: { readonly width: number; readonly height: number; readonly zoom?: number }): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const zoom = camera.zoom || 1;
    const width = camera.width / zoom;
    const height = camera.height / zoom;
    return { x: (camera.width - width) / 2, y: (camera.height - height) / 2, width, height };
}

/** Draw the night and its wells onto `g`, in the camera's scroll-factor-0 space. */
function drawSky(g: Phaser.GameObjects.Graphics, view: ReturnType<typeof skyViewRect>, layout: SkyOfWellsLayout, frame: SkyOfWellsFrame): void {
    const tune = BALANCE.skyOfWells;
    const colors = tune.colors;
    g.clear();
    // The night: flat bands from the top's dark to the horizon's indigo,
    // then a soft edge fading into the arena under it. A pixel over each
    // side so no seam shows at a fractional zoom.
    const left = view.x - 1;
    const width = view.width + 2;
    const skyHeight = view.height * tune.horizonShare;
    const night = tune.night;
    const band = skyHeight / night.bands;
    for (let i = 0; i < night.bands; i++) {
        g.fillStyle(mixColor(night.top, night.horizon, i / Math.max(1, night.bands - 1)), night.alpha);
        g.fillRect(left, view.y - 1 + i * band, width, band + 1.5);
    }
    const edge = tune.fadePx / tune.fadeBands;
    for (let i = 0; i < tune.fadeBands; i++) {
        g.fillStyle(night.horizon, night.alpha * (1 - (i + 1) / (tune.fadeBands + 1)));
        g.fillRect(left, view.y + skyHeight + i * edge, width, edge);
    }
    const mouth = (well: SkyWell, light: SkyWellLight) => {
        const x = view.x + well.u * view.width;
        const y = view.y + well.v * skyHeight;
        const glow = Math.max(0, light.glow);
        // The halo round it, the warm mouth, the light low down the shaft, the stone rim.
        // The halo is what a brighter light shows: the mouth and its core are already full at rest.
        g.fillStyle(colors.halo, Math.min(1, 0.16 * glow));
        const halo = tune.glow.haloScale * (light.halo ?? 1);
        g.fillEllipse(x, y, well.rx * 2 * halo, well.ry * 2 * halo);
        g.fillStyle(colors.mouth, Math.min(1, 0.45 + 0.45 * glow));
        g.fillEllipse(x, y, well.rx * 2, well.ry * 2);
        g.fillStyle(colors.core, Math.min(1, glow));
        g.fillEllipse(x, y + well.ry * 0.15, well.rx * 1.1, well.ry * 0.9);
        g.lineStyle(1, colors.rim, 0.9);
        g.strokeEllipse(x, y, well.rx * 2, well.ry * 2);
        return { x, y };
    };
    layout.wells.forEach((well, i) => mouth(well, frame.wells[i] ?? { glow: 0 }));
    const own = mouth(layout.yours, frame.yours);
    const ring = frame.yours.ring;
    if (ring.alpha > 0.01) {
        g.lineStyle(1, colors.ring, Math.min(1, ring.alpha));
        g.strokeEllipse(own.x, own.y, layout.yours.rx * 2 * ring.scale, layout.yours.ry * 2 * ring.scale);
    }
}

/** What a scene lends the sky. */
export type SkyOfWellsScene = Pick<Phaser.Scene, 'add' | 'tweens' | 'time' | 'cameras'>;

export interface SkyOfWellsOptions {
    /** Reduce motion, read live (the in-game setting can change mid-scene). */
    readonly reducedMotion: () => boolean;
    /** The layout's seed; the authored sky's by default. */
    readonly seed?: number;
    /**
     * Players who played today, read each frame (`BossEncounterContext.skyPulses`):
     * that many lights pulse, up to `BALANCE.skyOfWellsMaxPulses`. Absent,
     * null or zero: the authored sky. A still sky (Reduce motion) is drawn
     * when it comes up and when it is marked, so it reads the count then.
     */
    readonly pulses?: () => number | null;
}

/** A sky that is up: mark the player's light, send it away, or take it down at once. */
export interface SkyOfWells {
    /** Up, and not yet sent away. */
    readonly up: boolean;
    /** The player's light is marked. */
    readonly marked: boolean;
    /** Mark the player's light (a brighter pulse; steady under Reduce motion). Resolves once it has come up. */
    mark(): Promise<void>;
    /** The camera looks down again: the sky goes back up and fades (cut under Reduce motion), then is gone. */
    away(): Promise<void>;
    destroy(): void;
}

/** A sky with nothing to draw it on (a spec's stand-in scene): a state only. */
function inertSky(): SkyOfWells {
    const state = { up: true, marked: false };
    return {
        get up() {
            return state.up;
        },
        get marked() {
            return state.marked;
        },
        mark: async () => {
            if (state.up) state.marked = true;
        },
        away: async () => {
            state.up = false;
        },
        destroy: () => {
            state.up = false;
        },
    };
}

function tween(scene: SkyOfWellsScene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise(resolve => {
        scene.tweens.add({ ...config, onComplete: () => resolve() });
    });
}

/**
 * Raise the sky: it comes down from above as it fades in (cut in under
 * Reduce motion). Resolves once it is up.
 */
export async function raiseSkyOfWells(scene: SkyOfWellsScene, opts: SkyOfWellsOptions): Promise<SkyOfWells> {
    // A scene that cannot draw (a spec's stand-in): a sky that is only a state.
    if (typeof scene.add?.graphics !== 'function') return inertSky();
    const tune = BALANCE.skyOfWells;
    const seed = opts.seed ?? SKY_OF_WELLS_SEED;
    const layout = skyOfWellsLayout(seed);
    const camera = scene.cameras.main;
    const g = scene.add.graphics().setScrollFactor(0).setDepth(SKY_OF_WELLS_DEPTH);
    const state = { up: true, mark: 0, marked: false };
    const started = scene.time.now;
    const draw = () => {
        if (!g.active) return;
        const frame = skyOfWellsFrame(layout, scene.time.now - started, state.mark, opts.reducedMotion(), seed, opts.pulses?.() ?? null);
        drawSky(g, skyViewRect(camera), layout, frame);
    };
    draw();
    const still = opts.reducedMotion();
    // Redrawn every frame on the scene's own clock (the flicker); a still sky is drawn once.
    const clock = still ? null : scene.tweens.addCounter({ from: 0, to: 1, duration: 1000, repeat: -1, onUpdate: draw });
    const pan = () => skyViewRect(camera).height * tune.panShare;

    if (still) g.setPosition(0, 0).setAlpha(1);
    else {
        g.setPosition(0, -pan()).setAlpha(0);
        await tween(scene, { targets: g, y: 0, alpha: 1, duration: tune.inMs, ease: 'Sine.easeOut' });
    }

    const destroy = () => {
        clock?.stop();
        state.up = false;
        scene.tweens.killTweensOf(g);
        scene.tweens.killTweensOf(state);
        if (g.active) g.destroy();
    };

    return {
        get up() {
            return state.up;
        },
        get marked() {
            return state.marked;
        },
        mark: async () => {
            if (!state.up || state.marked) return;
            state.marked = true;
            if (opts.reducedMotion()) {
                state.mark = 1;
                draw();
                return;
            }
            await tween(scene, { targets: state, mark: 1, duration: tune.markMs, ease: 'Sine.easeOut' });
        },
        away: async () => {
            if (!state.up) return;
            state.up = false;
            if (!opts.reducedMotion() && g.active) {
                await tween(scene, { targets: g, y: -pan(), alpha: 0, duration: tune.awayMs, ease: 'Sine.easeIn' });
            }
            destroy();
        },
        destroy,
    };
}
