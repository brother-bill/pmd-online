/**
 * The title screen's cast, as data (no DOM), so `check-crowd.mjs` can hold
 * every spot and path to the square's own colliders. Map coordinates are
 * painting px; feet points. Facing is a DIR index (S 0 · SE 1 · E 2 · NE 3 ·
 * N 4 · NW 5 · W 6 · SW 7).
 *
 * Owner review 2026-10-02 (round 3 → final): nobody may stand on or walk
 * through a hedge (Munchlax, Riolu and Phanpy did); evolved Pokémon, not only
 * starters; fliers; legendaries — the birds, the Lati twins, Darkrai coming
 * and going in a mist, Mew.
 */

export const PERIOD = 1859 / 60;
// Standing groups keep to the road's two edges (y ≈ 298 and 334); walkers
// keep to lanes between (309–328), so nobody walks through anybody.
const S = 0, SE = 1, E = 2, N = 4, W = 6, SW = 7;

/** Standing and talking: [name, x, y, facing]. */
export const STANDING = [
    ['Meowth', 352, 301, W],
    ['Wobbuffet', 330, 301, E],
    ['Lucario', 600, 334, E],
    ['Gardevoir', 622, 334, W],
    ['Bulbasaur', 652, 301, E],
    ['Squirtle', 674, 301, W],
    ['Piplup', 740, 301, SE],
    ['Electivire', 764, 301, SW],
    ['Machop', 752, 334, N],
    ['Marowak', 236, 334, E],
    ['Cubone', 254, 334, W],
    ['Munchlax', 512, 440, S],
    ['Spinda', 566, 348, S],
    ['Loudred', 786, 334, W],
    ['Wigglytuff', 270, 301, SE],
    ['Gengar', 398, 362, E],
    ['Alakazam', 470, 500, S],
];

/** The purple Kecleon at the TM counter, beside his brother (square-stations.ts `tmshop`). */
/** Drawn by core.js's KEEPERS now (the intro needs him too). */
export const KEEPERS_EXTRA = [];

/**
 * Walkers on one-way passes: a polyline, map px/s, a period that divides
 * PERIOD, a phase 0..1. Both ends are off screen, so the wrap is never seen.
 * `behind`: px behind the walker it follows. `run`: the long stride.
 */
export const WALKERS = [
    { name: 'Pikachu', path: [[860, 313], [160, 313]], speed: 34, period: PERIOD, phase: 0.05 },
    { name: 'Cyndaquil', path: [[160, 325], [860, 325]], speed: 30, period: PERIOD, phase: 0.55 },
    { name: 'Mudkip', path: [[160, 317], [860, 317]], speed: 25, period: PERIOD, phase: 0.2 },
    { name: 'Shinx', path: [[880, 321], [140, 321]], speed: 105, period: PERIOD / 2, phase: 0.1, run: true },
    { name: 'Skitty', path: [[880, 321], [140, 321]], speed: 105, period: PERIOD / 2, phase: 0.1, run: true, behind: 26 },
    { name: 'Phanpy', path: [[396, 300], [396, 560]], speed: 22, period: PERIOD, phase: 0.62 },
    // top ↔ bottom: the plaza's middle column north of the road, the two
    // clear lanes south of it (x 390–410 and 574–578); nobody crosses the board
    { name: 'Riolu', path: [[576, 560], [576, 320], [505, 320], [505, 140]], speed: 32, period: PERIOD, phase: 0.33 },
    { name: 'Torchic', path: [[490, 140], [490, 316], [410, 316], [410, 560]], speed: 30, period: PERIOD, phase: 0.05 },
    { name: 'Fennekin', path: [[530, 140], [530, 318], [578, 318], [578, 560]], speed: 26, period: PERIOD, phase: 0.6 },
    { name: 'Snivy', path: [[160, 328], [860, 328]], speed: 21, period: PERIOD, phase: 0.78 },
    { name: 'Oshawott', path: [[160, 328], [860, 328]], speed: 21, period: PERIOD, phase: 0.78, behind: 18 },
    { name: 'Vulpix', path: [[860, 309], [160, 309]], speed: 27, period: PERIOD, phase: 0.88 },
];

/**
 * Fliers: not held to the colliders (they are in the air), but their
 * shadows are drawn on the ground at `lift` below them, smaller and fainter
 * the higher they fly. `wave` [amp, period] bobs them along the path.
 */
