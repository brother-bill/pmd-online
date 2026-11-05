import { describe, expect, it } from 'vitest';
import { WARE_TILE_GAP, WARE_TILE_HEIGHTS, WARE_TILE_MIN_WIDTH, wareTileFit } from './shop-shelf-fit';

describe('wareTileFit', () => {
    // About the shelf box at 1920x1080 (pane zoom 3), in authored px.
    const desktop = { width: 600, height: 210 };

    it('gives a daily counter of six roomy three-line tiles, three to a row', () => {
        // 2 rows: 214 / 78 holds 2 three-line rows.
        expect(wareTileFit(desktop, 6)).toEqual({ cols: 3, height: WARE_TILE_HEIGHTS.threeLines, descLines: 3 });
    });

    it('drops to one description line before it gives up on tiles', () => {
        // 12 wares = 4 rows: 214 / 64 holds 3 two-line rows, 214 / 50 holds 4.
        expect(wareTileFit(desktop, 9)?.descLines).toBe(2);
        expect(wareTileFit(desktop, 12)).toEqual({ cols: 3, height: WARE_TILE_HEIGHTS.oneLine, descLines: 1 });
    });

    it('keeps the icon grid (null) for a shelf that would page as tiles', () => {
        expect(wareTileFit(desktop, 13)).toBeNull();
    });

    it('never makes more columns than wares', () => {
        expect(wareTileFit(desktop, 2)?.cols).toBe(2);
        expect(wareTileFit(desktop, 1)?.cols).toBe(1);
    });

    it('is one column on a portrait phone, as many rows as the box holds', () => {
        const phone = { width: 340, height: 420 };
        // 424 / 78 = 5 three-line rows, 424 / 64 = 6 two-line, 424 / 50 = 8 one-line.
        expect(wareTileFit(phone, 5)).toEqual({ cols: 1, height: WARE_TILE_HEIGHTS.threeLines, descLines: 3 });
        expect(wareTileFit(phone, 6)).toEqual({ cols: 1, height: WARE_TILE_HEIGHTS.twoLines, descLines: 2 });
        expect(wareTileFit(phone, 8)?.descLines).toBe(1);
        expect(wareTileFit(phone, 9)).toBeNull();
    });

    it('counts the columns the icon grid directive will measure', () => {
        // The directive's own formula over the tile the CSS draws: width =
        // (box - gaps) / cols, minus the pixel it holds back.
        for (const width of [340, 520, 600, 780, 1000]) {
            const fit = wareTileFit({ width, height: 400 }, 12);
            if (!fit) continue;
            const tile = (width - (fit.cols - 1) * WARE_TILE_GAP) / fit.cols - 1;
            expect(tile).toBeGreaterThanOrEqual(WARE_TILE_MIN_WIDTH - 1);
            expect(Math.floor((width + WARE_TILE_GAP) / (Math.round(tile) + WARE_TILE_GAP))).toBe(fit.cols);
        }
    });

    it('says nothing before the box is measured or with nothing to show', () => {
        expect(wareTileFit({ width: 0, height: 0 }, 6)).toBeNull();
        expect(wareTileFit(desktop, 0)).toBeNull();
    });
});
