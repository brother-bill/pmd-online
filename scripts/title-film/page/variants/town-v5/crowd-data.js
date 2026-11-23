/**
 * The title crowd on square v5 (2026-10-23): town-r3/crowd-data.js's cast,
 * moved onto v5's ground. The v5 view (town-v5/core.js, x 184–824,
 * y 152–512) sits 8 px left of the shipped title's (x 192–832, y 160–520)
 * on its own map, so everyone keeps their place on screen (6 px lower) — the
 * same groups along the E–W road's two edges, the same walking lanes, the
 * same fliers' screen paths and the same lines at the same seconds — and
 * only what v5's layout moved is re-routed: the N–S walkers keep to v5's
 * N–S road (x 488–520), Phanpy comes up it and turns west, and Munchlax
 * keeps the sleeper company. `town-v5/check-crowd.mjs` holds every spot and
 * path to v5's colliders, its keepers and its y-sorted objects.
 *
 * Map coordinates are v5 map px, feet points. Facing is a DIR index
 * (S 0 · SE 1 · E 2 · NE 3 · N 4 · NW 5 · W 6 · SW 7).
 */

import { EMOTES as SQUARE_EMOTES, LINES as SQUARE_LINES, PERIOD as SQUARE_PERIOD } from '../town-r3/crowd-data.js';
export { KEEPERS_EXTRA } from '../town-r3/crowd-data.js';

/**
 * The loop's length (s): the Rescue Team DX title song's, 2069 frames at 60
 * fps (2026-10-27; `TITLE_SCREEN_LOOP_FRAMES` in title-registry.ts). It was
 * Blue Rescue Team's 1859. Walkers and fliers keep their speeds and their
 * phases (fractions of the loop); the conversation, the emotes and the
 * apparitions, timed in seconds on the old loop, are stretched by `STRETCH`
 * with their durations kept, so the loop is the old one played out over the
 * longer song, with no gap of 3.5 s at its end. Stretching only widens the
 * gaps between bubbles, so none overlaps or straddles the seam that did not.
 */
export const PERIOD = 2069 / 60;
const STRETCH = PERIOD / SQUARE_PERIOD;
/** A second on the old loop, on this one. */
const stretched = at => Math.round(at * STRETCH * 100) / 100;
const later = ([who, at, ...rest]) => [who, stretched(at), ...rest];

export const LINES = SQUARE_LINES.map(later);
// Munchlax's '…' at 12.2 s ran into its 'Not me.' line at 12.8 s (the bubble
// and the emote shared the same head). It now ends just as the line opens.
/** The chase's emotes pop past the fountain, clear of Lucario's and Machop's bubbles by the road, and are gone before Meowth's stall (owner 2026-11-23). */
export const CHASE_FROM = 0.5;
export const CHASE_FOR = 1.0;
export const EMOTES = SQUARE_EMOTES.map(e => (e[0] === 'Munchlax' && e[3] === '…' ? ['Munchlax', 11.9, 0.8, '…'] : e)).map(later);

const S = 0, SE = 1, E = 2, N = 4, W = 6, SW = 7;

/** Standing and talking: [name, x, y, facing]. The road's edges are y ≈ 300 and 330. */
export const STANDING = [
    ['Meowth', 344, 300, W],
    ['Wobbuffet', 322, 300, E],
    ['Lucario', 592, 330, E],
    ['Gardevoir', 614, 330, W],
    ['Bulbasaur', 644, 300, E],
    ['Squirtle', 666, 300, W],
    ['Piplup', 732, 300, SE],
    ['Electivire', 756, 300, SW],
    ['Machop', 744, 330, N],
    ['Marowak', 228, 330, E],
    ['Cubone', 246, 330, W],
    // beside the sleeper under the tree (the contract's `sleeper`, Snorlax at 428,470)
    ['Munchlax', 462, 482, W],
    ['Spinda', 558, 346, S],
    ['Loudred', 778, 330, W],
    ['Wigglytuff', 262, 300, SE],
    ['Gengar', 414, 352, E],
    ['Alakazam', 568, 500, S],
];

