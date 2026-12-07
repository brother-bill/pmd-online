import { BALANCE } from '../../../../../shared/config/balance.config';
import { detailScrollStep, type DetailScrollBox } from './detail-scroll';

/** The right stick over the Set Out gate's detail (Discord dec7). */
describe('detailScrollStep', () => {
    const box = (scrollTop: number, scrollHeight = 1000, clientHeight = 400): DetailScrollBox => ({
        scrollTop,
        scrollHeight,
        clientHeight,
    });
    const line = Math.round(400 * BALANCE.dialogScrollLineFraction);

    it('moves a line of the visible height down and up', () => {
        const b = box(0);
        expect(detailScrollStep(b, 1)).toBe(true);
        expect(b.scrollTop).toBe(line);
        expect(detailScrollStep(b, -1)).toBe(true);
        expect(b.scrollTop).toBe(0);
    });

    it('stops at either end and says it did not move', () => {
        const top = box(0);
        expect(detailScrollStep(top, -1)).toBe(false);
        expect(top.scrollTop).toBe(0);
        const nearEnd = box(590);
        expect(detailScrollStep(nearEnd, 1)).toBe(true);
        expect(nearEnd.scrollTop).toBe(600);
        expect(detailScrollStep(nearEnd, 1)).toBe(false);
    });

    it('leaves a detail that fits alone', () => {
        const fits = box(0, 400, 400);
        expect(detailScrollStep(fits, 1)).toBe(false);
        expect(fits.scrollTop).toBe(0);
    });
});
