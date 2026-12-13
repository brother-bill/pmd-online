import type { GuildEmblemColor, GuildEmblemShape, GuildEmblemSymbol } from '@singularity/pmd-contracts';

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

export const GUILD_EMBLEM_COLOR_FILLS: Readonly<Record<GuildEmblemColor, string>> = {
    gold: '#f2c14e',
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
