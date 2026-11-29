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
 * BODY: the frame's opaque rows (`FrameBody`, read off the sheet's pixels),
 * not the whole frame, since a PMD frame keeps its body in the upper middle
 * over rows of empty padding (Alakazam's idle: rows 5 to 29 of 48), so a
 * level of the frame grayed nothing but air until past half (seen in a
 * browser, 2026-11-29). Raising the level sweeps the gray up the body from
 * the feet; at 1 the whole body is gray, and `vanish` takes it away (the original under it
 * goes at once, so what fades is the gray). The copy follows the sprite's
 * animation frame every frame (`postupdate`), so the gray part and the
 * colored part are always the same pose.
 *
 * The gray is a real desaturation: the copy draws a grayscale twin of the
 * sprite's texture (`grayTexture`, one canvas per sheet, the same frames),
 * which both renderers draw as they draw any sprite. Until 2026-11-29 it was
 * an object ColorMatrix filter, which in the game's WebGL build drew nothing
 * at all over a story painting, so the gray never showed (owner playtest:
 * "needs to be more dramatic"; seen in a browser with the copy visible,
 * cropped and above him). Where the twin cannot be made (no canvas, a sheet
 * that cannot be read back, the spec doubles) the graypatch's flat wash
 * color is a tint instead.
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
        /** True when the copy draws the grayscale twin, false for the tint. */
        readonly filtered: boolean,
    ) {}

    /** Follow the sprite's frame each frame, until the copy is gone. */
    private readonly follow = () => this.apply();

    /** The grayscale twins this drain drew, freed with the copy. */
    private readonly twins = new Set<string>();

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
        const twin = grayTexture(scene, sprite.texture.key);
        const copy = scene.add.sprite(0, 0, twin ?? sprite.texture.key, frame?.name);
        copy.setOrigin(sprite.originX, sprite.originY).setFlip(sprite.flipX, sprite.flipY);
        if (!twin) copy.setTint(GRAYPATCH_WASH_COLOR);
        if (!(await held.place(copy, at, { scale: opts.scale, inMs: 0, depth: 0.2 }))) return null;
        const drain = new GrayDrain(scene, held, actor, copy, at, twin !== null);
        if (twin) drain.twins.add(twin);
        drain.apply();
        scene.events?.on?.('postupdate', drain.follow);
        copy.once?.('destroy', () => {
            scene.events?.off?.('postupdate', drain.follow);
            for (const key of drain.twins) scene.textures.remove(key);
        });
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

    /** Follow the sprite's sheet and frame, and crop the copy to the gray part of it. */
    private apply(): void {
        const { copy } = this;
        if (!copy.active) return;
        const sprite = this.actor.sprite;
        const source = sprite.frame as FrameSize | undefined;
        // A new animation can be a new sheet: draw that sheet's twin.
        const sheet = sprite.texture?.key;
        if (this.filtered && sheet !== undefined && copy.texture?.key !== grayTextureKey(sheet)) {
            const twin = grayTexture(this.scene, sheet);
            if (twin) {
                this.twins.add(twin);
                copy.setTexture(twin, source?.name);
            }
        }
        const shown = copy.frame as FrameSize | undefined;
        if (source?.name !== undefined && source.name !== shown?.name) copy.setFrame(source.name);
        copy.setFlip(sprite.flipX, sprite.flipY);
        const frame = (copy.frame as FrameSize | undefined) ?? source;
        const width = frame?.realWidth ?? frame?.width ?? 0;
        const height = frame?.realHeight ?? frame?.height ?? 0;
        const level = this.state.level;
        copy.setVisible(level > 0);
        // The body's rows where the twin knows them, else the whole frame (the tint).
        const body = frameBody(copy.frame) ?? { top: 0, bottom: height };
        const grayTop = Math.round(body.bottom - (body.bottom - body.top) * level);
        copy.setCrop(0, grayTop, width, height - grayTop);
    }
}

/** The key of `sheet`'s grayscale twin. */
export function grayTextureKey(sheet: string): string {
    return `${sheet}::gray`;
}

/** The rows of a frame its body fills (frame px, `bottom` exclusive), as the twin records them. */
export interface FrameBody {
    top: number;
    bottom: number;
}

