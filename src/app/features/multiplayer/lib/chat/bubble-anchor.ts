import { BALANCE } from '../../../../shared/config/balance.config';
import { standingAt } from '../../../../shared/lib/pokemon-sprite/view-turn';

/**
 * Where a chat bubble's tail tip goes over a speaking Pokémon (doc 23 §2):
 * `BALANCE.chatBubbleHeadGapPx` above the topmost pixel the sprite actually
 * DRAWS. The square and the dungeon both glue their `ChatBubbleManager` here,
 * and the emote stage takes the same point as the speaker's head.
 *
 * **Why pixels and not the frame (owner 2026-09-29: "chat bubbles … need to be
 * lowered more, like the whole bubble height").** A SpriteCollab frame is
 * centred on the Pokémon's feet with generous empty padding, and how much
 * padding depends on the species AND the animation. Measured off the live CDN
 * (Idle/Walk, facing down and up), the drawn top sits this far above the
 * frame centre, against what the two old anchors put the tail at:
 *
 *     species        drawn top   frame h   0.55 x h (dungeon)   fixed 26 (square)
 *     Eevee          12..15      32 / 48   18 / 26              26
 *     Pikachu        18..20      56 / 40   31 / 22              26
 *     Snorlax        21          64 / 48   35 / 26              26
 *     Onix           42..51      104/112   57 / 62              26 (inside the body)
 *     Rayquaza       49..55      120/128   66 / 70              26 (inside the body)
 *
 * So the dungeon floated the bubble 2-20 px clear of the head, and it jumped
 * when the speaker started or stopped walking (Pikachu's Idle frame is 16 px
 * taller than its Walk frame; its head does not move). The square was close
 * for a small starter and buried a tall one. The drawn top fixes all three.
 *
 * It is measured once per TEXTURE (one PMD atlas = one animation, every
 * direction and frame) as the highest drawn row across all of its frames, so
 * the anchor does not bob with a breathing idle or a walk cycle, does not move
 * when the speaker turns, and only changes when the animation does — by the
 * real difference in the pose, which for Idle vs Walk is usually nothing.
 * The result is cached against the texture object itself (a WeakMap, so an
 * evicted atlas takes its entry with it and a second game's texture of the
 * same key is measured on its own).
 *
 * A texture that cannot be read (no canvas, a spec's stub, a placeholder)
 * falls back to the top edge of the frame: too high by the padding, never
 * inside the head.
 *
 * Multi-line bubbles need nothing from here: the anchor is the TAIL TIP and
 * `createSpeechBubble` builds the box upwards from it, so a long message
 * grows away from the speaker instead of down over them.
 */

/**
 * The slice of a Phaser `Frame` the measurement reads. A trimmed frame (a
 * spotted Spinda's repacked atlas, doc 94 §6.1) is measured in its source
 * box: its cut sits at (`x`, `y`) in a `realWidth` × `realHeight` frame, and
 * the centre is that box's.
 */
interface FrameRect {
    cutX: number;
    cutY: number;
    cutWidth: number;
    cutHeight: number;
    trimmed?: boolean;
    x?: number;
    y?: number;
    realWidth?: number;
    realHeight?: number;
}

/** Where `frame`'s cut sits in its source box, and that box's size. */
function sourceBox(frame: FrameRect): { x: number; y: number; w: number; h: number } {
    if (!frame.trimmed) return { x: 0, y: 0, w: frame.cutWidth, h: frame.cutHeight };
    return { x: frame.x ?? 0, y: frame.y ?? 0, w: frame.realWidth ?? frame.cutWidth, h: frame.realHeight ?? frame.cutHeight };
}

/** The slice of a Phaser `Texture` the measurement reads. */
export interface MeasurableTexture {
    key: string;
    /** `Phaser.Textures.Texture#frames` — name to Frame, plus `__BASE`. */
    frames: object;
    getSourceImage(name?: string): unknown;
}

/** The slice of a Phaser `Sprite` the anchor reads. */
export interface BubbleAnchorSprite {
    x: number;
    y: number;
    /** Height of the displayed frame, unscaled. */
    height: number;
    displayOriginY: number;
    scaleY: number;
    /** Not 0 while the body stands upright under a turned view (`view-turn.ts`). */
    rotation?: number;
    texture?: MeasurableTexture | null;
}

