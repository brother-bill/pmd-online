import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { fitIconColumns } from '../cursor-list/pmd-icon-grid.directive';
import { ITEM_TILE_GAP, ITEM_TILE_HEIGHT, ITEM_TILE_MIN_WIDTH, ITEM_TILE_SHORT_HEIGHT, itemTileFit } from './item-tile-fit';

describe('itemTileFit', () => {
    // About the shop's shelf box at 1920x1080 (pane zoom 3), in authored px,
    // with the Buy panel beside it.
    const desktop = { width: 400, height: 210 };

    it('gives a daily counter of eight tiles, two to a row, four rows a page', () => {
        // 404 / 144 = 2 columns; 214 / 50 = 4 rows.
        expect(itemTileFit(desktop, 8)).toEqual({ cols: 2, width: 197, height: ITEM_TILE_HEIGHT, rows: 4 });
    });

    /**
     * Owner, 2026-11-20: storage reads like the shop, and the lists are
     * consistent. A list longer than one page of tiles PAGES its tiles; it
     * no longer falls back to bare icons (the shop's null until then).
     */
    it('still lays out tiles for a list that pages', () => {
        const fit = itemTileFit(desktop, 60);
        expect(fit).toEqual({ cols: 2, width: 197, height: ITEM_TILE_HEIGHT, rows: 4 });
    });

    /**
     * Operator, 2026-11-21: storage with one pile drew one tile across the
     * whole dialog beside the shop's columns. The columns are the box's,
     * never the list's, so a tile is the same width in every list.
     */
    it('lays out the same columns and tile width however few items there are', () => {
        const wide = { width: 600, height: 210 };
        const full = itemTileFit(wide, 40);
        expect(full?.cols).toBe(4);
        for (const count of [1, 2, 3, 4]) {
            expect(itemTileFit(wide, count)).toEqual(full);
        }
        expect(itemTileFit(wide, 1)?.width).toBe(146);
    });

    it('never makes more columns than the icon grid slices a row into', () => {
        const huge = { width: 4000, height: 400 };
        expect(itemTileFit(huge, 100)?.cols).toBe(BALANCE.iconGridMaxColumns);
        expect(itemTileFit(huge, 100, 3)?.cols).toBe(3);
    });

    it('is two columns on a portrait phone, as many rows as the box holds', () => {
        const phone = { width: 340, height: 420 };
        // 344 / 144 = 2 columns; 424 / 50 = 8 rows.
        expect(itemTileFit(phone, 16)).toMatchObject({ cols: 2, rows: 8 });
        expect(itemTileFit(phone, 17)).toMatchObject({ cols: 2, rows: 8 });
    });

    it('draws a tile no narrower than the minimum while more than one fits', () => {
        for (const width of [300, 340, 400, 520, 600, 780, 1000, 1300]) {
            const fit = itemTileFit({ width, height: 400 }, 40)!;
            if (fit.cols > 1) expect(fit.width).toBeGreaterThanOrEqual(ITEM_TILE_MIN_WIDTH - 1);
            // The row of tiles never overflows the box at the widest gap.
            expect(fit.cols * fit.width + (fit.cols - 1) * ITEM_TILE_GAP).toBeLessThanOrEqual(width);
        }
    });

    /**
     * The icon grid counts a FIXED cell's columns off its drawn width
     * (fitIconColumns). The tile is drawn at the width chosen here, so the
     * grid's count has to come back as the same number, at any gap the CSS
     * can lay out (4px times --ui-chrome, which is at most 1), or the grid
     * would slice rows of a different length than the tiles were sized for.
     */
    it('counts the columns the icon grid directive will measure', () => {
        for (const width of [141, 300, 340, 400, 520, 600, 780, 1000, 1300]) {
            for (const count of [1, 3, 12, 60]) {
                const fit = itemTileFit({ width, height: 400 }, count)!;
                for (const gap of [0, 2, 3.2, ITEM_TILE_GAP]) {
                    const grid = fitIconColumns(width, fit.width, gap, BALANCE.iconGridMaxColumns);
                    expect(grid.columns, `${width}px, ${count} items, gap ${gap}`).toBe(fit.cols);
                }
            }
        }
    });

    it('says nothing before the box is measured or with nothing to show', () => {
        expect(itemTileFit({ width: 0, height: 0 }, 6)).toBeNull();
        expect(itemTileFit(desktop, 0)).toBeNull();
    });

    it('fits rows by the short tile where a consumer asks for it (a phone held sideways)', () => {
        // Storage's shelf at 844x300, in authored px (pane zoom 1.3): 118 / 1.3.
        const box = { width: 358, height: 90 };
        expect(itemTileFit(box, 8)!.rows).toBe(1);
        const short = itemTileFit(box, 8, BALANCE.iconGridMaxColumns, ITEM_TILE_SHORT_HEIGHT)!;
        expect(short.rows).toBe(2);
        expect(short.height).toBe(ITEM_TILE_SHORT_HEIGHT);
        // Still a finger's 44 CSS px at a phone's magnification (1.3 or more).
        expect(ITEM_TILE_SHORT_HEIGHT * 1.3).toBeGreaterThanOrEqual(44);
        expect(ITEM_TILE_SHORT_HEIGHT).toBeLessThan(ITEM_TILE_HEIGHT);
    });
});
