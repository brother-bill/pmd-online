import type { GameObjects, Textures } from 'phaser';
import {
    CIRCLE_WIDTH_PX,
    INNER_CIRCLE_WIDTH_PX,
    SHADOW_OVALS,
    SHADOW_WIDTH_PX,
    TEAM_CIRCLE,
    type ShadowSize,
    type ShadowTone,
} from '../../config/entity-shadow.config';

/**
 * The shadows' own art: ONE texture a game, every size and tone a frame of
 * it, shared by every Pokémon (owner 2026-12-24). No species adds a texture.
 *
 * A species' `Shadow` sheet is loaded only for WHERE the shadow is: each of
 * its frames nests all three size rings round one white pixel, and that pixel
 * moves with the body (a lunge, a hop). `keepShadowMarks` reads the pixel's
 * place in every frame as the sheet arrives, then lets the picture go: half
 * of what a Pokémon's sheets weighed. The atlas's frames stay, so the driver
 * still plays the sheet's animation on the shadow sprite, and after every
 * frame it sets, `drawShadowFrame` puts the fixed oval on that place.
 */
export const SHADOW_TEXTURE = 'pokemon-shadows';

const SIZES: readonly ShadowSize[] = ['small', 'medium', 'large', 'veryLarge'];

/** The frame of `SHADOW_TEXTURE` a body of `size` stands on. */
export function shadowFrameName(size: ShadowSize, tone: ShadowTone = 'plain'): string {
    return `${tone}-${size}`;
}

/** Fill the oval `width` wide (`SHADOW_OVALS`) in `color`, its center on (`cx`, `cy`). */
export function fillOval(context: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>, width: number, cx: number, cy: number, color: number): void {
    const rows = SHADOW_OVALS[width];
    context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    rows.forEach((w, row) => {
        context.fillRect(cx - w / 2, cy - rows.length + row, w, 1);
        context.fillRect(cx - w / 2, cy + rows.length - 1 - row, w, 1);
    });
}

interface OvalFrame {
    readonly name: string;
    readonly width: number;
    /** The ovals drawn in it, the widest first. */
    readonly layers: readonly { readonly width: number; readonly color: number }[];
}

/**
 * Make `key`, a canvas texture with one oval frame under another, unless it
 * exists. False when the renderer cannot make a canvas texture.
 */
export function ensureOvalTexture(textures: Textures.TextureManager, key: string, frames: readonly OvalFrame[]): boolean {
    if (textures.exists(key)) return true;
    const heightOf = (frame: OvalFrame) => SHADOW_OVALS[frame.width].length * 2;
    const width = Math.max(...frames.map(frame => frame.width));
    // A clear row between frames, so a scaled one never samples its neighbor.
    const height = frames.reduce((sum, frame) => sum + heightOf(frame) + 1, 0);
    // A scene double in a spec has no canvas textures.
    const texture = textures.createCanvas?.(key, width, height);
    if (!texture) return false;
    const context = texture.getContext() as CanvasRenderingContext2D | null;
    let y = 0;
    for (const frame of frames) {
        const h = heightOf(frame);
        if (context) for (const layer of frame.layers) fillOval(context, layer.width, frame.width / 2, y + h / 2, layer.color);
        texture.add(frame.name, 0, 0, y, frame.width, h);
        y += h + 1;
    }
    texture.refresh();
    return true;
}

/** Make the shared shadow texture (`SHADOW_TEXTURE`) in this game, once. */
export function ensureShadowTexture(textures: Textures.TextureManager): boolean {
    return ensureOvalTexture(textures, SHADOW_TEXTURE, SIZES.flatMap(size => [
        { name: shadowFrameName(size), width: SHADOW_WIDTH_PX[size], layers: [{ width: SHADOW_WIDTH_PX[size], color: 0x000000 }] },
        {
            name: shadowFrameName(size, 'team'),
            width: CIRCLE_WIDTH_PX[size],
            layers: [
                { width: CIRCLE_WIDTH_PX[size], color: TEAM_CIRCLE.outer },
                { width: INNER_CIRCLE_WIDTH_PX[size], color: TEAM_CIRCLE.inner },
            ],
        },
    ]));
}

/** Where the shadow's center is on a sheet frame, px from the frame's top left. */
export interface ShadowMark {
    readonly x: number;
    readonly y: number;
}

