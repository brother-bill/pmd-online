import { withSeededRng } from '../../../features/dungeon/lib/rng';
import { CONCENTRATION, CONCENTRATION_COLS, CONCENTRATION_ROWS } from './concentration';
import type { ConcentrationState } from './concentration';

const CELLS = CONCENTRATION_COLS * CONCENTRATION_ROWS;

function deal(seed: number, seats = 2): ConcentrationState {
    return withSeededRng(seed, () => CONCENTRATION.init(seed, seats));
}

/** Indices of the two cards sharing a face with `cell`. */
function partnerOf(state: ConcentrationState, cell: number): number {
    const partner = state.cards.findIndex(
        (card, index) => index !== cell && card === state.cards[cell],
    );
    return partner;
}

describe('Concentration (doc 26 §3)', () => {
    it('deals every portrait exactly twice', () => {
        const state = deal(7);
        expect(state.cards).toHaveLength(CELLS);
        const counts = new Map<number, number>();
        for (const card of state.cards) counts.set(card, (counts.get(card) ?? 0) + 1);
        expect([...counts.values()].every(count => count === 2)).toBe(true);
        expect(counts.size).toBe(CELLS / 2);
    });

    it('the same seed deals the same table (and a different seed does not)', () => {
        expect(deal(7).cards).toEqual(deal(7).cards);
        expect(deal(7).cards).not.toEqual(deal(8).cards);
    });

    it('a match scores, clears the pair, and keeps the turn', () => {
        let state = deal(11);
        const first = 0;
        const second = partnerOf(state, first);
        state = CONCENTRATION.apply(state, 0, { cell: first });
        state = CONCENTRATION.apply(state, 0, { cell: second });
        expect(state.scores[0]).toBe(1);
        expect(state.taken[first]).toBe(0);
        expect(state.taken[second]).toBe(0);
        expect(state.revealed).toEqual([]);
        expect(state.turn).toBe(0);
        expect(state.remaining).toBe(CELLS / 2 - 1);
    });

    it('a miss passes the turn and leaves both cards VISIBLE until the next flip', () => {
        let state = deal(11);
        const first = 0;
        const mismatch = state.cards.findIndex(
            (card, index) => index !== first && card !== state.cards[first],
        );
        state = CONCENTRATION.apply(state, 0, { cell: first });
        state = CONCENTRATION.apply(state, 0, { cell: mismatch });
        expect(state.lastResult).toBe('miss');
        expect(state.turn).toBe(1);
        expect(state.revealed).toEqual([first, mismatch]);

        // Both are back in play for the next seat…
        const legal = CONCENTRATION.legal(state, 1).map(move => move.cell);
        expect(legal).toContain(first);
        expect(legal).toContain(mismatch);
        // …and the next flip turns them back down.
        const other = legal.find(cell => cell !== first && cell !== mismatch)!;
        state = CONCENTRATION.apply(state, 1, { cell: other });
        expect(state.revealed).toEqual([other]);
    });

    it('no clock is an input to the rules (a miss resolves on the next MOVE)', () => {
        // Contract rule 4: nothing here reads a wall clock, so replaying the
        // same moves always produces the same state no matter how long the
        // player stared at the board.
        let a = deal(3);
        let b = deal(3);
        const mismatch = b.cards.findIndex((card, index) => index !== 0 && card !== b.cards[0]);
        for (const cell of [0, mismatch]) {
            a = CONCENTRATION.apply(a, 0, { cell });
            b = CONCENTRATION.apply(b, 0, { cell });
        }
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    });

    it('records every card that has been face up (the personas’ memory)', () => {
        let state = deal(5);
        state = CONCENTRATION.apply(state, 0, { cell: 4 });
        expect(state.seen).toEqual([4]);
        state = CONCENTRATION.apply(state, 0, { cell: 9 });
        expect(new Set(state.seen)).toEqual(new Set([4, 9]));
    });

    it('seats three players and rotates the turn through all of them', () => {
        let state = deal(13, 3);
        expect(state.scores).toHaveLength(3);
        for (const expected of [1, 2, 0]) {
            const first = CONCENTRATION.legal(state, state.turn)[0].cell;
            const mismatch = CONCENTRATION.legal(state, state.turn)
                .map(move => move.cell)
                .find(cell => cell !== first && state.cards[cell] !== state.cards[first])!;
            state = CONCENTRATION.apply(state, state.turn, { cell: first });
            state = CONCENTRATION.apply(state, state.turn, { cell: mismatch });
            expect(state.turn).toBe(expected);
        }
    });

    it('ends when the last pair goes, naming the leader or the tie', () => {
        let state = deal(17, 2);
        // Seat 0 takes everything: `apply` keeps the turn after a match.
        while (state.remaining > 0) {
            const next = state.taken.findIndex(owner => owner < 0);
            state = CONCENTRATION.apply(state, 0, { cell: next });
            state = CONCENTRATION.apply(state, 0, { cell: partnerOf(state, next) });
        }
        expect(CONCENTRATION.terminal(state)).toEqual({
            winner: 0,
            reasonKey: 'story.yard.memory.end.pairs',
            scores: [CELLS / 2, 0],
        });
        expect(CONCENTRATION.legal(state, 0)).toHaveLength(0);
    });

    it('a tie has no winner', () => {
        const tied: ConcentrationState = { ...deal(19), remaining: 0, scores: [3, 3] };
        expect(CONCENTRATION.terminal(tied)).toMatchObject({
            winner: null,
            reasonKey: 'story.yard.memory.end.tied',
        });
    });

    it('score() reports the live tally mid-game (the table needs it on a walk-out)', () => {
        let state = deal(23, 3);
        state = CONCENTRATION.apply(state, 0, { cell: 0 });
        state = CONCENTRATION.apply(state, 0, { cell: partnerOf(state, 0) });
        expect(CONCENTRATION.score!(state)).toEqual([1, 0, 0]);
        expect(CONCENTRATION.terminal(state)).toBeNull();
    });

    it('view: face-down cards carry NO art, so the deal cannot be read off the DOM', () => {
        const state = deal(29);
        const view = CONCENTRATION.view(state, { seat: 0 });
        expect(view.cells).toHaveLength(CELLS);
        expect(view.cells.every(cell => cell.faceDown && !cell.art)).toBe(true);
        expect(view.cells[0].shape).toBe('?');

        const flipped = CONCENTRATION.apply(state, 0, { cell: 0 });
        const after = CONCENTRATION.view(flipped, { seat: 0 });
        expect(after.cells[0].faceDown).toBeFalsy();
        expect(after.cells[0].art).toEqual({ kind: 'portrait', dexNo: state.cards[0] });
    });

    it('is pure — apply never mutates the input', () => {
        const state = deal(31);
        const snapshot = JSON.stringify(state);
        CONCENTRATION.apply(state, 0, { cell: 2 });
        expect(JSON.stringify(state)).toBe(snapshot);
    });
});
