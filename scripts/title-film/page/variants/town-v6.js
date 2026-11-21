/**
 * The 2026-11-21 recapture (fleet job 6605): the v5 cuts brought up to the
 * game as it is now. Review cuts `v-town-v6` (intro) and `v-town-v6-title`
 * (the loop); the live cuts stay `v-town-v5*` until the owner approves.
 *
 *   intro  town-v5/intro.js's day over square v5 and the same inserts on the
 *          same beats (100+, Bidoof, Rayquaza, Groudon, the Job Board), with
 *          every gameplay capture re-shot on 2026-11-21 and the board's eight
 *          notices re-cast for what the game has now:
 *
 *            BUILD      a decorated yard on a 3D base camp (was: the 2D garden room)
 *            PARTY UP   the drawn party panel (unchanged)
 *            FISH       Whiscash Pond's 3D lake, the bite and the reel-in meter
 *            COLOSSEUM  Marowak's Colosseum, the 30-a-side Final (was: SPAR, a drawn dojo panel)
 *            COOK       Spinda's Café, a real service (was: drawn card art)
 *            DANCE      Stadium Rave, re-shot
 *            TRADE      the Trade Post's market, re-shot
 *            SPAR       the drawn dojo panel (was RAID: the four-client raid
 *                       capture needs real P2P peers and was not re-shot)
 *
 *   title  the v5 loop, unchanged in code: its square, keepers and light
 *          map are read from the CDN's square-v5 contract at render time.
 */

import { makeTitleV5 } from './town-v5/core.js';
import { makeIntroV5 } from './town-v5/intro.js';
import { makeCrowd } from './town-r3/crowd.js';
import * as V5_CAST from './town-v5/crowd-data.js';
import { wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred, partyPanel, rayquaza, sparPanel } from './town-r3/final.js';
import { makeCards } from './town-r3/cards.js';
import { makeMagma } from './town-r3/magma.js';

const BEAT = 0.4875;

/**
 * The board, two rows of four. `crop` is [cx, cy, zoom] on the 1920×1080
 * capture (cards.js): each one frames the action, clear of the game's HUD.
 */
export const NOTICES_V6 = [
    { word: 'BUILD', clip: 'camp3d', clipIn: 0.3, crop: [0.47, 0.4, 1.5] },
    { word: 'PARTY UP', make: partyPanel },
    { word: 'FISH', clip: 'fishing', clipIn: 1.6, crop: [0.49, 0.62, 2.0] },
    { word: 'COLOSSEUM', clip: 'colosseum', clipIn: 2.8, crop: [0.5, 0.47, 1.7] },
    { word: 'COOK', clip: 'cafe', clipIn: 1.6, crop: [0.55, 0.465, 1.6] },
    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, crop: [0.5, 0.52, 1.25] },
    { word: 'TRADE', clip: 'post', clipIn: 0.6, crop: [0.495, 0.6, 1.28] },
    { word: 'SPAR', make: sparPanel },
];

/** town-final.js's inserts on the same beats, with the v6 board. */
export function v6Inserts(notices = NOTICES_V6) {
    const beats = Array.from({ length: 8 }, (_, i) => 9.57 + (i * BEAT) / 2);
    return [
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.95, end: 7.07 }),
        rayquaza({ at: 6.95, strike: 7.32, end: 7.95 }),
        makeCards({ at: 9.15, end: 12.62, beats, exit: 12.01, notices, settle: true }),
        makeMagma({ at: 7.88, roar: 8.11, out: 9.2, end: 9.75 }),
    ];
}

export function intro(M) {
    return makeIntroV5(M, { inserts: v6Inserts() });
}

export function title(M) {
    return makeTitleV5(M, { crowd: makeCrowd(V5_CAST) });
}

export const wordmark = mark;
