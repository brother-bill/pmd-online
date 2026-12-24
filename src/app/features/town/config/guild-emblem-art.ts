import type { GuildEmblem, GuildEmblemColor, GuildEmblemShape, GuildEmblemSymbol } from '@singularity/pmd-contracts';

/**
 * A guild's emblem is drawn from these parts (doc 87 §6; `GuildEmblemSchema`
 * in `@singularity/pmd-contracts`): a guild uploads nothing, it picks a part
 * id for each, and every client draws the parts from its own art.
 *
 * Each shape and symbol is one SVG path on a 64×64 box. A shape fills most
 * of the box; a symbol sits inside the middle 32 of it, so every symbol
 * reads on every shape. Both are drawn with the same dark outline
 * (`GUILD_EMBLEM_OUTLINE`), so a symbol whose color is the shape's own
 * (the contract allows it) still shows as a line drawing.
 *
 * Since 2026-12-21 the drawing is the pixel art the owner approved
 * (`docs/art/orders/2026-12-14-guild-emblem-parts.md`): four strips on the
 * CDN (`GUILD_EMBLEM_STRIPS`), recolored from two swatches by
 * `GuildEmblemSheetService`. These paths stay the drawing until the strips
 * have loaded, and for good when they never do (offline, a 404).
 *
 * The colors are the brand palette's swatches, as the contract names them.
 * They are art, like an accessory's pixels: the emblem is never the only
 * thing that says whose guild it is (the name and tag are words beside it,
 * and the picture's accessible name spells the parts out).
 */

export const GUILD_EMBLEM_BOX = 64;

/** The outline every part is drawn with. */
export const GUILD_EMBLEM_OUTLINE = '#141b2d';

export const GUILD_EMBLEM_SHAPE_PATHS: Readonly<Record<GuildEmblemShape, string>> = {
    shield: 'M32 3 L57 11 V30 C57 46 46 56 32 61 C18 56 7 46 7 30 V11 Z',
    circle: 'M4 32 A28 28 0 1 0 60 32 A28 28 0 1 0 4 32 Z',
    diamond: 'M32 2 L62 32 L32 62 L2 32 Z',
    hexagon: 'M32 3 L57 17.5 V46.5 L32 61 L7 46.5 V17.5 Z',
    star: 'M32 2 L40.5 22 L62 23.5 L45.5 37.5 L50.5 59 L32 47.5 L13.5 59 L18.5 37.5 L2 23.5 L23.5 22 Z',
    pennant: 'M8 4 H56 V44 L32 61 L8 44 Z',
    crest: 'M5 10 L18 4 L32 10 L46 4 L59 10 V34 C59 48 47 56 32 61 C17 56 5 48 5 34 Z',
    lantern: 'M24 2 H40 V7 H46 L53 15 V47 L46 55 H40 V61 H24 V55 H18 L11 47 V15 L18 7 H24 Z',
};

