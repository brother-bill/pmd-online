import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { UI_SCALE_PREF_DEFAULT, clampUiScalePref } from '../../config/ui-scale.config';
import {
    RASTER_GRID_PX,
    addWorldText,
    refreshWorldText,
    refreshWorldTextZoom,
    requestedWorldTextSizeOf,
    setWorldTextSizer,
    worldTextGameOf,
    worldTextSizeOf,
} from './canvas-text';
import type { RenderScale } from './device-pixel-canvas';

/**
 * Canvas text that stays readable on a small screen (owner 2026-10-05: "chat
 * bubbles on my iphone 13 pro are really tiny in portrait. I can't read what
 * people are saying").
 *
 * **Why the DOM's scaling never reached it.** A speech bubble is drawn IN the
 * Phaser canvas and sized in WORLD px, so what reaches the eye is
 *
 * ```
 * CSS px = world px × camera zoom × (canvas CSS width / game width)
 * ```
 *
 * and none of those three is `--ui-magnification`. On a desktop the last term
 * is generous (1280 / 1920 = 0.67), but a portrait phone shows a 2338-wide
 * game (`gameWidthForViewport`) in a 390 CSS px canvas: 0.17. The square's 8 world
 * px bubble text at zoom 4 drew 16 CSS px on a 1280×720 window and 5.3 CSS px
 * on an iPhone 13 Pro held upright.
 *
 * (A glyph box is a whole multiple of 16 DEVICE px — `worldTextRaster` —
 * so a DPR 1 screen can never draw one under 16 CSS px and is never raised;
 * the floor only bites where one CSS px is several device px.)
 *
 * **The rule.** The text is measured where it lands, and
 *
 * ```
 * on-screen size = textScale × max(today's size, BALANCE.canvasTextMinCssPx)
 * ```
 *
 * where `textScale` is the player's Settings → Interface text size, the same
 * `UiSettingsService.scale` the DOM folds into `--ui-magnification`. So a
 * screen that already shows the text at or above the minimum keeps exactly
 * today's size (at the default preference), a small one is raised TO the
 * minimum, and the preference multiplies both — the shape of
 * `computeUiScaleVars`, where the preference multiplies the automatic size
 * rather than only nudging a floor.
 *
 * The raise is done in WORLD px, never by stretching a bitmap: the bubble asks
 * `worldTextRaster` for the bigger size, which rasterises it at more texels,
 * still one texel per device pixel. The frame's padding and tail grow by the
 * whole-number part of the same factor (`unit`), so the pixel-art frame stays
 * on its own integer grid.
 *
 * The preference is held per GAME (a WeakMap, like the render scale in
 * `device-pixel-canvas.ts`), set by `PhaserGameComponent` from the settings
 * signal: a bubble reads it every time it is positioned, so a change in the
 * settings dialog lands on the next frame without a scene knowing the setting
 * exists.
 *
 * **Not just bubbles** (owner 2026-10-22: "the text over things I can talk to
 * is tiny on the north side, fine on the south"). Every outdoor map draws its
 * walk-up prompt at 12 world px, and the Landing's width fit takes its zoom
 * to 5 on a phone while the Guild Grounds stays at 3, so the same prompt was
 * 22 CSS px in one and 13 in the other on a landscape iPhone, and 6 in
 * portrait. The same rule now holds every label a player reads:
 * `addReadableWorldText` / `makeWorldTextReadable` below, which re-raster on
 * every zoom, canvas-size, render-scale and preference change. A map's zoom
 * still decides how big the WORLD looks; it no longer decides whether its
 * words can be read.
 */

const textScales = new WeakMap<object, number>();

/** Emitted on `game.events` with the new preference whenever it changes. */
export const CANVAS_TEXT_SCALE_CHANGED = 'pmd-canvas-text-scale-changed';

interface ReadableGameLike {
    events?: {
        emit?(event: string, ...args: unknown[]): unknown;
        on?(event: string, fn: (...args: unknown[]) => void): unknown;
        off?(event: string, fn: (...args: unknown[]) => void): unknown;
    };
    scale?: {
        on?(event: string, fn: (...args: unknown[]) => void): unknown;
        off?(event: string, fn: (...args: unknown[]) => void): unknown;
    };
}

