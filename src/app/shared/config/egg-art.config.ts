/**
 * The Egg's own art (doc 91 §4, §9, ticket EG-8): one Egg drawn at three
 * sizes by `scripts/egg-art/draw-eggs.mjs`, kept under `docs/art/eggs/cdn/`
 * in the CDN's layout and published there (`docs/art/eggs/README.md`).
 *
 * The item icon is the Egg's registry `texture` (`Egg_Spotted.None`), so
 * the bag (`itemIconChain`) and a dungeon floor draw the same file. A key
 * that fails to load still falls back: the Eggs tab's Egg to the item icon,
 * and the hatch strip to the dialog's drawn stand-in.
 */
export const EGG_ART = {
    /** The 16 px item icon (bag rows, shop-style cells, the Eggs tab's fallback). */
    icon: 'item/Egg_Spotted.None.png',
    /** The Eggs tab's Egg, 24 px, shown at 2x in its 48 px box. */
    tab: 'feature/eggs/v1/egg.png',
    tabPx: 24,
    /** The hatch dialog's strip: one row of `frameWidth` x `frameHeight` frames. */
    hatch: {
        path: 'feature/eggs/v1/hatch.png',
        frameWidth: 32,
        frameHeight: 40,
        /** The dialog draws each pixel this many CSS px across. */
        scale: 3,
    },
} as const;

/**
 * The hatch strip's frames, left to right, as `draw-eggs.mjs` lays them
 * out: the wobble loop (rest, lean left, rest, lean right), the crack as it
 * spreads (a short crack, all the way round, the top lifted off), and the
 * still shown under reduced motion (upright, cracked all the way round).
 */
export const EGG_HATCH_FRAMES = {
    wobble: [0, 1, 2, 3],
    crack: [4, 5, 6],
    still: 7,
    count: 8,
} as const;
