import { boardCompletionOutcome, isOutOfWindowRefusal } from './board-completion';

/** What each answer of `POST /pmd/board/complete` means to the board. */
describe('boardCompletionOutcome', () => {
    const paid = { rpAwarded: 20, moneyAwarded: 400 };

    it('a first completion is recorded and credited', () => {
        expect(boardCompletionOutcome(200, { ...paid, alreadyCompleted: false })).toEqual({
            kind: 'recorded',
            credited: true,
        });
    });

    it('a replay is recorded but minted nothing', () => {
        expect(boardCompletionOutcome(200, { ...paid, alreadyCompleted: true })).toEqual({
            kind: 'recorded',
            credited: false,
        });
    });

    it('carries what a first completion paid into the vault, or why it paid nothing', () => {
        const credit = { paid: 100, reason: null };
        expect(boardCompletionOutcome(201, { ...paid, alreadyCompleted: false, postCredit: credit })).toEqual({
            kind: 'recorded', credited: true, postCredit: credit,
        });
        const none = { paid: 0, reason: 'no-run' };
        expect(boardCompletionOutcome(201, { ...paid, alreadyCompleted: false, postCredit: none })).toEqual({
            kind: 'recorded', credited: false, postCredit: none,
        });
        // A replay pays nothing again, whatever the stored outcome says.
        expect(boardCompletionOutcome(201, { ...paid, alreadyCompleted: true, postCredit: credit })).toEqual({
            kind: 'recorded', credited: false,
        });
    });

    it('an unreadable 2xx claims no credit', () => {
        expect(boardCompletionOutcome(201, null)).toEqual({ kind: 'recorded', credited: false });
        expect(boardCompletionOutcome(200, { alreadyCompleted: false })).toEqual({ kind: 'recorded', credited: false });
    });

    /** Nest's body for api-time's out-of-window BadRequestException. */
    const outOfWindow = {
        statusCode: 400,
        message: "boardDate must be today's game day (2026-11-10) or yesterday's (2026-11-09)",
        error: 'Bad Request',
    };

    it("the server's out-of-window 400 is the closed claim window, outside or replayed", () => {
        expect(boardCompletionOutcome(400, outOfWindow)).toEqual({ kind: 'window-closed' });
        expect(isOutOfWindowRefusal(outOfWindow)).toBe(true);
    });

    it('any other 400 is a failed send that keeps the job, never the closed window', () => {
        for (const body of [
            null,
            '<html>400 Bad Request</html>',
            { statusCode: 400, message: 'boardDate must be YYYY-MM-DD', error: 'Bad Request' },
            { statusCode: 400, message: 'Validation failed', errors: [{ path: ['missionId'] }] },
            { statusCode: 400, message: ["boardDate must be today's game day"] },
            { ...outOfWindow, message: `${outOfWindow.message} and something else` },
            [outOfWindow],
        ]) {
            expect(isOutOfWindowRefusal(body)).toBe(false);
            expect(boardCompletionOutcome(400, body)).toEqual({ kind: 'unsent' });
        }
    });

    it('the out-of-window message on a status other than 400 is read by its status', () => {
        expect(boardCompletionOutcome(403, outOfWindow)).toEqual({ kind: 'refused', status: 403 });
        expect(boardCompletionOutcome(500, outOfWindow)).toEqual({ kind: 'unsent' });
    });

    it('other refusals are refusals, and a 5xx is no answer at all', () => {
        expect(boardCompletionOutcome(403, null)).toEqual({ kind: 'refused', status: 403 });
        expect(boardCompletionOutcome(404, null)).toEqual({ kind: 'refused', status: 404 });
        expect(boardCompletionOutcome(429, null)).toEqual({ kind: 'refused', status: 429 });
        expect(boardCompletionOutcome(503, null)).toEqual({ kind: 'unsent' });
    });
});