/** The body rows `grayTexture` recorded on a twin's frame, if it is one. */
export function frameBody(frame: unknown): FrameBody | undefined {
    const body = (frame as { customData?: { grayBody?: FrameBody } } | undefined)?.customData?.grayBody;
    return body && body.bottom > body.top ? body : undefined;
}

/** A frame as the twin copies it (Phaser's `Frame`). */
interface SheetFrame {
    cutX: number;
    cutY: number;
    cutWidth: number;
    cutHeight: number;
    trimmed: boolean;
    realWidth: number;
    realHeight: number;
    x: number;
    y: number;
    customPivot: boolean;
    pivotX: number;
    pivotY: number;
    customData: Record<string, unknown>;
}

/**
 * The grayscale twin of texture `sheet`, made once per sheet: its image read
 * back into a canvas texture, each pixel set to its luma (times the
 * graypatch's `GRAY_BRIGHTNESS`, alpha kept), and every frame of the sheet
 * added under the same name, trim and pivot, with the rows its body fills
 * (`frameBody`: the first and past the last row with an opaque pixel, in
 * the frame's own coordinates). Null when it cannot be made: no
 * canvas textures (the spec doubles), no such sheet, or pixels that cannot
 * be read back; the caller tints instead.
 */
export function grayTexture(scene: Phaser.Scene, sheet: string): string | null {
    const textures = scene.textures as Partial<Phaser.Textures.TextureManager> | undefined;
    if (!textures?.createCanvas || !textures.get || !textures.exists?.(sheet)) return null;
    const key = grayTextureKey(sheet);
    if (textures.exists(key)) return key;
    const source = textures.get(sheet);
    const image = source.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    const width = image?.width ?? 0;
    const height = image?.height ?? 0;
    if (!width || !height) return null;
    const twin = textures.createCanvas(key, width, height);
    if (!twin) return null;
    let alpha: Uint8ClampedArray;
    try {
        const ctx = twin.getContext();
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, width, height);
        const data = pixels.data;
        for (let i = 0; i < data.length; i += 4) {
            const luma = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * GRAY_BRIGHTNESS;
            data[i] = data[i + 1] = data[i + 2] = luma;
        }
        ctx.putImageData(pixels, 0, 0);
        alpha = data;
    } catch {
        textures.remove?.(key);
        return null;
    }
    for (const name of source.getFrameNames()) {
        const from = source.get(name) as unknown as SheetFrame;
        const frame = twin.add(name, 0, from.cutX, from.cutY, from.cutWidth, from.cutHeight) as unknown as (SheetFrame & { setTrim: Phaser.Textures.Frame['setTrim'] }) | null;
        if (!frame) continue;
        if (from.trimmed) frame.setTrim(from.realWidth, from.realHeight, from.x, from.y, from.cutWidth, from.cutHeight);
        const rows = opaqueRows(alpha, width, from);
        if (rows) {
            // In the frame's own rows: a trimmed cut starts `y` rows down its frame.
            const offset = from.trimmed ? from.y : 0;
            frame.customData = { ...frame.customData, grayBody: { top: rows.top + offset, bottom: rows.bottom + offset } };
        }
        if (from.customPivot) {
            frame.customPivot = true;
            frame.pivotX = from.pivotX;
            frame.pivotY = from.pivotY;
        }
    }
    twin.refresh();
    return key;
}

/** The first and past the last row of `cut` (in the sheet's RGBA `data`, `width` px a row) holding an opaque pixel; null when none does. */
function opaqueRows(data: Uint8ClampedArray, width: number, cut: Pick<SheetFrame, 'cutX' | 'cutY' | 'cutWidth' | 'cutHeight'>): FrameBody | null {
    let top = -1;
    let bottom = -1;
    for (let row = 0; row < cut.cutHeight; row++) {
        const start = ((cut.cutY + row) * width + cut.cutX) * 4 + 3;
        for (let col = 0; col < cut.cutWidth; col++) {
            if (data[start + col * 4] > 0) {
                if (top < 0) top = row;
                bottom = row + 1;
                break;
            }
        }
    }
    return top < 0 ? null : { top, bottom };
}
