import type Phaser from 'phaser';
import {
    RASTER_GRID_PX,
    addWorldText,
    gameOf,
    noteWorldTextRaster,
    textureScreenScale,
    textureScreenScaleY,
    worldTextRaster,
} from './canvas-text';
import type { WorldTextRaster } from './canvas-text';
import { renderScaleOf } from './device-pixel-canvas';
import { claimHudClearance } from './hud-clearance';
import { inkCentredTop, textInkRows } from './ink-bounds';
import type { RenderScale } from './device-pixel-canvas';
import {
    bubbleShift,
    bubbleWrapWidth,
    canvasTextScaleOf,
    cssPxPerGamePx,
    screenTextSize,
} from './screen-text-size';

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
 *    and the silhouette is drawn in integer pixel rows, with a one-pixel
 *    ink boundary enclosing its fill (body and tail together).
 * 3. *Fractional anchors.* `setPosition` takes whatever the followed sprite's
 *    tweened position is, so it has to be snapped — and snapped the way the
 *    RENDERER snaps that sprite, or the two part company. See (4).
 *
 * **Shake (owner 2026-09-23: "blurry and shakes while moving").** Measured in
 * the square at zoom 4 with the rAF probe the handoff describes: the bubble
 * sat 0 screen px from its sprite on one frame and 4 on the next, flipping on
 * 9 of 18 walking frames. Two more fixes:
 *
 * 4. *Go where the sprite goes, not near it.* With `camera.roundPixels` on (the
 *    game config turns it on everywhere), Phaser 3.90's `batchSprite` /
 *    `batchTexture` draw a Sprite or a Text at `Math.floor(x)` — which is why
 *    a name label, a plain Text handed the sprite's own x, never wobbles. A
 *    Container is NOT floored (its renderer applies `container.x` as is), so
 *    this file has to do it, and it used to do it with `Math.round`: at
 *    x = 543.19 the sprite drew at 543 and the bubble at 543, at 583.72 the
 *    sprite drew at 583 and the bubble at 584 — one world px, four screen px,
 *    every time the walker's fraction crossed a half. The bubble floored
 *    exactly when the renderer floored, so bubble and sprite always landed
 *    on the same grid line.
 *
 *    **Phaser 4 floors nothing** (doc 47 P4-3): `TransformerImage` draws a
 *    Sprite, a Text and a Container child at the object's own x. The sprite
 *    still lands on a whole device pixel — every texture is sampled NEAREST
 *    at an integer texel scale, which puts it on the pixel its corner rounds
 *    to — and the bubble's text rounds its corner the same way
 *    (`addCrispText`). So the bubble now takes the sprite's x as it is: the
 *    same world x rounds to the same device pixel in both, and a floor would
 *    be the one-world-pixel gap this item was written to close. That is also
 *    why this runs on `postupdate` and does not need to wait for the camera:
 *    the camera moves bubble and sprite by the same translation.
 * 5. *A raster that outlives its zoom.* The text was rastered once, for the
 *    zoom at creation. The dungeon's wheel/pinch and the hub's dev zoom keys
 *    move the camera under a live bubble, and a texture rastered for zoom 5
 *    drawn at zoom 3 is resampled — the blur (1) removes, reintroduced. The
 *    bubble now reads the live camera zoom every time it is positioned and
 *    re-rasters (and re-measures its frame) when it changed.
 *
 **Still grainy on the deployed build (owner 2026-09-24, R22).** (1)–(5)
 * made one texel cover one pixel of the canvas's BACKING STORE, which was a
 * fixed 1920×1080 that the browser then stretched, nearest-neighbour, onto
 * however many device pixels the canvas covered — 0.67, 1.33, 1.25… — so
 * texel columns reached the screen one pixel wide and two pixels wide in
 * turn. `device-pixel-canvas.ts` puts the backing store on device pixels, and:
 *
 * 6. *The raster is per device pixel.* `worldTextRaster` takes the canvas's
 *    render scale (device px per game px) and the bubble re-reads it with
 *    the zoom on every `setPosition`, re-rastering when either moved.
 * 7. *The quad's corner is a whole device pixel.* `addCrispText` rounds a
 *    text quad's corner after the camera matrix even at a fractional
 *    zoom × render scale (tiles cannot be rounded there; a lone quad can),
 *    and moves the quad with it so its size is never rounded.
 *
 * What "final on-screen scale 1" means here: the text is a 16px-grid raster
 * (`RASTER_GRID_PX` — the only size Pokemon-MD shapes at) and the object's
 * `setScale(resolution / (zoom × renderScale))` is how Phaser is told that
 * raster covers 8 world px. The scale that matters for crispness is texel →
 * device pixel, `scale × zoom × renderScale / resolution`, and
 * `worldTextRaster` makes that exactly 1 at every zoom and every screen
 * (`textureScreenScale`). The name label is built the same way.
 *
 * The fill is opaque: at 0.95 alpha the square's tiles showed through as a
 * faint second texture behind the glyphs, which moved under the text while
 * walking. A 1920×1080 crop of the box read 11 distinct colours at rest and
 * 18 mid-walk; opaque, it is exactly two (fill and ink) either way.
 *
 * **Unreadable on a phone (owner 2026-10-05, iPhone 13 Pro in portrait).**
 * (1)–(7) are all about one texel per device pixel; none of them asks how
 * many device pixels a glyph gets. A portrait phone shows a 2338-wide game
 * in a 390 CSS px canvas, so the square's 8 world px text was 5 CSS px tall.
 *
 * 8. *A minimum on-screen size.* `screen-text-size.ts` measures where the text
 *    lands (zoom × the canvas's CSS px per game px) and raises the world-px
 *    size until the glyph box is at least `BALANCE.canvasTextMinCssPx`,
 *    times the player's text-size preference. It is a bigger RASTER, not a
 *    stretched one, so (1)–(7) hold unchanged. Padding, tail and corners grow
 *    by the whole part of that factor (`unit`) — the silhouette is drawn on a
 *    grid of `unit` world px — and the wrap width grows with the text, held
 *    inside the visible world width. Re-read on every `setPosition`, beside
 *    the zoom and render scale, so a rotation, a resize or a settings change
 *    lands on the next frame.
 * 9. *Inside the camera.* A bubble that would cross the left or right edge of
 *    the view slides its box inward (`bubbleShift`); the tail stays on the
 *    speaker, and the slide stops where the tail would leave the box. A
 *    caller can narrow that span with `bounds` (a camp's painting, when it
 *    is narrower than the view).
 *
 * **Emoji sat low (owner 2026-10-25: "emoji in chat and speech bubbles sit
 * slightly below centre", every bubble in the game).**
 *
 * 10. *Centre the ink, not the font box.* The box was sized from the label's
 *    font box and the text pinned by its bottom edge, so the whole of the
 *    box's round-up to a frame px went above the text, and an emoji's font
 *    box is its colour font's bitmap or em box, transparent margin and all
 *    (`ink-bounds.ts` has the measurements). The box is now sized from the
 *    rows the label's own raster actually inks, and those rows are centred
 *    in it. For the game face the ink IS the font box, so a plain line is
 *    sized exactly as before and moves only where the round-up used to push
 *    it low; a spec double with no raster keeps the font box.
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
     * The camera zoom this bubble is born under (`cameras.main.zoom`). The
     * entire world-px → canvas-px conversion, and so the entire crispness
     * rule. Only the FIRST raster uses it: after that the bubble follows the
     * live `scene.cameras.main.zoom` and re-rasters when it moves (see (5)).
     */
    zoom: number;
    /** Requested world-px text size; snapped by `worldTextRaster()`. */
    textSizeWorldPx: number;
    /** Wrap width in world px. */
    maxWidthPx?: number;
    /**
     * World-x span the box must also stay inside, beside the camera's view
     * (9): a painting narrower than the view, whose margin is bare.
     */
    bounds?: { left: number; right: number };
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
     * `sizeWorldPx` is the image's side in world px: a number, or a rule
     * given the live camera's device px per world px (zoom x render scale),
     * re-asked whenever that moves. A rule is how an image keeps a crisp
     * scale of its SOURCE on the screen rather than in the world: the emote
     * portrait (`emotePortraitWorldPx`) asks for a whole or half device
     * pixel per source pixel, a little under its 1:1.
     */
    icon?: { key: string; sizeWorldPx: number | ((devicePxPerWorldPx: number) => number) };
}

/**
 * Everything a probe needs to prove a bubble is crisp. Canvas text cannot be
 * measured from the DOM, so — exactly like `chatBubbleCount()` — this is the
 * only way to assert on the layer from outside (`__pmdTestApi.chatBubbles()`).
 *
 * The invariant: `rasterGlyphPx === canvasGlyphPx` (`screenScale === 1`). One
 * texel of the text raster is one DEVICE pixel (the backing store is on device
 * pixels since R22), so
 * NEAREST neither drops rows nor stretches them. `x`/`y` are the world pixel
 * the renderer draws the followed sprite at — its own position (4).
 */
export interface SpeechBubbleMetrics {
    zoom: number;
    /** The bubble's draw depth (the café keeps it under its kitchen marks). */
    depth: number;
    /** Device px per game px — the canvas's backing store (R22). */
    renderScale: RenderScale;
    resolution: number;
    /** World-px text size after `worldTextRaster()` snapped it. */
    textWorldPx: number;
    /** Glyph-box height in the text texture: 16 × resolution. */
    rasterGlyphPx: number;
    /** …and the device pixels it covers once the camera zooms it. */
    canvasGlyphPx: number;
    /** Device px per text texel, x — exactly 1, or the text is resampled. */
    screenScale: number;
    /** …and y (the two render-scale axes are snapped separately). */
    screenScaleY: number;
    /** The container's own scale: 1 once the pop-in has finished. */
    scale: number;
    /** Frame box in world px — whole numbers, and `boxW` even. */
    boxW: number;
    boxH: number;
    /**
     * The frame box's top-left corner in world px (the slide included), so
     * a probe can find the box on screen without re-deriving the tail —
     * what `bubble-ink-centre.spec.ts` measures the ink against (10).
     */
    boxLeft: number;
    boxTop: number;
    /** World px per frame px — padding, tail and corners multiply by it (8). */
    unit: number;
    /** Wrap width in world px, after growing with the text and the view cap (8). */
    wrapWidthPx: number;
    /** The glyph box's on-screen height in CSS px; null when the canvas is unmeasured. */
    cssGlyphPx: number | null;
    /** The player's text-size preference this bubble is drawn for. */
    textScale: number;
    /** World px the box slid sideways to stay inside the camera (9). */
    shiftX: number;
    /** Whether the doc 31 §7 nine-patch frame was used. */
    nineSlice: boolean;
    /** Container position (the tail tip) in world px. */
    x: number;
    y: number;
}

export interface SpeechBubble {
    setPosition(x: number, y: number): void;
    /**
     * The frame's size above the tail tip, tail included, in world px — the
     * box grows UP from the anchor, so this is everything it covers.
     */
    extent(): { width: number; height: number };
    destroy(): void;
    readonly destroyed: boolean;
    metrics(): SpeechBubbleMetrics;
}

/** All whole world pixels — see (2) in the header. */
const PADDING_X = 4;
const PADDING_Y = 3;
const TAIL_HEIGHT = 4;
const TAIL_HALF_WIDTH = 3;
const DEFAULT_MAX_WIDTH_PX = 110;

/**
 * One pixel silhouette, including the tail. Its four-neighbour interior is
 * the fill; everything else is ink. Integer rectangles avoid anti-aliased
 * curves and independently rounded fill/stroke paths leaking pale corners.
 *
 * **The mouth (owner 2026-11-21: "the edge of the top arrow line is
 * appearing and the arrow doesn't flow with the container").** The plain
 * four-neighbour rule opened the box's bottom row as wide as the tail's
 * top row, so the tail's first two wall pixels sat INSIDE the opening, under
 * fill, one row below the border's cut ends. They read as the two ends of a
 * line across the top of the arrow, and the walls met the border only at a
 * corner. The opening is therefore the tail's own fill (`mouth` below): the
 * border runs on to the pixel above each wall and turns straight down into
 * it, so outline and fill both go from the box into the tail with no seam.
 */
function drawBubbleSilhouette(
    graphics: Phaser.GameObjects.Graphics,
    width: number,
    height: number,
    top: number,
    unit = 1,
    shift = 0,
): void {
    // Every argument and row below is in frame px; one frame px is `unit`
    // world px (8). The box slides by `shift`, the tail does not (9).
    const rows: { left: number; right: number }[] = [];
    for (let y = 0; y < height; y++) {
        const edge = Math.min(y, height - 1 - y);
        const inset = Math.max(0, 2 - edge);
        rows.push({ left: shift - width / 2 + inset, right: shift + width / 2 - inset });
    }
    for (let y = 0; y < TAIL_HEIGHT; y++) {
        const half = Math.max(1, TAIL_HALF_WIDTH - y);
        rows.push({ left: -half, right: half });
    }
    for (const [y, row] of rows.entries()) {
        graphics.fillStyle(0x1d1f3e, 1);
        graphics.fillRect(row.left * unit, (top + y) * unit, (row.right - row.left) * unit, unit);
        const above = rows[y - 1];
        const below = rows[y + 1];
        if (!above || !below) continue;
        // The box's bottom row opens only over the tail's fill (the mouth).
        const mouth = y === height - 1 ? 1 : 0;
        const left = Math.max(row.left + 1, above.left, below.left + mouth);
        const right = Math.min(row.right - 1, above.right, below.right - mouth);
        if (right > left) {
            graphics.fillStyle(0xfffbef, 1);
            graphics.fillRect(left * unit, (top + y) * unit, (right - left) * unit, unit);
        }
    }
}

/** Next even integer at or above `value` — keeps `-boxW / 2` whole. */
function evenCeil(value: number): number {
    const whole = Math.ceil(value);
    return whole % 2 === 0 ? whole : whole + 1;
}

/** The camera facts a bubble re-reads every time it is positioned. */
interface LiveCamera {
    zoom: number;
    roundPixels: boolean;
    renderScale: RenderScale;
    /** Canvas CSS px per game px; null when unmeasurable (8). */
    cssPxPerGamePx: number | null;
    /** The player's text-size preference (8). */
    textScale: number;
    /** The visible world, x only (9); null for a camera that cannot say. */
    view: { left: number; width: number } | null;
}

function liveCamera(scene: Phaser.Scene, fallbackZoom: number): LiveCamera {
    const camera = scene.cameras?.main;
    const zoom = camera?.zoom;
    const game = gameOf(scene);
    const worldView = camera?.worldView;
    const view =
        worldView && Number.isFinite(worldView.x) && worldView.width > 0
            ? { left: worldView.x, width: worldView.width }
            : null;
    return {
        zoom: typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? zoom : fallbackZoom,
        // The game config's own default (`roundPixels: true`) when a scene
        // double has no camera at all.
        roundPixels: camera?.roundPixels ?? true,
        renderScale: renderScaleOf(game),
        cssPxPerGamePx: cssPxPerGamePx(game),
        textScale: canvasTextScaleOf(game),
        view,
    };
}

/** What (8) resolved for one camera reading. */
interface BubbleSizing {
    sizeWorldPx: number;
    unit: number;
    wrapWidthPx: number;
    textScale: number;
    /** The icon's side in world px, when the bubble draws one. */
    iconWorldPx: number;
}

export function createSpeechBubble(
    scene: Phaser.Scene,
    text: string,
    options: SpeechBubbleOptions,
): SpeechBubble {
    const maxWidthPx = options.maxWidthPx ?? DEFAULT_MAX_WIDTH_PX;
    const hasIcon = !!options.icon && !!scene.textures?.exists(options.icon.key);

    /**
     * (8): the text size, frame unit and wrap width this camera reading asks
     * for. An icon is not text — it keeps its own size and the frame its
     * authored unit.
     */
    const sizingFor = (camera: LiveCamera): BubbleSizing => {
        if (hasIcon) {
            const side = options.icon!.sizeWorldPx;
            return {
                sizeWorldPx: options.textSizeWorldPx,
                unit: 1,
                wrapWidthPx: maxWidthPx,
                textScale: camera.textScale,
                iconWorldPx: typeof side === 'function' ? side(camera.zoom * camera.renderScale.x) : side,
            };
        }
        const size = screenTextSize({
            requestedWorldPx: options.textSizeWorldPx,
            cssPxPerWorldPx:
                camera.cssPxPerGamePx === null ? null : camera.zoom * camera.cssPxPerGamePx,
            textScale: camera.textScale,
            devicePxPerWorldPx: camera.zoom * camera.renderScale.x,
        });
        return {
            sizeWorldPx: size.sizeWorldPx,
            unit: size.unit,
            wrapWidthPx: bubbleWrapWidth(
                maxWidthPx,
                size.scale,
                camera.view?.width ?? null,
                PADDING_X * 2 * size.unit,
            ),
            textScale: camera.textScale,
            iconWorldPx: 0,
        };
    };

    // The first raster is for the zoom the caller was born under; every later
    // one follows the live camera (5).
    let camera: LiveCamera = { ...liveCamera(scene, options.zoom), zoom: options.zoom };
    let zoom = camera.zoom;
    let renderScale = camera.renderScale;
    let sizing = sizingFor(camera);
    let raster: WorldTextRaster = worldTextRaster(zoom, sizing.sizeWorldPx, renderScale);

    // A loaded icon REPLACES the text; an unloaded one falls back to it, so
    // a portrait that never arrived is a named bubble, not an empty frame.
    const icon = hasIcon ? scene.add.image(0, 0, options.icon!.key).setOrigin(0.5, 1) : null;
    const label = icon
        ? null
        : addWorldText(scene, zoom, 0, 0, text, sizing.sizeWorldPx, {
              color: '#1d1f3e',
              // Dark text on a light fill needs no outline, and a 3px stroke
              // on the 16px grid is 3 texels of halo the bubble reads as fuzz.
              strokeThickness: 0,
              wordWrap: { width: sizing.wrapWidthPx / raster.scale },
              align: 'center',
          }).setOrigin(0.5, 1);
    if (icon) icon.setDisplaySize(sizing.iconWorldPx, sizing.iconWorldPx);

    // Origin (0,0) of the container = the tail tip; the box floats above it
    const graphics = scene.add.graphics();
    const useFrame = !!options.frame && !!scene.textures?.exists(options.frame.key);
    let frameObject: Phaser.GameObjects.NineSlice | null = null;
    // In frame px (one is `sizing.unit` world px); the world-px box is these × unit.
    let boxWUnits = 0;
    let boxHUnits = 0;
    /** The box's sideways slide (9), in frame px. */
    let shiftUnits = 0;
    const boxW = (): number => boxWUnits * sizing.unit;
    const boxH = (): number => boxHUnits * sizing.unit;

    /** Measure the content and draw the frame around it, all in whole world px. */
    const layout = (): void => {
        const unit = sizing.unit;
        const contentW = icon ? sizing.iconWorldPx : label!.width * raster.scale;
        // (10): the text's INK, not its font box — an emoji's box carries
        // its colour font's transparent margin, unevenly.
        const ink = label ? textInkRows(label) : null;
        const contentH = icon
            ? sizing.iconWorldPx
            : (ink ? ink.bottom - ink.top : label!.height) * raster.scaleY;
        boxWUnits = evenCeil(contentW / unit + PADDING_X * 2);
        boxHUnits = Math.ceil(contentH / unit + PADDING_Y * 2);
        const boxTop = -TAIL_HEIGHT - boxHUnits;

        graphics.clear?.();
        // Opaque — see the header.
        graphics.fillStyle(0xfffbef, 1);
        graphics.lineStyle(unit, 0x1d1f3e, 1);
        if (useFrame) {
            frameObject = sizeNineSliceFrame(
                scene,
                frameObject,
                options.frame!,
                boxW(),
                boxH(),
                boxTop * unit,
                shiftUnits * unit,
            );
        }
        if (!frameObject) {
            drawBubbleSilhouette(graphics, boxWUnits, boxHUnits, boxTop, unit, shiftUnits);
        } else {
            // The optional art frame has no tail. Cover its bottom stroke at
            // the opening before drawing the two exposed tail edges.
            const tailW = TAIL_HALF_WIDTH * unit;
            const tailH = TAIL_HEIGHT * unit;
            graphics.fillRect(-tailW + unit, -tailH - unit, tailW * 2 - 2 * unit, 2 * unit);
            graphics.fillTriangle(-tailW, -tailH, tailW, -tailH, 0, 0);
            graphics.lineBetween(-tailW, -tailH, 0, 0);
            graphics.lineBetween(tailW, -tailH, 0, 0);
        }
        if (icon) {
            icon.setPosition(shiftUnits * unit, -(TAIL_HEIGHT + PADDING_Y) * unit);
        } else if (label) {
            // (10): the ink's middle on the box's middle. The label hangs
            // from its bottom edge (origin 0.5, 1), so place that edge.
            const top = inkCentredTop(boxTop * unit, boxH(), label.height, raster.scaleY, ink);
            label.setPosition(shiftUnits * unit, top + label.height * raster.scaleY);
        }
    };

    /**
     * The camera zoom, the canvas's render scale or the on-screen text size
     * moved under a live bubble — (5), (6) and (8) in the header. Re-raster
     * the text for the new density instead of letting it be resampled, then
     * re-measure the frame around it (the snapped world-px size, and so the
     * box, depend on all three).
     */
    const reraster = (next: LiveCamera, nextSizing: BubbleSizing): void => {
        zoom = next.zoom;
        renderScale = next.renderScale;
        sizing = nextSizing;
        raster = worldTextRaster(zoom, sizing.sizeWorldPx, renderScale);
        if (label) {
            // Each of these re-renders the text canvas; the wrap width is in
            // 16px-grid px, so it scales with the raster.
            if (label.style.resolution !== raster.resolution) {
                label.setResolution(raster.resolution);
            }
            label.setWordWrapWidth(sizing.wrapWidthPx / raster.scale);
            label.setScale(raster.scale, raster.scaleY);
            noteWorldTextRaster(label, zoom, sizing.sizeWorldPx, raster);
        }
        // An icon sized by a rule follows the new density too.
        icon?.setDisplaySize(sizing.iconWorldPx, sizing.iconWorldPx);
        layout();
    };

    /** (9): the slide, in frame px, that keeps the box inside the view. */
    const shiftFor = (anchorX: number, view: LiveCamera['view']): number => {
        const bounds = options.bounds;
        if (!view && !bounds) return 0;
        const unit = sizing.unit;
        // The furthest the box may slide before the tail's opening reaches its
        // rounded bottom corner: half the box, less the tail and the corner.
        const maxShift = (boxWUnits / 2 - TAIL_HALF_WIDTH - 4) * unit;
        const left = Math.max(view?.left ?? -Infinity, bounds?.left ?? -Infinity);
        const right = Math.min(view ? view.left + view.width : Infinity, bounds?.right ?? Infinity);
        return bubbleShift(anchorX, boxW(), left, right, maxShift, unit) / unit;
    };

    // A slide waits for the first `setPosition`: it needs the anchor.
    layout();
    const content = (icon ?? label)!;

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
            // Back.easeOut does land on 1, but the resting scale is the one
            // the crispness rule is stated for — pin it rather than trust the
            // last frame's float arithmetic.
            onComplete: () => void container.setScale(1),
        });
    }

    let destroyed = false;
    let position = { x: 0, y: 0 };
    // The DOM readouts over the canvas (the hub clock) step off this box
    // while it lives (`hud-clearance.ts`): no z-index puts HTML under canvas
    // pixels. Released with the container, which a scene's shutdown destroys
    // even when nobody calls `destroy()`.
    const releaseClearance = claimHudClearance(scene, () => {
        const unit = sizing.unit;
        const height = TAIL_HEIGHT * unit + boxH();
        return { left: position.x + shiftUnits * unit - boxW() / 2, top: position.y - height, width: boxW(), height };
    });
    container.once?.('destroy', releaseClearance);
    return {
        setPosition(x: number, y: number): void {
            if (destroyed) return;
            camera = liveCamera(scene, zoom);
            const nextSizing = sizingFor(camera);
            if (
                camera.zoom !== zoom ||
                camera.renderScale.x !== renderScale.x ||
                camera.renderScale.y !== renderScale.y ||
                nextSizing.sizeWorldPx !== sizing.sizeWorldPx ||
                nextSizing.unit !== sizing.unit ||
                nextSizing.wrapWidthPx !== sizing.wrapWidthPx ||
                nextSizing.iconWorldPx !== sizing.iconWorldPx
            ) {
                reraster(camera, nextSizing);
            } else {
                // Same raster; the preference and the measured size are
                // readouts, kept current for `metrics()`.
                sizing = nextSizing;
            }
            const shift = shiftFor(x, camera.view);
            if (shift !== shiftUnits) {
                shiftUnits = shift;
                layout();
            }
            // Where the renderer draws the followed sprite: its own x — (4)
            position = { x, y };
            container.setPosition(position.x, position.y);
        },
        extent(): { width: number; height: number } {
            return { width: boxW(), height: TAIL_HEIGHT * sizing.unit + boxH() };
        },
        destroy(): void {
            if (destroyed) return;
            destroyed = true;
            releaseClearance();
            container.destroy(true);
        },
        get destroyed(): boolean {
            return destroyed;
        },
        metrics(): SpeechBubbleMetrics {
            return {
                zoom,
                depth: container.depth,
                renderScale,
                resolution: raster.resolution,
                textWorldPx: raster.sizeWorldPx,
                rasterGlyphPx: RASTER_GRID_PX * raster.resolution,
                canvasGlyphPx: raster.sizeWorldPx * zoom * renderScale.x,
                screenScale: textureScreenScale(raster, zoom, renderScale),
                screenScaleY: textureScreenScaleY(raster, zoom, renderScale),
                scale: container.scale ?? 1,
                boxW: boxW(),
                boxH: boxH(),
                boxLeft: position.x + shiftUnits * sizing.unit - boxW() / 2,
                boxTop: position.y - TAIL_HEIGHT * sizing.unit - boxH(),
                unit: sizing.unit,
                wrapWidthPx: sizing.wrapWidthPx,
                cssGlyphPx:
                    camera.cssPxPerGamePx === null || icon
                        ? null
                        : raster.sizeWorldPx * zoom * camera.cssPxPerGamePx,
                textScale: sizing.textScale,
                shiftX: shiftUnits * sizing.unit,
                nineSlice: frameObject !== null,
                x: position.x,
                y: position.y,
            };
        },
    };
}

/**
 * The doc 31 §7 frame, once one is uploaded — created on the first layout and
 * resized on every later one. Origin (0.5, 0) puts it at the same place the
 * drawn rounded rect occupies, and the source scale is floored to a whole
 * number so the lifted pixel art is never resampled.
 */
function sizeNineSliceFrame(
    scene: Phaser.Scene,
    existing: Phaser.GameObjects.NineSlice | null,
    frame: SpeechBubbleFrame,
    boxW: number,
    boxH: number,
    boxTop: number,
    boxX: number,
): Phaser.GameObjects.NineSlice | null {
    const sourceScale = Math.max(1, Math.floor(frame.scale ?? 1));
    const corner = frame.corner * sourceScale;
    // A frame cannot be smaller than its own corners
    const width = Math.max(boxW, corner * 2);
    const height = Math.max(boxH, corner * 2);
    if (existing) {
        // NineSlice's width/height setters rebuild its vertices
        existing.width = width;
        existing.height = height;
        existing.x = boxX;
        existing.y = boxTop;
        return existing;
    }
    const slice = scene.add.nineslice(
        boxX,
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
