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

import { ease } from '../engine.js';
import { makeIntroV5 } from './town-v5/intro.js';
import { wordmark as mark } from './town-r3/core.js';
import { bidoof, hundred } from './town-r3/final.js';
import { caption, shot } from './town-v7/shot.js';
import { bossShot } from './town-v9/boss.js';
export { title } from './town-v6.js';

/** Where the party clip is cut in (s): set from the take, on a turn where the four are moving. */
const PARTY_IN = 1.25;
/** The song's last note, a single bell: the lamp-dot lights on it (owner 2026-11-27), not on the 15.84 chord. */
const LAST_NOTE = 17.32;
/** The town comes back under the pond's dissolve (from ~11.9): the pan west starts there, already moving. */
const PAN = { from: 11.85, ease: ease.outSine };

export function v9Inserts() {
    return [
        shot({ id: 'camp3d', at: 1.46, end: 2.5, clip: 'camp3d', clipIn: 0.25, rate: 0.8, from: [0.5, 0.52, 1.0], to: [0.5, 0.5, 1.08], fadeIn: 0.25 }),
        // Owner 2026-11-27: the house interior is out; the café takes its place after the camp, and the three
        // long notes (9.10, 10.07, 11.05) each carry one scene: the party, the Stadium, the pond.
        // The café holds under the count's half-second fade (to 3.8), so the town never shows between them.
        shot({ id: 'cafe', at: 2.44, end: 3.82, clip: 'cafe', clipIn: 1.1, from: [0.5, 0.53, 1.22], to: [0.5, 0.53, 1.28], fadeIn: 0.25 }),
        hundred({ at: 3.3, glyphsAt: 3.9, zoomAt: 5.36, end: 5.9 }),
        bidoof({ at: 5.85, whip: 6.9, end: 7.02 }),
        bossShot({ id: 'sky-tower', at: 6.95, end: 7.68, clip: 'boss-sky-tower', clipIn: 0.9, from: [0.5, 0.44, 1.5], to: [0.5, 0.44, 1.54], fadeIn: 0.1, fx: 'storm', boss: [0.5, 0.28], hit: 7.14 }),
        bossShot({ id: 'magma-cavern', at: 7.63, end: 8.16, clip: 'boss-magma-cavern', clipIn: 1.0, from: [0.5, 0.4, 1.82], to: [0.5, 0.4, 1.88], fx: 'magma', boss: [0.5, 0.25], hit: 7.66 }),
        bossShot({ id: 'stormy-sea', at: 8.11, end: 9.14, clip: 'boss-stormy-sea', clipIn: 0.4, from: [0.5, 0.44, 1.6], to: [0.5, 0.435, 1.66], fx: 'sea', boss: [0.5, 0.24], hit: 8.2 }),
        caption({ id: 'every-generation', at: 6.95, end: 9.0, text: 'Pokémon from every generation', top: 610 }),
        // Owner 2026-11-27: the party and the Stadium a little shorter (1.25 beats each), the time given to the café
        // (1.5 beats) and the pond (from the 11.05 note), and the town back a touch sooner.
        shot({ id: 'party', at: 9.09, end: 10.12, clip: 'mp-dungeon', clipIn: PARTY_IN - 0.2, from: [0.42, 0.38, 1.42], to: [0.42, 0.38, 1.5], fadeIn: 0.1, caption: 'Play with your friends' }),
        shot({ id: 'stadium', at: 10.07, end: 11.1, clip: 'stadium', clipIn: 5.8, from: [0.5, 0.52, 1.22], to: [0.5, 0.52, 1.3], fadeIn: 0.08 }),
        shot({ id: 'pond', at: 11.05, end: 12.2, clip: 'fishing', clipIn: 3.3, from: [0.5, 0.52, 1.14], to: [0.5, 0.52, 1.19], fadeIn: 0.08, fadeOut: 0.32 }),
    ];
}

export function intro(M) {
    return makeIntroV5(M, { inserts: v9Inserts(), pan: PAN, dotAt: LAST_NOTE });
}

export const wordmark = mark;
