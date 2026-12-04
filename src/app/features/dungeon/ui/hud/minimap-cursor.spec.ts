import { describe, expect, it } from 'vitest';
import { MAP_CURSOR_KEYS, mapCursorOffset, mapTileAt, stepMapCursor } from './minimap-cursor';

/**
 * The minimap's walk-to cursor (owner 2026-12-04): the arrows or the d-pad
 * step it over the explored map, and a press maps a screen point to a tile.
 */

const bounds = { wide: 20, high: 10 };
/** Two explored strips on row 4: x 2-6 and x 12-15, nothing between. */
const known = (x: number, y: number) => y === 4 && ((x >= 2 && x <= 6) || (x >= 12 && x <= 15));

describe('stepMapCursor', () => {
    it('steps one tile onto explored ground', () => {
        expect(stepMapCursor({ x: 3, y: 4 }, 1, 0, known, bounds)).toEqual({ x: 4, y: 4 });
        expect(stepMapCursor({ x: 3, y: 4 }, -1, 0, known, bounds)).toEqual({ x: 2, y: 4 });
    });

    it('skips the unexplored between two known areas', () => {
        expect(stepMapCursor({ x: 6, y: 4 }, 1, 0, known, bounds)).toEqual({ x: 12, y: 4 });
        expect(stepMapCursor({ x: 12, y: 4 }, -1, 0, known, bounds)).toEqual({ x: 6, y: 4 });
    });

    it('stays put when nothing known lies that way, or at the edge of the map', () => {
        expect(stepMapCursor({ x: 15, y: 4 }, 1, 0, known, bounds)).toEqual({ x: 15, y: 4 });
        expect(stepMapCursor({ x: 3, y: 4 }, 0, -1, known, bounds)).toEqual({ x: 3, y: 4 });
        const everywhere = () => true;
        expect(stepMapCursor({ x: 19, y: 9 }, 1, 0, everywhere, bounds)).toEqual({ x: 19, y: 9 });
        expect(stepMapCursor({ x: 0, y: 0 }, 0, -1, everywhere, bounds)).toEqual({ x: 0, y: 0 });
    });

    it('takes the four arrow keys, and nothing else', () => {
        expect(Object.keys(MAP_CURSOR_KEYS).sort()).toEqual(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp']);
        expect(MAP_CURSOR_KEYS['ArrowUp']).toEqual({ dx: 0, dy: -1 });
        expect(MAP_CURSOR_KEYS['ArrowRight']).toEqual({ dx: 1, dy: 0 });
    });
});

describe('mapTileAt', () => {
    const bitmap = { width: 120, height: 60 };

    it('maps a press on a canvas drawn at its bitmap size', () => {
        const rect = { left: 100, top: 50, width: 120, height: 60 };
        expect(mapTileAt(100, 50, rect, bitmap, 6, bounds)).toEqual({ x: 0, y: 0 });
        expect(mapTileAt(100 + 6 * 7 + 3, 50 + 6 * 4 + 5, rect, bitmap, 6, bounds)).toEqual({ x: 7, y: 4 });
    });

    it('maps a press on a canvas the CSS has scaled (the small map, the HUD scale)', () => {
        const rect = { left: 0, top: 0, width: 60, height: 30 };
        // Half size on screen: a tile is 3 screen px.
        expect(mapTileAt(3 * 7 + 1, 3 * 4 + 1, rect, bitmap, 6, bounds)).toEqual({ x: 7, y: 4 });
    });

    it('clamps a press on the plate round the canvas to the nearest edge tile', () => {
        const rect = { left: 100, top: 50, width: 120, height: 60 };
        expect(mapTileAt(90, 40, rect, bitmap, 6, bounds)).toEqual({ x: 0, y: 0 });
        expect(mapTileAt(400, 400, rect, bitmap, 6, bounds)).toEqual({ x: 19, y: 9 });
    });

    it('answers nothing for a canvas with no box (not laid out yet)', () => {
        expect(mapTileAt(5, 5, { left: 0, top: 0, width: 0, height: 0 }, bitmap, 6, bounds)).toBeNull();
    });
});

describe('mapCursorOffset', () => {
    it('counts east and south as positive', () => {
        expect(mapCursorOffset({ x: 5, y: 5 }, { x: 8, y: 3 })).toEqual({ east: 3, south: -2 });
    });
});
