import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { enInstant } from '../../../../testing/en-pack';
import { bagLimitFor } from '../../config/bag-limits.config';
import { bagLimitNote } from './bag-limit-note';

const words = (itemId: string): string | null => {
    const note = bagLimitNote(itemId);
    return note && enInstant(note.key, { ...note.params });
};

describe('bagLimitNote', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it('says how many go to a stack', () => {
            expect(words('reviver_seed')).toBe('10 a stack');
            expect(words('gravelerock')).toBe('99 a stack');
        });

        it("a lookalike says its original's number, so the number does not give it away", () => {
            expect(words('reviser_seed')).toBe(words('reviver_seed'));
            expect(words('oren_berry')).toBe(`${bagLimitFor('oran_berry')} a stack`);
        });

        it('an item that does not stack has none', () => {
            expect(words('power_band')).toBeNull();
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('says nothing', () => {
            expect(words('reviver_seed')).toBeNull();
        });
    });
});
