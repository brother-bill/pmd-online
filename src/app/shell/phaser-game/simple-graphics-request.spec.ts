import { requestSimpleGraphics, takeSimpleGraphicsRequest } from './simple-graphics-request';

describe('the simple graphics request', () => {
    afterEach(() => sessionStorage.clear());

    it('is there for one page load, and spent by it', () => {
        expect(takeSimpleGraphicsRequest()).toBe(false);
        requestSimpleGraphics();
        expect(takeSimpleGraphicsRequest()).toBe(true);
        expect(takeSimpleGraphicsRequest()).toBe(false);
    });

    it('is a plain reload where storage is refused', () => {
        const refused = () => {
            throw new DOMException('denied', 'SecurityError');
        };
        vi.stubGlobal('sessionStorage', { setItem: refused, getItem: refused, removeItem: refused, clear: () => undefined });
        try {
            expect(() => requestSimpleGraphics()).not.toThrow();
            expect(takeSimpleGraphicsRequest()).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
