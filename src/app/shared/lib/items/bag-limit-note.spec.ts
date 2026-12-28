import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { enInstant } from '../../../../testing/en-pack';
import { bagLimitFor } from '../../config/bag-limits.config';
import { bagLimitNote, stackNote } from './bag-limit-note';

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

    it('stackNote says whether an item stacks, and of a vitamin where', () => {
        const said = (itemId: string) => {
            const note = stackNote(itemId);
            return enInstant(note.key, { ...note.params });
        };
        expect(said('oran_berry')).toBe('Stacks up to 99');
        expect(said('power_band')).toBe('Does not stack');
        for (const id of ['protein', 'iron', 'calcium', 'zinc']) {
            expect(said(id), id).toBe('Stacks only in storage, up to 99');
        }
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('says nothing', () => {
            expect(words('reviver_seed')).toBeNull();
        });
    });
});
