/**
 * The intro, review cut `v-town-v9` (owner 2026-11-23, after v8).
 *
 * What changed from v8:
 *   - the three legendaries go by faster and with their weather back
 *     (`town-v9/boss.js`): Rayquaza's lightning on the 7.14 note, Groudon's
 *     roar a beat later, Kyogre's surge on the 8.14 note. Each room is
 *     framed inside its drawn walls, so no fill tiles show;
 *   - the time that frees goes to play: a party on a dungeon floor from the
 *     9.10 note, Stadium Rave from 10.07, the café, then Whiscash Pond from
 *     11.05 into the evening town.
 *
 * The camp and room shots are placeholders for the owner's pick from the
 * preview stills; the song and its grid are unchanged (long notes at 7.14,
 * 8.14, 9.10, 10.07 and 11.05, a beat every 0.4875 s, the build from 12.94).
 */

import { makeIntroV5 } from './town-v5/intro.js';
import { wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred } from './town-r3/final.js';
import { shot } from './town-v7/shot.js';
import { bossShot } from './town-v9/boss.js';
export { title } from './town-v6.js';

const BEAT = 0.4875;

export function v9Inserts() {
    return [
        shot({ id: 'camp3d', at: 1.46, end: 2.5, clip: 'camp3d', clipIn: 0.3, from: [0.5, 0.52, 1.0], to: [0.5, 0.5, 1.08], fadeIn: 0.25 }),
        shot({ id: 'home3d', at: 2.44, end: 3.8, clip: 'home', clipIn: 0.4, from: [0.47, 0.52, 1.4], to: [0.47, 0.51, 1.5] }),
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.9, end: 7.02 }),
        bossShot({ id: 'sky-tower', at: 6.95, end: 7.68, clip: 'boss-sky-tower', clipIn: 0.9, from: [0.5, 0.44, 1.56], to: [0.5, 0.44, 1.6], fadeIn: 0.1, fx: 'storm', boss: [0.5, 0.27], hit: 7.14 }),
        bossShot({ id: 'magma-cavern', at: 7.63, end: 8.16, clip: 'boss-magma-cavern', clipIn: 1.0, from: [0.5, 0.4, 1.82], to: [0.5, 0.4, 1.88], fx: 'magma', boss: [0.5, 0.21], hit: 7.66 }),
        bossShot({ id: 'stormy-sea', at: 8.11, end: 9.14, clip: 'boss-stormy-sea', clipIn: 0.4, from: [0.472, 0.45, 1.6], to: [0.472, 0.445, 1.66], fx: 'sea', boss: [0.455, 0.25], hit: 8.2 }),
        shot({ id: 'party', at: 9.09, end: 10.12, clip: 'mp-dungeon', clipIn: 2.5, from: [0.47, 0.43, 1.6], to: [0.47, 0.43, 1.72], fadeIn: 0.1 }),
        shot({ id: 'stadium', at: 10.07, end: 11.1, clip: 'stadium', clipIn: 6.0, from: [0.5, 0.52, 1.22], to: [0.5, 0.52, 1.3], fadeIn: 0.08 }),
        shot({ id: 'cafe', at: 11.05, end: 11.05 + BEAT + 0.05, clip: 'cafe', clipIn: 1.2, from: [0.5, 0.53, 1.22], to: [0.5, 0.53, 1.27], fadeIn: 0.08 }),
        shot({ id: 'pond', at: 11.05 + BEAT, end: 12.3, clip: 'fishing', clipIn: 0.95, rate: 0.55, from: [0.47, 0.66, 1.5], to: [0.47, 0.665, 1.55], fadeIn: 0.08, fadeOut: 0.32 }),
    ];
}

export function intro(M) {
    return makeIntroV5(M, { inserts: v9Inserts() });
}

export const wordmark = mark;
