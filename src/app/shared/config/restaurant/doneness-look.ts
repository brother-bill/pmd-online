/**
 * What a timed dish LOOKS like at each doneness band (owner 2026-11-06): the
 * colour the food on the pan turns, the stove ring's band arcs, and the
 * swatch on the order ticket — one table, so the pan, the ring and the
 * ticket can never disagree about what "medium" is.
 *
 * Colour is never the only signal (doc 45 §6.3): the ring marks each band's
 * start with a notch, the station prompt and the ticket print the band's
 * word (`story.restaurant.doneness.<band>`), and the ticket's swatch is a
 * different SHAPE per band as well (`DONENESS_ICONS`). The steak and the
 * hotcakes are drawn, not textured, until the café art redo gives them
 * sprites; when it does, these colours tint the sprite instead.
 */

export interface DonenessLook {
    /** Before the first band: raw on the pan. */
    raw: number;
    /** The three bands, earliest first (`DishDef.doneness` order). */
    bands: readonly [number, number, number];
    /** The edge the food is drawn with (a steak's fat, a hotcake's rim). */
    edge: number;
}

export const DONENESS_LOOKS: Readonly<Record<string, DonenessLook>> = {
    // Raw red; rare a pink-red sear; medium a pink-brown; well done a deep brown.
    steak: { raw: 0xc0303c, bands: [0xd8606a, 0xb27860, 0x6e4228], edge: 0xf2e6d0 },
    // Pale batter; fluffy a soft yellow; golden; crispy a dark toast.
    hotcakes: { raw: 0xf4ecc8, bands: [0xf2d68a, 0xdc9e44, 0x9a5c26], edge: 0xfff6dc },
};

/** The burnt look every timed dish shares. */
export const DONENESS_BURNT = 0x2a2420;

/** A band's colour as CSS, for the HUD ticket's swatch. */
export function donenessCss(dishId: string, band: number): string {
    const colour = DONENESS_LOOKS[dishId]?.bands[band];
    return colour === undefined ? 'transparent' : `#${colour.toString(16).padStart(6, '0')}`;
}

/**
 * The ticket's band icon, a 16×16 SVG path per band — a different shape for
 * each, so the swatch reads without its colour: one quarter seared (the
 * first band), half, and whole.
 */
export const DONENESS_ICONS: readonly [string, string, string] = [
    // A disc with a quarter wedge filled.
    'M8 8V2A6 6 0 0 1 14 8Z',
    // A disc with its right half filled.
    'M8 2A6 6 0 0 1 8 14Z',
    // The whole disc.
    'M8 2A6 6 0 1 1 7.99 2Z',
];
