import Phaser from 'phaser';
import { addCrispText } from '../canvas-text/canvas-text';
import { inkOriginY } from '../canvas-text/ink-bounds';
import { fadeCameraOut } from '../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../core/scenes/base/camera-fade-events';
import { prefersReducedMotion } from '../motion/reduced-motion';
import { flashOnsetSpacingMs, whiteFlashShape } from '../rendering/white-flash-curve';
import { playWhiteFlash, softenWhiteFade } from '../rendering/white-flash';
import { BALANCE } from '../../config/balance.config';
import { cameraRumbleShape, type CameraRumbleStrength } from '../rendering/camera-rumble-curve';
import { playCameraRumble, type RumbleCamera } from '../rendering/camera-rumble';
import { CutsceneCancelledError, cutsceneRunFor, type CutsceneRun } from './cutscene-run';
import { littleDance, type LittleDanceDriver, type LittleDanceResult } from './little-dance';
import type { Direction8 } from '../../types/grid';

/**
 * Awaitable screen-effect primitives for scripted boss/story sequences
 * (doc 03 §1). Owns no story content — cutscene scripts compose these.
 *
 * Camera flash/fade are camera post-effects, so they ignore zoom (the white
 * ones drawn on the shared curve, `white-flash.ts`). The
 * stripe wipe draws in world space across `camera.worldView` (screen-space
 * objects would be rescaled by the canvas-follow zoom).
 *
 * Every step belongs to its scene's run (`cutscene-run.ts`): once the scene
 * shuts down, a step asked of it draws nothing and rejects with
 * `CutsceneCancelledError`, and a step already waiting on a tween, a timer
 * or a camera event settles the same way, though the scene took those
 * down. A glyph asked over a body that is already gone (destroyed, or its
 * texture evicted) is skipped, since there is nothing to pop it over.
 */
export interface CutsceneDirectorSfx {
    /** Fired once per white flash (e.g. EVT_Battle_Flash). */
    onFlash?: () => void;
    /** Fired when a "!" emote pops (e.g. EVT_Emote_Exclaim_Surprised). */
    onExclaim?: () => void;
}

/**
 * An emotion glyph up over a body now (`CutsceneDirector.activeEmotes`):
 * the glyph, its colour and the feet of the body it pops over, world px.
 */
export interface DirectorEmote {
    readonly glyph: string;
    readonly color: string;
    readonly x: number;
    readonly y: number;
}

/** One glyph `emote` has up: what it pops over, and its text, gone once destroyed. */
interface LiveEmote {
    readonly target: { readonly x: number; readonly y: number };
    readonly glyph: string;
    readonly color: string;
    readonly mark: Phaser.GameObjects.Text;
}

/**
 * A body `CutsceneDirector.dance` plays on: a stage's `StageActor`, a
 * dungeon's `CutsceneActor`, anything with a sprite and an animation driver.
 */
export interface DancingActor {
    readonly sprite: { readonly active: boolean };
    readonly driver?: LittleDanceDriver & { readonly facing?: Direction8 };
}

/** The reward sparkle's gold (`CutsceneDirector.sparkle`'s default look). */
export const SPARKLE_GOLD = { color: '#ffe680', stroke: '#6a4a00' } as const;

export class CutsceneDirector {
    private stripes: Phaser.GameObjects.Rectangle[] = [];
    /** The glyphs `emote` has up, from the pop to the end of the fade. */
    private readonly emotes = new Set<LiveEmote>();
    /** How many rumbles this scene has played (`BALANCE.cameraRumble.maxPerScene`). */
    private rumbles = 0;
    /** When the last of them started, on the scene's clock. */
    private lastRumbleAt = Number.NEGATIVE_INFINITY;

    /** The scene run this director's steps belong to, shared with every director and stage of the visit. */
    readonly run: CutsceneRun;