/** The player's text-size preference for `game`'s canvas text; 1 by default. */
export function canvasTextScaleOf(game: unknown): number {
    if (!game || typeof game !== 'object') return UI_SCALE_PREF_DEFAULT;
    return textScales.get(game) ?? UI_SCALE_PREF_DEFAULT;
}

/** Called by the component that owns the game whenever the setting moves. */
export function setCanvasTextScale(game: object, textScale: number): void {
    const next = clampUiScalePref(textScale);
    const previous = textScales.get(game) ?? UI_SCALE_PREF_DEFAULT;
    textScales.set(game, next);
    if (next !== previous) (game as ReadableGameLike).events?.emit?.(CANVAS_TEXT_SCALE_CHANGED, next);
}

/**
 * CSS px per game px for `game`'s canvas, or null when it cannot be measured
 * (a spec's scene double, a hidden canvas). Phaser's own `displayScale` is
 * `game size / canvas CSS box` — the number its pointer maths divides by, so
 * it is refreshed on every resize and orientation change.
 */
export function cssPxPerGamePx(game: unknown): number | null {
    const displayScale = (game as { scale?: { displayScale?: { x?: unknown } } } | null)?.scale
        ?.displayScale?.x;
    if (typeof displayScale !== 'number' || !Number.isFinite(displayScale) || displayScale <= 0) {
        return null;
    }
    return 1 / displayScale;
}

export interface ScreenTextSizeInput {
    /** What the scene asked for, in world px (8 for every bubble today). */
    requestedWorldPx: number;
    /** zoom × `cssPxPerGamePx`; null when unmeasurable — then only the preference applies. */
    cssPxPerWorldPx: number | null;
    /** The player's text-size preference (`UiSettingsService.scale`). */
    textScale?: number;
    /** The on-screen floor at preference 1. */
    minCssPx?: number;
    /**
     * Device px per world px (zoom × render scale). When the floor raised the
     * size, it is rounded UP to the next whole raster resolution, because
     * `worldTextRaster` rounds to the nearest one and could otherwise land
     * just under the floor it was raised to.
     */
    devicePxPerWorldPx?: number;
}

export interface ScreenTextSize {
    /** The world-px size to rasterise at. */
    sizeWorldPx: number;
    /** `sizeWorldPx / requestedWorldPx`. */
    scale: number;
    /** Whole world px per authored frame px — padding and tail multiply by it. */
    unit: number;
    /** Whether the on-screen floor, not the scene's size, decided it. */
    floored: boolean;
    /**
     * The glyph box's on-screen height in CSS px, as the raster will draw it
     * (snapped, when `devicePxPerWorldPx` was given); null when unmeasurable.
     */
    cssPx: number | null;
}

