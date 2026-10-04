/**
 * Round 3, full: everything the owner asked for in 19 s. The town wakes
 * (0–3.4), the Job Board fills the frame and eight notices pin onto it, one
 * per beat (3.90–7.31), the song's silence drops us into Magma Cavern for
 * Groudon's roar on the 8.11 downbeat, and the heat washes out into the town
 * at dusk, where Ampharos and then the houses light up for the wordmark.
 */

import { makeIntro, makeTitle, wordmark as mark } from './town-r3/core.js';
import { makeCards } from './town-r3/cards.js';
import { makeMagma } from './town-r3/magma.js';
import { CROWD } from './town-r3/crowd.js';

const BEAT = 0.4875;
export const PLAN = {
    dusk: [9.6, 13.0],
    amph: 12.46,
    build: [12.94, 13.42, 13.91, 14.15, 14.39, 14.87, 15.36],
};

export function intro(M) {
    const beats = Array.from({ length: 8 }, (_, i) => 3.9 + i * BEAT);
    return makeIntro(M, {
        plan: PLAN,
        inserts: [makeCards({ at: 3.35, end: 8.0, beats, exit: null }), makeMagma({ at: 7.88, roar: 8.11, out: 10.75, end: 11.6 })],
    });
}

export function title(M) {
    return makeTitle(M, { plan: PLAN, crowd: CROWD });
}

export const wordmark = mark;
