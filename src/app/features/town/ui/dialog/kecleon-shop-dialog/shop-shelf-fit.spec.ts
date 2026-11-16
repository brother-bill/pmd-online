import { describe, expect, it } from 'vitest';
import { WARE_TILE_GAP, WARE_TILE_HEIGHT, WARE_TILE_MIN_WIDTH, wareTileFit } from './shop-shelf-fit';

describe('wareTileFit', () => {
    // About the shelf box at 1920x1080 (pane zoom 3), in authored px, with
    // the Buy panel beside it.
    const desktop = { width: 400, height: 210 };

    it('gives a daily counter of eight tiles, two to a row', () => {
        // 404 / 144 = 2 columns; 214 / 50 = 4 rows.
        expect(wareTileFit(desktop, 8)).toEqual({ cols: 2, height: WARE_TILE_HEIGHT });
    });

    it('keeps the icon grid (null) for a shelf that would page as tiles', () => {
        expect(wareTileFit(desktop, 9)).toBeNull();
    });

    it('never makes more columns than wares', () => {
        const wide = { width: 600, height: 210 };
        expect(wareTileFit(wide, 2)?.cols).toBe(2);
        expect(wareTileFit(wide, 1)?.cols).toBe(1);
    });

    it('is two columns on a portrait phone, as many rows as the box holds', () => {
        const phone = { width: 340, height: 420 };
        // 344 / 144 = 2 columns; 424 / 50 = 8 rows.
        expect(wareTileFit(phone, 16)).toEqual({ cols: 2, height: WARE_TILE_HEIGHT });
        expect(wareTileFit(phone, 17)).toBeNull();
    });

    it('counts the columns the icon grid directive will measure', () => {
        // The directive's own formula over the tile the CSS draws: width =
        // (box - gaps) / cols, minus the pixel it holds back.
        for (const width of [300, 340, 400, 520, 600, 780, 1000]) {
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
