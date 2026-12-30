import { GUILD_EMBLEM_SHAPES, type GuildEmblem, type GuildEmblemColor } from '@singularity/pmd-contracts';
import {
    GUILD_EMBLEM_COLOR_FILLS,
    GUILD_EMBLEM_KEYS,
    GUILD_EMBLEM_OUTLINE,
    GUILD_EMBLEM_PAIR_MIN_CONTRAST,
    guildEmblemSymbolOffset,
    hexRgb,
    rgbContrast,
    type Rgb,
} from '../../config/guild-emblem-art';
import { GUILD_BANNER_SYMBOLS, GUILD_BANNER_SYMBOL_PX } from '../../config/guild-banner-symbols';
import type { GuildEmblemSheetService } from './guild-emblem-sheet.service';

/**
 * A Guild's banner as it hangs in the Lampkeepers' hall (doc 102 §4 idea 1):
 * a linen cloth on a wooden rod, corded to a nail in the post, with the
 * Guild's emblem on it and a hem in the emblem's first color.
 *
 * It is painted to belong to the hall's own picture (owner, 2026-12-24: the
 * first one, the emblem's flat 64 px pennant, "looks out of place"). One
 * pixel of it is one of the painting. Its lines are the painting's dark
 * brown, not the emblem's navy and ivory edge; its linen is the paper on the
 * hall's boards; the emblem's colors are warmed and put on the painting's
 * coarse palette (`hallRgb`); the light comes from the upper left, and it
 * casts its shadow on the wall down and to the right.
 *
 * Pure pixels, so the contact sheets (`scripts/guild-banner-sheets.ts`) and
 * the specs read what the game draws.
 */

/** A small picture, RGBA. Nothing in it is partly transparent but the shadow. */
export class PixelArt {
    readonly data: Uint8ClampedArray<ArrayBuffer>;

    constructor(readonly width: number, readonly height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
    }

    set(x: number, y: number, rgb: Rgb, alpha = 255): void {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
        this.data.set([...rgb, alpha], (y * this.width + x) * 4);
    }

    alpha(x: number, y: number): number {
        return x < 0 || y < 0 || x >= this.width || y >= this.height ? 0 : this.data[(y * this.width + x) * 4 + 3];
    }

    /** The shadow of everything drawn so far, on the wall behind it. */
    castShadow(dx: number, dy: number): void {
        const cast: [number, number][] = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) if (!this.alpha(x, y) && this.alpha(x - dx, y - dy) === 255) cast.push([x, y]);
        }
        for (const [x, y] of cast) this.set(x, y, SHADOW, SHADOW_ALPHA);
    }
}

export interface Ramp { readonly light: Rgb; readonly base: Rgb; readonly shade: Rgb }

const SHADOW: Rgb = [0x37, 0x17, 0x0f];
const SHADOW_ALPHA = 120;

/** Every channel of the hall's painting ends in 7 or f: the nearest color it could hold. */
export function hallRgb(rgb: Rgb): Rgb {
    const step = (v: number) => (Math.min(255, Math.max(0, Math.round(v))) & 0xf8) | 7;
    return [step(rgb[0]), step(rgb[1]), step(rgb[2])];
}

function blend(from: Rgb, to: Rgb, amount: number): Rgb {
    const at = (i: 0 | 1 | 2) => from[i] + (to[i] - from[i]) * amount;
    return [at(0), at(1), at(2)];
}

/** One of the emblem's colors in the hall's light: a little of its brick in it, lit warm, shaded red-brown. */
export function hallRamp(color: GuildEmblemColor): Ramp {
    const base = blend(hexRgb(GUILD_EMBLEM_COLOR_FILLS[color]), hexRgb('#b7772f'), 0.12);
    return {
        light: hallRgb(blend(base, hexRgb('#ffe79f'), 0.38)),
        base: hallRgb(base),
        shade: hallRgb(blend(base, hexRgb('#4f1f27'), 0.38)),
    };
}

/** The hall's line, and the light one that takes over where it would be lost. */
export const HALL_LINE = hexRgb('#47271f');
const LIGHT_LINE = hexRgb('#f7dfa7');
/** How far a part must stand off what it lies on, by its body or by its line: WCAG 1.4.11's 3:1. */
export const BANNER_MIN_CONTRAST = GUILD_EMBLEM_PAIR_MIN_CONTRAST;

