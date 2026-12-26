import { describe, expect, it } from 'vitest';
import { parseDayKey } from '@singularity/pmd-contracts';
import { dayKeyText, dayKeyWeekday, formatDayKey } from './day-key';

describe('day-key arithmetic', () => {
    it('formatDayKey inverts parseDayKey', () => {
        for (const key of ['1970-01-01', '2026-02-28', '2028-02-29', '2026-10-04', '0999-12-31']) {
            expect(formatDayKey(parseDayKey(key)!)).toBe(key);
        }
    });

    it('dayKeyWeekday names the calendar date, Sunday = 0', () => {
        expect(dayKeyWeekday('1970-01-01')).toBe(4); // Thursday
        expect(dayKeyWeekday('1969-12-28')).toBe(0); // Sunday, before the epoch
        expect(dayKeyWeekday('2026-09-11')).toBe(5); // Friday
        expect(dayKeyWeekday('2026-10-04')).toBe(0); // Sunday
        expect(dayKeyWeekday('2026-10-07')).toBe(3); // Wednesday
        // Every day of a long run agrees with the platform's own count.
        const start = parseDayKey('2024-01-01')!.getTime();
        for (let i = 0; i < 800; i++) {
            const date = new Date(start + i * 86_400_000);
            expect(dayKeyWeekday(formatDayKey(date))).toBe(date.getUTCDay());
        }
    });

    it('dayKeyText writes the date in the language, with the year only when it is another one', () => {
        expect(dayKeyText('2027-01-04', '2027-01-06', 'en')).toBe('January 4');
        expect(dayKeyText('2026-12-31', '2027-01-06', 'en')).toBe('December 31, 2026');
        expect(dayKeyText('2027-01-04', '2027-01-06', 'es')).toBe('4 de enero');
        expect(dayKeyText('2027-01-04', '2027-01-06', 'ja')).toBe('1月4日');
        expect(dayKeyText('soon', '2027-01-06', 'en')).toBe('soon');
    });

    it('dayKeyWeekday is null for a key that is not a date', () => {
        expect(dayKeyWeekday('')).toBeNull();
        expect(dayKeyWeekday('2026-02-31')).toBeNull();
    });
});
