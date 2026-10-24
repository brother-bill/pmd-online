/**
 * The final title intro and title screen (owner review 2026-10-02 on
 * v-town-r3-full; see variants/town-r3/final.js for the shots).
 *
 *   0.00– 3.30  the Square, morning: Pelipper and the letter, the walkers on the bridge
 *   3.30– 5.90  100+ DUNGEONS — the numerals filled with dungeon rooms; the 1 opens
 *   5.85– 7.07  Tiny Woods: Bidoof, "You have come here to destroy me!"
 *   6.95– 7.95  a whip up to Sky Tower: Rayquaza, a strike on the 7.32 beat
 *   7.88– 9.75  Magma Cavern: Groudon roars on the 8.11 downbeat
 *   9.15–12.62  the Job Board: eight notices pin on, one per half-beat from 9.57
 *              (Party Up · Fish · Dance · Build · Cook · Spar · Trade · Raid), and
 *              on the 12.01 beat the board shrinks back into the town's own
 *  12.0 –19.00  the town at sunset → dusk → night; the wordmark (14.39, 14.87);
 *              Ampharos's lamp (15.6), the lamp-dot on the chord (15.84), the
 *              windows after; white from 17.25
 */

import { makeIntro, makeTitle, wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred, partyPanel, rayquaza, sparPanel } from './town-r3/final.js';
import { makeCards } from './town-r3/cards.js';
import { makeMagma } from './town-r3/magma.js';
import { CROWD } from './town-r3/crowd.js';

const BEAT = 0.4875;
/**
 * The town's clock: still day when the board shrinks back into it (12.0),
 * and the evening starts on that beat — gold, an orange sunset, dusk, night; Ampharos
 * lights once it is dark, the lamp-dot on the chord, the windows after.
 */
export const PLAN = {
    // daylight until the board hands back on the 12.01 beat; from that beat
    // the evening runs: gold → sunset orange → dusk violet → night
    gold: [12.01, 12.8],
    sunset: [12.3, 13.4],
    dusk: [13.5, 15.3],
    night: [15.0, 16.5],
    amph: 15.6,
    build: [15.84, 16.08, 16.2, 16.32, 16.45, 16.57, 16.81],
};

/** The eight notices on the Job Board (owner 2026-10-03: all readable at once, so they stack). */
const NOTICES = [
    { word: 'PARTY UP', make: partyPanel },
    { word: 'FISH', clip: 'fishing', clipIn: 0.6, crop: [0.5, 0.5, 1.0] },
    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, crop: [0.5, 0.5, 1.1] },
    { word: 'BUILD', clip: 'home', clipIn: 0.6, crop: [0.4, 0.46, 1.32] },
    { word: 'COOK', art: 'cook' },
    { word: 'SPAR', make: sparPanel },
    { word: 'TRADE', clip: 'post', clipIn: 0.2, crop: [0.5, 0.5, 1.1] },
    { word: 'RAID', clip: 'mp-boss', clipIn: 0.8, crop: [0.5, 0.45, 1.2] },
];

/**
 * The intro's inserts, over whichever town runs underneath (this file's, and
 * square v5's in variants/town-v5.js): eight notices on the half-beats from
 * 9.57 (all up by 11.28), back into the town's own Job Board on the 12.01 beat.
 */
export function finalInserts() {
    const beats = Array.from({ length: 8 }, (_, i) => 9.57 + (i * BEAT) / 2);
    return [
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.95, end: 7.07 }),
        rayquaza({ at: 6.95, strike: 7.32, end: 7.95 }),
        makeCards({ at: 9.15, end: 12.62, beats, exit: 12.01, notices: NOTICES, settle: true }),
        makeMagma({ at: 7.88, roar: 8.11, out: 9.2, end: 9.75 }),
    ];
}

export function intro(M) {
    return makeIntro(M, { plan: PLAN, inserts: finalInserts() });
}

export function title(M) {
    return makeTitle(M, { crowd: CROWD });
}

export const wordmark = mark;
