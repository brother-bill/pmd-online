import type { WaresSeasonId, WaresStockResponse } from '@singularity/pmd-contracts';

/**
 * The Wares counter's day, in words (#4598): the three lines under the
 * dialog's title while the counter is open.
 *
 * - the server's weekday set ("Monday Items"), from the stock's `weekday`;
 * - the active season's line ("Halloween wares are in, until Oct 31"), only
 *   when the stock carries a season, its end from `season.endsDayKey`;
 * - when the stock changes ("New stock at Tue 2:00 AM"), from
 *   `nextRotationAt`, in the active language and the player's own zone.
 *
 * Pure: the translator, the language and the zone are arguments, so a spec
 * can pin all three. A closed counter has no stock and so no lines; the
 * dialog only asks while it holds one.
 */
export interface WaresDayLines {
    readonly weekday: string;
    /** Null on a day outside every seasonal window. */
    readonly season: string | null;
    readonly nextStock: string;
}

export type WaresTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The key of a weekday set's heading (`story.shop.wares.weekday.monday` …). */
export function waresWeekdayKey(weekday: WaresStockResponse['weekday']): string {
    return `story.shop.wares.weekday.${weekday}`;
}

/** The key of a season's line, with an `until` param (`story.shop.wares.season.halloween` …). */
export function waresSeasonLineKey(season: WaresSeasonId): string {
    return `story.shop.wares.season.${season}`;
}

/** The key of a season's name, for a seasonal row (`story.shop.wares.season_name.halloween` …). */
export function waresSeasonNameKey(season: WaresSeasonId): string {
    return `story.shop.wares.season_name.${season}`;
}

export function waresDayLines(
    stock: Pick<WaresStockResponse, 'weekday' | 'season' | 'nextRotationAt'>,
    t: WaresTranslate,
    lang: string,
    timeZone?: string,
): WaresDayLines {
    return {
        weekday: t(waresWeekdayKey(stock.weekday)),
        season: stock.season
            ? t(waresSeasonLineKey(stock.season.id), { until: formatSeasonEnd(stock.season.endsDayKey, lang) })
            : null,
        nextStock: t('story.shop.wares.next_stock', { time: formatNextStock(stock.nextRotationAt, lang, timeZone) }),
    };
}

/**
 * A season's last day, `YYYY-MM-DD`, as a short month and day ("Oct 31").
 * A game day is a label, not an instant, so it is read and written in UTC:
 * the date never moves with the player's zone. A key that is not a date
 * comes back as it is.
 */
export function formatSeasonEnd(dayKey: string, lang: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
    if (!match) return dayKey;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', timeZone: 'UTC' };
    return withLang(lang, locale => new Intl.DateTimeFormat(locale, options).format(date));
}

/**
 * The next rotation as a short weekday and a time, in the player's zone
 * (`timeZone` left out) or the one given. The weekday is there because the
 * rollover is 02:00 in New York: for most players that is a time tomorrow,
 * and for some it is later today.
 */
export function formatNextStock(iso: string, lang: string, timeZone?: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return iso;
    const options: Intl.DateTimeFormatOptions = {
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
        ...(timeZone ? { timeZone } : {}),
    };
    return withLang(lang, locale => new Intl.DateTimeFormat(locale, options).format(at));
}

/** The active language, or English when the runtime does not know the tag. */
function withLang(lang: string, format: (locale: string) => string): string {
    try {
        return format(lang || 'en');
    } catch {
        return format('en');
    }
}
