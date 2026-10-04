import { RHYTHM_ACTIONS, RHYTHM_VERSION } from './rhythm-protocol';

describe('Stadium wire contract', () => {
    it('uses distinct ASCII action names within Trystero’s 12-byte limit', () => {
        const names = Object.values(RHYTHM_ACTIONS);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) {
            expect(name).toMatch(/^[a-zA-Z]+$/);
            expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(12);
            expect(name).not.toBe('runStart');
        }
        expect(RHYTHM_VERSION).toBe(1);
    });
});
