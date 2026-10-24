/**
 * Pokémon Square v5: the title loop (cut `v-town-v5-title`, 2026-10-23) and
 * the intro that hands over to it (cut `v-town-v5`, 2026-10-24).
 *
 *   intro  the shipped intro's edit and inserts (town-final.js) over the v5
 *          town at dusk turning to night — variants/town-v5/intro.js
 *   title  the shipped loop's night, wordmark and crowd on v5 —
 *          variants/town-v5/core.js
 */

import { makeTitleV5 } from './town-v5/core.js';
import { makeIntroV5 } from './town-v5/intro.js';
import { makeCrowd } from './town-r3/crowd.js';
import * as V5_CAST from './town-v5/crowd-data.js';
import { wordmark as mark } from './town-r3/core.js';
import { finalInserts } from './town-final.js';

export function intro(M) {
    return makeIntroV5(M, { inserts: finalInserts() });
}

export function title(M) {
    return makeTitleV5(M, { crowd: makeCrowd(V5_CAST) });
}

export const wordmark = mark;
