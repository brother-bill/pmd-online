/**
 * The intro on today's game (owner 2026-11-23): review cut `v-town-v8`.
 *
 * After v7 the owner asked for the legendaries in their real boss rooms
 * (not a drawn sea), for party play, cooking and dancing, and for every
 * shot re-filmed on the current build with nothing 2D in a 3D view. Every
 * gameplay shot here is a title-capture clip from 2026-11-23, full screen,
 * framed clear of the HUD (`town-v7/shot.js`).
 *
 * The song and its grid are unchanged: long notes at 7.14, 8.14, 9.10,
 * 10.07 and 11.05, a beat every 0.4875 s, the build from 12.94.
 *
 *    0.00– 1.46  the square by day: Pelipper flies the letter in
 *    1.46– 2.44  the Garden base camp in 3D, the camera turning round the yard
 *    2.44– 3.36  a room at home in 3D (the house's own plank walls)
 *    3.30– 5.90  100+ DUNGEONS
 *    5.85– 7.00  the story: Bidoof, "You have come here to destroy me"
 *    6.95– 8.00  Rayquaza on Sky Tower's summit
 *    7.95– 9.00  Groudon in Magma Cavern's chamber
 *    8.95–10.07  Kyogre in Stormy Sea's chamber
 *   10.07–12.30  one beat each: a party on a dungeon floor, Spinda's Café,
 *                Stadium Rave, Whiscash Pond; the pond dissolves to the town
 *   12.0 –19.0   evening, dusk, the lamps, the wordmark, night
 *
 * The three boss rooms are the game's own arenas, filmed during each
 * guardian's cutscene and framed on the guardian, above the story box.
 * Each dissolves in over the one before it; the montage cuts on the beat.
 */

import { makeIntroV5 } from './town-v5/intro.js';
import { wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred } from './town-r3/final.js';
import { shot } from './town-v7/shot.js';
export { title } from './town-v6.js';

const BEAT = 0.4875;
/** A boss room: on the guardian, clear of the story box (below 0.72) and its portrait (right of 0.86). */
const ROOM = { from: [0.46, 0.35, 1.45], to: [0.46, 0.347, 1.5], fadeIn: 0.22 };

export function v8Inserts() {
    const m = 10.07;
    return [
        shot({ id: 'camp3d', at: 1.46, end: 2.5, clip: 'camp3d', clipIn: 0.3, from: [0.5, 0.52, 1.0], to: [0.5, 0.5, 1.08], fadeIn: 0.25 }),
        shot({ id: 'home3d', at: 2.44, end: 3.8, clip: 'home', clipIn: 0.4, from: [0.47, 0.52, 1.4], to: [0.47, 0.51, 1.5] }),
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.9, end: 7.02 }),
        shot({ id: 'sky-tower', at: 6.95, end: 8.05, clip: 'boss-sky-tower', clipIn: 0.9, from: [0.46, 0.385, 1.35], to: [0.46, 0.38, 1.4], fadeIn: 0.12 }),
        shot({ id: 'magma-cavern', at: 7.95, end: 9.05, clip: 'boss-magma-cavern', clipIn: 0.9, ...ROOM }),
        shot({ id: 'stormy-sea', at: 8.95, end: m + 0.05, clip: 'boss-stormy-sea', clipIn: 0.2, ...ROOM }),
        shot({ id: 'party', at: m, end: m + BEAT + 0.05, clip: 'mp-dungeon', clipIn: 2.95, from: [0.47, 0.43, 1.65], to: [0.47, 0.43, 1.72], fadeIn: 0.1 }),
        shot({ id: 'cafe', at: m + BEAT, end: m + 2 * BEAT + 0.05, clip: 'cafe', clipIn: 1.2, from: [0.5, 0.53, 1.22], to: [0.5, 0.53, 1.27], fadeIn: 0.08 }),
        shot({ id: 'stadium', at: m + 2 * BEAT, end: m + 3 * BEAT + 0.05, clip: 'stadium', clipIn: 6.4, from: [0.5, 0.52, 1.25], to: [0.5, 0.52, 1.3], fadeIn: 0.08 }),
        shot({ id: 'pond', at: m + 3 * BEAT, end: 12.3, clip: 'fishing', clipIn: 0.95, rate: 0.55, from: [0.47, 0.66, 1.5], to: [0.47, 0.665, 1.55], fadeIn: 0.08, fadeOut: 0.32 }),
    ];
}

export function intro(M) {
    return makeIntroV5(M, { inserts: v8Inserts() });
}

export const wordmark = mark;
