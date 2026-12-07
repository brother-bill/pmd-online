import { isCanvasRenderer } from './canvas-renderer';

/**
 * Tint on Phaser's Canvas renderer, from pre-tinted copies of each frame.
 *
 * Phaser 4.2.1's Canvas renderer has no tint code: `setTint` is stored and
 * never drawn. In this game tint carries gameplay signals, not just looks:
 * every Pokémon's ground shadow is its sheet's colored Shadow layer tinted
 * black (untinted, each one stands on a red, green and blue ring), a story
 * silhouette is a sprite tinted black (`cutscene-stage/silhouette.ts`), a
 * hit flashes white or red, the hidden and sealed stairs are told apart by
 * color, the Colosseum's sides by their rings, and a forme by its recolor.
 *
 * So on Canvas the renderer's one sprite path, `batchSprite` (Image, Sprite,
 * Stamp), is wrapped: a tinted object is drawn from a copy of its frame with
 * the tint baked in by the 2D context's own composite operations (multiply,
 * add, screen, overlay, hard light, or a fill that keeps only the frame's
 * alpha), made the first time that frame is drawn in that tint and kept in
 * a cache bounded by pixel count (least recently drawn goes first). The
 * WebGL renderer is never touched: `installCanvasTint` is a no-op there.
 *
 * What it does not tint, drawn as before:
 * - objects whose texture is redrawn in place (Text, RenderTexture,
 *   TileSprite, Video, and any image of a dynamic texture): a cached copy
 *   would go stale, and Phaser keeps no version to tell. A canvas texture
 *   (`textures.createCanvas`, `generateTexture`) is tinted: the game paints
 *   each once;
 * - a cropped object, and a frame over `CANVAS_TINT.maxFramePixels`;
 * - a four-corner gradient tint: the corners' average is used.
 * A tween over a tint makes a copy per step; colors are rounded to
 * `CANVAS_TINT.colorStep` so that stays a handful.
 */

export const CANVAS_TINT = {
    /** Every cached copy together, in pixels (about 4 bytes each). */
    maxPixels: 8 * 1024 * 1024,
    /** A frame bigger than this is drawn untinted (a whole painting). */
    maxFramePixels: 1024 * 1024,
    /** Each channel is rounded to a multiple of this (0 and 255 stay exact). */
    colorStep: 8,
} as const;

/** `Phaser.TintModes`, by value (this file imports nothing from Phaser). */
export const TINT_MODE = { MULTIPLY: 0, FILL: 1, ADD: 2, SCREEN: 4, OVERLAY: 5, HARD_LIGHT: 6, MULTIPLY_TWO: 7 } as const;

/** The 2D composite operation that applies each mode's color (FILL is `source-in`, below). */
const COMPOSITE: Record<number, GlobalCompositeOperation> = {
    [TINT_MODE.MULTIPLY]: 'multiply',
    [TINT_MODE.MULTIPLY_TWO]: 'multiply',
    [TINT_MODE.ADD]: 'lighter',
    [TINT_MODE.SCREEN]: 'screen',
    [TINT_MODE.OVERLAY]: 'overlay',
    [TINT_MODE.HARD_LIGHT]: 'hard-light',
};

/** Game objects whose texture changes in place: never tinted from a copy. */
const LIVE_TEXTURES = new Set(['Text', 'RenderTexture', 'TileSprite', 'Video', 'BitmapText', 'DynamicBitmapText']);

/** The slice of a `Phaser.Textures.Frame` the Canvas renderer reads. */
export interface TintableFrame {
    readonly cutWidth: number;
    readonly cutHeight: number;
    readonly canvasData: { readonly x: number; readonly y: number };
    readonly source: { readonly image: unknown; readonly resolution: number; readonly scaleMode: number };
    /** A `DynamicTexture` (a render texture's) has a camera; its pixels change in place. */
    readonly texture?: { readonly camera?: unknown } | null;
}