/** The line round a part of `body` lying on `ground`: dark, unless neither the body nor the dark line would show. */
export function lineOn(ground: Rgb, body: Rgb): Rgb {
    const shows = Math.max(rgbContrast(HALL_LINE, ground), rgbContrast(body, ground)) >= BANNER_MIN_CONTRAST;
    return shows ? HALL_LINE : LIGHT_LINE;
}

const CELL_PX = 24;

/** A shape's 24 px cell in `ramp`, its navy outline as `line` and its ivory rim left off. */
function stampShape(art: PixelArt, cell: ArrayLike<number>, left: number, top: number, ramp: Ramp, line: Rgb): void {
    const steps = new Map<number, Rgb>([
        [hexRgb(GUILD_EMBLEM_KEYS.light)[0], ramp.light],
        [hexRgb(GUILD_EMBLEM_KEYS.base)[0], ramp.base],
        [hexRgb(GUILD_EMBLEM_KEYS.shade)[0], ramp.shade],
        [hexRgb(GUILD_EMBLEM_OUTLINE)[0], line],
    ]);
    for (let i = 0; i < CELL_PX * CELL_PX; i++) {
        const rgb = cell[i * 4 + 3] ? steps.get(cell[i * 4]) : undefined;
        if (rgb) art.set(left + (i % CELL_PX), top + Math.floor(i / CELL_PX), rgb);
    }
}

function stampSymbol(art: PixelArt, rows: readonly string[], left: number, top: number, ramp: Ramp, line: Rgb, ground: Rgb): void {
    const steps: Readonly<Record<string, Rgb>> = { L: ramp.light, B: ramp.base, S: ramp.shade, D: line, G: ground };
    const at = (x: number, y: number) => steps[rows[y]?.[x] ?? '.'];
    for (let y = -1; y <= GUILD_BANNER_SYMBOL_PX; y++) {
        for (let x = -1; x <= GUILD_BANNER_SYMBOL_PX; x++) {
            const edge = at(x - 1, y) ?? at(x + 1, y) ?? at(x, y - 1) ?? at(x, y + 1);
            const rgb = at(x, y) ?? (edge ? line : undefined);
            if (rgb) art.set(left + x, top + y, rgb);
        }
    }
}

/** The emblem on whatever `ground` it lies on, its 24 px cell's corner at (`left`, `top`). */
export function stampEmblem(art: PixelArt, shapeCell: ArrayLike<number>, emblem: GuildEmblem, left: number, top: number, ground: Rgb): void {
    const shape = hallRamp(emblem.primary);
    const symbol = hallRamp(emblem.secondary);
    stampShape(art, shapeCell, left, top, shape, lineOn(ground, shape.base));
    const inset = Math.floor((CELL_PX - GUILD_BANNER_SYMBOL_PX) / 2);
    stampSymbol(
        art, GUILD_BANNER_SYMBOLS[emblem.symbol], left + inset, top + inset + guildEmblemSymbolOffset(emblem.shape, CELL_PX),
        symbol, lineOn(shape.base, symbol.base), shape.base,
    );
}

const WOOD = { light: hexRgb('#e7a73f'), base: hexRgb('#af672f'), shade: hexRgb('#77472f'), line: hexRgb('#472f1f') };
const NAIL = { light: hexRgb('#9f8f7f'), base: hexRgb('#372717') };

/** A rod `width` px long, four px thick, its ends capped. */
export function drawRod(art: PixelArt, left: number, top: number, width: number): void {
    const rows = [WOOD.line, WOOD.light, WOOD.base, WOOD.line];
    rows.forEach((rgb, y) => {
        for (let x = -1; x <= width; x++) art.set(left + x, top + y, x < 0 || x === width ? WOOD.line : rgb);
    });
    for (const x of [left, left + width - 1]) {
        art.set(x, top + 1, WOOD.base);
        art.set(x, top + 2, WOOD.shade);
    }
}

/** Two cords from the rod up to one nail at (`nailX`, `nailY`). */
export function drawCords(art: PixelArt, from: readonly number[], top: number, nailX: number, nailY: number): void {
    for (let y = nailY; y <= top; y++) {
        for (const x of from) art.set(Math.round(nailX + ((x - nailX) * (y - nailY)) / (top - nailY)), y, WOOD.shade);
    }
    for (const x of [nailX - 1, nailX]) {
        art.set(x, nailY - 1, NAIL.light);
        art.set(x, nailY, NAIL.base);
    }
}

