/**
 * Round 3, cards: the town until the letter is pinned (8.46), then the Job
 * Board fills the frame and eight notices pin onto it, one per beat from
 * 9.08 — the afternoon passes behind them — and a gust clears them at 12.62,
 * handing back to the town at dusk just before Ampharos lights his lamp.
 */

import { makeIntro, makeTitle, wordmark as mark } from './town-r3/core.js';
import { makeCards } from './town-r3/cards.js';
import { CROWD } from './town-r3/crowd.js';

const BEAT = 0.4875;
export const PLAN = {
    dusk: [10.2, 13.8],
    amph: 13.42,
    build: [13.91, 14.15, 14.39, 14.63, 14.87, 15.12, 15.36],
};

export function intro(M) {
    const beats = Array.from({ length: 8 }, (_, i) => 9.08 + i * BEAT);
    return makeIntro(M, { plan: PLAN, inserts: [makeCards({ at: 8.5, end: 13.45, beats, exit: 12.62 })] });
}

export function title(M) {
    return makeTitle(M, { plan: PLAN, crowd: CROWD });
}

export const wordmark = mark;
