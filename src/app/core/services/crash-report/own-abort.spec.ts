import { isOwnAbort } from './own-abort';

describe('isOwnAbort (PMD-ONLINE-X)', () => {
    const abort = (message: string) => new DOMException(message, 'AbortError');

    it("knows Chromium's reason for an abort() that gave none", () => {
        expect(isOwnAbort(abort('signal is aborted without reason'))).toBe(true);
    });

    it('is nothing else: another abort, a timeout, the same words under another name', () => {
        expect(isOwnAbort(abort('The operation was aborted.'))).toBe(false);
        expect(isOwnAbort(abort('Transaction aborted'))).toBe(false);
        expect(isOwnAbort(new DOMException('signal timed out', 'TimeoutError'))).toBe(false);
        expect(isOwnAbort(new Error('signal is aborted without reason'))).toBe(false);
        expect(isOwnAbort(null)).toBe(false);
        expect(isOwnAbort('AbortError')).toBe(false);
    });
});
