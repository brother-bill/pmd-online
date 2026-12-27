import type { GuildEmblem } from '@singularity/pmd-contracts';
import { hexRgb } from '../../config/guild-emblem-art';
import { HALL_LINE, LINEN, PixelArt, hallRamp } from './guild-banner';

/**
 * The Guild's book (doc 102 §4 idea 8), open on the hall's floor, painted as
 * the banner is: one pixel of it is one of the hall's painting. Its pages are
 * the banner's linen, its cover the emblem's first color and its ribbon the
 * second. Pure pixels, so the specs read what the game draws.
 */

/** One half of the open book, from the spine out: how far down each column of the page starts. */
const PAGE_TOPS = [3, 2, 2, 1, 1, 1, 1, 1, 1, 2, 2, 3] as const;
const PAGE_HEIGHT = 11;
/** The writing on a page: which of its rows, and how many columns each fills. */
const WRITING = [{ row: 2, to: 9 }, { row: 4, to: 10 }, { row: 6, to: 8 }, { row: 8, to: 5 }] as const;
const INK = hexRgb('#8f6f4f');
const SPINE = PAGE_TOPS.length + 1;
/** Pages, a cover's edge at each side, the ribbon's end below, and the shadow. */
export const GUILD_BOOK_SIZE = { width: 2 * SPINE + 3, height: 20 } as const;

export function paintGuildBook(emblem: GuildEmblem): PixelArt {
    const art = new PixelArt(GUILD_BOOK_SIZE.width, GUILD_BOOK_SIZE.height);
    const cover = hallRamp(emblem.primary);
    const ribbon = hallRamp(emblem.secondary);
    for (const side of [-1, 1]) {
        PAGE_TOPS.forEach((top, i) => {
            const x = SPINE + side * (i + 1);
            const foot = top + PAGE_HEIGHT;
            // Lit from the upper left: the left page falls into the spine's shade, the right one out of it.
            const paper = i < 2 ? LINEN.shade : side === -1 || i > 6 ? LINEN.base : LINEN.light;
            art.set(x, top - 1, HALL_LINE);
            for (let y = top; y < foot; y++) art.set(x, y, paper);
            for (const { row, to } of WRITING) if (i >= 2 && i < to) art.set(x, top + row, INK);
            art.set(x, foot, HALL_LINE);
            art.set(x, foot + 1, cover.base);
            art.set(x, foot + 2, cover.shade);
            art.set(x, foot + 3, HALL_LINE);
        });
        const edge = SPINE + side * SPINE;
        const top = PAGE_TOPS[PAGE_TOPS.length - 1]!;
        for (let y = top; y < top + PAGE_HEIGHT + 3; y++) art.set(edge, y, HALL_LINE);
    }
    for (let y = PAGE_TOPS[0]; y < PAGE_TOPS[0] + PAGE_HEIGHT + 4; y++) art.set(SPINE, y, HALL_LINE);
    // The ribbon lies down the right page's gutter and over the cover's foot.
    for (let y = PAGE_TOPS[0]; y < GUILD_BOOK_SIZE.height - 2; y++) art.set(SPINE + 1, y, y % 4 === 3 ? ribbon.shade : ribbon.base);
    art.castShadow(1, 1);
    return art;
}

/** One texture per pair of colors, whichever Guild wears it. */
export function guildBookKey(emblem: GuildEmblem): string {
    return `guild-book:${emblem.primary}:${emblem.secondary}`;
}
