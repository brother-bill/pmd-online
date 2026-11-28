import type Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';

/**
 * The legendaries' ring effects (owner R12: "The Kyogre dialogue misses the
 * animated circle effects we had in the title intro video … like Groudon
 * and Rayquaza"): a Phaser port of the title film's set pieces
 * (`scripts/title-film/page/variants/town-v9/boss.js` `bossShot`, and
 * `kit.js` `Burst`), which were drawn on a canvas in a pre-rendered film
 * and existed nowhere in the game.
 *
 * - `sea` (Kyogre): the surge, four rings across the floor and the water lit.
 * - `magma` (Groudon): the roar, three rings of heat and a hot glow.
 * - `storm` (Rayquaza): the film's three bolts down the sky behind it, and
 *   `Burst`'s two shockwave rings.
 *
 * Every number is the film's (`BALANCE.legendRings`), in the film's 1920×1080
 * frame px. The drawing is one `Graphics` placed on the guardian and scaled
 * by `legendRingFrame`, so a ring crosses the same share of the view in a
 * dungeon at any zoom, or over a story painting, as it did in the film.
 * The frame is pure (`legendRingsAt`, a function of the look and the
 * seconds since the moment) so a spec pins the look without a renderer.
 *
 * It is drawn BEHIND the Pokémon it belongs to (the film's standing rule:
 * the caller passes a depth under the actor), additive like the film's
 * `plus-lighter` canvas. Under Reduce motion it is one still frame, held
 * for `BALANCE.legendRings.stillMs`. Bolts are thin strokes, three at most
 * inside a second, never a full-screen flash (WCAG 2.3.1).
 *
 * This client's presentation only: it draws from its own seeded stream
 * (never the gameplay RNG), sends nothing and waits on no one.
 */

export type LegendRingLook = keyof typeof BALANCE.legendRings.looks;

/** Every look, in a fixed order (the Script tab and the specs list them). */
export const LEGEND_RING_LOOKS: readonly LegendRingLook[] = ['sea', 'magma', 'storm'];

/** The film frame's width, which `legendRingFrame` scales to the view. */
export const LEGEND_FILM_WIDTH = 1920;

/** One ring this frame, in film px from the guardian's center. */
export interface LegendRing {
    readonly dy: number;
    readonly rx: number;
    readonly ry: number;
    readonly width: number;
    readonly alpha: number;
    readonly color: number;
}

/** One bolt this frame: a jagged line, film px from the guardian's center, a halo under a core. */
export interface LegendBolt {
    readonly points: readonly (readonly [number, number])[];
    readonly alpha: number;
}

/** What one frame of a look draws. */
export interface LegendRingFrame {
    readonly rings: readonly LegendRing[];
    readonly glow: { readonly radius: number; readonly alpha: number; readonly color: number } | null;
    readonly bolts: readonly LegendBolt[];
}

type LookTuning = (typeof BALANCE.legendRings.looks)[LegendRingLook];

const easeOutQuart = (p: number) => 1 - (1 - p) ** 4;

/**
 * A jagged bolt from `top` down to (x, y), film px: the film's `boltPath`,
 * drawn from its own seeded stream so a bolt is the same shape every time.
 */
export function legendBoltPath(seed: number, x: number, y: number, top: number): [number, number][] {
    const draw = mulberry32(seed);
    const n = 9;
    const start: [number, number] = [x + (draw() - 0.5) * 420, top];
    const points: [number, number][] = [start];
    for (let i = 1; i < n; i++) {
        const k = i / n;
        points.push([start[0] + (x - start[0]) * k + (draw() - 0.5) * 150 * (1 - k * 0.5), top + (y - top) * k]);
    }
    points.push([x, y]);
    return points;
}

/** Each strike's seed, fixed per look and strike (the film seeds its bolts from the shot id). */
const boltSeed = (strike: number) => 0x5eed_b017 + strike * 977;

/**
 * One frame of a look, `seconds` after its moment, film px from the
 * guardian's center. `topFromCenter` is how far above the center the frame's
 * top edge is (film px, positive up), where a bolt comes down from.
 */
export function legendRingsAt(look: LegendRingLook, seconds: number, topFromCenter = 540): LegendRingFrame {
    const tune: LookTuning = BALANCE.legendRings.looks[look];
    if (!(seconds >= 0) || seconds > tune.durationS) return { rings: [], glow: null, bolts: [] };
    const ring = tune.rings;
    const rings: LegendRing[] = [];
    for (const delay of ring.delaysS) {
        const t = seconds - delay;
        if (t < 0 || t > ring.lifeS) continue;
        const p = clamp01(t / ring.lifeS);
        const grow = ring.ease === 'outQuart' ? easeOutQuart(p) : p;
        rings.push({
            dy: ring.dy,
            rx: ring.from.x + (ring.reach.x - ring.from.x) * grow,
            ry: ring.from.y + (ring.reach.y - ring.from.y) * grow,
            width: ring.width[0] * (1 - grow) + ring.width[1],
            alpha: (1 - grow) * ring.alpha,
            color: ring.color,
        });
    }
    const punch = Math.exp(-seconds * tune.glow.decay);
    const glow = { radius: tune.glow.radius, alpha: tune.glow.alpha * punch, color: tune.glow.color };
    const bolts: LegendBolt[] = [];
    const strikes = tune.bolts;
    if (strikes) {
        strikes.strikes.forEach(([delay, dx, dy], i) => {
            const t = seconds - delay;
            if (t < 0 || t > strikes.lifeS) return;
            const points = legendBoltPath(boltSeed(i), dx, dy + strikes.drop, -topFromCenter - 30);
            bolts.push({ points, alpha: 1 - t / strikes.lifeS });
        });
    }
    return { rings, glow, bolts };
}

