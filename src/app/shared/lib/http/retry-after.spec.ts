import { retryAfterDelayMs } from './retry-after';

describe('retryAfterDelayMs', () => {
    const now = Date.parse('2026-09-22T12:00:00Z');
    const fallback = 60_000;

    it('reads delta-seconds', () => {
        expect(retryAfterDelayMs('120', fallback, now)).toBe(120_000);
        expect(retryAfterDelayMs('0.5', fallback, now)).toBe(500);
    });

    it('reads an HTTP-date', () => {
        expect(retryAfterDelayMs('Tue, 22 Sep 2026 12:02:00 GMT', fallback, now)).toBe(120_000);
    });

    it.each([
        ['absent', null],
        ['empty', ''],
        ['nonsense', 'soon'],
        ['already elapsed', '-30'],
        ['a date in the past', 'Tue, 22 Sep 2026 11:00:00 GMT'],
    ])('falls back to the caller’s own backoff when the header is %s', (_case, header) => {
        // Notably the EMPTY one: `Number('')` is 0, which would otherwise read
        // as "retry immediately" — the one answer a 429 never means.
        expect(retryAfterDelayMs(header, fallback, now)).toBe(fallback);
    });
});
