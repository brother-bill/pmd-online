/**
 * Kyogre in Stormy Sea's boss room (owner 2026-11-23: "can't we see them in
 * their specific water dungeon boss room thats animated instead of this
 * water cutscene"). The chamber, camera and tile animation are Groudon's
 * (town-r3/magma.js) on the Stormy Sea tileset, so the water is the
 * dungeon's own, animated at the game's rate, with a cold light in place of
 * the heat. It dissolves in over Groudon's shot.
 */

import { makeMagma } from '../town-r3/magma.js';

export const STORMY_SEA_LOOK = {
    id: 'stormy-sea',
    tileset: 'StormySea1',
    boss: 'Kyogre',
    bossAnim: 'Shoot',
    shade: [[58, 74, 104], [96, 124, 160]],
    pool: ['214,238,255', '150,205,255', '110,170,255'],
    glow: ['90,170,255', '40,110,255'],
    rim: ['170,225,255', '70,150,255'],
    walkers: 'brightness(0.92) saturate(1.1) drop-shadow(0 -3px 6px rgba(120,200,255,0.6))',
    ember: [200, 225, 20, 255],
    wash: '#BFE2FF',
    fromBlack: false,
    fadeIn: 0.25,
};

export function makeStormySea({ at, roar, out, end }) {
    return makeMagma({ at, roar, out, end, look: STORMY_SEA_LOOK });
}
