import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { HOME_STYLE_LIST, roomSurfaces } from '../../config/home/home-style.config';
import type { SwatchRef } from '../../config/swatch-registry';
import { CELL_PX } from './furniture-draw';
import { EXTERIOR_ID } from '../home-layout/placement';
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
        // A 5×5 yard from (180, 156): the forest's door (228, 204) before the 7×7 default (#4606).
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

    // 13×9 from #4606; 17×17 and 19×19 before any camp sells them (#6142).
    it.each([[13, 9], [17, 17], [19, 19]])('cuts, frames and dims a %i×%i yard by its own width and depth', (cols, rows) => {
        const size = { w: cols, h: rows };
        const [w, h] = [cols * CELL_PX, rows * CELL_PX];
        expect(yardGroundCut({ x: 100, y: 120 }, size, { w: 504, h: 552 })).toEqual({
            region: { x: 100 - MARGIN, y: 120 - MARGIN, w: w + 2 * MARGIN, h: h + 2 * MARGIN },
            at: { x: -MARGIN, y: -MARGIN },
        });
        const pane = yardPaneRect(size);
        expect(pane).toEqual({ x: -MARGIN, y: -MARGIN, w: w + 2 * MARGIN, h: h + 2 * MARGIN });
        const bands = yardMarginBands(size);
        expect(bands.reduce((sum, band) => sum + band.w * band.h, 0)).toBe(pane.w * pane.h - w * h);
        for (const band of bands) {
            const insideGrid = band.x < w && band.x + band.w > 0 && band.y < h && band.y + band.h > 0;
            expect(insideGrid, JSON.stringify(band)).toBe(false);
        }
    });
});

describe('native ground support cuts shared by yard renderers', () => {
    it('keeps native tile phase through all partial edges and the yard translation', async () => {
        const { groundSurfaceTiles, yardGroundSupportTiles } = await import('./yard-ground');
        const support = { x: 152, y: 184, w: 128, h: 144, style: 'wood-deck' as const, sheet: 'Floor_Home_House.None' as const };
        // Crop across all four sides and through the timber repeat, including odd native pixels.
        const cut = { region: { x: 159, y: 191, w: 114, h: 130 }, at: { x: -9, y: -11 } };
        const tiles = yardGroundSupportTiles([support], cut);
        const native = groundSurfaceTiles(support, cut.region);
        expect(tiles.map(tile => tile.source)).toEqual(native.map(tile => tile.source));
        expect(tiles[0]).toEqual({ at: { x: -9, y: -11, w: 17, h: 17 }, source: { x: 7, y: 7, w: 17, h: 17 } });
        expect(tiles.reduce((sum, tile) => sum + tile.at.w * tile.at.h, 0)).toBe(114 * 130);
        for (const [i, tile] of tiles.entries()) {
            expect(tile.at.x - cut.at.x + cut.region.x).toBe(native[i].at.x);
            expect(tile.at.y - cut.at.y + cut.region.y).toBe(native[i].at.y);
        }
        expect(yardGroundSupportTiles([], cut)).toEqual([]);
        expect(yardGroundSupportTiles([support], { ...cut, region: { x: 0, y: 0, w: 5, h: 5 } })).toEqual([]);
    });
});
