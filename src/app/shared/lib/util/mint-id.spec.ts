import { mintId } from './mint-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('mintId', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('is a UUID wherever randomUUID exists, prefix or not', () => {
        expect(mintId()).toMatch(UUID);
        expect(mintId('ev-')).toMatch(UUID);
        expect(mintId()).not.toBe(mintId());
    });

    describe('outside a secure context', () => {
        beforeEach(() => vi.stubGlobal('crypto', {}));

        it('falls back to base-36 time and randomness', () => {
            expect(mintId()).toMatch(/^[0-9a-z]+-[0-9a-z]{1,10}$/);
        });

        it('marks the fallback with the prefix', () => {
            expect(mintId('ev-')).toMatch(/^ev-[0-9a-z]+-[0-9a-z]{1,10}$/);
        });

        it('mints distinct ids', () => {
            const ids = new Set(Array.from({ length: 50 }, () => mintId()));
            expect(ids.size).toBe(50);
        });
    });

    it('falls back with no crypto at all', () => {
        vi.stubGlobal('crypto', undefined);
        expect(mintId('tab-')).toMatch(/^tab-[0-9a-z]+-[0-9a-z]{1,10}$/);
    });
});
