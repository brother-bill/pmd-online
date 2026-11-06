import { describe, expect, it } from 'vitest';
import { fitIconColumns } from './pmd-icon-grid.directive';
import { BALANCE } from '../../config/balance.config';
import { computeUiScaleVars, iconGridMinCell } from '../../config/ui-scale.config';

/**
 * How many portraits a row of `appPmdIconGrid` holds (owner report
 * 2026-11-06, live build 2026.11.06+ba33266: Kangaskhan Storage and the
 * Team & Guild Register showed ~15 a row once #1283 put the cell on the
 * chrome cap). The ask: six to eight a row on a desktop, four or five on a
 * phone.
 *
 * jsdom has no layout, so the boxes are the ones the grids measured in
 * Chromium on the e2e build (2026-11-06), in the pane's AUTHORED px, which is
 * what `clientWidth` reads under the pane zoom: storage's grid spans the
 * full frame, the register's shares it with the detail column. The minimum
 * and the gap are the shipped model's (`iconGridMinCell`, `--ui-space-2`),
 * so a change to either moves these counts. The browser half of the same
 * check is `hub.spec.ts`'s storage test, which reads `data-pmd-icon-window`
 * at 1280x720 and again at 390x844.
 */
const MEASURED_BOX = {
    '1280x720': { storage: 596, register: 376 },
    '390x844': { storage: 302, register: 302 },
    '1920x1080': { storage: 602, register: 386 },
    '2560x1440': { storage: 699, register: 483 },
} as const;

type Viewport = keyof typeof MEASURED_BOX;

/** The register's own cell: never under 48 px of chrome (four corner markers). */
const REGISTER_CHROME_CELL = 48;

function columnsAt(viewport: Viewport, dialog: 'storage' | 'register'): number {
    const [width, height] = viewport.split('x').map(Number);
    const vars = computeUiScaleVars(width, height);
    const chrome = Number(vars['--ui-pane-chrome']);
    const min =
        dialog === 'register'
            ? Math.max(iconGridMinCell(vars), REGISTER_CHROME_CELL * chrome)
            : iconGridMinCell(vars);
    const gap = 4 * chrome;
    return fitIconColumns(MEASURED_BOX[viewport][dialog], min, gap, BALANCE.iconGridMaxColumns)
        .columns;
}

describe('fitIconColumns', () => {
    it('counts the cells of at least the minimum that fit, gaps between them', () => {
        // Five cells of 40 and four gaps of 4 need 216.
        expect(fitIconColumns(200, 40, 4, 8).columns).toBe(4);
        expect(fitIconColumns(215, 40, 4, 8).columns).toBe(4);
        expect(fitIconColumns(216, 40, 4, 8).columns).toBe(5);
    });

    it('caps the count, however wide the box', () => {
        expect(fitIconColumns(2000, 40, 4, 8).columns).toBe(8);
    });

    it('never goes under one column, even in a box narrower than a cell', () => {
        expect(fitIconColumns(20, 40, 4, 8)).toEqual({ columns: 1, cellWidth: 40, inset: 0 });
    });

    it('shares the row out between the columns, never past the box', () => {
        const fit = fitIconColumns(200, 40, 4, 8);
        expect(fit.cellWidth).toBeGreaterThan(40);
        expect(fit.cellWidth * 4 + 4 * 3).toBeLessThanOrEqual(200);
        expect(fit.cellWidth * 4 + 4 * 3).toBeGreaterThan(199.9);
        expect(fit.inset).toBe(0);
    });

    it('stops growing at maxCell and centres what is left over', () => {
        // Eight columns of 40 fit 1000 wide; grown to 50 they take 428.
        const fit = fitIconColumns(1000, 40, 4, 8, 50);
        expect(fit).toEqual({ columns: 8, cellWidth: 50, inset: Math.floor((1000 - 428) / 2) });
    });

    it('never shrinks a cell under its minimum for maxCell', () => {
        // A box too short for the rows asked: the minimum still stands.
        expect(fitIconColumns(1000, 40, 4, 8, 30).cellWidth).toBe(40);
    });
});

describe('portraits a row, on the shipped model', () => {
    it('at 1280px: six to eight a row in storage and the register', () => {
        expect(columnsAt('1280x720', 'storage')).toBe(8);
        expect(columnsAt('1280x720', 'register')).toBe(7);
    });

    it('at 390px: four or five a row in storage and the register', () => {
        expect(columnsAt('390x844', 'storage')).toBe(4);
        expect(columnsAt('390x844', 'register')).toBe(4);
    });

    it('on bigger desktops: still at most eight a row', () => {
        for (const viewport of ['1920x1080', '2560x1440'] as const) {
            expect(columnsAt(viewport, 'storage'), viewport).toBe(8);
            expect(columnsAt(viewport, 'register'), viewport).toBe(8);
        }
    });

    it('a cell on the chrome cap alone, counted with no cap, is the reported ~15 a row', () => {
        // What shipped in #1283, for the record of why the floor and the cap
        // exist: the register's 48 px of chrome at 1440p.
        const vars = computeUiScaleVars(2560, 1440);
        const chrome = Number(vars['--ui-pane-chrome']);
        const fit = fitIconColumns(
            MEASURED_BOX['2560x1440'].register,
            REGISTER_CHROME_CELL * chrome,
            4 * chrome,
            Number.POSITIVE_INFINITY,
        );
        expect(fit.columns).toBeGreaterThanOrEqual(15);
    });
});
