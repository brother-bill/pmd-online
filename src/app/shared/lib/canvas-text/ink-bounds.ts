import type Phaser from 'phaser';

/**
 * Where a text raster is actually INKED, top to bottom — the visual bounds
 * every bubble and emote centres on (owner 2026-10-25: "emoji in chat and
 * speech bubbles sit slightly below centre, everywhere").
 *
 * **Why the font's own numbers are not enough.** Phaser sizes a Text from
 * `measureText(testString).actualBoundingBoxAscent/Descent` (`MeasureText`),
 * and `addCrispText` makes the test string the label's own text, so for the
 * game face that box IS the ink: Pokemon-MD is an outline font with tight
 * boxes, and a plain line already centres. An emoji is not drawn from
 * Pokemon-MD. The browser falls back to the platform's colour font, and
 * those report the glyph's bitmap or em box, transparent margin included,
 * and how much margin, and on which side, depends on the platform's font:
 * measured at 16px, Noto Color Emoji's 💤 says 15 up / 4 down where it inks
 * 13 / 2 (two rows spare on each side), Segoe UI Emoji's ❤ says 14 / 2 where
 * it inks 12 / 2 (two spare above, none below). On top of that the bubble
 * rounded its box UP to a whole frame px and gave the whole remainder to the
 * top, and an emoji line's 19 px font box comes out a fraction of a frame
 * px where a Pokemon-MD line's 8 px usually does not. So the glyph sat low,
 * by an amount that depended on the font, the zoom and the text size.
 *
 * **What this measures instead.** The label's own raster: a Phaser Text keeps
 * the canvas it uploads (`label.canvas`), already drawn at the resolution it
 * is shown at, with the real fallback font, stroke and wrap. Scanning its
 * alpha for the first and last inked row is the glyph's visual bounds with
 * no model of any font at all, so it holds for Noto, Segoe, Apple Color
 * Emoji, a mixed "Hi ♪" line and a three-line wrap alike. The result is
 * cached per raster (text, font, stroke, size, resolution), so a bubble that
 * re-lays out on a zoom or a slide does not scan twice.
 *
 * Where there is no raster to read (a spec's Text double, a context-less
 * canvas), it answers null and callers keep the font box, which is what they
 * did before.
 */

/** Inked rows of a label, in its own unscaled px (Phaser's `height` units). */
export interface InkRows {
    /** First inked row from the top of the label's box. */
    top: number;
    /** One past the last inked row — so `bottom - top` is the ink height. */
    bottom: number;
}

/**
 * A texel counts as ink from a quarter alpha up. Colour emoji are bitmaps
 * scaled to the raster, so their outermost rows are faint resampling fringe;
 * counting a 1/255 fringe as ink would put the box a row wider on whichever
 * side the resampler happened to bleed into.
 */
export const INK_ALPHA_THRESHOLD = 64;

/**
 * First and one-past-last rows of `rgba` (row-major RGBA, `width` × `height`)
 * holding a texel at or above `threshold` alpha, or null for a blank raster.
 * Pure: the unit-testable half.
 */
export function inkRowsOf(
    rgba: ArrayLike<number>,
    width: number,
    height: number,
    threshold = INK_ALPHA_THRESHOLD,
): InkRows | null {
    const inked = (y: number): boolean => {
        const row = y * width * 4;
        for (let x = 0; x < width; x++) if (rgba[row + x * 4 + 3] >= threshold) return true;
        return false;
    };
    let top = 0;
    while (top < height && !inked(top)) top++;
    if (top === height) return null;
    let bottom = height;
    while (bottom > top && !inked(bottom - 1)) bottom--;
    return { top, bottom };
}

/**
 * Where to put a box's content so its INK is centred in `[boxTop, boxTop +
 * boxH]`: the y of the content's own top edge. `ink` is in the content's
 * unscaled px and `scaleY` turns that into the box's units. With no ink
 * reading the content's whole `height` is centred instead — the font box,
 * which for the game face is the ink anyway.
 */
export function inkCentredTop(
    boxTop: number,
    boxH: number,
    height: number,
    scaleY: number,
    ink: InkRows | null,
): number {
    const rows = ink ?? { top: 0, bottom: height };
    return boxTop + boxH / 2 - ((rows.top + rows.bottom) / 2) * scaleY;
}

/** Cache cap: a busy square bubbles a few dozen distinct lines a minute. */
const CACHE_LIMIT = 256;
const cache = new Map<string, InkRows | null>();

/** Drop every cached reading — a spec, or a font that finished loading. */
export function clearInkCache(): void {
    cache.clear();
    emShiftCache.clear();
}

interface InkSourceLike {
    text?: string;
    canvas?: HTMLCanvasElement | null;
    style?: {
        resolution?: number;
        strokeThickness?: number;
        fontFamily?: string;
        fontSize?: string | number;
        wordWrapWidth?: number | null;
    };
}

/**
 * The inked rows of a live Phaser Text, in its unscaled px (`label.height`
 * units), or null when its raster cannot be read. Cached per raster.
 */