export const FLYERS = [
    // fliers whose Walk IS a flight cycle (owner: Dragonite and Chatot
    // walked through the air). `start` seconds into the loop each enters.
    { name: 'Butterfree', path: [[160, 252], [470, 226]], speed: 28, period: PERIOD, phase: 0.9677, lift: 30, wave: [4, 1.2] },
    { name: 'Latias', path: [[960, 396], [80, 344]], speed: 240, period: PERIOD, phase: 0.9032, lift: 46, wave: [6, 1.2], trail: '#FF7A9A' },
    { name: 'Latios', path: [[990, 410], [110, 358]], speed: 240, period: PERIOD, phase: 0.9032, lift: 52, wave: [6, 1.2], trail: '#6FA8FF' },
    { name: 'Wingull', path: [[140, 262], [900, 232]], speed: 70, period: PERIOD, phase: 0.7579, lift: 44, wave: [4, 0.9] },
    { name: 'Swablu', path: [[900, 470], [140, 440]], speed: 60, period: PERIOD, phase: 0.6127, lift: 36, wave: [5, 1.0] },
    { name: 'Articuno', path: [[960, 140], [80, 520]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#BDEBFF' },
    { name: 'Zapdos', path: [[1010, 120], [130, 500]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#FFE35A' },
    { name: 'Moltres', path: [[930, 190], [50, 570]], speed: 92, period: PERIOD, phase: 0.4513, lift: 96, wave: [2, 2.4], trail: '#FF9A3A' },
    { name: 'Togekiss', path: [[140, 404], [900, 380]], speed: 55, period: PERIOD, phase: 0.2254, lift: 50, wave: [4, 1.4] },
];

/**
 * Apparitions: they come and go in a burst of particles. `path` (optional)
 * lets one float while it is there; `kind` picks the particles.
 */
export const APPARITIONS = [
    { name: 'Darkrai', at: 9.0, dur: 3.0, x: 300, y: 362, kind: 'mist', dir: E },
    { name: 'Mew', at: 12.6, dur: 4.2, path: [[690, 240], [730, 226], [770, 238], [800, 228]], lift: 30, kind: 'sparkle', dir: E },
];

/** The conversation: [speaker, at, dur, text]. Never more than two at once; all inside the loop. */
export const LINES = [
    ['Meowth', 0.8, 3.2, 'Gold Ribbon? Fifty Poké. No refunds.'],
    ['Bulbasaur', 2.2, 2.8, 'Tiny Woods. Floor ONE.'],
    ['Wobbuffet', 4.3, 1.8, 'Wobbuffet!'],
    ['Squirtle', 5.4, 2.8, 'You fainted to a Bidoof?'],
    ['Bulbasaur', 8.6, 2.2, 'It was a critical hit!'],
    ['Loudred', 9.6, 2.8, 'WHO ATE MY APPLE?!'],
    ['Piplup', 11.2, 3.0, 'Dance-off at the Stadium tonight!'],
    ['Munchlax', 12.8, 2.0, 'Not me.'],
    ['Machop', 15.0, 2.6, 'Spar me! Best of three!'],
    ['Lucario', 16.0, 3.0, 'Riolu wants to fight Groudon.'],
    ['Gardevoir', 19.4, 2.4, '…He is three.'],
    ['Squirtle', 20.6, 3.0, 'Kecleon raised prices AGAIN.'],
    ['Marowak', 24.0, 2.8, 'Cubone, stay where I can see you.'],
    ['Wigglytuff', 25.4, 2.2, 'Yoom… TAAAH!'],
    ['Meowth', 28.0, 2.4, '…Sixty Poké, then.'],
];

/** Emotes over heads: [who, at, dur, symbol]. Spinda's notes are separate (crowd.js). */
export const EMOTES = [
    ['Wobbuffet', 6.4, 1.4, '?'],
    ['Bulbasaur', 10.9, 1.4, '💧'],
    ['Gengar', 9.4, 1.4, '!'],
    ['Cubone', 10.0, 1.4, '!'],
    ['Loudred', 8.9, 0.7, '!'],
    ['Munchlax', 12.2, 0.8, '…'],
    ['Piplup', 14.3, 1.0, '♪'],
    ['Wigglytuff', 1.8, 1.6, '♪'],
    ['Wigglytuff', 22.0, 1.6, '♪'],
    ['Alakazam', 17.0, 1.6, '…'],
];
