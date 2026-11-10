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

    it("is open for today's board and yesterday's, and closed for every other", () => {
        const today = '2026-11-10';
        expect(isBoardClaimOpen('2026-11-10', today)).toBe(true);
        expect(isBoardClaimOpen('2026-11-09', today)).toBe(true);
        expect(isBoardClaimOpen('2026-11-08', today)).toBe(false);
        expect(isBoardClaimOpen('2026-10-10', today)).toBe(false);
        expect(isBoardClaimOpen('2026-11-11', today)).toBe(false);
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

    it('expires only unclaimed board jobs whose window closed', () => {
        const docs = [
            { id: 'daily-2026-11-08-0', boardDate: '2026-11-08', status: 'accepted' },
            { id: 'daily-2026-11-08-1', boardDate: '2026-11-08', status: 'completed' },
            { id: 'daily-2026-11-08-2', boardDate: '2026-11-08', status: 'claimed' },
            { id: 'daily-2026-11-09-0', boardDate: '2026-11-09', status: 'accepted' },
            { id: 'story-whismur', boardDate: '', status: 'accepted' },
        ];
        expect(expiredBoardJobs(docs, '2026-11-10').map(doc => doc.id)).toEqual([
            'daily-2026-11-08-0',
            'daily-2026-11-08-1',
        ]);
    });
});
