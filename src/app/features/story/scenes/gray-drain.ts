import type Phaser from 'phaser';
import { GRAYPATCH_WASH_COLOR } from '../lib/graypatch-wash';
import type { BackdropPoint, HeldBlack } from './story-staging';

/**
 * A body pinned on a story painting losing its color, the Silencing seen
 * rather than narrated (owner R18 on A3-7e, Alakazam on the summit: "make it
 * more apparent what is happening").
 *
 * A gray copy of the actor's sprite is pinned over it on the same painting
 * point, one depth step above, and cropped to its bottom `level` of the
 * frame. Raising the level sweeps the gray up the body from the feet; at 1
 * the whole body is gray, and `vanish` takes it away (the original under it
 * goes at once, so what fades is the gray). The copy follows the sprite's
 * animation frame while it runs.
 *
 * The gray is a real desaturation where the renderer has object filters (a
 * ColorMatrix set to grayscale on the copy alone, as the graypatch's camera
 * filter is), and the graypatch's flat wash color as a tint where it does
 * not (Canvas, and the spec doubles).
 *
 * Under reduced motion nothing sweeps: `fade` shows the whole gray body by
 * its alpha instead, so the color drains everywhere at once, slowly, and
 * `vanish` fades in place without the drift.
 *
 * The held black owns the copy once it is placed: it fades with the
 * painting on `lift` and goes with it on `destroy`.
 */

/** The gray is a touch darker than the color it replaces (the graypatch's own). */
const GRAY_BRIGHTNESS = 0.92;

/** What the drain reads off the actor: its sprite. */
export interface DrainedActor {
    sprite: Phaser.GameObjects.Sprite;
}

/** A frame's size as the crop reads it. */
interface FrameSize {
    width: number;
    height: number;
    realWidth?: number;
    realHeight?: number;
    name?: string | number;
}

export class GrayDrain {
    /** 0: no gray; 1: gray from the feet to the crown. The tweens drive it. */
    private readonly state = { level: 0 };

    private constructor(
        private readonly scene: Phaser.Scene,
        private readonly held: HeldBlack,
        private readonly actor: DrainedActor,
        private readonly copy: Phaser.GameObjects.Sprite,
        private readonly at: BackdropPoint,
        /** True when the copy is a real desaturation (object filters), false for the tint. */
        readonly filtered: boolean,
    ) {}

    /**
     * Pin a gray copy over `actor` at its painting point `at` (`scale` as the
     * actor was placed with), with no gray showing yet. Null on plain black,
     * or when the actor has no live sprite.
     */
    static async over(
        scene: Phaser.Scene,
        held: HeldBlack,
        actor: DrainedActor | null,
        at: BackdropPoint,
        opts: { scale?: number } = {},
    ): Promise<GrayDrain | null> {
        const sprite = actor?.sprite;
        if (!actor || !sprite?.active || !held.hasBackdrop) return null;
        const frame = sprite.frame as FrameSize | undefined;
        const copy = scene.add.sprite(0, 0, sprite.texture.key, frame?.name);
        copy.setOrigin(sprite.originX, sprite.originY).setFlip(sprite.flipX, sprite.flipY);
        const filtered = grayscale(copy);
        if (!(await held.place(copy, at, { scale: opts.scale, inMs: 0, depth: 0.2 }))) return null;
        const drain = new GrayDrain(scene, held, actor, copy, at, filtered);
        drain.apply();
        return drain;
    }

    /** How much of the body is gray, 0 to 1. */
    get level(): number {
        return this.state.level;
    }

    /** The gray copy (read by the specs). */
    get gray(): Phaser.GameObjects.Sprite {
        return this.copy;
    }

    /** Sweep the gray up to `level` (0 to 1) of the body, from the feet, over `ms`. */
    rise(level: number, ms: number): Promise<void> {
        this.copy.setAlpha(1);
        return this.tween({ level: Math.max(0, Math.min(1, level)) }, ms);
    }

    /**
     * Reduced motion: the whole body at once, its gray shown by alpha up to
     * `amount` (0 to 1) over `ms`. Nothing moves.
     */
    fade(amount: number, ms: number): Promise<void> {
        this.state.level = 1;
        this.apply();
        return this.tween({ alpha: Math.max(0, Math.min(1, amount)) }, ms, this.copy);
    }

    /**
     * Gone: the color is all drained, so the body under the gray goes at
     * once and the gray fades out over `ms`, drifting `driftPx` painting px
     * up as it goes (0 under reduced motion: it fades where it sat).
     */
    async vanish(ms: number, driftPx: number): Promise<void> {
        this.state.level = 1;
        this.apply();
        this.copy.setAlpha(1);
        this.actor.sprite.setAlpha(0);
        await this.held.moveTo(this.copy, { x: this.at.x, y: this.at.y - driftPx }, ms, { alpha: 0 });
        this.copy.setAlpha(0);
    }

    private tween(props: Record<string, number>, ms: number, target: object = this.state): Promise<void> {
        if (ms <= 0) {
            Object.assign(target, props);
            this.apply();
            return Promise.resolve();
        }
        return new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: target,
                ...props,
                duration: ms,
                ease: 'Sine.easeInOut',
                onUpdate: () => this.apply(),
                onComplete: () => {
                    this.apply();
                    resolve();
                },
            });
        });
    }

    /** Follow the sprite's frame, and crop the copy to the gray part of it. */
    private apply(): void {
        const { copy } = this;
        if (!copy.active) return;
        const source = this.actor.sprite.frame as FrameSize | undefined;
        const shown = copy.frame as FrameSize | undefined;
        if (source?.name !== undefined && source.name !== shown?.name) copy.setFrame(source.name);
        const frame = (copy.frame as FrameSize | undefined) ?? source;
        const width = frame?.realWidth ?? frame?.width ?? 0;
        const height = frame?.realHeight ?? frame?.height ?? 0;
        const level = this.state.level;
        copy.setVisible(level > 0);
        const grayRows = Math.round(height * level);
        copy.setCrop(0, height - grayRows, width, grayRows);
    }
}

/** Gray the copy: a grayscale ColorMatrix where object filters render, else the graypatch tint. True for the filter. */
function grayscale(copy: Phaser.GameObjects.Sprite): boolean {
    const renderer = (copy.scene as { renderer?: { gl?: unknown } } | undefined)?.renderer;
    if (renderer?.gl && typeof copy.enableFilters === 'function') {
        const matrix = copy.enableFilters().filters?.internal.addColorMatrix();
        if (matrix) {
            matrix.colorMatrix.grayscale(1).brightness(GRAY_BRIGHTNESS, true);
            return true;
        }
    }
    copy.setTint(GRAYPATCH_WASH_COLOR);
    return false;
}
