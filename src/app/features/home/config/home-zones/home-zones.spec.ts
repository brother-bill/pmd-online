import { describe, expect, it } from 'vitest';
import { PLOT_LIGHTING } from '../../scenes/plot-lighting';
import { HOME_ZONES, HOME_ZONE_IDS } from '../../../../shared/config/terrain-registry';
import { CORE } from './core';
import { HOME_ZONE_ROWS } from './index';

/**
 * The split into per-batch modules (#2613) changed no home.
 *
 * Before it, `HOME_ZONE_IDS`, `HOME_ZONE_METADATA` and `PLOT_LIGHTING`'s home
 * rows were three hand-kept tables in two files. They are derived from
 * `home-zones/` now, and the values below are those three tables as they
 * stood on 2026-10-16 — so the move is proved verbatim: the same twenty
 * homes, in the same order, with the same arrival, water and lighting. A
 * batch appends AFTER them and never edits this list.
 */
const BEFORE = [
    ['safari', false, { x: 440, y: 260 }, 480, 336],
    ['beau-plains', false, { x: 432, y: 232 }, 480, 311],
    ['darkness-ridge', false, { x: 408, y: 88 }, 456, 312],
    ['dragon-cave', false, { x: 368, y: 272 }, 456, 312],
    ['energetic-forest', false, { x: 316, y: 216 }, 480, 336],
    ['mt-cleft', false, { x: 400, y: 96 }, 480, 336],
    ['mt-deepgreen', false, { x: 344, y: 272 }, 504, 336],
    ['mt-discipline', false, { x: 384, y: 192 }, 476, 334],
    ['overgrown-forest', false, { x: 312, y: 216 }, 480, 312],
    ['peanut-swamp', true, { x: 296, y: 208 }, 528, 336],
    ['rub-a-dub-river', true, { x: 264, y: 296 }, 480, 336],
    ['scorched-plains', false, { x: 408, y: 216 }, 456, 336],
    ['transform-forest', false, { x: 282, y: 224 }, 460, 309],
    ['turtleshell-pond', true, { x: 448, y: 312 }, 480, 336],
    ['frigid-cavern', false, { x: 432, y: 160 }, 480, 360],
    ['poison-swamp', false, { x: 368, y: 192 }, 456, 336],
    ['flyaway-forest', false, { x: 304, y: 184 }, 456, 312],
    ['sky-blue-plains', false, { x: 360, y: 220 }, 456, 336],
    ['boulder-cave', false, { x: 304, y: 328 }, 504, 360],
    ['magnetic-quarry', false, { x: 384, y: 200 }, 480, 240],
] as const;

describe('home zones after the per-batch split (#2613)', () => {
    it('keeps the twenty core homes first, in their order', () => {
        const ids = BEFORE.map(([id]) => id);
        expect(CORE.offered.map(row => row.id)).toEqual(ids);
        expect(HOME_ZONE_IDS.slice(0, ids.length)).toEqual(ids);
        expect(HOME_ZONE_ROWS.map(row => row.id)).toEqual([...HOME_ZONE_IDS]);
        expect(Object.isFrozen(HOME_ZONE_IDS)).toBe(true);
    });

    it.each(BEFORE)('%s: same arrival, water and lighting as before', (id, water, spawn, width, height) => {
        const terrain = HOME_ZONES.find(row => row.id === id)!;
        expect(terrain.water).toBe(water);
        expect(terrain.descriptor.spawnDefault).toEqual(spawn);
        expect(PLOT_LIGHTING[id]).toEqual({ width, height, openings: [], pools: [], buildingShadows: [] });
    });

    it('lights every home zone from its own row and nothing else', () => {
        for (const row of HOME_ZONE_ROWS) {
            expect(PLOT_LIGHTING[row.id]).toEqual({
                width: row.width, height: row.height, openings: [], pools: [], buildingShadows: [],
            });
        }
    });
});