/** The linen: the papers on the hall's two boards. */
export const LINEN: Ramp = { light: hexRgb('#f7e7c7'), base: hexRgb('#e7cfaf'), shade: hexRgb('#c7af87') };
const LINEN_LINE = hexRgb('#674727');

/** The banner's box, and its rod's middle: what `GUILD_CORNER_BANNER` hangs by. */
export const GUILD_BANNER_SIZE = { width: 33, height: 49 } as const;
const CLOTH = { left: 3, top: 11, width: 25, height: 28 } as const;

/** A swallow-tailed cloth: lit down its left edge, folded where it hangs, its hem dyed. */
function drawCloth(art: PixelArt, hem: Ramp): void {
    const { left, top, width, height } = CLOTH;
    const middle = (width - 1) / 2;
    const foot = (x: number) => (x < 0 || x >= width ? 0 : height + Math.floor(Math.abs(x - middle) * 0.55));
    for (let x = 0; x < width; x++) {
        for (let y = 0; y < foot(x); y++) {
            const edge = x === 0 || x === width - 1 || y >= Math.min(foot(x) - 1, foot(x - 1) || height, foot(x + 1) || height);
            const dyed = y >= foot(x) - 5;
            const cloth = dyed ? hem : LINEN;
            const folded = x >= width - 3 || y === 0 || y === foot(x) - 6 || ((x === 4 || x === width - 6) && y > height - 8);
            art.set(left + x, top + y, edge ? LINEN_LINE : folded ? cloth.shade : x === 1 ? cloth.light : cloth.base);
        }
    }
}

/** The banner with nothing behind it, from the emblem's shape as its strip holds it. */
function drawBanner(art: PixelArt, shapeCell: ArrayLike<number>, emblem: GuildEmblem): void {
    drawCords(art, [5, 25], 8, 15, 2);
    drawCloth(art, hallRamp(emblem.primary));
    drawRod(art, 2, 8, 27);
    stampEmblem(art, shapeCell, emblem, CLOTH.left, CLOTH.top, LINEN.base);
}

/** The whole banner as it hangs on the hall's wall. */
export function paintGuildBanner(shapeCell: ArrayLike<number>, emblem: GuildEmblem): PixelArt {
    const art = new PixelArt(GUILD_BANNER_SIZE.width, GUILD_BANNER_SIZE.height);
    drawBanner(art, shapeCell, emblem);
    art.castShadow(2, 2);
    return art;
}

/** The banner on its post outdoors: the post's middle is the picture's, and its foot the bottom row. */
export const GUILD_GATE_BANNER_SIZE = { width: 31, height: 62 } as const;
/** The post's columns, lit from the left as the rod is from above, behind the nail. */
const POST = { left: 13, columns: [WOOD.line, WOOD.light, WOOD.base, WOOD.shade, WOOD.line] } as const;

/**
 * The same banner outdoors, at the gate of the Guild's home of the week
 * (idea 6): on a post of the rod's wood, with no wall behind it to take a
 * shadow.
 */
export function paintGuildGateBanner(shapeCell: ArrayLike<number>, emblem: GuildEmblem): PixelArt {
    const { width, height } = GUILD_GATE_BANNER_SIZE;
    const art = new PixelArt(width, height);
    POST.columns.forEach((rgb, x) => {
        for (let y = 0; y < height; y++) art.set(POST.left + x, y, y === 0 || y === height - 1 ? WOOD.line : rgb);
    });
    drawBanner(art, shapeCell, emblem);
    return art;
}

/** The banner's picture, or null before the emblem's strips have loaded (or when a canvas cannot be read back). `paint`: which of the two. */
export function guildBannerCanvas(
    sheet: Pick<GuildEmblemSheetService, 'cell'>, emblem: GuildEmblem, paint: typeof paintGuildBanner = paintGuildBanner,
): HTMLCanvasElement | null {
    const cell = sheet.cell('shapes', GUILD_EMBLEM_SHAPES.indexOf(emblem.shape), CELL_PX);
    return cell && pixelArtCanvas(paint(cell, emblem));
}

/** `art` as a canvas of its own size; null where there is no 2D canvas. */
export function pixelArtCanvas(art: PixelArt): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas');
    canvas.width = art.width;
    canvas.height = art.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.putImageData(new ImageData(art.data, art.width, art.height), 0, 0);
    return canvas;
}

/** One texture per emblem, whichever Guild wears it. */
export function guildBannerKey(emblem: GuildEmblem): string {
    return `guild-banner:${emblem.shape}:${emblem.symbol}:${emblem.primary}:${emblem.secondary}`;
}