/** A place over a body's head, and the turn that stands what goes there upright (absent on a straight view). */
export interface OverheadPoint {
    x: number;
    y: number;
    rotation?: number;
}

/** RGBA pixels of one whole source image, row 0 at the top. */
export interface AlphaBlock {
    readonly data: ArrayLike<number>;
    readonly w: number;
    readonly h: number;
}

/** Reads a texture's source image; null when it cannot be read. */
export type ReadAlpha = (image: unknown) => AlphaBlock | null;

const BASE_FRAME = '__BASE';

/** Per texture object: px from the frame centre UP to the highest drawn row. */
const drawnTops = new WeakMap<object, number | null>();

/**
 * Tail tip for a bubble over `sprite`, in world px. `y` is the sprite's own
 * y minus a WHOLE number: the bubble takes the sprite's position as it is
 * (speech-bubble.ts (4)), so a fractional offset would put the two on
 * different device pixels on a vertical glide.
 */
export function chatBubbleAnchor(
    sprite: BubbleAnchorSprite,
    readAlpha: ReadAlpha = readCanvasAlpha,
): OverheadPoint {
    const aboveCentre = drawnTopAboveCentre(sprite.texture, readAlpha) ?? sprite.height / 2;
    // Row of the drawn top inside the displayed frame, then up to it from
    // the sprite's origin (which is not always the frame centre).
    const topRow = sprite.height / 2 - aboveCentre;
    const rise = Math.round((sprite.displayOriginY - topRow) * sprite.scaleY);
    return raisedPoint(sprite, rise + BALANCE.chatBubbleHeadGapPx);
}

/** `rise` px over `point`, up the way a body there stands. */
export function raisedPoint(point: OverheadPoint, rise: number): OverheadPoint {
    const { rotation } = point;
    if (!rotation) return { x: point.x, y: point.y - rise };
    return { ...standingAt(point, rotation, 0, -rise), rotation };
}

/**
 * How far above its frame centre `texture` draws anything, over every frame
 * it holds; null when that cannot be known. Cached per texture object.
 */
export function drawnTopAboveCentre(
    texture: MeasurableTexture | null | undefined,
    readAlpha: ReadAlpha = readCanvasAlpha,
): number | null {
    // Loading and teardown can leave a sprite without a texture. Such a
    // value is not a WeakMap key; use the same fallback as an unreadable atlas.
    if (!texture || typeof texture !== 'object') return null;
    if (drawnTops.has(texture)) return drawnTops.get(texture)!;
    let measured: number | null;
    try {
        measured = measure(texture, readAlpha);
    } catch {
        // An evicted texture may still be referenced after its source is gone.
        measured = null;
    }
    drawnTops.set(texture, measured);
    return measured;
}

function measure(texture: MeasurableTexture, readAlpha: ReadAlpha): number | null {
    // Phaser's own `__MISSING` / `__DEFAULT` placeholders are not a Pokémon.
    if (!texture?.frames || typeof texture.getSourceImage !== 'function') return null;
    if (String(texture.key).startsWith('__')) return null;
    const blocks = new Map<unknown, AlphaBlock | null>();
    let best: number | null = null;
    for (const [name, frame] of Object.entries(texture.frames as Record<string, FrameRect>)) {
        if (name === BASE_FRAME) continue;
        const image = texture.getSourceImage(name);
        if (!blocks.has(image)) blocks.set(image, readAlpha(image));
        const block = blocks.get(image);
        if (!block) return null;
        const row = firstDrawnRow(block, frame);
        if (row === null) continue;
        const box = sourceBox(frame);
        const above = box.h / 2 - (row + box.y);
        if (best === null || above > best) best = above;
    }
    return best;
}

/** A drawn box, in px about the frame centre (left and top are negative). */
export interface DrawnBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

const frameBoxCache = new WeakMap<object, ReadonlyMap<string, DrawnBox> | null>();

/**
 * The box each frame of `texture` draws in, about that frame's centre (a
 * frame that draws nothing is absent); null when that cannot be known.
 * Cached per texture object, the same read policy as `drawnTopAboveCentre`.
 */