/** The slice of a game object the tint reads. */
export interface TintableObject {
    readonly type?: string;
    readonly isTinted?: boolean;
    readonly isCropped?: boolean;
    readonly tintMode?: number;
    readonly tintTopLeft?: number;
    readonly tintTopRight?: number;
    readonly tintBottomLeft?: number;
    readonly tintBottomRight?: number;
}

/** Round each channel to `step`, keeping 0 and 255 exact (black and white stay themselves). */
export function quantizeTint(color: number, step: number = CANVAS_TINT.colorStep): number {
    let out = 0;
    for (const shift of [16, 8, 0]) {
        const c = (color >> shift) & 0xff;
        const q = c === 0 || c === 0xff ? c : Math.min(0xff, Math.round(c / step) * step);
        out |= q << shift;
    }
    return out;
}

/** One color for the object's four corners: their average (they are equal for every tint the game sets). */
export function objectTint(sprite: TintableObject): number {
    const corners = [sprite.tintTopLeft, sprite.tintTopRight, sprite.tintBottomLeft, sprite.tintBottomRight].map(c => c ?? 0xffffff);
    const [a, b, c, d] = corners as [number, number, number, number];
    if (a === b && a === c && a === d) return a;
    let out = 0;
    for (const shift of [16, 8, 0]) {
        const sum = corners.reduce((total, color) => total + ((color >> shift) & 0xff), 0);
        out |= Math.round(sum / 4) << shift;
    }
    return out;
}

