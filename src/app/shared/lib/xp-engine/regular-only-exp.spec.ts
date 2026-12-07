import { felledByRegularOnly, MIXED_DAMAGE, noteRegularHit } from './regular-only-exp';

/**
 * The regular-only EXP ledger's one rule (owner 2026-12-07): a regular hit
 * notes the HP it left, unless the enemy came in lower than the last mark
 * minus this hit's own damage allows, which means something else hurt it.
 */
describe('noteRegularHit', () => {
    it('notes the HP the hit left, and only a 0 is a regular-only kill', () => {
        const first = noteRegularHit(undefined, 6, 14, 20);
        expect(first).toBe(14);
        expect(felledByRegularOnly(first)).toBe(false);
        const last = noteRegularHit(first, 20, -6, 20);
        expect(last).toBe(0);
        expect(felledByRegularOnly(last)).toBe(true);
    });

    it('marks mixed when the enemy took damage the ledger was not told of', () => {
        // 14 after the first hit; a trap took 3; the next hit of 6 leaves 5.
        expect(noteRegularHit(14, 6, 5)).toBe(MIXED_DAMAGE);
        // A body that comes to its first regular hit already hurt.
        expect(noteRegularHit(undefined, 6, 10, 20)).toBe(MIXED_DAMAGE);
    });

    it('lets a heal through: healing is not damage', () => {
        expect(noteRegularHit(4, 6, 14)).toBe(14);
    });

    it('never comes back from mixed', () => {
        expect(noteRegularHit(MIXED_DAMAGE, 6, 0, 20)).toBe(MIXED_DAMAGE);
        expect(felledByRegularOnly(MIXED_DAMAGE)).toBe(false);
        expect(felledByRegularOnly(undefined)).toBe(false);
    });

    it('accepts the first hit when nothing says what the body started on', () => {
        expect(noteRegularHit(undefined, 6, 3)).toBe(3);
    });
});
