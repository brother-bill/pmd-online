import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { enInstant } from '../../../../testing/en-pack';
import { bagLimitNote } from './bag-limit-note';

const words = (itemId: string, held: number): string | null => {
    const note = bagLimitNote(itemId, held);
    return note && enInstant(note.key, { ...note.params });
};

describe('bagLimitNote', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it('says the limit, and in other words that a pile is over it', () => {
            expect(words('reviver_seed', 0)).toBe('10 at most');
            expect(words('reviver_seed', 10)).toBe('10 at most');
            expect(words('reviver_seed', 11)).toBe('Over the limit of 10');
            expect(bagLimitNote('reviver_seed', 11)?.over).toBe(true);
        });

        it("a lookalike says its original's number, so the number does not give it away", () => {
            for (const held of [1, 12]) expect(words('reviser_seed', held)).toBe(words('reviver_seed', held));
            expect(words('oren_berry', 1)).toBe('20 at most');
        });

        it('an item that does not stack has none', () => {
            expect(words('power_band', 3)).toBeNull();
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('says nothing', () => {
            expect(words('reviver_seed', 99)).toBeNull();
        });
    });
});