/** Whether a draw should come from a tinted copy, and which (null: draw as is). */
export function tintRequest(sprite: TintableObject, frame: TintableFrame): { mode: number; color: number } | null {
    if (!sprite.isTinted || sprite.isCropped) return null;
    if (sprite.type !== undefined && LIVE_TEXTURES.has(sprite.type)) return null;
    const pixels = frame.cutWidth * frame.cutHeight;
    if (!(pixels > 0) || pixels > CANVAS_TINT.maxFramePixels) return null;
    if (!frame.source?.image || typeof frame.source.image !== 'object') return null;
    if (frame.texture?.camera !== undefined) return null;
    const mode = sprite.tintMode ?? TINT_MODE.MULTIPLY;
    if (mode !== TINT_MODE.FILL && !(mode in COMPOSITE)) return null;
    const color = quantizeTint(objectTint(sprite));
    // A white multiply is the frame itself.
    if (color === 0xffffff && (mode === TINT_MODE.MULTIPLY || mode === TINT_MODE.MULTIPLY_TWO)) return null;
    return { mode, color };
}

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Bake `color` into a copy of the frame's pixels; null when no 2D context is to be had. */
export function paintTintedFrame(frame: TintableFrame, mode: number, color: number, doc: Document = document): HTMLCanvasElement | null {
    const w = Math.ceil(frame.cutWidth);
    const h = Math.ceil(frame.cutHeight);
    const canvas = doc.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const image = frame.source.image as CanvasImageSource;
    const { x, y } = frame.canvasData;
    ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
    ctx.fillStyle = css(color);
    if (mode === TINT_MODE.FILL) {
        // The tint's color wherever the frame has alpha.
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillRect(0, 0, w, h);
    } else {
        ctx.globalCompositeOperation = COMPOSITE[mode] ?? 'multiply';
        ctx.fillRect(0, 0, w, h);
        // The fill covered the transparent margin too: cut it back to the frame's alpha.
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
    return canvas;
}

interface Entry {
    readonly owner: Map<number, Entry>;
    readonly key: number;
    readonly frame: TintableFrame;
    readonly pixels: number;
    readonly canvas: HTMLCanvasElement;
}

/**
 * The tinted copies, by frame and (mode, color), bounded by `maxPixels`.
 * The stand-in frame it hands back reads as the original (`Object.create`)
 * with its source image swapped for the copy, drawn from its top left.
 */
export class TintedFrameCache {
    private readonly byFrame = new WeakMap<object, Map<number, Entry>>();
    /** Every entry, least recently drawn first. */
    private readonly order = new Set<Entry>();
    private pixels = 0;

    constructor(
        private readonly paint: (frame: TintableFrame, mode: number, color: number) => HTMLCanvasElement | null = paintTintedFrame,
        private readonly maxPixels: number = CANVAS_TINT.maxPixels,
    ) {}

    get size(): number {
        return this.order.size;
    }

    get cachedPixels(): number {
        return this.pixels;
    }

    get(frame: TintableFrame, mode: number, color: number): TintableFrame | null {
        let owner = this.byFrame.get(frame);
        if (!owner) {
            owner = new Map();
            this.byFrame.set(frame, owner);
        }
        const key = mode * 0x1000000 + color;
        const hit = owner.get(key);
        if (hit) {
            this.order.delete(hit);
            this.order.add(hit);
            return hit.frame;
        }
        const canvas = this.paint(frame, mode, color);
        if (!canvas) return null;
        const stand = Object.create(frame) as TintableFrame & Record<string, unknown>;
        Object.defineProperty(stand, 'canvasData', { value: { ...frame.canvasData, x: 0, y: 0 } });
        Object.defineProperty(stand, 'source', {
            value: { resolution: frame.source.resolution, scaleMode: frame.source.scaleMode, image: canvas },
        });
        const entry: Entry = { owner, key, frame: stand, pixels: canvas.width * canvas.height, canvas };
        owner.set(key, entry);
        this.order.add(entry);
        this.pixels += entry.pixels;
        this.evict();
        return stand;
    }

    clear(): void {
        for (const entry of [...this.order]) this.drop(entry);
    }

    private evict(): void {
        for (const entry of this.order) {
            if (this.pixels <= this.maxPixels || this.order.size <= 1) return;
            this.drop(entry);
        }
    }

    private drop(entry: Entry): void {
        this.order.delete(entry);
        entry.owner.delete(entry.key);
        this.pixels -= entry.pixels;
        // Free the backing store now rather than at the next collection.
        entry.canvas.width = 0;
        entry.canvas.height = 0;
    }
}

/** The slice of Phaser's `CanvasRenderer` this wraps. */
export interface BatchSpriteRenderer {
    readonly type?: number;
    batchSprite(sprite: TintableObject, frame: TintableFrame, camera: unknown, parentTransformMatrix?: unknown): unknown;
}

/**
 * Wrap the Canvas renderer's `batchSprite` so a tinted object draws tinted.
 * Returns the release (the original method back, the cache freed). A no-op
 * on any renderer but Canvas.
 */
export function installCanvasTint(game: { readonly renderer?: unknown }, cache = new TintedFrameCache()): () => void {
    const renderer = game.renderer as BatchSpriteRenderer | null | undefined;
    if (!renderer || !isCanvasRenderer(renderer) || typeof renderer.batchSprite !== 'function') return () => undefined;
    const original = renderer.batchSprite;
    const wrapped: BatchSpriteRenderer['batchSprite'] = function (this: unknown, sprite, frame, camera, parent) {
        // A frame whose texture was removed has no source, and Phaser reads
        // `frame.source.resolution` first thing: a throw from inside the
        // render, which stops the game for good (Sentry PMD-ONLINE-M, the
        // "frozen in town" reports). Such an object is repaired onto a blank
        // texture as its texture goes (`orphaned-frames.ts`); one that is
        // drawn anyway is skipped, never drawn from a dead frame.
        if (!(frame as Partial<TintableFrame> | null | undefined)?.source) return undefined;
        const want = sprite && frame ? tintRequest(sprite, frame) : null;
        const drawn = want ? (cache.get(frame, want.mode, want.color) ?? frame) : frame;
        return original.call(this, sprite, drawn, camera, parent);
    };
    renderer.batchSprite = wrapped;
    return () => {
        if (renderer.batchSprite === wrapped) renderer.batchSprite = original;
        cache.clear();
    };
}
