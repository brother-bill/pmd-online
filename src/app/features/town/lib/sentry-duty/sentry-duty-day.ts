import { healGameDayStamp } from '@singularity/pmd-contracts';
import type { PmdTownRecords } from '../../../../core/services/database/database.service';
import { SENTRY_DUTY_ID } from './sentry-duty';

/**
 * Sentry Duty's one paid watch a day (doc 87 §5), kept in the town records'
 * `ticketDay` map under `sentry-duty`: `{ day, earned }`, the shape every
 * per-day earn cap there has, with `earned` the paid watches started that
 * game day (never more than 1). No schema change: `ticketDay` is an open
 * object, synced as part of the opaque `townRecords`.
 *
 * The day is taken when the paid watch STARTS, not when it ends. The paid
 * round is the day's seeded deal, the same ten visitors every time it is
 * dealt, so a watch left halfway and dealt again would be played knowing
 * the answers. Leaving a paid watch therefore ends the day's pay, which
 * the dialog says before it starts. Every later watch that day is practice.
 */

type TicketDay = NonNullable<PmdTownRecords['ticketDay']>;

/** The `ticketDay` key (the engine's id). */
export const SENTRY_DUTY_TICKET_KEY = SENTRY_DUTY_ID;

/**
 * Has `today`'s paid watch been taken? A stamp ahead of `today` (a device
 * day written before the game day was the rule) is clamped to today, as
 * the dojo's and the pond's caps are, so it counts as today.
 */
export function sentryDutyPaidToday(ticketDay: PmdTownRecords['ticketDay'], today: string): boolean {
    const entry = ticketDay?.[SENTRY_DUTY_TICKET_KEY];
    if (!entry || typeof entry.day !== 'string') return false;
    return healGameDayStamp(entry.day, today) === today && (entry.earned ?? 0) >= 1;
}

/**
 * Take today's paid watch. `paid` is true exactly once per game day; on a
 * refusal `ticketDay` is the SAME object it was handed, so a caller writes
 * nothing. Other keys in the map are kept as they are.
 */
export function claimSentryDutyDay(
    ticketDay: PmdTownRecords['ticketDay'],
    today: string,
): { ticketDay: TicketDay; paid: boolean } {
    const current: TicketDay = ticketDay ?? {};
    if (sentryDutyPaidToday(current, today)) return { ticketDay: current, paid: false };
    return {
        ticketDay: { ...current, [SENTRY_DUTY_TICKET_KEY]: { day: today, earned: 1 } },
        paid: true,
    };
}
