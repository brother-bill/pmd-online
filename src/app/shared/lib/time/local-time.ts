import { documentLocale, intlLocale } from '../util/intl-locale';

/**
 * An instant as the player's own clock and calendar show it: "Sat, Dec 26,
 * 4:00 AM", in the page's language and their device's zone. The date is
 * always there, because an evening in New York is often the next morning for
 * the player.
 *
 * Only the ZONE is the device's. Which instant is the caller's, and never
 * comes from the device's clock alone.
 */
export function formatLocalDateTime(at: Date, opts: { lang?: string; timeZone?: string } = {}): string {
    return new Intl.DateTimeFormat(opts.lang ? intlLocale(opts.lang) : documentLocale(), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
    }).format(at);
}
