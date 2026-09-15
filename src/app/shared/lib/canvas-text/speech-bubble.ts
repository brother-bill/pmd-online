import type Phaser from 'phaser';
import { RASTER_GRID_PX, addWorldText, worldTextRaster } from './canvas-text';

/**
 * Chat speech bubble (doc 23 §3): a frame + tail, text via the one world-text
 * factory, anchored ABOVE a sprite — the container's origin is the tail tip,
 * so setPosition(x, y) glues it where a name label sits.
 *
 * **Crispness (owner playtest 2026-09-15: "the chat bubbles I am seeing are a
 * little blurry").** Three separate things were smearing it, and all three
 * are fixed here:
 *
 * 1. *The raster density.* Callers hand-rolled
 *    `Math.round(zoom × 0.5 × devicePixelRatio)` — the dungeon simply asked
 *    for `ceil(5 × dpr)`. `worldTextRaster()` has the argument for why dpr
 *    must not appear at all and why the resolution has to come out whole;
 *    this file now passes the camera `zoom` and lets that helper decide. At
 *    the districts' zoom 3 the old sum rounded 1.5 up to 2 and NEAREST threw
 *    away every fourth texel row; in the dungeon it rasterised 5× denser than
 *    the canvas could hold.
 * 2. *Half-pixel geometry.* The box was `textH + 2 × 2.5` tall and centred at
 *    `-boxW / 2`, so with an odd-width label every edge of the frame landed on
 *    a half world pixel — and a 1px stroke centred on a path adds another
 *    half. `antialias: false` means those edges are not blended, they are
 *    snapped, so the border came out 1px on one side and 2px on the other.
 *    Every length below is a whole world pixel, the box width is forced even,
 *    and the stroke path is inset the half pixel that makes a 1px line cover
 *    exactly one world pixel.
 * 3. *Fractional anchors.* `setPosition` takes whatever the followed sprite's
 *    tweened position is; it is rounded here, so the whole container sits on
 *    the world-pixel grid the camera's `roundPixels` assumes.
 *
 * The frame is still drawn with `Graphics`. Doc 31 §7 wants it lifted from
 * `DumpAsset/Content/UI/MenuBorder.png` (fifteen ready-made nine-patch
 * frames), which is an art upload, not code — so `frame` below is the seam:
 * hand it a loaded texture key and the bubble uses a nine-slice instead, at
 * an INTEGER world-px-per-source-px scale so the lift cannot reintroduce (2).
 */

/**
 * Optional nine-patch frame (doc 31 §7). Unused until the operator uploads
 * `UI/MenuBorder-*.png` and a scene preloads it: `createSpeechBubble` falls
 * back to the drawn frame whenever the texture is not in the scene.
 */
export interface SpeechBubbleFrame {
    /** Texture key, as preloaded by the scene. */
    key: string;
    /** Corner inset in SOURCE pixels (MenuBorder's frames are 8). */
    corner: number;
    /**
     * World px per source px. Integer only — a fractional upscale of a
     * pixel-art frame is the blur this whole file exists to remove.
     */
    scale?: number;
}

export interface SpeechBubbleOptions {
    /**
     * The camera zoom this bubble lives under (`DistrictDescriptor.zoom`, or
     * `cameras.main.zoom` where the player can pinch it). The entire
     * world-px → canvas-px conversion, and so the entire crispness rule.
     */
    zoom: number;
    /** Requested world-px text size; snapped by `worldTextRaster()`. */
    textSizeWorldPx: number;
    /** Wrap width in world px. */
    maxWidthPx?: number;
    depth?: number;
    /** Skip the pop tween (app reduced-motion opt-out). */
    reducedMotion?: boolean;
    /** Nine-patch frame, when one has been loaded (see `SpeechBubbleFrame`). */
    frame?: SpeechBubbleFrame;
    /**
     * Draw an IMAGE in the frame instead of text — a portrait reaction
     * (doc 23 §11.1).
     *
     * The caller has already loaded the texture. If it is not in the scene
     * the bubble silently falls back to the text it was handed, which for
     * an emote is its name — so a portrait that 404s is a named bubble
     * rather than an empty frame.
     *
     * `sizeWorldPx` is a whole world pixel by the same argument as every
     * other length in this file, and the image is placed at an integer
     * scale of its source: SpriteCollab portraits are 40×40, so at 40 world
     * px it is 1:1 and never resampled.
     */
    icon?: { key: string; sizeWorldPx: number };
}

/**
 * Everything a probe needs to prove a bubble is crisp. Canvas text cannot be
 * measured from the DOM, so — exactly like `chatBubbleCount()` — this is the
 * only way to assert on the layer from outside (`__pmdTestApi.chatBubbles()`).
 *
 * The invariant: `rasterGlyphPx === canvasGlyphPx`. One texel of the text
 * raster is one pixel of the game's backing store, so NEAREST neither drops
 * rows nor stretches them. `x`/`y` are whole world pixels for the same reason.
 */
export interface SpeechBubbleMetrics {
    zoom: number;
    resolution: number;
    /** World-px text size after `worldTextRaster()` snapped it. */
    textWorldPx: number;
    /** Glyph-box height in the text texture: 16 × resolution. */
    rasterGlyphPx: number;
    /** …and the canvas pixels it covers once the camera zooms it. */
    canvasGlyphPx: number;
    /** Frame box in world px — whole numbers, and `boxW` even. */
    boxW: number;
    boxH: number;
    /** Whether the doc 31 §7 nine-patch frame was used. */
    nineSlice: boolean;
    /** Container position (the tail tip) in world px. */
    x: number;
    y: number;
}

export interface SpeechBubble {
    setPosition(x: number, y: number): void;
    destroy(): void;
    readonly destroyed: boolean;
    metrics(): SpeechBubbleMetrics;
}