/** The white pixel's place in a `w` px wide RGBA block, or null without one. Its top left corner is the rings' center. */
export function findShadowMark(data: ArrayLike<number>, w: number): ShadowMark | null {
    for (let i = 0; i < data.length; i += 4) {
        if (data[i] && data[i + 1] && data[i + 2] && data[i + 3]) return { x: (i / 4) % w, y: Math.floor(i / 4 / w) };
    }
    return null;
}

/** How far under the frame's middle the mark is on nearly every resting frame: what an unreadable sheet falls back on. */
const USUAL_MARK_DROP = 4;

const marks = new WeakMap<Textures.Frame, ShadowMark>();
let scratch: CanvasRenderingContext2D | null | undefined;
let blank: HTMLCanvasElement | undefined;

/**
 * Read the mark on every frame of the loaded `Shadow` sheet `key`, then give
 * back its picture: the texture and the decoded image become one shared clear
 * pixel. The texture's key and its frames, sizes and all, stay as they were
 * for the animations built on them. Nothing to do for a sheet already read.
 */
export function keepShadowMarks(textures: Textures.TextureManager, key: string): void {
    if (!textures.exists(key)) return;
    const texture = textures.get(key);
    // A scene double in a spec has no pictures.
    const source = texture.source?.[0];
    if (!source || (blank && source.image === blank)) return;
    for (const name of texture.getFrameNames()) {
        const frame = texture.get(name);
        const mark = readMark(frame);
        if (mark) marks.set(frame, mark);
    }
    if (!blank) {
        blank = document.createElement('canvas');
        blank.width = blank.height = 1;
    }
    source.updateSource(blank);
}

/** The mark on one frame of a `Shadow` sheet; the usual place on a sheet that could not be read. */
export function shadowMark(frame: Textures.Frame): ShadowMark {
    return marks.get(frame) ?? { x: frame.realWidth / 2, y: frame.realHeight / 2 + USUAL_MARK_DROP };
}

function readMark(frame: Textures.Frame): ShadowMark | null {
    const { cutX, cutY, cutWidth: w, cutHeight: h } = frame;
    const image = frame.source?.image as CanvasImageSource | undefined;
    if (!image || !(w > 0) || !(h > 0)) return null;
    scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!scratch) return null;
    try {
        if (scratch.canvas.width < w) scratch.canvas.width = w;
        if (scratch.canvas.height < h) scratch.canvas.height = h;
        scratch.clearRect(0, 0, w, h);
        scratch.drawImage(image, cutX, cutY, w, h, 0, 0, w, h);
        const mark = findShadowMark(scratch.getImageData(0, 0, w, h).data, w);
        return mark && { x: mark.x + frame.x, y: mark.y + frame.y };
    } catch {
        // A sheet that cannot be read back: the usual place.
        return null;
    }
}

/**
 * Draw `shadow` as the fixed oval of `size` and `tone`, its center on the
 * mark of the sheet frame its animation is on.
 */
export function drawShadowFrame(textures: Textures.TextureManager, shadow: GameObjects.Sprite, size: ShadowSize, tone: ShadowTone): void {
    const sheet = shadow.anims.currentFrame?.frame;
    if (!sheet || !ensureShadowTexture(textures)) return;
    const mark = shadowMark(sheet);
    shadow.setTexture(SHADOW_TEXTURE, shadowFrameName(size, tone));
    // The sheet frame is drawn about its middle; the oval's middle goes where the mark was.
    shadow.setDisplayOrigin((shadow.width + sheet.realWidth) / 2 - mark.x, (shadow.height + sheet.realHeight) / 2 - mark.y);
}

/**
 * Call `draw` after every sheet frame `shadow`'s animation sets. Phaser puts
 * the frame on the sprite in this one method, whichever way it got there (a
 * play, a tick, a pause on a frame), and tells nobody for some of them.
 */
export function onSheetFrame(shadow: GameObjects.Sprite, draw: () => void): void {
    const { anims } = shadow;
    const setCurrentFrame = anims?.setCurrentFrame;
    // A sprite double in a spec has no animation state of its own.
    if (!setCurrentFrame) return;
    anims.setCurrentFrame = frame => {
        const result = setCurrentFrame.call(anims, frame);
        draw();
        return result;
    };
}