function positive(value: number | null | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** The size a world label must be drawn at to read on this screen — see the header. */
export function screenTextSize(input: ScreenTextSizeInput): ScreenTextSize {
    const requested = input.requestedWorldPx;
    const textScale = clampUiScalePref(input.textScale ?? UI_SCALE_PREF_DEFAULT);
    const minCssPx = input.minCssPx ?? BALANCE.canvasTextMinCssPx;
    const css = positive(input.cssPxPerWorldPx) ? input.cssPxPerWorldPx : null;

    const device = positive(input.devicePxPerWorldPx) ? input.devicePxPerWorldPx : null;
    // One raster resolution step, in world px: the sizes the text can really
    // be drawn at are whole multiples of it (`worldTextRaster`).
    const step = device === null ? null : RASTER_GRID_PX / device;

    let size = requested * textScale;
    if (step !== null && textScale !== UI_SCALE_PREF_DEFAULT) {
        // The preference also moves what the label DRAWS at preference 1 by
        // at least one step, the way it points. Rounded to the nearest step
        // alone, 12 world px at 1.5x on a 1280-wide desktop (zoom 3, 8 world
        // px a step) came out at 16, exactly what 1x draws: the setting did
        // nothing to a walk-up prompt.
        const base = Math.max(1, Math.round(requested / step)) * step;
        const wanted = base * textScale;
        size =
            textScale > UI_SCALE_PREF_DEFAULT
                ? Math.max(size, Math.ceil(wanted / step - 1e-9) * step)
                : Math.min(size, Math.max(1, Math.floor(wanted / step + 1e-9)) * step);
    }
    let floored = false;
    if (css !== null) {
        const floorWorldPx = (minCssPx * textScale) / css;
        // Compared with what the raster will actually DRAW — it rounds to the
        // nearest step, so a size asked for just above the floor can land
        // under it.
        const drawn = step === null ? size : Math.max(1, Math.round(size / step)) * step;
        if (floorWorldPx > drawn + 1e-9) {
            size = floorWorldPx;
            floored = true;
        }
    }
    if (floored && step !== null) size = Math.ceil(size / step - 1e-9) * step;
    const scale = size / requested;
    const drawn = step === null ? size : Math.max(1, Math.round(size / step - 1e-9)) * step;
    return {
        sizeWorldPx: size,
        scale,
        unit: Math.max(1, Math.floor(scale + 1e-9)),
        floored,
        cssPx: css === null ? null : drawn * css,
    };
}

/**
 * A bubble's wrap width in world px: the scene's `maxWidthPx` grown with the
 * text (so a raised bubble holds as many characters a line as it did), and
 * held to `BALANCE.chatBubbleMaxViewFraction` of the visible world width less
 * the frame's own padding — on a narrow screen it wraps to more lines rather
 * than running off the edge.
 */
export function bubbleWrapWidth(
    maxWidthWorldPx: number,
    textScale: number,
    viewWidthWorldPx: number | null,
    chromeWorldPx: number,
): number {
    const grown = maxWidthWorldPx * textScale;
    if (!positive(viewWidthWorldPx)) return grown;
    const cap = viewWidthWorldPx * BALANCE.chatBubbleMaxViewFraction - chromeWorldPx;
    return Math.max(1, Math.min(grown, cap));
}

/**
 * How far to slide a bubble's box sideways (world px) so it stays inside the
 * visible camera bounds, while its tail keeps pointing at the speaker.
 *
 * The box is centred on `anchorX` and `boxW` wide. The shift is a whole
 * number of `unit`s (the frame's own grid) and never more than `maxShift` —
 * the distance at which the tail would leave the bottom of the box — so a
 * speaker standing at the very edge of the screen keeps a tail that joins
 * its bubble, with the box as far in as that allows.
 */
export function bubbleShift(
    anchorX: number,
    boxW: number,
    viewLeft: number,
    viewRight: number,
    maxShift: number,
    unit = 1,
): number {
    if (!(viewRight > viewLeft) || maxShift <= 0) return 0;
    const left = anchorX - boxW / 2;
    const right = anchorX + boxW / 2;
    let shift = 0;
    // A box wider than the view cannot fit; centre it on the view instead.
    if (boxW >= viewRight - viewLeft) shift = (viewLeft + viewRight) / 2 - anchorX;
    else if (left < viewLeft) shift = viewLeft - left;
    else if (right > viewRight) shift = viewRight - right;
    const step = Math.max(1, unit);
    const whole = Math.sign(shift) * Math.ceil(Math.abs(shift) / step - 1e-9) * step;
    const limit = Math.floor(maxShift / step) * step;
    return Math.max(-limit, Math.min(limit, whole)) || 0;
}

/**
 * The readable rule as a `WorldTextSizer`: the world-px size a label asked
 * for `requestedWorldPx` must be rastered at under `zoom` on `game`'s canvas
 * so its glyph box reaches the screen at `minCssPx` or more, times the
 * player's text size. Exactly the bubble's sum (`screenTextSize`), so a
 * prompt and the speech bubble beside it can never disagree about what
 * "readable" means.
 */
export function readableWorldTextSize(
    requestedWorldPx: number,
    zoom: number,
    renderScale: RenderScale,
    game: unknown,
    minCssPx: number = BALANCE.canvasTextMinCssPx,
): number {
    const css = cssPxPerGamePx(game);
    return screenTextSize({
        requestedWorldPx,
        cssPxPerWorldPx: css === null ? null : zoom * css,
        textScale: canvasTextScaleOf(game),
        minCssPx,
        devicePxPerWorldPx: zoom * renderScale.x,
    }).sizeWorldPx;
}

/** `Phaser.Scenes.Events.PRE_RENDER`: a scene's systems emit it before each frame is drawn. */
const SCENE_PRE_RENDER = 'prerender';

interface ReadableSceneLike {
    events?: {
        on?(event: string, fn: () => void): unknown;
        off?(event: string, fn: () => void): unknown;
    };
    cameras?: { main?: { zoom?: number } };
}

/** A label `makeWorldTextReadable` holds to the floor. */
const readableLabels = new WeakSet<object>();

/** Whether `object` is a world label held to the readable floor. */
export function isReadableWorldText(object: unknown): boolean {
    return !!object && typeof object === 'object' && readableLabels.has(object);
}

/**
 * Hold an `addWorldText` label to the readable rule from now on: re-rastered
 * (never stretched) whenever its scene's live camera zoom, the canvas's
 * render scale, the canvas's CSS size or the player's text size moves. Its anchor
 * stays where it was put, so a label with origin (0.5, 1) grows upward from
 * the head it hangs over. Anything laid out AROUND it hears
 * `WORLD_TEXT_RESIZED` on the label.
 *
 * For text a player READS — a walk-up prompt, a nameplate, the title's
 * lines. Not for words painted into a piece of art at the art's own size (a
 * shop's fascia, the stadium's marquee): those stay where the painter put
 * them, and their meaning is said again by the prompt the player walks up to.
 */
export function makeWorldTextReadable(
    label: Phaser.GameObjects.Text,
    minCssPx: number = BALANCE.canvasTextMinCssPx,
): Phaser.GameObjects.Text {
    if (readableLabels.has(label)) return label;
    readableLabels.add(label);
    setWorldTextSizer(label, (requested, zoom, renderScale, game) =>
        readableWorldTextSize(requested, zoom, renderScale, game, minCssPx),
    );
    // The canvas's CSS box (Phaser's `displayScale`) and the preference are
    // not the render scale, so neither reaches the label through
    // `RENDER_SCALE_CHANGED` on its own.
    const game = worldTextGameOf(label) as ReadableGameLike | undefined;
    if (!game || typeof label.once !== 'function') return label;
    const refresh = (): void => refreshWorldText(label);
    game.events?.on?.(CANVAS_TEXT_SCALE_CHANGED, refresh);
    game.scale?.on?.('resize', refresh);
    // …and the LIVE camera zoom, read before every frame is drawn (owner
    // 2026-10-22: "readable at ANY zoom level"). The zoom a label was made
    // at is only where it starts: the dungeon's wheel and pinch go down to
    // `BALANCE.dungeonZoom.min`, a story camera moves over a town map, the
    // stadium zooms while a button is held. Unchanged, this is one compare.
    const scene = label.scene as unknown as ReadableSceneLike | undefined;
    const followZoom = (): void => {
        const zoom = scene?.cameras?.main?.zoom;
        if (typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0) {
            refreshWorldTextZoom(label, zoom, game);
        }
    };
    scene?.events?.on?.(SCENE_PRE_RENDER, followZoom);
    label.once('destroy', () => {
        game.events?.off?.(CANVAS_TEXT_SCALE_CHANGED, refresh);
        game.scale?.off?.('resize', refresh);
        scene?.events?.off?.(SCENE_PRE_RENDER, followZoom);
    });
    return label;
}

/** `addWorldText`, held to the readable rule (`makeWorldTextReadable`). */
export function addReadableWorldText(
    scene: Phaser.Scene,
    zoom: number,
    x: number,
    y: number,
    text: string,
    sizeWorldPx: number,
    overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.GameObjects.Text {
    return makeWorldTextReadable(addWorldText(scene, zoom, x, y, text, sizeWorldPx, overrides));
}

/**
 * How much bigger than asked a world label draws now: its raster size over
 * the size its scene asked for. 1 for a label no sizer raised (and for
 * anything that is not a world label).
 */
export function readableGrowth(label: unknown): number {
    const drawn = worldTextSizeOf(label);
    const asked = requestedWorldTextSizeOf(label);
    return drawn !== null && asked !== null && asked > 0 ? drawn / asked : 1;
}

/**
 * The y of each line of a bottom-anchored stack of labels (origin y 1), the
 * first at `firstY` and each next one `stepPx` lower at its authored size.
 * A line the readable rule drew `growth` times bigger takes `stepPx × growth`
 * — its own height and the gap above it grow together — so raised lines
 * never overlap and an unraised stack is exactly where it was authored.
 */
export function stackedLineYs(firstY: number, stepPx: number, growths: readonly number[]): number[] {
    const ys: number[] = [];
    let y = firstY;
    growths.forEach((growth, i) => {
        if (i > 0) y += stepPx * Math.max(1, growth);
        ys.push(y);
    });
    return ys;
}
