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

/**
 * Awaitable screen-effect primitives for scripted boss/story sequences
 * (doc 03 §1). Owns no story content — cutscene scripts compose these.
 *
 * Camera flash/fade are camera post-effects, so they ignore zoom (the white
 * ones drawn on the shared curve, `white-flash.ts`). The
 * stripe wipe draws in world space across `camera.worldView` (screen-space
 * objects would be rescaled by the canvas-follow zoom).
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

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly sfx: CutsceneDirectorSfx = {},
    ) {}

    wait(ms: number): Promise<void> {
        return new Promise(resolve => this.scene.time.delayedCall(ms, resolve));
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
    async flashWhite(times = 1, durationMs = 180, gapMs = 160): Promise<void> {
        const shape = whiteFlashShape(durationMs, prefersReducedMotion());
        for (let i = 0; i < times; i++) {
            this.sfx.onFlash?.();
            playWhiteFlash(this.scene.cameras.main, shape);
            await this.wait(i < times - 1 ? flashOnsetSpacingMs(shape, gapMs) : shape.totalMs);
        }
    }

    /**
     * Fade the screen out to solid white, on the shared eased curve (it
     * still ends fully white: the Keeper arrivals swap sprites under it).
     * Resolves when fully white, or when a fade-in takes the camera's one
     * fade effect over (`fadeCameraOut`).
     */
    fadeToWhite(ms = 600): Promise<void> {
        const camera = this.scene.cameras.main;
        const white = fadeCameraOut(camera, ms, CAMERA_FADE_EVENTS, 'white');
        softenWhiteFade(camera);
        return white;
    }

    /** Fade back in from white, on the same curve. Resolves when fully visible. */
    fadeFromWhite(ms = 600): Promise<void> {
        return new Promise(resolve => {
            const camera = this.scene.cameras.main;
            camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => resolve());
            camera.fadeIn(ms, 255, 255, 255);
            softenWhiteFade(camera);
        });
    }

    /**
     * Boss-battle transition: dark horizontal bars slide in from
     * alternating sides until they cover the view. Follow with
     * `fadeToWhite()` + `clearStripes()` while the screen is white.
     */
    async stripeWipe(durationMs = 700, barCount = 10): Promise<void> {
        this.clearStripes();
        const view = this.scene.cameras.main.worldView;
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
        if (opts.reducedMotion ?? prefersReducedMotion()) return 0;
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
     * Pan the camera to a world point (suspends any follow). Restore with
     * `camera.startFollow(...)` when the scene hands control back.
     */
    panTo(point: { x: number; y: number }, durationMs = 800): Promise<void> {
        return new Promise(resolve => {
            const camera = this.scene.cameras.main;
            camera.stopFollow();
            camera.pan(point.x, point.y, durationMs, 'Sine.easeInOut', false, (_cam, t) => {
                if (t >= 1) resolve();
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
        await Promise.all(bursts);
    }

    /**
     * Pop an emotion glyph over a sprite's head ('!', '?', '…', '♪', '💢').
     * Resolves when it fades.
     */
    async emote(
        target: { x: number; y: number; displayHeight?: number },
        glyph: string,
        holdMs = 550,
        color = '#fff23c',
    ): Promise<void> {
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
            .setDepth(8000);
        const live: LiveEmote = { target, glyph, color, mark };
        this.emotes.add(live);
        mark.once(Phaser.GameObjects.Events.DESTROY, () => this.emotes.delete(live));

        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: mark,
                scale: 1,
                duration: 140,
                ease: 'Back.easeOut',
                onComplete: () => resolve(),
            });
        });
        await this.wait(holdMs);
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
    }
}
