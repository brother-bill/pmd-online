import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { bellSwayAngle, bellSwayMs } from './bell-sway';

/** A rung bell piece rocks about its base and settles (the `ring` verb). */
describe('bellSwayAngle', () => {
    const { ms, degrees } = BALANCE.homeBellRing;

    it('is at rest before the ring and once it has settled', () => {
        expect(bellSwayAngle(-10)).toBe(0);
        expect(bellSwayAngle(0)).toBe(0);
        expect(bellSwayAngle(ms)).toBe(0);
        expect(bellSwayAngle(ms + 500)).toBe(0);
        expect(bellSwayAngle(Number.NaN)).toBe(0);
        expect(bellSwayMs()).toBe(ms);
    });

    it('swings both ways, never past its first lean, and decays', () => {
        const samples = Array.from({ length: 90 }, (_, i) => bellSwayAngle((i + 1) * (ms / 91)));
        expect(Math.max(...samples)).toBeGreaterThan(0);
        expect(Math.min(...samples)).toBeLessThan(0);
        for (const angle of samples) expect(Math.abs(angle)).toBeLessThanOrEqual(degrees);
        const early = Math.max(...samples.slice(0, 30).map(Math.abs));
        const late = Math.max(...samples.slice(60).map(Math.abs));
        expect(late).toBeLessThan(early);
    });
});
