/**
 * Round 3, base: the town-diorama with the owner's 2026-10-02 fixes and
 * nothing inserted (dusk earlier, Ampharos lit at dusk, soft window rims,
 * matched loudness). The title is the round-3 looping title with the crowd.
 * See variants/town-r3/core.js.
 */

import { DEFAULT_PLAN, makeIntro, makeTitle, wordmark as mark } from './town-r3/core.js';
import { CROWD } from './town-r3/crowd.js';

export function intro(M) {
    return makeIntro(M, { plan: DEFAULT_PLAN });
}

export function title(M) {
    return makeTitle(M, { plan: DEFAULT_PLAN, crowd: CROWD });
}

export const wordmark = mark;
