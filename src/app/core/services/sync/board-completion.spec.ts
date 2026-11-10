import { boardCompletionOutcome } from './board-completion';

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

    it('an unreadable 2xx claims no credit', () => {
        expect(boardCompletionOutcome(201, null)).toEqual({ kind: 'recorded', credited: false });
        expect(boardCompletionOutcome(200, { alreadyCompleted: false })).toEqual({ kind: 'recorded', credited: false });
    });

    it('a 400 is the closed claim window, outside or replayed', () => {
        expect(boardCompletionOutcome(400, null)).toEqual({ kind: 'window-closed' });
    });

    it('other refusals are refusals, and a 5xx is no answer at all', () => {
        expect(boardCompletionOutcome(403, null)).toEqual({ kind: 'refused', status: 403 });
        expect(boardCompletionOutcome(404, null)).toEqual({ kind: 'refused', status: 404 });
        expect(boardCompletionOutcome(429, null)).toEqual({ kind: 'refused', status: 429 });
        expect(boardCompletionOutcome(503, null)).toEqual({ kind: 'unsent' });
    });
});
