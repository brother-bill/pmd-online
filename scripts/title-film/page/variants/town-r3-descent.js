/**
 * Round 3, descent: the town until the song's silence (7.9), then down into
 * Magma Cavern — Groudon roars on the 8.11 downbeat over the dungeon's own
 * animated lava — and the heat washes out into the town at dusk, where the
 * lights come on. Round 2's descent, its best beat, fast.
 */

import { makeIntro, makeTitle, wordmark as mark } from './town-r3/core.js';
import { makeMagma } from './town-r3/magma.js';
import { CROWD } from './town-r3/crowd.js';

export const PLAN = {
    dusk: [9.6, 13.0],
    amph: 12.46,
    build: [12.94, 13.42, 13.91, 14.15, 14.39, 14.87, 15.36],
};

export function intro(M) {
    return makeIntro(M, { plan: PLAN, inserts: [makeMagma({ at: 7.88, roar: 8.11, out: 10.75, end: 11.6 })] });
}

export function title(M) {
    return makeTitle(M, { plan: PLAN, crowd: CROWD });
}

export const wordmark = mark;
