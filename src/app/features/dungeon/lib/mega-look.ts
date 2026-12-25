import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { standingAt, turnTo } from '../../../shared/lib/pokemon-sprite/view-turn';

/**
 * The Mega Evolution's look on a dungeon floor (owner 2026-12-21, "Yes,
 * previews first"): a short burst whenever any Pokémon Mega Evolves, and a
 * lasting glow on a body whose Mega has no sprite of its own. A player took
 * Mega Charizard Y for broken because its body is drawn as plain Charizard;
 * 18 other Megas draw their base the same way (`drawsMegaArt`), and no art
 * is ever generated for them (owner rule: SpriteCollab only). The glow is
 * the code-drawn mark that the body IS Mega.
 *
 * Behind `BALANCE.megaLook.enabled`, on since the owner approved the previews
 * in `docs/design/mega-glow/` (2026-12-21).
 *
 * How it stays apart from the two marks a body can already carry:
 * - the shiny sparkle (`shiny-sparkle.ts`) is gold ✦ glyphs, once;
 * - the team shadow (`entity-shadow.config.ts`) is a gold ellipse on the
 *   ground under the feet;
 * - the Mega is violet and cyan, a different hue AND a different place: a
 *   halo round the body's middle, never on the ground, never a star.
 *   Violet against gold also differs in lightness, so it holds for every
 *   kind of color blindness (WCAG 1.4.1). It is never the only word either:
 *   the log says the Mega Evolved, and the HUD tags the body MEGA.
 *
 * Motion (WCAG 2.3.1, 2.3.3): the glow breathes slowly, one rise and fall
 * every `glow.pulseMs`, far under three flashes a second; under reduced
 * motion it holds still at its middle brightness. The burst is a ring and
 * eight rays flying out over `burst.ms`; under reduced motion nothing moves
 * or grows: one ring fades up round the body and fades out.
 *
 * Cost (a phone on the Low preset): the glow's shapes are drawn ONCE into
 * one `Graphics` when it is made, and each frame only moves, scales and
 * fades it. The Low and software presets draw one layer instead of three
 * (`megaGlowLayers`). The burst redraws a handful of strokes a frame for
 * well under a second.
 */

/** Violet: the Mega's outer color. */
export const MEGA_VIOLET = 0x8236e8;
/** Cyan: the Mega's inner color. */
export const MEGA_CYAN = 0x66e8ff;

/** The live sprite a glow or burst sits on, read each frame. */
export interface MegaLookBody {
    readonly x: number;
    readonly y: number;
    readonly displayHeight?: number;
    readonly depth?: number;
    readonly visible?: boolean;
    readonly alpha?: number;
    /** Not 0 while the body stands upright under a turned view (`view-turn.ts`). */
    readonly rotation?: number;
}

/**
 * The body's middle. A dungeon sprite stands on its feet (`sprite.y` is the
 * tile center its shadow is on) and its frame is much taller than the
 * Pokémon in it, so the middle is a quarter of the frame up.
 */
export function megaLookCenter(body: MegaLookBody): { x: number; y: number } {
    return standingAt(body, body.rotation ?? 0, 0, -(body.displayHeight ?? 24) * 0.25);
}

/** The radius, px, the glow and burst are sized from: a share of the body's frame height. */
export function megaLookRadius(body: MegaLookBody): number {
    return Math.max(8, (body.displayHeight ?? 24) * BALANCE.megaLook.radiusOfHeight);
}

/**
 * The glow's opacity `t` ms after it was made: a slow breath between
 * `glow.minAlpha` and `glow.maxAlpha`, or held at their middle when `still`.
 */
export function megaGlowAlpha(t: number, still: boolean): number {
    const { minAlpha, maxAlpha, pulseMs } = BALANCE.megaLook.glow;
    const middle = (minAlpha + maxAlpha) / 2;
    if (still) return middle;
    return middle + ((maxAlpha - minAlpha) / 2) * Math.sin((t / pulseMs) * Math.PI * 2);
}

/** One layer of the glow: a faint fill, or a rim stroked `width` px wide. */
export interface MegaGlowLayer {
    readonly color: number;
    /** Radius, as a share of `megaLookRadius`. */
    readonly scale: number;
    readonly alpha: number;
    /** A stroke's width, px; absent for the fill. */
    readonly width?: number;
}