/** All whole world pixels — see (2) in the header. */
const PADDING_X = 4;
const PADDING_Y = 3;
const CORNER_RADIUS = 3;
const TAIL_HEIGHT = 4;
const TAIL_HALF_WIDTH = 3;

/** Next even integer at or above `value` — keeps `-boxW / 2` whole. */
function evenCeil(value: number): number {
    const whole = Math.ceil(value);
    return whole % 2 === 0 ? whole : whole + 1;
}

export function createSpeechBubble(
    scene: Phaser.Scene,
    text: string,
    options: SpeechBubbleOptions,
): SpeechBubble {
    const raster = worldTextRaster(options.zoom, options.textSizeWorldPx);
    // A loaded icon REPLACES the text; an unloaded one falls back to it, so
    // a portrait that never arrived is a named bubble, not an empty frame.
    const icon =
        options.icon && scene.textures?.exists(options.icon.key)
            ? scene.add.image(0, 0, options.icon.key).setOrigin(0.5, 1)
            : null;
    const label = icon
        ? null
        : addWorldText(scene, options.zoom, 0, 0, text, raster.sizeWorldPx, {
              color: '#1d1f3e',
              // Dark text on a light fill needs no outline, and a 3px stroke
              // on the 16px grid is 3 texels of halo the bubble reads as fuzz.
              strokeThickness: 0,
              wordWrap: { width: (options.maxWidthPx ?? 110) / raster.scale },
              align: 'center',
          }).setOrigin(0.5, 1);

    // Whole world pixels, so every edge of the frame lands on the grid
    const contentW = icon ? options.icon!.sizeWorldPx : label!.width * raster.scale;
    const contentH = icon ? options.icon!.sizeWorldPx : label!.height * raster.scale;
    if (icon) icon.setDisplaySize(options.icon!.sizeWorldPx, options.icon!.sizeWorldPx);
    const boxW = evenCeil(contentW + PADDING_X * 2);
    const boxH = Math.ceil(contentH + PADDING_Y * 2);
    const boxTop = -TAIL_HEIGHT - boxH;

    // Origin (0,0) of the container = the tail tip; the box floats above it
    const graphics = scene.add.graphics();
    graphics.fillStyle(0xfffbef, 0.95);
    graphics.lineStyle(1, 0x1d1f3e, 1);
    const frameObject = options.frame && scene.textures?.exists(options.frame.key)
        ? nineSliceFrame(scene, options.frame, boxW, boxH, boxTop)
        : null;
    if (!frameObject) {
        graphics.fillRoundedRect(-boxW / 2, boxTop, boxW, boxH, CORNER_RADIUS);
        // Inset by half a pixel: a 1px stroke is centred on its path, so a
        // path on the integer lands half in the box and half outside it.
        graphics.strokeRoundedRect(
            -boxW / 2 + 0.5,
            boxTop + 0.5,
            boxW - 1,
            boxH - 1,
            CORNER_RADIUS,
        );
    }
    // The tail is drawn either way — a nine-patch frame has no tail.
    graphics.fillTriangle(-TAIL_HALF_WIDTH, -TAIL_HEIGHT, TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);
    // Tail outline: the two slanted edges only (the base sits inside the box)
    graphics.lineBetween(-TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);
    graphics.lineBetween(TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);

    const content = (icon ?? label)!;
    content.setPosition(0, -TAIL_HEIGHT - PADDING_Y);

    const container = scene.add.container(
        0,
        0,
        frameObject ? [frameObject, graphics, content] : [graphics, content],
    );
    container.setDepth(options.depth ?? 61);

    if (!options.reducedMotion) {
        container.setScale(0.6);
        scene.tweens.add({
            targets: container,
            scale: 1,
            duration: 120,
            ease: 'Back.easeOut',
        });
    }

    let destroyed = false;
    let position = { x: 0, y: 0 };
    return {
        setPosition(x: number, y: number): void {
            // Whole world pixels — the anchor is a tweened sprite position
            if (destroyed) return;
            position = { x: Math.round(x), y: Math.round(y) };
            container.setPosition(position.x, position.y);
        },
        destroy(): void {
            if (destroyed) return;
            destroyed = true;
            container.destroy(true);
        },
        get destroyed(): boolean {
            return destroyed;
        },
        metrics(): SpeechBubbleMetrics {
            return {
                zoom: options.zoom,
                resolution: raster.resolution,
                textWorldPx: raster.sizeWorldPx,
                rasterGlyphPx: RASTER_GRID_PX * raster.resolution,
                canvasGlyphPx: raster.sizeWorldPx * options.zoom,
                boxW,
                boxH,
                nineSlice: frameObject !== null,
                x: position.x,
                y: position.y,
            };
        },
    };
}

/**
 * The doc 31 §7 frame, once one is uploaded. Origin (0.5, 0) puts it at the
 * same place the drawn rounded rect occupies, and the source scale is floored
 * to a whole number so the lifted pixel art is never resampled.
 */
function nineSliceFrame(
    scene: Phaser.Scene,
    frame: SpeechBubbleFrame,
    boxW: number,
    boxH: number,
    boxTop: number,
): Phaser.GameObjects.NineSlice | null {
    const sourceScale = Math.max(1, Math.floor(frame.scale ?? 1));
    const corner = frame.corner * sourceScale;
    // A frame cannot be smaller than its own corners
    const width = Math.max(boxW, corner * 2);
    const height = Math.max(boxH, corner * 2);
    const slice = scene.add.nineslice(
        0,
        boxTop,
        frame.key,
        undefined,
        width,
        height,
        corner,
        corner,
        corner,
        corner,
    );
    return slice ? slice.setOrigin(0.5, 0) : null;
}
