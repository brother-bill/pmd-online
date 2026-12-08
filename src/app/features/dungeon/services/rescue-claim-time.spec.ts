import { rescueClaimTime, hasLiveRescueDeadline, rescueShortTime } from './rescue-claim-time';

describe('server rescue deadline', () => {
    const now = Date.parse('2026-10-14T12:00:00Z');
    it('rounds up remaining minutes at the hour and minute boundaries', () => {
        expect(rescueClaimTime('2026-10-14T13:00:00.001Z', now)).toBe('1h 1m');
        expect(rescueClaimTime('2026-10-14T13:00:00Z', now)).toBe('1h 0m');
        expect(rescueClaimTime('2026-10-14T12:00:00.001Z', now)).toBe('0h 1m');
    });
    it('clamps expired claims to zero and bounds long deadlines', () => {
        expect(rescueClaimTime('2026-10-14T12:00:00Z', now)).toBe('0h 0m');
        expect(rescueClaimTime('2026-10-13T12:00:00Z', now)).toBe('0h 0m');
        expect(rescueClaimTime('2099-01-01T00:00:00Z', now)).toBe('99h 59m');
        expect(hasLiveRescueDeadline('2026-10-14T12:00:00Z', now)).toBe(false);
    });
    it('never fabricates a deadline for absent, null or invalid fields', () => {
        for (const value of [undefined, null, '', 'invalid']) {
            expect(rescueClaimTime(value, now)).toBeNull();
            expect(hasLiveRescueDeadline(value, now)).toBe(false);
        }
    });
    it('drops the zero hour in the short form, and keeps the rest', () => {
        expect(rescueShortTime('2026-10-14T12:20:00Z', now)).toBe('20m');
        expect(rescueShortTime('2026-10-14T12:00:00Z', now)).toBe('0m');
        expect(rescueShortTime('2026-10-14T17:59:00Z', now)).toBe('5h 59m');
        expect(rescueShortTime(null, now)).toBeNull();
    });
});
