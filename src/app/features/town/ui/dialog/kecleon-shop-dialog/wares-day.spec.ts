import { WARES_SEASON_IDS, WARES_WEEKDAYS } from '@singularity/pmd-contracts';
import EN from '../../../../../../../public/i18n/en.json';
import {
    formatNextStock,
    formatSeasonEnd,
    waresDayLines,
    waresSeasonLineKey,
    waresSeasonNameKey,
    waresWeekdayKey,
} from './wares-day';

/** A translator that shows the key and its params, so a line says what it was built from. */
const t = (key: string, params?: Record<string, string | number>): string =>
    params ? `${key} ${JSON.stringify(params)}` : key;

/**
 * Spaces as plain spaces: ICU puts a narrow no-break space before AM / PM in
 * some versions and a plain one in others.
 */
const plain = (text: string | null): string | null => text?.replace(/\s/g, ' ') ?? null;

/** The English pack's value at a dotted key. */
function en(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], EN);
}

describe('the Wares day lines (#4598)', () => {
    const STOCK = {
        weekday: 'monday' as const,
        season: null,
        // 02:00 in New York on Tuesday 24 November 2026 (EST, UTC-5).
        nextRotationAt: '2026-11-24T07:00:00.000Z',
    };

    it('heads the counter with the weekday set, and the time the stock changes', () => {
        const lines = waresDayLines(STOCK, t, 'en', 'America/New_York');
        expect(lines.weekday).toBe('story.shop.wares.weekday.monday');
        expect(lines.season).toBeNull();
        expect(plain(lines.nextStock)).toBe('story.shop.wares.next_stock {"time":"Tue 2:00 AM"}');
    });

    it("formats the time in the player's zone and the active language", () => {
        expect(plain(formatNextStock(STOCK.nextRotationAt, 'en', 'Europe/London'))).toBe('Tue 7:00 AM');
        expect(plain(formatNextStock(STOCK.nextRotationAt, 'en', 'Pacific/Honolulu'))).toBe('Mon 9:00 PM');
        expect(formatNextStock(STOCK.nextRotationAt, 'ja', 'Asia/Tokyo')).toBe(
            new Intl.DateTimeFormat('ja', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Tokyo' }).format(
                new Date(STOCK.nextRotationAt),
            ),
        );
        // Left out, the zone is the device's own.
        expect(formatNextStock(STOCK.nextRotationAt, 'en')).toBe(
            new Intl.DateTimeFormat('en', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(
                new Date(STOCK.nextRotationAt),
            ),
        );
    });

    it('draws the season line only with a season, ending on its endsDayKey', () => {
        const lines = waresDayLines({ ...STOCK, season: { id: 'halloween', endsDayKey: '2026-10-31' } }, t, 'en');
        expect(lines.season).toBe('story.shop.wares.season.halloween {"until":"Oct 31"}');
    });

    it('reads a season end as a date label, never moved by the zone', () => {
        // The last day of winter-holidays is the 26th wherever the player is.
        expect(formatSeasonEnd('2026-12-26', 'en')).toBe('Dec 26');
        expect(formatSeasonEnd('2027-01-04', 'es')).toBe(
            new Intl.DateTimeFormat('es', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
                new Date(Date.UTC(2027, 0, 4)),
            ),
        );
    });

    it('hands back what it cannot read rather than an Invalid Date', () => {
        expect(formatSeasonEnd('soon', 'en')).toBe('soon');
        expect(formatNextStock('later', 'en')).toBe('later');
    });

    it('falls back to English for a language tag the runtime refuses', () => {
        expect(formatSeasonEnd('2026-10-31', 'not a tag!')).toBe('Oct 31');
    });

    it('has an English row for every weekday and every season the contract knows', () => {
        for (const weekday of WARES_WEEKDAYS) expect(typeof en(waresWeekdayKey(weekday)), weekday).toBe('string');
        for (const id of WARES_SEASON_IDS) {
            expect(en(waresSeasonLineKey(id)), id).toMatch(/\{\{until\}\}/);
            expect(typeof en(waresSeasonNameKey(id)), id).toBe('string');
        }
        expect(en('story.shop.wares.next_stock')).toMatch(/\{\{time\}\}/);
        expect(en('story.shop.wares.seasonal_row')).toMatch(/\{\{season\}\}/);
        expect(en('story.shop.wares.weekday.monday')).toBe('Monday Items');
    });
});
