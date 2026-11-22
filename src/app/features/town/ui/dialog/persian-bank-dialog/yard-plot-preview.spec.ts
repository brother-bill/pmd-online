import { describe, expect, it } from 'vitest';
import { yardPlotPreview } from './yard-plot-preview';
import { YARD_PLOTS } from '../../../../../shared/config/home/yard-plots.config';
import { growHomeRooms } from '../../../../../shared/lib/home-layout/home-growth';

describe('yardPlotPreview (#4606)', () => {
    it('centers the 7×7 yard in the 9×9 ring, the house in the middle of both', () => {
        const preview = yardPlotPreview({ w: 7, h: 7 }, { w: 9, h: 9 });
        expect(preview.viewBox).toBe('0 0 9 9');
        expect(preview.current).toEqual({ x: 1, y: 1, w: 7, h: 7 });
        expect(preview.house).toEqual({ x: 4, y: 4 });
        expect(preview.cells).toHaveLength(81);
        expect(preview.cells.filter(cell => cell.owned)).toHaveLength(49);
    });

    it('grows a 9×9 yard into the 13×9 farm strip sideways only', () => {
        const preview = yardPlotPreview({ w: 9, h: 9 }, { w: 13, h: 9 });
        expect(preview.current).toEqual({ x: 2, y: 0, w: 9, h: 9 });
        expect(preview.house).toEqual({ x: 6, y: 4 });
    });

    it('draws the same ground the save grows: the old yard corner is where the save moves it', () => {
        // The picture is a promise about where the yard grows, so it must
        // agree with `growHomeRooms`, which moves every piece about the door.
        let current = { w: 7, h: 7 };
        for (const plot of YARD_PLOTS) {
            // One piece on the old yard's corner cell (0,0).
            const saved = { id: 'yard', ...current, placed: [{ instanceId: 'a', x: 0, y: 0 }] };
            const grown = growHomeRooms(1, [{ id: 'main', w: 8, h: 6, placed: [] }, saved], plot)
                .find(room => room['id'] === 'yard')!;
            const piece = (grown['placed'] as { x: number; y: number }[])[0];
            const preview = yardPlotPreview(current, plot);
            expect({ x: piece.x, y: piece.y }).toEqual({ x: preview.current.x, y: preview.current.y });
            current = { w: plot.w, h: plot.h };
        }
    });

    it('never clips the current yard when the size on offer is smaller on a side', () => {
        const preview = yardPlotPreview({ w: 13, h: 13 }, { w: 15, h: 9 });
        expect(preview).toMatchObject({ w: 15, h: 13, current: { x: 1, y: 0, w: 13, h: 13 } });
    });
});