/** Walkers on one-way passes; both ends off screen, so the wrap is never seen. */
export const WALKERS = [
    { name: 'Pikachu', path: [[852, 311], [152, 311]], speed: 34, period: PERIOD, phase: 0.05 },
    { name: 'Cyndaquil', path: [[152, 323], [852, 323]], speed: 30, period: PERIOD, phase: 0.55 },
    { name: 'Mudkip', path: [[152, 315], [852, 315]], speed: 25, period: PERIOD, phase: 0.2 },
    { name: 'Shinx', path: [[872, 319], [132, 319]], speed: 105, period: PERIOD / 2, phase: 0.1, run: true },
    { name: 'Skitty', path: [[872, 319], [132, 319]], speed: 105, period: PERIOD / 2, phase: 0.1, run: true, behind: 26 },
    // up the south road out of the dark, then west along the road's south lane
    { name: 'Phanpy', path: [[506, 560], [506, 328], [132, 328]], speed: 22, period: PERIOD, phase: 0.62 },
    // the N–S road: Riolu north on its east side, Torchic south on its west, Fennekin down it and west
    { name: 'Riolu', path: [[516, 560], [516, 138]], speed: 32, period: PERIOD, phase: 0.33 },
    { name: 'Torchic', path: [[497, 138], [497, 560]], speed: 30, period: PERIOD, phase: 0.05 },
    { name: 'Fennekin', path: [[507, 138], [507, 306], [132, 306]], speed: 26, period: PERIOD, phase: 0.6 },
    // 24, not 21 (2026-10-24): at 21 px/s a 30.98 s period covers only 651 px of
    // the 700, so the pair blinked out mid-street at x 803 / 785 every loop
    { name: 'Snivy', path: [[152, 326], [852, 326]], speed: 24, period: PERIOD, phase: 0.78 },
    { name: 'Oshawott', path: [[152, 326], [852, 326]], speed: 24, period: PERIOD, phase: 0.78, behind: 18 },
    { name: 'Vulpix', path: [[852, 307], [152, 307]], speed: 27, period: PERIOD, phase: 0.88 },
];

/** Fliers (not held to the colliders): the shipped title's screen paths. */
export const FLYERS = [
    { name: 'Butterfree', path: [[152, 250], [462, 224]], speed: 28, period: PERIOD, phase: 0.9677, lift: 30, wave: [4, 1.2] },
    { name: 'Latias', path: [[952, 394], [72, 342]], speed: 240, period: PERIOD, phase: 0.9032, lift: 46, wave: [6, 1.2], trail: '#FF7A9A' },
    { name: 'Latios', path: [[982, 408], [102, 356]], speed: 240, period: PERIOD, phase: 0.9032, lift: 52, wave: [6, 1.2], trail: '#6FA8FF' },
    { name: 'Wingull', path: [[132, 260], [892, 230]], speed: 70, period: PERIOD, phase: 0.7579, lift: 44, wave: [4, 0.9] },
    { name: 'Swablu', path: [[892, 468], [132, 438]], speed: 60, period: PERIOD, phase: 0.6127, lift: 36, wave: [5, 1.0] },
    { name: 'Articuno', path: [[952, 138], [72, 518]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#BDEBFF' },
    { name: 'Zapdos', path: [[1002, 118], [122, 498]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#FFE35A' },
    { name: 'Moltres', path: [[922, 188], [42, 568]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#FF9A3A' },
    { name: 'Togekiss', path: [[132, 402], [892, 378]], speed: 55, period: PERIOD, phase: 0.2254, lift: 50, wave: [4, 1.4] },
];

/** Darkrai out of a mist on the grass above the storage; Mew over the eastern houses (at the old loop's 9.0 and 12.6 s, stretched). */
export const APPARITIONS = [
    { name: 'Darkrai', at: stretched(9.0), dur: 3.0, x: 292, y: 360, kind: 'mist', dir: E },
    { name: 'Mew', at: stretched(12.6), dur: 4.2, path: [[682, 238], [722, 224], [762, 236], [792, 226]], lift: 30, kind: 'sparkle', dir: E },
];

void N;