/**
 * The glow's layers, back to front: a faint violet fill and rims that
 * brighten inward to a cyan edge, so it reads as an aura round the
 * silhouette, not a disc behind it. Four on Medium and up, two on the Low
 * and software presets (`GraphicsSettingsService.preset`).
 */
export function megaGlowLayers(low: boolean): readonly MegaGlowLayer[] {
    const fill: MegaGlowLayer = { color: MEGA_VIOLET, scale: 1, alpha: 0.26 };
    if (low) return [fill, { color: MEGA_VIOLET, scale: 0.95, alpha: 0.9, width: 2.5 }];
    return [
        fill,
        { color: MEGA_VIOLET, scale: 1, alpha: 0.5, width: 4 },
        { color: MEGA_VIOLET, scale: 0.95, alpha: 0.7, width: 2 },
        { color: MEGA_CYAN, scale: 0.9, alpha: 0.9, width: 1 },
    ];
}

/** Above the floor and the ground shadow, just behind the body it sits on. */
export function megaGlowDepth(body: MegaLookBody): number {
    return (body.depth ?? 10) - 0.0005;
}

/**
 * A lasting glow on one body. The shapes are drawn once round (0, 0) at a
 * unit radius; `follow` puts the graphic on the body each frame.
 */
export class MegaGlow {
    private readonly graphic: Phaser.GameObjects.Graphics;
    private readonly born: number;

    constructor(scene: Phaser.Scene, low: boolean, now: number) {
        this.born = now;
        this.graphic = scene.add.graphics();
        for (const layer of megaGlowLayers(low)) {
            // Taller than wide: a halo hugging an upright body, never a disc on the ground.
            const [w, h] = [HALO_WIDTH * layer.scale * UNIT, 2 * layer.scale * UNIT];
            if (layer.width === undefined) {
                this.graphic.fillStyle(layer.color, layer.alpha);
                this.graphic.fillEllipse(0, 0, w, h);
            } else {
                // Stroke widths are in unit space: scaled with the halo, about a pixel at a body's size.
                this.graphic.lineStyle(layer.width * STROKE_UNIT, layer.color, layer.alpha);
                this.graphic.strokeEllipse(0, 0, w, h);
            }
        }
    }

    /** Sit on `body` for this frame: its middle, its size, behind it, faded with it. */
    follow(body: MegaLookBody, now: number, still: boolean): void {
        const center = megaLookCenter(body);
        const visible = body.visible !== false;
        this.graphic
            .setPosition(center.x, center.y)
            .setScale(megaLookRadius(body) / UNIT)
            .setDepth(megaGlowDepth(body))
            .setVisible(visible)
            .setAlpha(megaGlowAlpha(now - this.born, still) * (body.alpha ?? 1));
        turnTo(this.graphic, body.rotation ?? 0);
    }

    /** False once its scene has torn it down (a scene shutdown destroys every game object). */
    get alive(): boolean {
        return this.graphic.active;
    }

    destroy(): void {
        this.graphic.destroy();
    }
}

/** A body that wants the glow this frame, under a key that stays its own across sprite rebuilds. */
export interface MegaGlowWant {
    readonly key: string;
    readonly body: MegaLookBody;
}

/**
 * Every glow on a floor, kept in step with the bodies that want one: the
 * scene hands `sync` its list each frame, and a glow is made for a new key,
 * moved for a kept one and destroyed for a key that is gone (a Mega that
 * ended, a body that left). A glow its scene tore down, or one made before
 * the preset changed between Low and the rest, is made again.
 */
