import { describe, expect, it } from 'vitest';
import { pmdTownRecordsSchema } from '../../../../core/services/database/database.schema';
import { SENTRY_DUTY_TICKET_KEY, claimSentryDutyDay, sentryDutyPaidToday } from './sentry-duty-day';

const TODAY = '2026-12-13';

describe("Sentry Duty's paid watch a day", () => {
    it("lives in the town records' existing ticketDay map, under sentry-duty", () => {
        expect(SENTRY_DUTY_TICKET_KEY).toBe('sentry-duty');
        // An open object in the schema: a new key needs no version bump.
        expect(pmdTownRecordsSchema.properties.ticketDay).toEqual({ type: 'object' });
    });

    it('is open on a save that never stood watch', () => {
        expect(sentryDutyPaidToday(undefined, TODAY)).toBe(false);
        expect(sentryDutyPaidToday({}, TODAY)).toBe(false);
    });

    it('pays exactly once a game day, and keeps the other caps in the map', () => {
        const before = { dojo: { day: TODAY, earned: 4 } };
        const first = claimSentryDutyDay(before, TODAY);
        expect(first.paid).toBe(true);
        expect(first.ticketDay).toEqual({ dojo: { day: TODAY, earned: 4 }, 'sentry-duty': { day: TODAY, earned: 1 } });
        expect(before).toEqual({ dojo: { day: TODAY, earned: 4 } });
        expect(sentryDutyPaidToday(first.ticketDay, TODAY)).toBe(true);

        // A second claim the same day is refused with the SAME object: nothing to write.
        const second = claimSentryDutyDay(first.ticketDay, TODAY);
        expect(second.paid).toBe(false);
        expect(second.ticketDay).toBe(first.ticketDay);
    });

    it('opens again on the next game day', () => {
        const taken = claimSentryDutyDay({}, TODAY).ticketDay;
        expect(sentryDutyPaidToday(taken, '2026-12-14')).toBe(false);
        expect(claimSentryDutyDay(taken, '2026-12-14')).toEqual({
            paid: true,
            ticketDay: { 'sentry-duty': { day: '2026-12-14', earned: 1 } },
        });
    });

    it('reads a stamp ahead of today (a device day) as today, as the other caps do', () => {
        expect(sentryDutyPaidToday({ 'sentry-duty': { day: '2026-12-14', earned: 1 } }, TODAY)).toBe(true);
    });

    it('shrugs off a malformed row instead of paying twice or never', () => {
        const odd = { 'sentry-duty': { day: 42, earned: 1 } } as unknown as Record<string, { day: string; earned: number }>;
        expect(sentryDutyPaidToday(odd, TODAY)).toBe(false);
        expect(sentryDutyPaidToday({ 'sentry-duty': { day: TODAY, earned: 0 } }, TODAY)).toBe(false);
    });
});
