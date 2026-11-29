import type Phaser from 'phaser';
import { RainField, rainViewOf, sameRainView, type RainProfile, type RainView, type ScreenVelocity } from './rain-field';

/**
 * A `RainField` drawn over a scene's main camera: the one rain layer the
 * dungeon's weather, the square's two weathers and a story scene's rain all
 * mount (owner playtest 2026-11-29: "the rain moves with the camera").
 *
 * One `Graphics` at scroll factor 0, pinned to the camera's center (the
 * zoom's fixed point) at `1 / zoom`, so it draws in the canvas px the field
 * counts in and a streak is the same size on screen at every zoom. The
 * graphics is screen space; the RAIN is not: every frame the field is handed
 * the camera's view (`RainField.follow`) before it steps, which moves every
 * drop and ring by what the camera did, so each keeps its own path over the
 * ground while the camera follows the leader.
 *
 * Mounted ready: the field is fitted to the view with every drop already
 * mid-fall, then run for `prewarmMs` (rings spreading where some landed), and
 * drawn once, all before the constructor returns. A scene that holds its
 * fade-in on the layer existing therefore fades in on rain that has been
 * falling for a while, never on an empty first second.
 *
 * `still` is a sheet of streaks that never falls (the square's and a story
 * scene's reduced motion): drawn where the drops are, and redrawn only when
 * the view changed, still keeping to the ground.
 */
export interface RainLayerOptions {
    profile: RainProfile;
    /** A middle-depth drop's fall, canvas px per second. */
    velocity: ScreenVelocity;
    /** Canvas px per art px. */
    pixelScale: number;
    /** The rain's [0, 1) stream; presentation only. */
    random: () => number;
    /** The calm variant (`RainProfile.reducedMotion`): fewer, slower drops, no rings. */
    reducedMotion?: boolean;
    /** Never steps: a still sheet (see above). */
    still?: boolean;
    depth: number;
    /** Phaser's blend mode; absent leaves the graphics' own (normal). */
    blend?: 'NORMAL' | 'SCREEN' | 'MULTIPLY' | 'ADD';
    /** The graphics' opacity at mount (a crossfade starts it at 0). */
    alpha: number;
    /** The display-list name a probe finds it by. */
    name: string;
    /** How long the rain has been falling when it is first seen; 0 for none. */
    prewarmMs?: number;
}

/**
 * Canvas px per art px for rain on a canvas `height` px tall, never under the
 * dungeon's 2: a 1080-tall canvas at 360 per step draws 3-px streaks, a
 * 2160-tall one 6-px streaks, so a big screen's rain looks like a small one's.
 */
export function canvasRainPixelScale(height: number, canvasPxPerPixelScale: number): number {
    return Math.max(RAIN_MIN_PIXEL_SCALE, height / canvasPxPerPixelScale);
}

/** The dungeon's pixel scale, the smallest any rain draws at. */
export const RAIN_MIN_PIXEL_SCALE = 2;

/** A second of rain: longer than any drop falls or ring spreads, so the first frame is steady rain. */
export const RAIN_PREWARM_MS = 1000;

export class RainLayer {
    readonly field: RainField;
    readonly graphics: Phaser.GameObjects.Graphics;
    private drawnView?: RainView;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly options: RainLayerOptions,
    ) {
        this.graphics = scene.add
            .graphics()
            .setScrollFactor(0)
            .setDepth(options.depth)
            .setAlpha(options.alpha)
            .setName(options.name);
        if (options.blend) this.graphics.setBlendMode(options.blend);
        this.field = new RainField({
            profile: options.profile,
            velocity: options.velocity,
            pixelScale: options.pixelScale,
            random: options.random,
            reducedMotion: options.reducedMotion,
        });
        this.field.follow(this.view());
        if (!options.still) this.field.prewarm(options.prewarmMs ?? RAIN_PREWARM_MS);
        this.draw();
    }

    /** Keep to the world, step by `dtMs` (the scene's delta) and redraw. */
    update(dtMs: number): void {
        const view = this.view();
        this.field.follow(view);
        if (this.options.still) {
            // A still sheet only redraws when the camera or the canvas changed.
            if (this.drawnView && sameRainView(this.drawnView, view)) return;
        } else {
            this.field.step(dtMs);
        }
        this.draw();
    }

    destroy(): void {
        this.scene.tweens?.killTweensOf?.(this.graphics);
        this.graphics.destroy();
    }

    private view(): RainView {
        return rainViewOf(this.scene.cameras.main);
    }

    private draw(): void {
        const { graphics, field } = this;
        const view = this.view();
        this.drawnView = view;
        // Re-pinned every frame: a resize moves the camera center.
        const ox = view.width / 2;
        const oy = view.height / 2;
        graphics.setPosition(ox, oy).setScale(1 / view.zoom);
        const { color, thickness } = this.options.profile;
        const width = thickness * this.options.pixelScale;
        graphics.clear();
        for (const drop of field.drops) {
            const alpha = field.dropAlpha(drop);
            if (alpha <= 0) continue;
            const tail = field.tail(drop);
            graphics.lineStyle(width, color, alpha);
            graphics.lineBetween(tail.x - ox, tail.y - oy, drop.x - ox, drop.y - oy);
        }
        for (const splash of field.splashes) {
            const { radius, alpha } = field.splashShape(splash);
            if (alpha <= 0) continue;
            graphics.lineStyle(width, color, alpha * 0.8);
            // Flat: the ground is seen from above at a slant.
            graphics.strokeEllipse(splash.x - ox, splash.y - oy, radius * 2, radius);
        }
    }
}
