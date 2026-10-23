/**
 * The title screen on Pokémon Square v5 (2026-10-23): cut `v-town-v5-title`.
 * The shipped loop's night, wordmark and crowd (v-town-final-title), on the
 * square the game draws now — see variants/town-v5/core.js. There is no
 * intro on v5 yet; `intro` is the shipped one, so `v-town-v5` is not a cut.
 */

import { makeTitleV5 } from './town-v5/core.js';
import { makeCrowd } from './town-r3/crowd.js';
import * as V5_CAST from './town-v5/crowd-data.js';
import { wordmark as mark } from './town-r3/core.js';

export { intro } from './town-final.js';

export function title(M) {
    return makeTitleV5(M, { crowd: makeCrowd(V5_CAST) });
}

export const wordmark = mark;