export class MegaGlows {
    private readonly glows = new Map<string, { glow: MegaGlow; low: boolean }>();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly low: () => boolean,
    ) {}

    sync(wanted: readonly MegaGlowWant[], now: number, still: boolean): void {
        const keys = new Set(wanted.map(want => want.key));
        for (const [key, held] of this.glows) {
            if (!keys.has(key) || !held.glow.alive) {
                held.glow.destroy();
                this.glows.delete(key);
            }
        }
        const low = wanted.length > 0 && this.low();
        for (const want of wanted) {
            let held = this.glows.get(want.key);
            if (held && held.low !== low) {
                held.glow.destroy();
                held = undefined;
            }
            if (!held) {
                held = { glow: new MegaGlow(this.scene, low, now), low };
                this.glows.set(want.key, held);
            }
            held.glow.follow(want.body, now, still);
        }
    }

    /** The keys glowing now. */
    keys(): string[] {
        return [...this.glows.keys()];
    }

    clear(): void {
        for (const held of this.glows.values()) held.glow.destroy();
        this.glows.clear();
    }
}

/** The glow's drawing radius before scaling, px. */
const UNIT = 16;
/** The halo's width against its height (2): an upright body is taller than it is wide. */
const HALO_WIDTH = 1.5;
/** A stroke's width per px wanted at a typical body (a radius of about 3 units' scale). */
const STROKE_UNIT = 0.35;

/** Where the burst is `t` ms in: the ring's radius (a share of the body's) and opacity. */
export function megaBurstFrame(t: number, still: boolean): { ring: number; alpha: number; rays: number } {
    const { ms, stillMs } = BALANCE.megaLook.burst;
    if (still) {
        // One ring, never growing: up over the first half, down over the second.
        const u = Math.min(1, Math.max(0, t / stillMs));
        return { ring: 1, alpha: u < 0.5 ? u * 2 : (1 - u) * 2, rays: 0 };
    }
    const u = Math.min(1, Math.max(0, t / ms));
    const eased = 1 - (1 - u) ** 3;
    return { ring: 0.4 + 0.9 * eased, alpha: 1 - u * u, rays: 0.4 + 1.1 * eased };
}

/** How long the burst runs, ms. */
export function megaBurstDuration(still: boolean): number {
    return still ? BALANCE.megaLook.burst.stillMs : BALANCE.megaLook.burst.ms;
}

/** The eight rays' directions, evenly spaced, the first straight up (never rolled: combat determinism). */
export function megaBurstRays(count = 8): { dx: number; dy: number }[] {
    return Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        return { dx: Math.cos(angle), dy: Math.sin(angle) };
    });
}

/** Above every floor sprite and the darkness mask (900), like the shiny sparkle. */
export const MEGA_BURST_DEPTH = 8000;

/**
 * Play the burst on the body `target` reads (null: it has gone, and the
 * burst ends). Resolves when it is over and never rejects; a scene that
 * shuts down takes it along. Nothing waits on it.
 */
export function playMegaBurst(
    scene: Phaser.Scene,
    target: () => MegaLookBody | null,
    still: boolean,
): Promise<void> {
    const body = scene.sys?.isActive() ? target() : null;
    if (!body) return Promise.resolve();
    const graphic = scene.add.graphics().setDepth(MEGA_BURST_DEPTH);
    const duration = megaBurstDuration(still);
    const rays = megaBurstRays();
    return new Promise<void>(resolve => {
        const done = () => {
            graphic.destroy();
            resolve();
        };
        scene.tweens.addCounter({
            from: 0,
            to: duration,
            duration,
            onUpdate: tween => {
                const now = target();
                if (!graphic.active || !now) return;
                const frame = megaBurstFrame(tween.getValue() ?? 0, still);
                const center = megaLookCenter(now);
                const radius = megaLookRadius(now);
                graphic.clear();
                graphic.lineStyle(2, MEGA_VIOLET, frame.alpha);
                graphic.strokeCircle(center.x, center.y, radius * frame.ring);
                graphic.lineStyle(1, MEGA_CYAN, frame.alpha);
                graphic.strokeCircle(center.x, center.y, radius * frame.ring * 0.82);
                if (frame.rays > 0) {
                    graphic.lineStyle(1, MEGA_CYAN, frame.alpha);
                    for (const ray of rays) {
                        const inner = radius * frame.rays * 0.7;
                        const outer = radius * frame.rays;
                        graphic.lineBetween(
                            center.x + ray.dx * inner,
                            center.y + ray.dy * inner,
                            center.x + ray.dx * outer,
                            center.y + ray.dy * outer,
                        );
                    }
                }
            },
            onComplete: done,
            onStop: done,
        });
    });
}