export function drawnFrameBoxes(
    texture: MeasurableTexture | null | undefined,
    readAlpha: ReadAlpha = readCanvasAlpha,
): ReadonlyMap<string, DrawnBox> | null {
    if (!texture || typeof texture !== 'object') return null;
    if (frameBoxCache.has(texture)) return frameBoxCache.get(texture)!;
    let boxes: ReadonlyMap<string, DrawnBox> | null;
    try {
        boxes = measureFrameBoxes(texture, readAlpha);
    } catch {
        boxes = null;
    }
    frameBoxCache.set(texture, boxes);
    return boxes;
}

/**
 * The box `texture` draws in over the frames named (every frame when
 * `frames` is omitted), about the frame centre; null when unknown or when
 * none of those frames draws anything. A caller that must keep something
 * next to a sprite, not merely off it (the Colosseum's HP bars), passes the
 * frames of the animation it is playing: a whole sheet's box (every
 * direction, a flier's highest hop) is far wider and taller than the pose
 * on screen.
 */
export function drawnBoxAboutCentre(
    texture: MeasurableTexture | null | undefined,
    frames?: readonly string[],
    readAlpha: ReadAlpha = readCanvasAlpha,
): DrawnBox | null {
    const boxes = drawnFrameBoxes(texture, readAlpha);
    if (!boxes) return null;
    let box: DrawnBox | null = null;
    const pick = frames ?? [...boxes.keys()];
    for (const name of pick) {
        const f = boxes.get(name);
        if (!f) continue;
        box = box
            ? { left: Math.min(box.left, f.left), right: Math.max(box.right, f.right), top: Math.min(box.top, f.top), bottom: Math.max(box.bottom, f.bottom) }
            : f;
    }
    return box;
}

function measureFrameBoxes(texture: MeasurableTexture, readAlpha: ReadAlpha): ReadonlyMap<string, DrawnBox> | null {
    if (!texture?.frames || typeof texture.getSourceImage !== 'function') return null;
    if (String(texture.key).startsWith('__')) return null;
    const blocks = new Map<unknown, AlphaBlock | null>();
    const out = new Map<string, DrawnBox>();
    for (const [name, frame] of Object.entries(texture.frames as Record<string, FrameRect>)) {
        if (name === BASE_FRAME) continue;
        const image = texture.getSourceImage(name);
        if (!blocks.has(image)) blocks.set(image, readAlpha(image));
        const block = blocks.get(image);
        if (!block) return null;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (let y = 0; y < frame.cutHeight; y++) {
            const rowStart = (frame.cutY + y) * block.w + frame.cutX;
            for (let x = 0; x < frame.cutWidth; x++) {
                if (block.data[(rowStart + x) * 4 + 3] > 0) {
                    if (x < x0) x0 = x;
                    if (x > x1) x1 = x;
                    if (y < y0) y0 = y;
                    y1 = y;
                }
            }
        }
        if (x1 < 0) continue;
        const box = sourceBox(frame);
        const cx = box.w / 2 - box.x;
        const cy = box.h / 2 - box.y;
        out.set(name, { left: x0 - cx, right: x1 + 1 - cx, top: y0 - cy, bottom: y1 + 1 - cy });
    }
    return out;
}

/** First row of `frame` (0 = its top) with any non-transparent pixel. */
function firstDrawnRow(block: AlphaBlock, frame: FrameRect): number | null {
    for (let y = 0; y < frame.cutHeight; y++) {
        const rowStart = (frame.cutY + y) * block.w + frame.cutX;
        for (let x = 0; x < frame.cutWidth; x++) {
            if (block.data[(rowStart + x) * 4 + 3] > 0) return y;
        }
    }
    return null;
}

/**
 * The whole source image through a 2D canvas, once per atlas. The atlases
 * are CORS-clean — WebGL could not upload them otherwise — so this cannot
 * taint; the try is for a context that is simply not there.
 */
function readCanvasAlpha(image: unknown): AlphaBlock | null {
    if (typeof document === 'undefined') return null;
    const source = image as { width?: number; height?: number } | null;
    const w = source?.width ?? 0;
    const h = source?.height ?? 0;
    if (!w || !h) return null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return null;
        context.drawImage(image as CanvasImageSource, 0, 0);
        return { data: context.getImageData(0, 0, w, h).data, w, h };
    } catch {
        return null;
    }
}