    /**
     * Where the last pan went. Phaser's camera stops at the map's edge short
     * of it; a 3D view has no such edge and frames this instead.
     */
    aim: { readonly x: number; readonly y: number } | null = null;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly sfx: CutsceneDirectorSfx = {},
    ) {
        this.run = cutsceneRunFor(scene);
    }

    /** Whether the scene this director plays on has shut down (its run is over). */
    get cancelled(): boolean {
        return this.run.cancelled;
    }

    wait(ms: number): Promise<void> {
        return this.run.step(() => new Promise<void>(resolve => this.scene.time.delayedCall(ms, resolve)));
    }

    /**
     * The scene's main camera for a step, or the run ends: after a shutdown
     * Phaser's camera manager has no `main` (`CameraManager.shutdown`), and
     * a step that went on without one threw (PMD-ONLINE-V/W).
     */
    private camera(): Phaser.Cameras.Scene2D.Camera {
        this.run.check();
        const camera = this.scene.cameras?.main;
        if (!camera) {
            this.run.cancel();
            throw new CutsceneCancelledError();
        }
        return camera;
    }

    /**
     * One or more white screen flashes (PMD "something happened" beat): the
     * game's one white flash (`white-flash.ts`, `BALANCE.whiteFlash`), which
     * shapes `durationMs` into a capped, eased flash with a longer fade.
     * Under reduced motion each flash is the faint wash instead, on the same
     * timing and with the same sound. Flashes start at least a third of a
     * second apart whatever `gapMs` asks (WCAG 2.3.1). Resolves when the
     * last one has faded.
     */
    flashWhite(times = 1, durationMs = 180, gapMs = 160): Promise<void> {
        return this.run.step(async () => {
            const shape = whiteFlashShape(durationMs, prefersReducedMotion());
            for (let i = 0; i < times; i++) {
                const camera = this.camera();
                this.sfx.onFlash?.();
                playWhiteFlash(camera, shape);
                await this.wait(i < times - 1 ? flashOnsetSpacingMs(shape, gapMs) : shape.totalMs);
            }
        });
    }

    /**
     * Fade the screen out to solid white, on the shared eased curve (it
     * still ends fully white: the Keeper arrivals swap sprites under it).
     * Resolves when fully white, or when a fade-in takes the camera's one
     * fade effect over (`fadeCameraOut`).
     */
    fadeToWhite(ms = 600): Promise<void> {
        return this.run.step(() => {
            const camera = this.camera();
            const white = fadeCameraOut(camera, ms, CAMERA_FADE_EVENTS, 'white');
            softenWhiteFade(camera);
            return white;
        });
    }

    /** Fade back in from white, on the same curve. Resolves when fully visible. */
    fadeFromWhite(ms = 600): Promise<void> {
        return this.run.step(() => {
            const camera = this.camera();
            return new Promise<void>(resolve => {
                camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => resolve());
                camera.fadeIn(ms, 255, 255, 255);
                softenWhiteFade(camera);
            });
        });
    }

    /**
     * Boss-battle transition: dark horizontal bars slide in from
     * alternating sides until they cover the view. Follow with
     * `fadeToWhite()` + `clearStripes()` while the screen is white.
     */
    stripeWipe(durationMs = 700, barCount = 10): Promise<void> {
        return this.run.step(async () => {
            const view = this.camera().worldView;
            this.clearStripes();
            const barHeight = Math.ceil(view.height / barCount) + 1;
            const tweens: Promise<void>[] = [];

            for (let i = 0; i < barCount; i++) {
                const fromLeft = i % 2 === 0;
                const y = view.y + i * barHeight + barHeight / 2;
                const startX = fromLeft ? view.x - view.width / 2 : view.right + view.width / 2;
                const bar = this.scene.add
                    .rectangle(startX, y, view.width + 4, barHeight, 0x101830)
                    .setDepth(9000);
                this.stripes.push(bar);
                tweens.push(
                    new Promise<void>(resolve => {
                        this.scene.tweens.add({
                            targets: bar,
                            x: view.centerX,
                            duration: durationMs,
                            delay: i * (durationMs / (barCount * 2)),
                            ease: 'Cubic.easeIn',
                            onComplete: () => resolve(),
                        });
                    }),
                );
            }
            await Promise.all(tweens);
        });
    }

    /** Remove the stripe overlay (call while the screen is faded out). */
    clearStripes(): void {
        for (const bar of this.stripes) bar.destroy();
        this.stripes = [];
    }

    /**
     * Rumble the camera: the one soft shake (`camera-rumble.ts`,
     * `BALANCE.cameraRumble`), at a named strength. Fire and forget; returns
     * how long it is on screen, or 0 when it is not played: under reduced
     * motion (no rumble at all), past this scene's `maxPerScene`, within
     * `minGapMs` of the last one, or while a rumble at least as strong runs
     * (never stacked). A director is one scene's, so the cap is per scene.
     */
    rumble(strength: CameraRumbleStrength, opts: { reducedMotion?: boolean } = {}): number {
        if (this.run.cancelled || (opts.reducedMotion ?? prefersReducedMotion())) return 0;
        const tuning = BALANCE.cameraRumble;
        if (this.rumbles >= tuning.maxPerScene) return 0;
        const now = this.scene.time?.now ?? 0;
        if (now - this.lastRumbleAt < tuning.minGapMs) return 0;
        const camera = this.scene.cameras?.main as unknown as RumbleCamera | undefined;
        if (!camera?.shake) return 0;
        const ms = playCameraRumble(camera, cameraRumbleShape(strength));
        if (ms > 0) {
            this.rumbles++;
            this.lastRumbleAt = now;
        }
        return ms;
    }

    /**
     * The little dance (`little-dance.ts`, doc 71 §15 item 9) on one body:
     * two Walk frames held as a wiggle, then one Hop, then at rest facing the
     * way it faced (`facing`, else what its driver says, else down). Under
     * reduced motion the two-step only, with no hop; `halfway`, the first
     * step only (`little-dance.ts`). A body with no driver
     * does nothing; one gone mid-dance stops there. Resolves at rest, or
     * rejects with the run as every step does.
     */
    dance(actor: DancingActor, opts: { facing?: Direction8; reducedMotion?: boolean; halfway?: boolean } = {}): Promise<LittleDanceResult> {
        return this.run.step(async () => {
            const driver = actor.driver;
            if (!driver || !actor.sprite.active) return { hopped: false };
            return littleDance(driver, {
                facing: opts.facing ?? driver.facing ?? 'down',
                reducedMotion: opts.reducedMotion ?? prefersReducedMotion(),
                ...(opts.halfway ? { halfway: true } : {}),
                wait: ms => this.wait(ms),
                alive: () => actor.sprite.active,
            });
        });
    }

    /**
     * Pan the camera to a world point (suspends any follow). Restore with
     * `camera.startFollow(...)` when the scene hands control back.
     */
    panTo(point: { x: number; y: number }, durationMs = 800): Promise<void> {
        return this.run.step(() => {
            const camera = this.camera();
            this.aim = { x: point.x, y: point.y };
            return new Promise<void>(resolve => {
                camera.stopFollow();
                camera.pan(point.x, point.y, durationMs, 'Sine.easeInOut', false, (_cam, t) => {
                    if (t >= 1) resolve();
                });
            });
        });
    }

    /**
     * The emotion glyphs up now (`emote`), each with the feet of the body it
     * pops over as that body stands this frame, for a renderer other than
     * Phaser (the home's and the camp's 3D views draw them over the same
     * body). Empty with none up.
     */
    activeEmotes(): DirectorEmote[] {
        const out: DirectorEmote[] = [];
        for (const { target, glyph, color, mark } of this.emotes) {
            if (!mark.active) continue;
            out.push({ glyph, color, x: target.x, y: target.y });
        }
        return out;
    }

    /** Pop a "!" exclamation over a sprite's head. Resolves when it fades. */
    exclaim(
        target: { x: number; y: number; displayHeight?: number },
        holdMs = 550,
    ): Promise<void> {
        return this.emote(target, '!', holdMs);
    }

    /**
     * A ring of gold sparkles bursting off a sprite (a reward handed over,
     * `reward-scene.ts`). The angles are evenly spaced, not rolled — a
     * flourish has no business drawing from the seeded gameplay stream.
     * `look` recolors the stars (a purple glint of the buyer's chain, A4-1a);
     * gold by default. Resolves when the last sparkle has faded.
     */
    async sparkle(
        target: { x: number; y: number; displayHeight?: number },
        count = 6,
        radius = 22,
        durationMs = 520,
        look: { color: string; stroke: string } = SPARKLE_GOLD,
    ): Promise<void> {
        // Nothing to burst off once the scene or the body has gone (`bodyGone`).
        if (this.run.cancelled || bodyGone(target)) return;
        const cx = target.x;
        const cy = target.y - (target.displayHeight ?? 24) * 0.3;
        const bursts: Promise<void>[] = [];
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
            const star = addCrispText(this.scene, cx, cy, '✦', {
                fontSize: '12px',
                color: look.color,
                stroke: look.stroke,
                strokeThickness: 2,
            })
                .setOrigin(0.5, 0.5)
                .setScale(0.4)
                .setDepth(8000);
            bursts.push(
                new Promise<void>(resolve => {
                    this.scene.tweens.add({
                        targets: star,
                        x: cx + Math.cos(angle) * radius,
                        y: cy + Math.sin(angle) * radius,
                        scale: 1,
                        alpha: 0,
                        duration: durationMs,
                        delay: i * 20,
                        ease: 'Cubic.easeOut',
                        onComplete: () => {
                            star.destroy();
                            resolve();
                        },
                    });
                }),
            );
        }
        await this.run.until(Promise.all(bursts).then(() => undefined));
    }

    /**
     * Pop an emotion glyph over a sprite's head ('!', '?', '…', '♪', '💢').
     * Resolves when it fades. A decoration, so it never rejects: asked of a
     * scene that has shut down, or over a body already gone, it draws
     * nothing and resolves, and one up when its scene goes resolves then.
     *
     * `layer` puts it over a body drawn somewhere other than the room: a
     * cast pinned over a painting (a player's story on a painted stage, doc
     * 90 §2) is at scroll factor 0 and above the painting, so its glyph is
     * too. Absent: in the room, at the props' depth, as always.
     */
    async emote(
        target: { x: number; y: number; displayHeight?: number },
        glyph: string,
        holdMs = 550,
        color = '#fff23c',
        layer: { readonly depth?: number; readonly scrollFactor?: 0 | 1 } = {},
    ): Promise<void> {
        // A body already gone has no head to pop over: its frame is gone with
        // its texture, and reading its height threw (PMD-ONLINE-S).
        if (this.run.cancelled || bodyGone(target)) return;
        if (glyph === '!') this.sfx.onExclaim?.();
        // PMD sprite frames carry a lot of transparent padding, so
        // displayHeight overshoots the visible mon — 0.45 sits the glyph
        // just above the head instead of floating far over it
        const y = target.y - (target.displayHeight ?? 24) * 0.45;
        const mark = addCrispText(this.scene, target.x, y, glyph, {
            fontSize: '18px',
            color,
            stroke: '#20242c',
            strokeThickness: 4,
        });
        // The glyph's inked bottom on the head, not its font box's: an
        // emoji's box can carry its colour font's transparent margin below
        // the glyph (`ink-bounds.ts`), which stands it off the head where a
        // Pokemon-MD '!' sits on it. For the game face the two are the same.
        mark.setOrigin(0.5, inkOriginY(mark, 'bottom'))
            .setScale(0)
            .setDepth(layer.depth ?? 8000);
        if (layer.scrollFactor !== undefined) mark.setScrollFactor(layer.scrollFactor);
        const live: LiveEmote = { target, glyph, color, mark };
        this.emotes.add(live);
        mark.once(Phaser.GameObjects.Events.DESTROY, () => this.emotes.delete(live));

        // Pop, hold, fade: one piece of theater, which settles with its scene
        // if the scene goes first (the scene takes the glyph down with it).
        const shown = (async () => {
            await new Promise<void>(resolve => {
                this.scene.tweens.add({
                    targets: mark,
                    scale: 1,
                    duration: 140,
                    ease: 'Back.easeOut',
                    onComplete: () => resolve(),
                });
            });
            await new Promise<void>(resolve => this.scene.time.delayedCall(holdMs, resolve));
            await new Promise<void>(resolve => {
                this.scene.tweens.add({
                    targets: mark,
                    alpha: 0,
                    duration: 120,
                    onComplete: () => {
                        mark.destroy();
                        resolve();
                    },
                });
            });
        })();
        await this.run.until(shown);
    }
}

/**
 * A game object that can no longer be drawn over: destroyed (Phaser clears
 * its `scene`), or its frame destroyed with an evicted texture (a destroyed
 * `Frame` has `data: null`, and `displayHeight` reads through it). A plain
 * point is never gone.
 */
export function bodyGone(target: object): boolean {
    const body = target as { scene?: unknown; isDestroyed?: boolean; frame?: { data?: unknown } | null };
    if (body.isDestroyed === true) return true;
    if ('scene' in body && !body.scene) return true;
    if ('frame' in body) {
        const frame = body.frame;
        if (frame === null) return true;
        if (frame && 'data' in frame && frame.data === null) return true;
    }
    return false;
}