export const GUILD_EMBLEM_SYMBOL_PATHS: Readonly<Record<GuildEmblemSymbol, string>> = {
    beacon: 'M30 15 H34 V20 H30 Z M25 21 H39 L36.5 39 H27.5 Z M23 40 H41 V45 H23 Z',
    flame: 'M32 16 C38 24 43 29 41 38 C40 43 36 47 32 47 C28 47 24 43 23 38 C22 32 27 29 29 23 C30.5 27 32.5 29 34 29 C34 25 33 21 32 16 Z',
    leaf: 'M20 44 C20 29 30 19 45 19 C45 33 36 44 20 44 Z',
    drop: 'M32 16 C36 25 42 30 42 37 C42 43 37.5 47 32 47 C26.5 47 22 43 22 37 C22 30 28 25 32 16 Z',
    bolt: 'M36 14 L22 34 H31 L27 50 L42 28 H33 Z',
    star: 'M32 16 L35.8 26.5 L47 27 L38.2 34 L41.3 45 L32 38.8 L22.7 45 L25.8 34 L17 27 L28.2 26.5 Z',
    moon: 'M37 16 A16 16 0 1 0 47 42 A12 12 0 1 1 37 16 Z',
    sun: 'M25 32 A7 7 0 1 0 39 32 A7 7 0 1 0 25 32 Z M31 15 H33 V21 H31 Z M31 43 H33 V49 H31 Z M15 31 H21 V33 H15 Z M43 31 H49 V33 H43 Z M20 21.4 L21.4 20 L25.6 24.2 L24.2 25.6 Z M38.4 39.8 L39.8 38.4 L44 42.6 L42.6 44 Z M42.6 20 L44 21.4 L39.8 25.6 L38.4 24.2 Z M24.2 38.4 L25.6 39.8 L21.4 44 L20 42.6 Z',
    wing: 'M17 42 C21 27 33 18 47 17 C45 21 43 23 39 24.5 C43 25.5 42 28 37 30 C41 31 39 34 33 35.5 C35 37.5 31 41 17 42 Z',
    paw: 'M24 41 C24 35 28 32 32 32 C36 32 40 35 40 41 C40 45 36 46 32 44 C28 46 24 45 24 41 Z M19.5 29 A3.5 4.5 0 1 0 26.5 29 A3.5 4.5 0 1 0 19.5 29 Z M25.5 21.5 A3.5 4.5 0 1 0 32.5 21.5 A3.5 4.5 0 1 0 25.5 21.5 Z M31.5 21.5 A3.5 4.5 0 1 0 38.5 21.5 A3.5 4.5 0 1 0 31.5 21.5 Z M37.5 29 A3.5 4.5 0 1 0 44.5 29 A3.5 4.5 0 1 0 37.5 29 Z',
    gem: 'M24 20 H40 L47 29 L32 47 L17 29 Z',
    compass: 'M32 14 L36 28 L50 32 L36 36 L32 50 L28 36 L14 32 L28 28 Z',
};

/**
 * The twelve swatches. Each is a CSS token, `--pmd-emblem-<id>` in
 * `src/styles.scss` (`--pmd-emblem-gold` is `--pmd-gold` itself); a canvas
 * cannot read a CSS variable, so this is their mirror, and
 * `ui-colours.config.spec.ts` holds the two equal.
 */
export const GUILD_EMBLEM_COLOR_FILLS: Readonly<Record<GuildEmblemColor, string>> = {
    gold: '#ffd76a',
    amber: '#f59e0b',
    ember: '#e4572e',
    crimson: '#b3203a',
    rose: '#f28cb1',
    violet: '#7c4dbd',
    navy: '#1f3a68',
    sky: '#5fb3f0',
    teal: '#1f9e8f',
    meadow: '#5bb55b',
    slate: '#5b6573',
    ivory: '#f4efdd',
};

// ─── The pixel art (the order doc's strips) ───

/** The two cell sizes the art is drawn at, each by hand. */
export type GuildEmblemArtSize = 24 | 64;
export const GUILD_EMBLEM_ART_SIZES: readonly GuildEmblemArtSize[] = [24, 64];

/**
 * The 64 px art draws from this many CSS px up, the 24 px art below it
 * (today the roll row, the picker tiles and the player card take 24, the
 * preview and a guild's card 64).
 */
export const GUILD_EMBLEM_ART_64_FROM_CSS_PX = 48;

export function guildEmblemArtSize(boxCssPx: number): GuildEmblemArtSize {
    return boxCssPx >= GUILD_EMBLEM_ART_64_FROM_CSS_PX ? 64 : 24;
}

/**
 * The four strips on the CDN: one cell a part, left to right in the
 * contract's order (`GUILD_EMBLEM_SHAPES`, `GUILD_EMBLEM_SYMBOLS`), so a
 * part's cell is its index in that list.
 */
export const GUILD_EMBLEM_STRIPS = {
    shapes: { 24: 'ui/guild-emblem-shapes-24.png', 64: 'ui/guild-emblem-shapes-64.png' },
    symbols: { 24: 'ui/guild-emblem-symbols-24.png', 64: 'ui/guild-emblem-symbols-64.png' },
} as const satisfies Record<'shapes' | 'symbols', Record<GuildEmblemArtSize, string>>;

export type GuildEmblemStripKind = keyof typeof GUILD_EMBLEM_STRIPS;

/** The light rim one pixel outside every part's outline (the palette's ivory). */
export const GUILD_EMBLEM_RIM = '#f4efdd';