export function textInkRows(label: Phaser.GameObjects.Text): InkRows | null {
    const source = label as unknown as InkSourceLike;
    const canvas = source.canvas;
    const resolution = source.style?.resolution || 1;
    if (!canvas || typeof canvas.getContext !== 'function' || !canvas.width || !canvas.height) return null;
    const style = source.style ?? {};
    const key = [
        source.text ?? '',
        style.fontFamily,
        style.fontSize,
        style.strokeThickness ?? 0,
        style.wordWrapWidth ?? '',
        resolution,
        canvas.width,
        canvas.height,
        // A font still loading rasters the fallback face; do not let that
        // reading outlive the load.
        typeof document !== 'undefined' ? (document.fonts?.status ?? '') : '',
    ].join('|');
    if (cache.has(key)) {
        const hit = cache.get(key) ?? null;
        // Refresh its place: a long-lived bubble's line stays cached.
        cache.delete(key);
        cache.set(key, hit);
        return hit;
    }
    let rows: InkRows | null = null;
    try {
        const context = canvas.getContext('2d');
        const data = context?.getImageData(0, 0, canvas.width, canvas.height).data;
        const texels = data ? inkRowsOf(data, canvas.width, canvas.height) : null;
        // Texel rows → the label's unscaled px (Phaser's `height` is the
        // canvas height over the resolution).
        rows = texels ? { top: texels.top / resolution, bottom: texels.bottom / resolution } : null;
    } catch {
        // A tainted or context-less canvas: no reading, the font box stands.
        rows = null;
    }
    cache.set(key, rows);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
    return rows;
}

/**
 * The `setOrigin` y that pins a label's INK — its inked bottom row, or the
 * middle of its ink — to the label's position, for a glyph with no box
 * around it (a cutscene's "!" or ♪ over a head). With no ink reading it is
 * the font box's edge or middle, which is the plain `setOrigin` it replaces.
 */
export function inkOriginY(label: Phaser.GameObjects.Text, anchor: 'bottom' | 'middle'): number {
    const height = label.height;
    const rows = textInkRows(label);
    if (!rows || !(height > 0)) return anchor === 'bottom' ? 1 : 0.5;
    return anchor === 'bottom' ? rows.bottom / height : (rows.top + rows.bottom) / 2 / height;
}

/**
 * A run of DOM text and the shift, in em, that puts its ink's middle where
 * the game face's capitals have theirs. 0 for a run left where it is.
 */
export interface InkSegment {
    text: string;
    shiftEm: number;
}

/** One emoji: a pictograph with its modifiers, variation selector and ZWJ tail. */
const EMOJI_RUN = /\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|️|‍\p{Extended_Pictographic})*/gu;

/** The size the DOM shift is measured at: big enough that a row is 1/64 em. */
const DOM_PROBE_PX = 64;

const emShiftCache = new Map<string, number>();

/** Where `text` inks, as its middle's height above the baseline in em, or null unmeasurable. */
function inkMiddleEm(text: string, fontFamily: string): number | null {
    // OffscreenCanvas, not a DOM canvas: jsdom's `getContext` reports
    // "not implemented" to the console, where OffscreenCanvas is simply
    // absent and the run is left alone.
    if (typeof OffscreenCanvas === 'undefined') return null;
    const size = DOM_PROBE_PX;
    const canvas = new OffscreenCanvas(size * 2, size * 3);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.font = `${size}px ${fontFamily}`;
    context.textBaseline = 'alphabetic';
    context.fillStyle = '#000';
    const baseline = size * 2;
    context.fillText(text, 0, baseline);
    const rows = inkRowsOf(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    return rows ? (baseline - (rows.top + rows.bottom) / 2) / size : null;
}

/**
 * The DOM twin of the bubble's rule (`speech-bubble.ts` (10)), for a chat
 * line drawn as HTML (the 3D home's chips). A DOM line box is laid out from
 * the game face's metrics, and an emoji falls back to the platform's colour
 * font on the same baseline, so its ink lands wherever that font puts it —
 * measured with Noto Color Emoji at 16px, two px above the capitals'
 * middle. Each emoji run is returned with the shift that moves its ink's
 * middle onto the capitals' ('H' in `fontFamily`); the caller applies it as
 * `position: relative; top: <shiftEm>em`, which moves the glyph and never
 * the line box. Plain text comes back as one unshifted run. Measured once
 * per (glyph, font); where nothing can be measured every shift is 0.
 */
export function emojiInkSegments(text: string, fontFamily: string): InkSegment[] {
    const segments: InkSegment[] = [];
    let last = 0;
    for (const match of text.matchAll(EMOJI_RUN)) {
        const at = match.index ?? 0;
        if (at > last) segments.push({ text: text.slice(last, at), shiftEm: 0 });
        segments.push({ text: match[0], shiftEm: emojiShiftEm(match[0], fontFamily) });
        last = at + match[0].length;
    }
    if (last < text.length) segments.push({ text: text.slice(last), shiftEm: 0 });
    return segments;
}

function emojiShiftEm(glyph: string, fontFamily: string): number {
    const key = `${fontFamily}|${glyph}`;
    const known = emShiftCache.get(key);
    if (known !== undefined) return known;
    const glyphMiddle = inkMiddleEm(glyph, fontFamily);
    const capsMiddle = inkMiddleEm('H', fontFamily);
    // Rounded to the probe's own row: anything finer is noise.
    const shift = glyphMiddle === null || capsMiddle === null ? 0 : Math.round((glyphMiddle - capsMiddle) * DOM_PROBE_PX) / DOM_PROBE_PX;
    if (emShiftCache.size >= CACHE_LIMIT) emShiftCache.delete(emShiftCache.keys().next().value as string);
    emShiftCache.set(key, shift);
    return shift;
}
