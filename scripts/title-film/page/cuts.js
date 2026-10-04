/**
 * The two cuts, as timelines of scenes (scenes.js) on their songs' beats.
 *
 * intro — Blue Rescue Team 1-1-intro, 19.0 s. The grid (measured, see
 *   README): beats every 0.488 s from 0.02 to 7.82; one silence 7.9–8.0;
 *   the downbeat 8.11, then every 0.483 s; final chord 15.84, let go 17.25.
 *   The owner's pacing rule holds: no shot under two seconds (a boss roar
 *   may take one) — things move on the beat INSIDE shots instead.
 *
 * trailer — Explorers of Sky "Exploration Team Theme", 130 bpm (beat
 *   0.4615 s, bar 1.846 s), spliced to 65.2 s; sections at 14.78, 29.55,
 *   44.32; the big hit at 48.94; final chord ~62.6.
 */

import { dungeons, features, legends, logo, roar, together, town, wipe, wish } from './scenes.js';
import { districts, endcard, panels, partner, pit, quiz, stats } from './scenes2.js';
import { portraitUrls, spriteUrls } from './kit.js';
import { cardArt } from './art.js';

/** Attach scene-edge camera moves (engine.js Film.punch). */
const fx = (scene, opts) => Object.assign(scene, opts);

const PLAYERS = [
    { name: 'Volt', species: 'Pikachu', color: '#ffe066' },
    { name: 'Ember', species: 'Charmander', color: '#ff9a6b' },
    { name: 'Tide', species: 'Squirtle', color: '#8fd3ff' },
    { name: 'Bloom', species: 'Bulbasaur', color: '#9dee8f' },
];

function preloadFor(M) {
    return [
        ...spriteUrls(M, ['Pikachu', 'Squirtle', 'Charmander', 'Bulbasaur', 'Kecleon', 'Persian', 'Kangaskhan', 'Ampharos', 'Xatu', 'Chimecho', 'Chansey', 'Pelipper', 'Spinda', 'Bellossom', 'Whiscash', 'Marowak', 'Meowth']),
        ...portraitUrls(M, M.dungeons.map(d => d.boss)),
        ...portraitUrls(M, ['Kecleon', 'Persian', 'Ampharos', 'Kangaskhan', 'Xatu'], 'Happy'),
        ...portraitUrls(M, ['Rayquaza', 'Groudon', 'Dialga', 'Mewtwo'], 'Shouting'),
        ...Object.values(M.maps),
        ...M.items,
    ];
}

