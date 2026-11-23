/**
 * The intro re-scripted (owner 2026-11-22): review cut `v-town-v8` (v7 with Kyogre in Stormy Sea's own boss room).
 *
 * What the owner asked for after v6: less of the plaza up front (the title
 * loop already is the plaza), no notice-board cards ("tacky"), more of the
 * game as it is now (3D base building and rooms, story scenes), Kyogre
 * beside Rayquaza and Groudon if the song has room, and shots that flow
 * into each other instead of cutting to black.
 *
 * The song and its grid are v6's. Its long notes land at 7.14, 8.14, 9.10,
 * 10.07 and 11.05, and its one silence is 7.9–8.0; the build starts at 12.94.
 *
 *    0.00– 1.46  the square by day: Pelipper flies the letter in (was 3.4 s)
 *    1.46– 2.44  a base camp in 3D, the camera turning round the yard
 *    2.44– 3.36  a room at home in 3D (it plays on under 100+'s way in)
 *    3.30– 5.90  100+ DUNGEONS (unchanged)
 *    5.85– 7.07  the story: Bidoof, "You have come here to destroy me"
 *    6.95– 7.92  Rayquaza; the bolt behind him; down to black in the silence
 *    7.88– 9.25  Groudon, out of the black; the roar on 8.11
 *    9.02–10.07  Kyogre, dissolved in over Groudon's heat; the surge on 9.10
 *   10.05–11.05  Whiscash Pond, the cast and the bite
 *   11.03–12.30  Marowak's Colosseum, the lines meeting; dissolves to the town
 *   12.0 –19.0   evening, dusk, the lamps, the wordmark, night (unchanged)
 *
 * Every gameplay shot is a title-capture clip at full screen, framed clear
 * of the HUD (`town-v7/shot.js`), and each one cross-dissolves in over the
 * shot before it. No captions (the owner cut them on 2026-10-03).
 */

import { makeIntroV5 } from './town-v5/intro.js';
import { wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred, rayquaza } from './town-r3/final.js';
import { makeMagma } from './town-r3/magma.js';
import { makeStormySea } from './town-v8/sea.js';
import { shot } from './town-v7/shot.js';
export { title } from './town-v6.js';

export function v8Inserts() {
    return [
        shot({ id: 'camp3d', at: 1.46, end: 2.5, clip: 'camp3d', clipIn: 0.3, from: [0.5, 0.5, 1.02], to: [0.5, 0.48, 1.1], fadeIn: 0.25 }),
        shot({ id: 'home3d', at: 2.44, end: 3.8, clip: 'home', clipIn: 0.4, from: [0.45, 0.5, 1.5], to: [0.45, 0.49, 1.62] }),
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.95, end: 7.07 }),
        rayquaza({ at: 6.95, strike: 7.32, dark: 7.7, end: 7.92 }),
        makeMagma({ at: 7.88, roar: 8.11, out: 8.85, end: 9.25 }),
        makeStormySea({ at: 9.02, roar: 9.1, out: 9.75, end: 10.2 }),
        shot({ id: 'pond', at: 10.05, end: 11.1, clip: 'fishing', clipIn: 0.45, rate: 0.9, from: [0.45, 0.63, 1.32], to: [0.45, 0.64, 1.4] }),
        shot({ id: 'colosseum', at: 11.03, end: 12.3, clip: 'colosseum', clipIn: 2.5, from: [0.5, 0.47, 1.3], to: [0.5, 0.47, 1.4], fadeOut: 0.32 }),
    ];
}

export function intro(M) {
    return makeIntroV5(M, { inserts: v8Inserts() });
}

export const wordmark = mark;
