import { GUILD_NIGHT, SetGuildNightRequestSchema } from '@singularity/pmd-contracts';
import { inProcessTimezone, newYorkTime } from '../../../../../testing/civil-time';
import { EVENING_MINUTES, eveningOf, nextEvening, nightPhase, nightWords } from './guild-night';

/** Guild night's clock (doc 102 §4 idea 7): an evening in the player's own zone, to an instant and back. */

const NOW = new Date('2026-12-23T12:00:00Z');
const FRIDAY_EIGHT = { weekday: 5, minutes: 20 * 60 };
const newYorkDay = (at: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(at);
const words = (startsAt: Date, now = NOW, locale = 'en') => {
    const { day, time } = nightWords(startsAt.toISOString(), now, locale);
    return `${day}, ${time.replace(/\s/g, ' ')}`;
};

describe('nextEvening', () => {
    it("is the player's own Friday at 20:00, whatever day that is in New York", () => {
        inProcessTimezone('Europe/Madrid', NOW, () => {
            const at = nextEvening(FRIDAY_EIGHT, NOW);
            expect(at.toISOString()).toBe('2026-12-25T19:00:00.000Z');
            expect(eveningOf(at.toISOString())).toEqual(FRIDAY_EIGHT);
        });
        // Saturday evening in Kiritimati (UTC+14) is still Friday in New York.
        inProcessTimezone('Pacific/Kiritimati', NOW, offset => {
            expect(offset).toBe(-14 * 60);
            const saturday = { weekday: 6, minutes: 18 * 60 };
            const at = nextEvening(saturday, NOW);
            expect(at.toISOString()).toBe('2026-12-26T04:00:00.000Z');
            expect(newYorkDay(at)).toBe('Friday');
            expect(eveningOf(at.toISOString())).toEqual(saturday);
            expect(words(at)).toBe('Saturday, 6:00 PM');
        });
    });

    it("shows New York's Friday at 20:00 to a guildmate in Madrid as their Saturday at 2:00", () => {
        const at = newYorkTime(2026, 11, 25, 20);
        inProcessTimezone('America/New_York', NOW, () => expect(words(at)).toBe('Friday, 8:00 PM'));
        inProcessTimezone('Europe/Madrid', NOW, () => expect(words(at, NOW, 'es')).toBe('sábado, 2:00'));
    });

    it('is a week on once today\'s has started, and says so with its date', () => {
        inProcessTimezone('UTC', NOW, () => {
            const evening = { weekday: 3, minutes: 12 * 60 };
            const before = new Date('2026-12-23T11:59:59Z');
            expect(nextEvening(evening, before)).toEqual(NOW);
            expect(words(NOW, before)).toBe('Wednesday, 12:00 PM');
            const next = nextEvening(evening, NOW);
            expect(next.toISOString()).toBe('2026-12-30T12:00:00.000Z');
            expect(words(next)).toBe('Wednesday, December 30, 12:00 PM');
        });
    });

    it('keeps its time of day over a change of the clocks, and stays within what the server takes', () => {
        // New York's clocks go back on Sunday 1 November 2026.
        inProcessTimezone('America/New_York', NOW, () => {
            const saturday = new Date('2026-10-31T23:00:00Z');
            const at = nextEvening({ weekday: 6, minutes: 19 * 60 }, saturday);
            expect(at).toEqual(newYorkTime(2026, 10, 7, 19));
            expect(at.getTime() - saturday.getTime()).toBeLessThanOrEqual(GUILD_NIGHT.maxDaysAhead * 86_400_000);
        });
    });

    it.each(['UTC', 'Asia/Kathmandu', 'Pacific/Chatham', 'America/St_Johns'])('is always an instant the contract takes, in %s', zone => {
        inProcessTimezone(zone, NOW, () => {
            for (const minutes of EVENING_MINUTES) {
                const startsAt = nextEvening({ weekday: 0, minutes }, NOW).toISOString();
                expect(SetGuildNightRequestSchema.safeParse({ startsAt, activity: 'raid' }).success, `${zone} ${minutes}`).toBe(true);
            }
        });
    });
});

describe('nightPhase', () => {
    it("is on from its start for the contract's hours", () => {
        const night = { startsAt: NOW.toISOString() };
        const after = (ms: number) => nightPhase(night, new Date(NOW.getTime() + ms));
        const hours = GUILD_NIGHT.hours * 3_600_000;
        expect([after(-1), after(0), after(hours - 1), after(hours)]).toEqual(['ahead', 'on', 'on', 'over']);
    });
});
