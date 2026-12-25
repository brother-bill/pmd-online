import type { GuildEmblemColor } from '@singularity/pmd-contracts';
import { hexRgb, type Rgb } from '../../config/guild-emblem-art';
import type { GuildPennant } from '../../lib/guild-corner/guild-lamps.contract';
import { HALL_LINE, PixelArt, hallRamp } from './guild-banner';

/**
 * The week's lamps and the pennants (doc 102 §4 idea 2), painted as the
 * Guild's banner is: one pixel of them is one of the hall's painting, in its
 * brown line and its coarse palette. The Guild's card shows the same pixels,
 * enlarged. A lit lamp differs from an unlit one by its flame as well as by
 * its light.
 *
 * Pure pixels, so the specs read what the game draws.
 */

const LAMP_ROWS = [
    '....W....',
    '....W....',
    '...KKK...',
    '..KWVWK..',
    '.KKKKKKK.',
    '.KAGGGBK.',
    '.KAGfGBK.',
    '.KGGfGGK.',
    '.KGfFfGK.',
    '.KGfYfGK.',
    '.KGfffBK.',
    '.KKKKKKK.',
    '..KWVWK..',
    '...KKK...',
] as const;

const FRAME: Readonly<Record<string, Rgb>> = { K: HALL_LINE, W: hexRgb('#af672f'), V: hexRgb('#e7a73f') };
const LIT: Readonly<Record<string, Rgb>> = {
    ...FRAME, A: hexRgb('#fffff7'), G: hexRgb('#fff78f'), B: hexRgb('#f7d757'),
    f: hexRgb('#f7872f'), F: hexRgb('#df4727'), Y: hexRgb('#ffe75f'),
};
/** No flame at all: gray, dusty glass. */
const UNLIT: Readonly<Record<string, Rgb>> = {
    ...FRAME, A: hexRgb('#c7bfaf'), G: hexRgb('#9f978f'), B: hexRgb('#877f77'),
    f: hexRgb('#9f978f'), F: hexRgb('#9f978f'), Y: hexRgb('#9f978f'),
};

/** One lamp's box: the lamp with room round it for its light. */
export const GUILD_LAMP_SIZE = { width: 15, height: 18 } as const;
const LAMP_AT = { left: 3, top: 0 } as const;
/** The middle of the glass, and its light: strongest near it, then two fainter rings. */
const GLASS = { x: LAMP_AT.left + 4, y: LAMP_AT.top + 8 } as const;
const GLOW: Rgb = [0xff, 0xb7, 0x47];
const GLOW_RINGS = [{ radius: 5.2, alpha: 120 }, { radius: 6.4, alpha: 70 }, { radius: 7.4, alpha: 32 }] as const;

function stampLamp(art: PixelArt, left: number, lit: boolean): void {
    if (lit) {
        for (let y = 0; y < GUILD_LAMP_SIZE.height; y++) {
            for (let x = 0; x < GUILD_LAMP_SIZE.width; x++) {
                const ring = GLOW_RINGS.find(({ radius }) => Math.hypot(x - GLASS.x, y - GLASS.y) <= radius);
                if (ring) art.set(left + x, y, GLOW, ring.alpha);
            }
        }
    }
    const steps = lit ? LIT : UNLIT;
    LAMP_ROWS.forEach((row, y) => [...row].forEach((step, x) => {
        const rgb = steps[step];
        if (rgb) art.set(left + LAMP_AT.left + x, LAMP_AT.top + y, rgb);
    }));
}

/** This week's row: `lit` lamps burning, from the left, and the rest of `size` dark. */
export function paintLampRow(size: number, lit: number): PixelArt {
    const art = new PixelArt(GUILD_LAMP_SIZE.width * size, GUILD_LAMP_SIZE.height);
    for (let i = 0; i < size; i++) stampLamp(art, i * GUILD_LAMP_SIZE.width, i < lit);
    return art;
}

