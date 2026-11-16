import { expiredBoardJobs, isBoardClaimOpen, previousDayKey } from './board-claim-window';

/**
 * api-time's turn-in window for a daily board job (api-time #549): the
 * posting's game day and the day after, by calendar label.
 */
describe('board claim window', () => {
    it('steps back one calendar day across a month, a year and a leap day', () => {
        expect(previousDayKey('2026-11-10')).toBe('2026-11-09');
        expect(previousDayKey('2026-11-01')).toBe('2026-10-31');
        expect(previousDayKey('2027-01-01')).toBe('2026-12-31');
        expect(previousDayKey('2028-03-01')).toBe('2028-02-29');
        expect(previousDayKey('not-a-day')).toBeNull();
    });

    it("is open for today's board and yesterday's, and closed for every older one", () => {
        const today = '2026-11-10';
        expect(isBoardClaimOpen('2026-11-10', today)).toBe(true);
        expect(isBoardClaimOpen('2026-11-09', today)).toBe(true);
        expect(isBoardClaimOpen('2026-11-08', today)).toBe(false);
        expect(isBoardClaimOpen('2026-10-10', today)).toBe(false);
        expect(isBoardClaimOpen('2025-12-31', today)).toBe(false);
    });

    it('never closes on a board dated after today: that is a device clock running behind', () => {
        // Unsynced, a device a day behind reads the server's today as
        // tomorrow. The server still pays that job, so it stays open here and
        // the server's own answer decides.
        const today = '2026-11-10';
        expect(isBoardClaimOpen('2026-11-11', today)).toBe(true);
        expect(isBoardClaimOpen('2026-12-01', today)).toBe(true);
        expect(isBoardClaimOpen('2027-01-01', '2026-12-31')).toBe(true);
    });

    it('closes on a malformed board date, which no window could take', () => {
        expect(isBoardClaimOpen('not-a-day', '2026-11-10')).toBe(false);
        expect(isBoardClaimOpen('2026-02-30', '2026-11-10')).toBe(false);
    });

    it('holds over the fall-back weekend by label, not by hours', () => {
        // 2026-11-01 is the first Sunday of November: the game day keyed the
        // Saturday runs 25 hours, and the window still counts it as one day.
        expect(isBoardClaimOpen('2026-10-31', '2026-11-01')).toBe(true);
        expect(isBoardClaimOpen('2026-10-31', '2026-11-02')).toBe(false);
    });

    it('never takes a job that is not a board job, or one judged by a clock it cannot read', () => {
        expect(isBoardClaimOpen('', '2026-11-10')).toBe(true);
        expect(isBoardClaimOpen('2026-11-01', 'garbage')).toBe(true);
    });

    it('expires only unclaimed board jobs whose window closed, never one dated after today', () => {
        const docs = [
            { id: 'daily-2026-11-08-0', boardDate: '2026-11-08', status: 'accepted' },
            { id: 'daily-2026-11-08-1', boardDate: '2026-11-08', status: 'completed' },
            { id: 'daily-2026-11-08-2', boardDate: '2026-11-08', status: 'claimed' },
            { id: 'daily-2026-11-09-0', boardDate: '2026-11-09', status: 'accepted' },
            { id: 'daily-2026-11-11-0', boardDate: '2026-11-11', status: 'completed' },
            { id: 'story-whismur', boardDate: '', status: 'accepted' },
        ];
        expect(expiredBoardJobs(docs, '2026-11-10').map(doc => doc.id)).toEqual([
            'daily-2026-11-08-0',
            'daily-2026-11-08-1',
        ]);
    });
});
