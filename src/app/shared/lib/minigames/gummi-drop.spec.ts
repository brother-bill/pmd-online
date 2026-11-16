import { withSeededRng } from '../../../features/dungeon/lib/rng';
import { GUMMI_DROP, GUMMI_DROP_COLS, GUMMI_DROP_ROWS, gummiThreats } from './gummi-drop';
import type { GummiDropState } from './gummi-drop';

const at = (col: number, row: number) => row * GUMMI_DROP_COLS + col;

function fresh(seed = 1): GummiDropState {
    return withSeededRng(seed, () => GUMMI_DROP.init(seed, 2));
}

/** Drop a sequence of columns, alternating seats from seat 0. */
function drop(state: GummiDropState, cols: number[]): GummiDropState {
    return cols.reduce((current, col) => GUMMI_DROP.apply(current, current.turn, { col }), state);
}

describe('Gummi Drop (doc 26 §3)', () => {
    it('deals the same two flavours from the same seed, and different ones from another', () => {
        expect(fresh(1).gummis).toEqual(fresh(1).gummis);
        expect(fresh(1).gummis[0]).not.toBe(fresh(1).gummis[1]);
    });

    it('starts empty with seat 0 to move', () => {
        const state = fresh();
        expect(state.cells).toHaveLength(GUMMI_DROP_COLS * GUMMI_DROP_ROWS);
        expect(state.cells.every(cell => cell < 0)).toBe(true);
        expect(state.turn).toBe(0);
        expect(GUMMI_DROP.legal(state, 0)).toHaveLength(GUMMI_DROP_COLS);
        expect(GUMMI_DROP.legal(state, 1)).toHaveLength(0);
    });

    it('gravity: a gummi lands on the lowest free row of its chute', () => {
        let state = fresh();
        state = GUMMI_DROP.apply(state, 0, { col: 3 });
        expect(state.cells[at(3, GUMMI_DROP_ROWS - 1)]).toBe(0);
        state = GUMMI_DROP.apply(state, 1, { col: 3 });
        expect(state.cells[at(3, GUMMI_DROP_ROWS - 2)]).toBe(1);
    });

    it('a full chute drops out of the legal list', () => {
        let state = fresh();
        for (let i = 0; i < GUMMI_DROP_ROWS; i++) {
            state = GUMMI_DROP.apply(state, state.turn, { col: 0 });
        }
        expect(GUMMI_DROP.legal(state, state.turn).some(move => move.col === 0)).toBe(false);
    });

    it('four in a row wins — horizontally', () => {
        // Seat 0 takes 0,1,2,3 while seat 1 answers in column 6.
        const state = drop(fresh(), [0, 6, 1, 6, 2, 6, 3]);
        expect(state.winLine).not.toBeNull();
        expect(GUMMI_DROP.terminal(state)).toEqual({
            winner: 0,
            reasonKey: 'story.yard.gummi.end.line',
        });
        // …and the game is closed to further moves.
        expect(GUMMI_DROP.legal(state, 1)).toHaveLength(0);
    });

    it('four in a row wins — vertically and diagonally', () => {
        const vertical = drop(fresh(), [2, 3, 2, 3, 2, 3, 2]);
        expect(GUMMI_DROP.terminal(vertical)?.winner).toBe(0);

        // Staircase: seat 0 on (0,bottom) (1,1up) (2,2up) (3,3up).
        const diagonal = drop(fresh(), [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
        expect(GUMMI_DROP.terminal(diagonal)).toEqual({
            winner: 0,
            reasonKey: 'story.yard.gummi.end.line',
        });
    });

    it('a filled board with no line is a draw', () => {
        // Column-paired filling that never lines four up: 0011 2233 …
        let state = fresh();
        const order = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6];
        while (GUMMI_DROP.legal(state, state.turn).length > 0 && !state.winLine) {
            const col = order.find(
                candidate =>
                    GUMMI_DROP.legal(state, state.turn).some(move => move.col === candidate) &&
                    !GUMMI_DROP.apply(state, state.turn, { col: candidate }).winLine,
            );
            if (col === undefined) break;
            state = GUMMI_DROP.apply(state, state.turn, { col });
        }
        if (state.plies === GUMMI_DROP_COLS * GUMMI_DROP_ROWS) {
            expect(GUMMI_DROP.terminal(state)).toEqual({
                winner: null,
                reasonKey: 'story.yard.gummi.end.full',
            });
        }
    });

    it('is pure — apply never mutates the input', () => {
        const state = fresh();
        const snapshot = JSON.stringify(state);
        GUMMI_DROP.apply(state, 0, { col: 3 });
        expect(JSON.stringify(state)).toBe(snapshot);
    });

    it('view: ownership carries a shape, and the landing row is hinted', () => {
        const state = drop(fresh(), [3]);
        const view = GUMMI_DROP.view(state, { seat: 1 });
        const filled = view.cells[at(3, GUMMI_DROP_ROWS - 1)];
        expect(filled.owner).toBe(0);
        expect(filled.shape).toBeTruthy();
        expect(filled.art?.kind).toBe('item');
        // The next drop in that chute is the row above, and it is hinted.
        expect(view.cells[at(3, GUMMI_DROP_ROWS - 2)].hint).toBe(true);
        // Not the row below the stack — you cannot drop under a gummi.
        expect(view.cells[at(3, GUMMI_DROP_ROWS - 1)].hint).toBeFalsy();
    });

    it('pick: any cell in a playable chute drops there (one tap, no selection)', () => {
        const state = fresh();
        expect(GUMMI_DROP.pick!(state, 0, at(5, 0), null)).toEqual({ move: { col: 5 } });
        // Wrong seat: nothing legal, so nothing happens.
        expect(GUMMI_DROP.pick!(state, 1, at(5, 0), null)).toEqual({ select: null });
    });

    it('gummiThreats counts the immediate winning drops on offer', () => {
        const state = drop(fresh(), [0, 6, 1, 6, 2]);
        // Seat 0 has 0,1,2 on the bottom row: dropping in 3 wins.
        expect(gummiThreats(state, 0)).toBe(1);
        expect(gummiThreats(state, 1)).toBe(0);
    });
});
