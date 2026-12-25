import { copiesReceived, hasReceipt, withCopiesReceived, withoutReceipt } from './delivery-receipts';

describe('delivery receipts', () => {
    it('reads a receipt with no count as the whole delivery, as receipts were before they split', () => {
        expect(copiesReceived({ 'parked.items.a': true }, 'parked.items.a', 15)).toBe(15);
        expect(copiesReceived(undefined, 'r', 15)).toBe(0);
        expect(copiesReceived({ other: true, 'r2#4': true }, 'r', 15)).toBe(0);
    });

    it('keeps one receipt per delivery, counting up to the whole', () => {
        const part = withCopiesReceived({ other: true }, 'r', 10, 15);
        expect(part).toEqual({ other: true, 'r#10': true });
        expect(copiesReceived(part, 'r', 15)).toBe(10);

        const more = withCopiesReceived(part, 'r', 13, 15);
        expect(more).toEqual({ other: true, 'r#13': true });

        expect(withCopiesReceived(more, 'r', 15, 15)).toEqual({ other: true, r: true });
    });

    it('takes off only the delivery asked for', () => {
        const book = { r: true, 'r#3': true, 'r:closed': true, 'rr#3': true };
        expect(hasReceipt(book, 'r')).toBe(true);
        expect(withoutReceipt(book, 'r')).toEqual({ 'r:closed': true, 'rr#3': true });
        expect(hasReceipt({ 'r:closed': true, 'rr#3': true }, 'r')).toBe(false);
    });
});
