import { describe, expect, it } from 'vitest';
import { formatLocalDateTime } from './local-time';

/** 19:00 in New York on 25 Dec 2026. */
const DUSK = new Date('2026-12-26T00:00:00Z');
const at = (lang: string, timeZone: string) => formatLocalDateTime(DUSK, { lang, timeZone }).replace(/\s/g, ' ');

describe('an instant in the player’s own time', () => {
    it('carries the date, which is often the next day for the player', () => {
        expect(at('en', 'America/New_York')).toBe('Fri, Dec 25, 7:00 PM');
        expect(at('en', 'Asia/Dubai')).toBe('Sat, Dec 26, 4:00 AM');
    });

    it('follows the zone’s own daylight saving', () => {
        const summer = new Date('2026-07-04T23:00:00Z');
        expect(formatLocalDateTime(summer, { lang: 'en', timeZone: 'Europe/London' })).toMatch(/Jul 5, 12:00/);
    });

    it('is written in the page’s language, and survives a tag Intl refuses', () => {
        expect(at('ja', 'Asia/Tokyo')).toContain('12月26日');
        expect(at('es', 'Europe/Madrid')).toMatch(/26 dic.*1:00/);
        expect(() => at('auto', 'UTC')).not.toThrow();
    });
});