/** How long a look plays, ms (Reduce motion: its still's hold). */
export function legendRingsDurationMs(look: LegendRingLook, reducedMotion: boolean): number {
    return reducedMotion ? BALANCE.legendRings.stillMs : BALANCE.legendRings.looks[look].durationS * 1000;
}

/** Where the film's frame sits in the drawing's own space: its top edge, and film px → drawing px. */
export interface LegendFrame {
    readonly top: number;
    readonly scale: number;
}

/**
 * The film's frame over what `camera` shows. `scrollFactor` 1 is the world
 * (a dungeon room); 0 is pinned to the screen (a story painting), where a
 * zoomed camera still draws through its zoom about the view's center.
 */
export function legendRingFrame(
    camera: { readonly width: number; readonly height: number; readonly zoom?: number; readonly worldView?: { readonly y: number } },
    scrollFactor: 0 | 1,
): LegendFrame {
    const zoom = camera.zoom || 1;
    const scale = camera.width / zoom / LEGEND_FILM_WIDTH;
    const top = scrollFactor === 1 ? (camera.worldView?.y ?? 0) : (camera.height / 2) * (1 - 1 / zoom);
    return { top, scale: scale > 0 ? scale : 1 };
}

/** Draw one frame onto `g`, which sits at the guardian's center in film px. */
export function drawLegendRingFrame(g: Phaser.GameObjects.Graphics, look: LegendRingLook, frame: LegendRingFrame): void {
    g.clear();
    const glow = frame.glow;
    if (glow && glow.alpha > 0.005) {
        // The film's radial gradient as flat bands, brightest at the core (the pixel art's own falloff).
        const bands = 6;
        for (let i = bands; i >= 1; i--) {
            g.fillStyle(glow.color, glow.alpha / bands);
            g.fillCircle(0, 0, (glow.radius * i) / bands);
        }
    }
    const bolts = BALANCE.legendRings.looks[look].bolts;
    if (bolts) {
        for (const bolt of frame.bolts) {
            for (const layer of [bolts.outer, bolts.inner]) {
                g.lineStyle(layer.width, layer.color, layer.alpha * bolt.alpha);
                g.beginPath();
                bolt.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
                g.strokePath();
            }
        }
    }
    for (const ring of frame.rings) {
        g.lineStyle(ring.width, ring.color, ring.alpha);
        g.strokeEllipse(0, ring.dy, ring.rx * 2, ring.ry * 2, 48);
    }
}

/** What a scene lends the drawer. */
export type LegendRingScene = Pick<Phaser.Scene, 'add' | 'tweens' | 'time'>;

export interface LegendRingsOptions {
    /** The film frame over the view (`legendRingFrame`). */
    readonly frame: LegendFrame;
    /** Under the Pokémon it belongs to. */
    readonly depth: number;
    /** 1 in the world (a dungeon room), 0 pinned to the screen (a painting). */
    readonly scrollFactor: 0 | 1;
    /** Reduce motion: one still frame. */
    readonly reducedMotion: boolean;
}

/** A playing effect: `done` resolves when it is over, `stop` ends it early. Either way its drawing is gone. */
export interface LegendRingsHandle {
    readonly done: Promise<void>;
    stop(): void;
}

/**
 * Play a look on (x, y): rings out from the guardian, its glow and (storm)
 * its bolts, then gone. A scene that cannot draw (a spec's stand-in) plays
 * nothing and resolves at once.
 */
export function playLegendRings(
    scene: LegendRingScene,
    look: LegendRingLook,
    at: { readonly x: number; readonly y: number },
    opts: LegendRingsOptions,
): LegendRingsHandle {
    if (typeof scene.add?.graphics !== 'function') return { done: Promise.resolve(), stop: () => undefined };
    const g = scene.add
        .graphics()
        .setPosition(at.x, at.y)
        .setScale(opts.frame.scale)
        .setScrollFactor(opts.scrollFactor)
        .setDepth(opts.depth)
        .setBlendMode('ADD');
    const topFromCenter = (at.y - opts.frame.top) / opts.frame.scale;
    const tune = BALANCE.legendRings.looks[look];
    let finish: () => void = () => undefined;
    const done = new Promise<void>(resolve => {
        finish = resolve;
    });
    let timer: Phaser.Time.TimerEvent | null = null;
    let tween: Phaser.Tweens.Tween | null = null;
    const end = () => {
        timer?.remove(false);
        tween?.stop();
        timer = null;
        tween = null;
        if (g.active) g.destroy();
        finish();
    };
    if (opts.reducedMotion) {
        drawLegendRingFrame(g, look, legendRingsAt(look, tune.stillAtS, topFromCenter));
        timer = scene.time.delayedCall(BALANCE.legendRings.stillMs, end);
    } else {
        const ms = tune.durationS * 1000;
        drawLegendRingFrame(g, look, legendRingsAt(look, 0, topFromCenter));
        tween = scene.tweens.addCounter({
            from: 0,
            to: ms,
            duration: ms,
            onUpdate: counter => {
                if (g.active) drawLegendRingFrame(g, look, legendRingsAt(look, (counter.getValue() ?? 0) / 1000, topFromCenter));
            },
            onComplete: end,
        });
    }
    return { done, stop: end };
}
