import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { HOME_STYLE_LIST, roomSurfaces } from '../../config/home-style.config';
import type { SwatchRef } from '../../config/swatch-registry';
import { CELL_PX } from './furniture-draw';
import { EXTERIOR_ID } from './placement';
import { isOutdoorRoom, yardGroundCut, yardMarginBands, yardPaneRect } from './yard-ground';

/**
 * The yard is outdoors (owner playtest 2026-10-07: "is the yard supposed to
 * have the same tiling as the room?"). The pure half: which rooms are the
 * yard, that no interior surface ever resolves for it, and the cut of the
 * camp painting both views draw under it.
 */

const SWATCH: SwatchRef = { tileset: 'StormySea1', variant: '0' };
const MARGIN = BALANCE.homeYard.marginPx;

describe('the yard never resolves an interior surface', () => {
    it.each(HOME_STYLE_LIST.map(style => [style.id, style] as const))('in a %s', (_id, style) => {
        expect(roomSurfaces({ id: EXTERIOR_ID }, style)).toBeNull();
        // A swatch saved on it before the store refused them changes nothing.
        expect(roomSurfaces({ id: EXTERIOR_ID, floor: SWATCH, wallpaper: SWATCH }, style)).toBeNull();
    });

    it('while every room still draws its swatch, or its style', () => {
        const style = HOME_STYLE_LIST[0];
        expect(roomSurfaces({ id: 'main' }, style)).toEqual({ wall: style.wall, floor: style.floor, wallIsFace: true });
        expect(roomSurfaces({ id: 'main', floor: SWATCH }, style)?.floor).toBe(SWATCH);
    });

    it('asks one question: is this the yard', () => {
        expect(isOutdoorRoom({ id: EXTERIOR_ID })).toBe(true);
        expect(isOutdoorRoom({ id: 'main' })).toBe(false);
        expect(isOutdoorRoom({ id: 'tent' })).toBe(false);
    });
});

describe('the cut of the camp painting under the yard', () => {
    it('is the grid grown by the margin, landing round cell (0,0)', () => {
        // The forest's door (228, 204) at tier 1: a 5×5 yard from (180, 156).
        const cut = yardGroundCut({ x: 180, y: 156 }, { w: 5, h: 5 }, { w: 504, h: 552 });
        expect(cut).toEqual({
            region: { x: 180 - MARGIN, y: 156 - MARGIN, w: 5 * CELL_PX + 2 * MARGIN, h: 5 * CELL_PX + 2 * MARGIN },
            at: { x: -MARGIN, y: -MARGIN },
        });
    });

    it('is clamped to the painting, the part off its edge left to generic grass', () => {
        const cut = yardGroundCut({ x: 8, y: 500 }, { w: 5, h: 5 }, { w: 504, h: 552 })!;
        expect(cut.region).toEqual({ x: 0, y: 500 - MARGIN, w: 8 + 5 * CELL_PX + MARGIN, h: 552 - (500 - MARGIN) });
        // …and still lands where that pixel is under the grid.
        expect(cut.at).toEqual({ x: -8, y: -MARGIN });
    });

    it('is null when the yard is not on the painting at all', () => {
        expect(yardGroundCut({ x: 900, y: 900 }, { w: 5, h: 5 }, { w: 504, h: 552 })).toBeNull();
    });

    it('frames the grid with the open plot: the pane, and four bands that dim only the margin', () => {
        const size = { w: 5, h: 5 };
        const pane = yardPaneRect(size);
        expect(pane).toEqual({ x: -MARGIN, y: -MARGIN, w: 80 + 2 * MARGIN, h: 80 + 2 * MARGIN });
        const bands = yardMarginBands(size);
        const area = bands.reduce((sum, band) => sum + band.w * band.h, 0);
        expect(area).toBe(pane.w * pane.h - 80 * 80);
        for (const band of bands) {
            const insideGrid = band.x < 80 && band.x + band.w > 0 && band.y < 80 && band.y + band.h > 0;
            expect(insideGrid, JSON.stringify(band)).toBe(false);
        }
        expect(yardMarginBands(size, 0)).toEqual([]);
    });
});