export const CUTS = {
    intro(M) {
        const scenes = [
            wish(M, {
                at: 0,
                end: 3.3,
                land: 1.0,
                lines: [
                    { text: 'SOMEBODY WISHED.', in: 1.0, out: 1.82, y: 540 },
                    { text: 'YOU ANSWERED.', in: 1.97, out: 2.72, y: 540, gold: true, style: 'slam', outStyle: 'zoom' },
                ],
            }),
            wipe({ at: 2.6, mid: 2.95, end: 3.35 }),
            fx(town(M, {
                at: 2.95,
                end: 4.9,
                from: [360, 300],
                to: [560, 350],
                scale: 2.7,
                place: { text: 'POKéMON SQUARE', in: 3.05, out: 4.75 },
                callouts: [
                    { key: 'shop', at: 3.43, dy: -190, dx: -30 },
                    { key: 'guild', at: 3.92, dy: 170, dx: 40 },
                    { key: 'bank', at: 4.41, dy: -180, dx: 30 },
                ],
            }), { punchOut: 1.6 }),
            fx(dungeons(M, { at: 4.9, end: 8.11, countFrom: 4.9, countTo: 6.8, slam: 6.85, mosaic: 7.34, inhale: 7.82 }), { punchIn: 1.4 }),
            fx(roar(M, { at: 8.11, end: 9.56, clip: 'boss-sky-tower', clipIn: 0.15, boss: 'Rayquaza', place: 'SKY TOWER - BOSS 1 OF 104', slam: 8.11 }), { punchIn: 1.5, punchOut: 1.35 }),
            fx(together(M, {
                at: 9.56,
                end: 12.21,
                players: PLAYERS,
                meet: 10.53,
                wordAt: 11.01,
                floor: 'MtThunder',
                chip: 'UP TO 8 PLAYERS, ONE FLOOR',
            }), { punchIn: 1.3, punchOut: 1.4 }),
            fx(features(M, {
                at: 12.21,
                end: 15.84,
                scatter: 15.6,
                cards: [
                    { word: 'EXPLORE', clip: 'dungeon-stormy-sea', clipIn: 0.6, at: 12.21 },
                    { word: 'FISH', clip: 'fishing', clipIn: 0.8, at: 12.46 },
                    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, at: 12.94 },
                    { word: 'BUILD', clip: 'home', clipIn: 0.4, at: 13.42 },
                    { word: 'COOK', art: cardArt.cook, at: 13.91, color: '#ffd54f' },
                    { word: 'SPAR', clip: 'dojo', clipIn: 1.2, at: 14.39 },
                    { word: 'TRADE', clip: 'post', clipIn: 0.2, at: 14.87 },
                ],
            }), { punchIn: 0.7 }),
            logo(M, { at: 15.84, end: 19.0, build: 15.84, x: 960, y: 400, s: 1, ground: true, tagline: { text: 'NO ONE IS GONE WHO IS STILL CALLED FOR.', in: 16.05, stagger: 0.022 } }),
        ];
        const impacts = [
            { t: 1.0, amp: 10, flash: 0.7 },
            { t: 4.9, amp: 8, flash: 0.5 },
            { t: 6.85, amp: 26, flash: 0.35 },
            { t: 8.11, amp: 34, flash: 0.9, decay: 5 },
            { t: 11.01, amp: 18, flash: 0.3 },
            { t: 15.84, amp: 22, flash: 1, flashDur: 0.4 },
        ];
        return { scenes, impacts, preload: preloadFor(M) };
    },

    trailer(M) {
        // 130 bpm: beat 0.4615, bar 1.846, downbeats at 0.015 + 1.846n.
        const bar = n => +(0.015 + 1.846 * n).toFixed(3);
        const beat = n => +(0.015 + 0.4615 * n).toFixed(3);
        const N = M.numbers;
        const scenes = [
            // I. The wish (bars 0–3)
            wish(M, {
                at: 0,
                end: bar(3) + 0.3,
                land: bar(1),
                lines: [
                    { text: 'SOMEBODY WISHED.', in: bar(1), out: bar(2) - 0.2, y: 540 },
                    { text: 'AND YOU ANSWERED.', in: bar(2), out: bar(3) - 0.25, y: 540, gold: true, style: 'slam', outStyle: 'zoom' },
                ],
                sub: { text: 'A MULTIPLAYER MYSTERY DUNGEON', in: bar(2) + 0.5, out: bar(3) - 0.25, y: 700 },
            }),
            // II. Who will you be? (bars 3–6)
            fx(quiz(M, {
                at: bar(3),
                end: bar(6),
                beats: Array.from({ length: 10 }, (_, i) => beat(12 + i)),
                land: bar(5) + 0.9,
                lines: [
                    { text: 'WHO WILL YOU BE?', in: bar(3) + 0.1, out: bar(6) - 0.2, y: 130 },
                ],
            }), { punchIn: 1.4, punchOut: 1.3 }),
            // III. The partner's wish (bars 6–8)
            fx(partner(M, {
                at: bar(6),
                end: bar(8),
                painting: '/cache/cdn/feature/main-menu/6.png',
                who: 'Squirtle',
                emotion: 'Teary-Eyed',
                speaker: 'Your partner',
                text: 'Please. Somebody.\nRemember with me.',
                textIn: bar(6) + 0.3,
            }), { punchIn: 1.15 }),
            // IV. The town (bars 8–11), then the districts (bars 11–13)
            wipe({ at: bar(8) - 0.35, mid: bar(8), end: bar(8) + 0.4 }),
            fx(town(M, {
                at: bar(8),
                end: bar(11),
                from: [300, 280],
                to: [640, 360],
                scale: 2.6,
                push: 1.12,
                place: { text: 'POKéMON SQUARE', in: bar(8) + 0.2, out: bar(11) - 0.2 },
                callouts: [
                    { key: 'shop', at: beat(34), out: beat(38), dy: -190, dx: -30 },
                    { key: 'party', at: beat(36), out: beat(40), dy: 200, dx: 0 },
                    { key: 'guild', at: beat(38), out: beat(42), dy: 180, dx: 40 },
                    { key: 'bank', at: beat(40), out: beat(43), dy: -180, dx: 30 },
                    { key: 'team', at: beat(42), dy: 200, dx: 30 },
                ],
            }), { punchOut: 1.5 }),
            fx(districts(M, {
                at: bar(11),
                end: bar(13),
                title: { text: 'A TOWN THAT REMEMBERS', in: bar(11) + 0.1, out: bar(13) - 0.2 },
                cards: [
                    { map: 'feature/district/north-v3.png', name: 'GUILD GROUNDS', at: bar(11) },
                    { map: 'feature/district/south.png', name: 'THE LANDING', at: bar(11) + 0.46 },
                    { map: 'feature/district/canyon.png', name: 'THE WEST ROAD', at: bar(11) + 0.92 },
                    { map: 'feature/district/forest.png', name: 'YOUR OWN PLOT', at: bar(11) + 1.38 },
                    { map: 'feature/district/peak.png', name: 'FRIEND AREAS', at: bar(12) },
                ],
            }), { punchIn: 1.3, punchOut: 1.5 }),
            // V. 104 dungeons (bars 13–16)
            fx(dungeons(M, { at: bar(13), end: bar(16), countFrom: bar(13), countTo: bar(14) + 1.0, slam: bar(14) + 1.39, mosaic: bar(15), inhale: bar(16) - 0.3, chip: 'A NEW FLOOR EVERY TIME' }), { punchIn: 1.4 }),
            // VI. Explore (bars 16–18), the numbers (bars 18–20)
            fx(panels(M, {
                at: bar(16),
                end: bar(18),
                shots: [
                    { clip: 'dungeon-mt-thunder', clipIn: 0.4, at: bar(16), caption: 'MONSTER HOUSES' },
                    { clip: 'dungeon-wish-cave', clipIn: 0.5, at: bar(16) + 1.2, caption: 'WILD TEAMMATES' },
                    { clip: 'dungeon-stormy-sea', clipIn: 0.5, at: bar(17) + 0.5, caption: 'WEATHER & TRAPS', out: bar(18) },
                ],
            }), { punchIn: 1.3, punchOut: 1.3 }),
            fx(stats(M, {
                at: bar(18),
                end: bar(20),
                stats: [
                    { kind: 'moves', at: bar(18), value: N.moves, label: 'MOVES' },
                    { kind: 'items', at: bar(18) + 1.23, value: N.items, label: 'ITEMS' },
                    { kind: 'iq', at: bar(19) + 0.62, value: N.iqSkills, label: 'IQ SKILLS' },
                ],
            }), { punchIn: 1.3, punchOut: 1.4 }),
            // VII. Legends (bars 20–24)
            fx(roar(M, { at: bar(20), end: bar(21), clip: 'boss-sky-tower', clipIn: 0.1, boss: 'Rayquaza', place: 'SKY TOWER', slam: bar(20) }), { punchIn: 1.5, punchOut: 1.3 }),
            fx(roar(M, { at: bar(21), end: bar(22), clip: 'boss-magma-cavern', clipIn: 0.1, boss: 'Groudon', place: 'MAGMA CAVERN', slam: bar(21), tint: 'rgba(120,20,10,0.5)' }), { punchIn: 1.5, punchOut: 1.3 }),
            fx(legends(M, { at: bar(22), end: bar(23), slam: bar(22) + 0.46, spread: 0.03 }), { punchIn: 1.4, punchOut: 1.3 }),
            fx(pit(M, { at: bar(23), end: bar(24), shiny: 'Rayquaza' }), { punchIn: 0.6, punchOut: 1.6 }),
            // VIII. Together — the build, and the hit (48.94)
            fx(together(M, {
                at: bar(24),
                end: bar(28),
                players: PLAYERS,
                meet: bar(25) + 0.4,
                wordAt: 48.94,
                floor: 'MtThunder',
                chip: 'UP TO 8 PLAYERS, ONE FLOOR',
                panel: { clip: 'mp-dungeon', in: bar(27), clipIn: 0.9 },
            }), { punchIn: 1.2, punchOut: 1.4 }),
            // IX. Everything else (bars 28–32)
            fx(features(M, {
                at: bar(28),
                end: bar(32),
                scatter: bar(32) - 0.3,
                cards: [
                    { word: 'EXPLORE', clip: 'dungeon-stormy-sea', clipIn: 0.6, at: bar(28) },
                    { word: 'FISH', clip: 'fishing', clipIn: 0.8, at: beat(114) },
                    { word: 'DANCE', clip: 'stadium', clipIn: 6.4, at: beat(116) },
                    { word: 'BUILD', clip: 'home', clipIn: 0.4, at: beat(118) },
                    { word: 'COOK', art: cardArt.cook, at: beat(120), color: '#ffd54f' },
                    { word: 'SPAR', clip: 'dojo', clipIn: 1.2, at: beat(122) },
                    { word: 'TRADE', clip: 'post', clipIn: 0.2, at: beat(124) },
                    { word: 'PLAY', clip: 'casino', clipIn: 0.4, at: beat(126) },
                ],
            }), { punchIn: 0.7 }),
            // X. The mark, and where to play
            logo(M, { at: bar(32), end: 65.2, build: bar(32), x: 960, y: 380, s: 1.0, tagline: { text: 'NO ONE IS GONE WHO IS STILL CALLED FOR.', in: bar(32) + 0.8 } }),
            endcard(M, { at: bar(33) + 0.4, end: 65.2, cta: 'PLAY FREE IN YOUR BROWSER', url: 'PMD-ONLINE.COM', legal: 'A FAN PROJECT. POKéMON IS (C) NINTENDO / CREATURES / GAME FREAK.' }),
        ];
        const impacts = [
            { t: bar(1), amp: 10, flash: 0.7 },
            { t: bar(2), amp: 14, flash: 0.3 },
            { t: bar(5) + 0.9, amp: 14, flash: 0.4 },
            { t: bar(13), amp: 8, flash: 0.4 },
            { t: bar(14) + 1.39, amp: 26, flash: 0.35 },
            { t: bar(20), amp: 34, flash: 0.9, decay: 5 },
            { t: bar(21), amp: 34, flash: 0.9, decay: 5 },
            { t: bar(22) + 0.46, amp: 18, flash: 0.4 },
            { t: 48.94, amp: 40, flash: 1, decay: 4, flashDur: 0.4 },
            { t: bar(32), amp: 22, flash: 1, flashDur: 0.4 },
        ];
        return { scenes, impacts, preload: preloadFor(M) };
    },
};