/** Each raid boss's cloth and the band across its top, by dex number. */
const PENNANT_COLORS: Readonly<Record<number, readonly [GuildEmblemColor, GuildEmblemColor]>> = {
    384: ['meadow', 'gold'],
    150: ['violet', 'ivory'],
    483: ['navy', 'sky'],
    382: ['sky', 'crimson'],
    487: ['slate', 'gold'],
    250: ['ember', 'gold'],
    484: ['rose', 'violet'],
    491: ['slate', 'crimson'],
    383: ['crimson', 'slate'],
    249: ['ivory', 'navy'],
    386: ['ember', 'teal'],
    493: ['ivory', 'gold'],
};
/** For a boss the rotation did not have when this was drawn. */
const OTHER_PENNANTS: readonly (readonly [GuildEmblemColor, GuildEmblemColor])[] = [
    ['teal', 'ivory'], ['amber', 'navy'], ['violet', 'gold'], ['meadow', 'crimson'],
];

export function pennantColors(dexNo: number): readonly [cloth: GuildEmblemColor, band: GuildEmblemColor] {
    return PENNANT_COLORS[dexNo] ?? OTHER_PENNANTS[dexNo % OTHER_PENNANTS.length];
}

/** One pennant: a small three-cornered flag, its band under the cord. */
export const GUILD_PENNANT_SIZE = { width: 7, height: 10 } as const;
const PENNANT_ROWS = [
    'KKKKKKK',
    'KbbbbBK',
    'KbbbbBK',
    'KlcccsK',
    '.KccsK.',
    '.KccsK.',
    '.KccsK.',
    '..KcK..',
    '..KcK..',
    '...K...',
] as const;

function stampPennant(art: PixelArt, left: number, top: number, dexNo: number): void {
    const [cloth, band] = pennantColors(dexNo).map(hallRamp);
    const steps: Readonly<Record<string, Rgb>> = { K: HALL_LINE, b: band.base, B: band.shade, l: cloth.light, c: cloth.base, s: cloth.shade };
    PENNANT_ROWS.forEach((row, y) => [...row].forEach((step, x) => {
        const rgb = steps[step];
        if (rgb) art.set(left + x, top + y, rgb);
    }));
}

export function paintPennant(dexNo: number): PixelArt {
    const art = new PixelArt(GUILD_PENNANT_SIZE.width, GUILD_PENNANT_SIZE.height);
    stampPennant(art, 0, 0, dexNo);
    return art;
}

/** The cords under the banner: six pennants on each, two cords, which is the whole rotation. */
export const PENNANTS_PER_CORD = 6;
const CORDS = 2;
const CORD_GAP = 1;
const CORD_COLOR = hexRgb('#77472f');
export const GUILD_PENNANTS_SIZE = {
    width: PENNANTS_PER_CORD * GUILD_PENNANT_SIZE.width + 2 + 2,
    height: CORDS * (GUILD_PENNANT_SIZE.height + CORD_GAP) + 2,
} as const;

/** The pennants the hall has room for: the newest, still oldest first. */
export function hungPennants(pennants: readonly GuildPennant[]): readonly GuildPennant[] {
    return pennants.slice(-PENNANTS_PER_CORD * CORDS);
}

/** The Guild's pennants on their cords, oldest first, each cord filled round its middle. */
export function paintPennants(dexNos: readonly number[]): PixelArt {
    const art = new PixelArt(GUILD_PENNANTS_SIZE.width, GUILD_PENNANTS_SIZE.height);
    const span = PENNANTS_PER_CORD * GUILD_PENNANT_SIZE.width + 2;
    for (let cord = 0; cord * PENNANTS_PER_CORD < dexNos.length && cord < CORDS; cord++) {
        const top = cord * (GUILD_PENNANT_SIZE.height + CORD_GAP);
        for (let x = 0; x < span; x++) art.set(x, top, CORD_COLOR);
        const row = dexNos.slice(cord * PENNANTS_PER_CORD, (cord + 1) * PENNANTS_PER_CORD);
        const left = Math.floor((span - row.length * GUILD_PENNANT_SIZE.width) / 2);
        row.forEach((dexNo, i) => stampPennant(art, left + i * GUILD_PENNANT_SIZE.width, top, dexNo));
    }
    art.castShadow(2, 2);
    return art;
}