/**
 * The art's three body keys: every one of these pixels is redrawn in the
 * part's ramp. The outline and the rim draw as themselves, and nothing else
 * is in the art but full transparency.
 */
export const GUILD_EMBLEM_KEYS = { light: '#c0c0c0', base: '#808080', shade: '#505050' } as const;

/** Every value a strip's opaque pixel may hold. */
export const GUILD_EMBLEM_ART_VALUES: readonly string[] = [...Object.values(GUILD_EMBLEM_KEYS), GUILD_EMBLEM_OUTLINE, GUILD_EMBLEM_RIM];

/**
 * Where the symbol sits on each frame: a vertical shift, in px of the art's
 * own size, positive is down. A frame whose visual middle is not the
 * square's (the star's legs pull it down, the pennant's point and the
 * shield's pull it up) carries its symbol there (owner 2026-12-21, on
 * approving the art). Drawn by hand per size, like the art: the 24 px
 * values are not the 64 px ones scaled.
 *
 * The vector stand-in draws on its own 64 box, so it takes the 64 px value
 * scaled by `GUILD_EMBLEM_BOX / 64` (`guildEmblemSymbolOffset`).
 */
export const GUILD_EMBLEM_SYMBOL_OFFSETS: Readonly<Record<GuildEmblemShape, Readonly<Record<GuildEmblemArtSize, number>>>> = {
    shield: { 64: -1, 24: 0 },
    circle: { 64: 0, 24: 0 },
    diamond: { 64: 0, 24: 0 },
    hexagon: { 64: 0, 24: 0 },
    star: { 64: 3, 24: 1 },
    pennant: { 64: -4, 24: -1 },
    crest: { 64: 0, 24: 0 },
    lantern: { 64: 1, 24: 0 },
};

/** The symbol's vertical shift on `shape`, in px of the art at `size` (or of the stand-in's box, `'vector'`). */
export function guildEmblemSymbolOffset(shape: GuildEmblemShape, size: GuildEmblemArtSize | 'vector'): number {
    if (size === 'vector') return (GUILD_EMBLEM_SYMBOL_OFFSETS[shape][64] * GUILD_EMBLEM_BOX) / 64;
    return GUILD_EMBLEM_SYMBOL_OFFSETS[shape][size];
}

// ─── The ramp and the contrast check ───

export type Rgb = readonly [number, number, number];

export function hexRgb(hex: string): Rgb {
    const value = parseInt(hex.replace('#', ''), 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
    return [0, 1, 2].map(i => Math.round(from[i]! + (to[i]! - from[i]!) * amount)) as unknown as Rgb;
}

/**
 * A swatch's three steps, what the art's keys are redrawn in: the base is
 * the swatch, the light step is it mixed 40% toward white, the shade 35%
 * toward the outline.
 */
export function guildEmblemRamp(color: GuildEmblemColor): { light: Rgb; base: Rgb; shade: Rgb } {
    const base = hexRgb(GUILD_EMBLEM_COLOR_FILLS[color]);
    return { light: mix(base, [255, 255, 255], 0.4), base, shade: mix(base, hexRgb(GUILD_EMBLEM_OUTLINE), 0.35) };
}

function luminance(rgb: Rgb): number {
    const linear = (channel: number) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** WCAG 2.2's contrast ratio between two colors. */
export function rgbContrast(a: Rgb, b: Rgb): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
}

/** `rgbContrast` between two hex colors. */
export function contrastRatio(a: string, b: string): number {
    return rgbContrast(hexRgb(a), hexRgb(b));
}

/** WCAG 1.4.11's ratio for a graphical object, which the pair is held to. */
export const GUILD_EMBLEM_PAIR_MIN_CONTRAST = 3;

/**
 * A pair under 3:1: still allowed (the contract and api-time accept any
 * pair, and the two-pixel edge keeps the symbol a line drawing), but the
 * founding form says in words that the symbol shows as an outline.
 */
export function guildEmblemPairIsLow(emblem: Pick<GuildEmblem, 'primary' | 'secondary'>): boolean {
    return contrastRatio(GUILD_EMBLEM_COLOR_FILLS[emblem.primary], GUILD_EMBLEM_COLOR_FILLS[emblem.secondary]) < GUILD_EMBLEM_PAIR_MIN_CONTRAST;
}
