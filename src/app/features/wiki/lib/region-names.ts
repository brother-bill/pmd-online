/**
 * The game's regions by name, for the wiki (English by design). Its own
 * file so `evolution-line.ts` can name a regional Spring without importing
 * `spawn-index.ts`, which imports it.
 */

/** English region names. `spawn-index.spec.ts` holds each one to en.json's `<keyBase>.name`. */
export const REGION_NAMES: Readonly<Record<string, string>> = {
    'the-hometown-wilds': 'Hometown Wilds',
    'the-sealed-coast': 'The Sealed Coast',
    'the-spine-of-the-sky': 'The Spine of the Sky',
    'the-riven-hours': 'The Riven Hours',
    'the-northern-reach': 'The Northern Reach',
    'the-lantern-marches': 'The Lantern Marches',
    'the-riftfall-isles': 'The Riftfall Isles',
    'the-sunless-span': 'The Sunless Span',
    'the-hollow-crown': 'The Hollow Crown',
    'the-worlds-edge': "The World's Edge",
};
