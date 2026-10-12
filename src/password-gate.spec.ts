import { gateBackoffMs, GATE_HASH } from './password-gate';

describe('password gate backoff', () => {
    it('doubles per wrong attempt and caps at 30s', () => {
        expect(gateBackoffMs(0)).toBe(0);
        expect(gateBackoffMs(1)).toBe(1000);
        expect(gateBackoffMs(2)).toBe(2000);
        expect(gateBackoffMs(3)).toBe(4000);
        expect(gateBackoffMs(5)).toBe(16000);
        expect(gateBackoffMs(6)).toBe(30000);
        expect(gateBackoffMs(50)).toBe(30000);
    });

    it('pins the current password digest (SHA-256 of the agreed password)', () => {
        // Rotating the password changes this digest; never write the password here.
        expect(GATE_HASH).toBe(
            'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9',
        );
    });
});
