import { isLegalMove } from '../minigame-def';
import { CHESS, boardMoves } from './chess';
import type { ChessState } from './chess';
import type { ChessMove } from './chess-rules';
import {
    fromFen,
    inCheck,
    initialPosition,
    INITIAL_FEN,
    insufficientMaterial,
    legalMoves,
    makeMove,
    perft,
    repetitionCount,
    squareFromName,
    squareName,
    toFen,
} from './chess-rules';

/** A `ChessState` sitting on an arbitrary position (test fixture). */
function stateFromFen(fen: string): ChessState {
    const position = fromFen(fen);
    return { position, moves: [], claimed: null };
}

function move(state: ChessState, from: string, to: string, promo?: string): ChessState {
    const wanted = boardMoves(state).find(
        candidate =>
            candidate.from === squareFromName(from) &&
            candidate.to === squareFromName(to) &&
            (promo === undefined || candidate.promo === promo),
    );
    if (!wanted) throw new Error(`illegal test move ${from}${to}${promo ?? ''}`);
    return CHESS.apply(state, state.position.turn, wanted as ChessMove);
}

/**
 * The Chess Programming Wiki's standard perft positions
 * (chessprogramming.org/Perft_Results), with their published node counts by
 * depth. FENs that CPW prints without clocks carry "0 1" here so the
 * round-trip test can compare them character for character.
 */
const PERFT_POSITIONS: { name: string; fen: string; counts: number[]; depth: 3 | 4 }[] = [
    {
        name: 'initial position',
        fen: INITIAL_FEN,
        counts: [20, 400, 8902, 197281],
        depth: 4,
    },
    {
        // Position 2: castling both ways, en passant, pins, promotions.
        name: 'Kiwipete',
        fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        counts: [48, 2039, 97862, 4085603],
        depth: 3,
    },
    {
        // Position 3: the en passant that is illegal because it exposes the king on the rank.
        name: 'position 3',
        fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
        counts: [14, 191, 2812, 43238],
        depth: 4,
    },
    {
        // Position 4: under-promotions, black-only castling rights, a pinned queen.
        name: 'position 4',
        fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
        counts: [6, 264, 9467, 422333],
        depth: 4,
    },
    {
        // Position 5: promotion with capture on d8, a knight forking from f2.
        name: 'position 5',
        fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
        counts: [44, 1486, 62379, 2103487],
        depth: 3,
    },
    {
        // Position 6: a quiet, symmetrical middlegame with both kings castled.
        name: 'position 6',
        fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
        counts: [46, 2079, 89890, 3894594],
        depth: 3,
    },
];

describe('chess move generation (doc 26 §3)', () => {
    // Perft is the ONLY honest test of a move generator: it exercises every
    // interaction (double check + en passant + pinned rook + castling through
    // an attacked square) that hand-written cases reliably miss. Numbers are
    // the published counts for the standard test positions.
    //
    // Depth 3 on every position, depth 4 where it is cheap. Measured in
    // vitest (`pnpm run test:dir`, development box, 2026-10-20), depth 4 took:
    // initial 131ms, position 3 25ms and position 4 219ms, so those run here;
    // Kiwipete 2073ms, position 5 1036ms and position 6 1872ms all matched
    // the published counts too, but are too slow to pay on every suite run.
    for (const { name, fen, counts, depth } of PERFT_POSITIONS) {
        it(`perft matches the published counts to depth ${depth} on the ${name}`, () => {
            const position = fromFen(fen);
            const depths = Array.from({ length: depth }, (_, index) => index + 1);
            expect(depths.map(ply => perft(position, ply))).toEqual(counts.slice(0, depth));
        });
    }

    it('FEN round-trips on all six standard positions', () => {
        for (const { fen } of PERFT_POSITIONS) expect(toFen(fromFen(fen))).toBe(fen);
    });

    it('FEN round-trips an en-passant square and partial castling rights', () => {
        const fen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQK2R w Kkq f6 0 4';
        expect(toFen(fromFen(fen))).toBe(fen);
    });

    it('names squares from a8 to h1', () => {
        expect(squareName(0)).toBe('a8');
        expect(squareName(63)).toBe('h1');
        expect(squareFromName('e4')).toBe(36);
    });
});

describe('chess rules the players will actually notice', () => {
    it('castles kingside and moves the rook in the same ply', () => {
        const state = stateFromFen('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
        const after = move(state, 'e1', 'g1');
        expect(after.position.board[squareFromName('g1')]).toBeGreaterThan(0);
        expect(after.position.board[squareFromName('f1')]).toBeGreaterThan(0);
        expect(after.position.board[squareFromName('h1')]).toBe(0);
        // Both rights are gone once the king has moved.
        expect(after.position.castling[0]).toBe(false);
        expect(after.position.castling[1]).toBe(false);
    });

    it('refuses to castle through an attacked square', () => {
        // Black rook on f8 covers f1 — the king may not cross it.
        const state = stateFromFen('5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
        const castles = boardMoves(state).filter(
            candidate => candidate.from === squareFromName('e1') && candidate.to === squareFromName('g1'),
        );
        expect(castles).toHaveLength(0);
        // Queenside is unaffected.
        expect(
            boardMoves(state).some(
                candidate =>
                    candidate.from === squareFromName('e1') && candidate.to === squareFromName('c1'),
            ),
        ).toBe(true);
    });

    it('captures en passant and removes the pawn BESIDE the destination', () => {
        let state = stateFromFen('4k3/4p3/8/3P4/8/8/8/4K3 b - - 0 1');
        state = move(state, 'e7', 'e5'); // double push, sets the ep square
        expect(state.position.ep).toBe(squareFromName('e6'));
        state = move(state, 'd5', 'e6'); // en passant
        expect(state.position.board[squareFromName('e6')]).toBeGreaterThan(0);
        expect(state.position.board[squareFromName('e5')]).toBe(0);
    });

    // The next two go through what the HOST checks (`isLegalMove`, contract
    // rule 5) and what a tap produces (`pick`), not through perft: a move the
    // generator never lists is one no peer can get accepted.
    it('rejects an en passant that would expose the king along the rank', () => {
        // After ...d7-d5 the white pawn on e5 may take en passant in
        // principle, but exd6 lifts both pawns off the fifth rank and the
        // rook on h5 would see the king on a5.
        let pinned = stateFromFen('8/3p4/8/K3P2r/8/8/8/7k b - - 0 1');
        pinned = move(pinned, 'd7', 'd5');
        expect(pinned.position.ep).toBe(squareFromName('d6'));
        const enPassant = { from: squareFromName('e5'), to: squareFromName('d6') };
        expect(isLegalMove(CHESS, pinned, 0, enPassant)).toBe(false);
        expect(CHESS.pick!(pinned, 0, enPassant.to, enPassant.from)).toEqual({ select: null });
        // The pawn may still push: only the capture uncovers the rank.
        expect(
            isLegalMove(CHESS, pinned, 0, { from: squareFromName('e5'), to: squareFromName('e6') }),
        ).toBe(true);

        // Control: the same capture with no rook behind it is accepted.
        let open = stateFromFen('8/3p4/8/K3P3/8/8/8/7k b - - 0 1');
        open = move(open, 'd7', 'd5');
        expect(isLegalMove(CHESS, open, 0, enPassant)).toBe(true);
        expect(CHESS.pick!(open, 0, enPassant.to, enPassant.from)).toEqual({ move: enPassant });
    });

    it('rejects castling out of, through or into check, and allows an attacked b1', () => {
        const e1 = squareFromName('e1');
        const kingside = { from: e1, to: squareFromName('g1') };
        const queenside = { from: e1, to: squareFromName('c1') };
        const legal = (fen: string, castle: typeof kingside) =>
            isLegalMove(CHESS, stateFromFen(fen), 0, castle);

        // Through: the rook on f8 covers f1, which the king crosses.
        const through = '5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1';
        expect(legal(through, kingside)).toBe(false);
        expect(CHESS.pick!(stateFromFen(through), 0, kingside.to, e1)).toEqual({ select: null });
        expect(legal(through, queenside)).toBe(true);
        // Out of: the king is in check from e8.
        const out = '4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1';
        expect(legal(out, kingside)).toBe(false);
        expect(legal(out, queenside)).toBe(false);
        // Into: the rook on g8 covers the kingside destination.
        const into = '6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1';
        expect(legal(into, kingside)).toBe(false);
        expect(legal(into, queenside)).toBe(true);
        // b1 is crossed by the ROOK, not the king, so an attack there is no bar.
        expect(legal('1r4k1/8/8/8/8/8/8/R3K2R w KQ - 0 1', queenside)).toBe(true);
        // Control: unattacked, both castles are accepted.
        const clear = '6k1/8/8/8/8/8/8/R3K2R w KQ - 0 1';
        expect(legal(clear, kingside)).toBe(true);
        expect(legal(clear, queenside)).toBe(true);
    });

    it('offers all four promotions and applies the chosen one', () => {
        const state = stateFromFen('8/4P3/8/8/8/8/8/4K2k w - - 0 1');
        const promos = boardMoves(state).filter(candidate => candidate.promo);
        expect(new Set(promos.map(candidate => candidate.promo))).toEqual(
            new Set(['q', 'r', 'b', 'n']),
        );
        const knighted = move(state, 'e7', 'e8', 'n');
        expect(knighted.position.board[squareFromName('e8')]).toBe(2); // KNIGHT
    });

    it('calls checkmate, not stalemate, when the king is attacked with no moves', () => {
        // Fool's mate.
        const mate = stateFromFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
        expect(inCheck(mate.position)).toBe(true);
        expect(CHESS.terminal(mate)).toEqual({
            winner: 1,
            reasonKey: 'story.yard.chess.end.checkmate',
        });
    });

    it('calls stalemate a draw', () => {
        const stalemate = stateFromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
        expect(inCheck(stalemate.position)).toBe(false);
        expect(legalMoves(stalemate.position)).toHaveLength(0);
        expect(CHESS.terminal(stalemate)).toEqual({
            winner: null,
            reasonKey: 'story.yard.chess.end.stalemate',
        });
    });

    it('recognises the FIDE insufficient-material draws (and only those)', () => {
        expect(insufficientMaterial(fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))).toBe(true);
        expect(insufficientMaterial(fromFen('4k3/8/8/8/8/8/8/4KB2 w - - 0 1'))).toBe(true);
        expect(insufficientMaterial(fromFen('4k3/8/8/8/8/8/8/4KN2 w - - 0 1'))).toBe(true);
        // Same-colour bishops: dead. Opposite colours: still a game.
        // c8 and f1 are both light; d8 is dark, so the second pair can mate.
        expect(insufficientMaterial(fromFen('2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1'))).toBe(true);
        expect(insufficientMaterial(fromFen('3bk3/8/8/8/8/8/8/4KB2 w - - 0 1'))).toBe(false);
        expect(insufficientMaterial(fromFen('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'))).toBe(false);
    });

    it('offers the threefold claim only once the position has occurred three times', () => {
        // Knights shuffling: b1-c3-b1 vs b8-c6-b8 repeats the start position.
        let state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        const shuffle: [string, string][] = [
            ['b1', 'c3'],
            ['b8', 'c6'],
            ['c3', 'b1'],
            ['c6', 'b8'],
        ];
        const hasClaim = () =>
            CHESS.legal(state, state.position.turn).some(
                candidate => 'claim' in candidate && candidate.claim === 'threefold',
            );

        expect(hasClaim()).toBe(false);
        for (const [from, to] of shuffle) state = move(state, from, to);
        expect(repetitionCount(state.position)).toBe(2);
        expect(hasClaim()).toBe(false);
        for (const [from, to] of shuffle) state = move(state, from, to);
        expect(repetitionCount(state.position)).toBe(3);
        expect(hasClaim()).toBe(true);

        const claimed = CHESS.apply(state, state.position.turn, { claim: 'threefold' });
        expect(CHESS.terminal(claimed)).toEqual({
            winner: null,
            reasonKey: 'story.yard.chess.end.threefold',
        });
    });

    it('offers the fifty-move claim at 100 plies and auto-draws at 150', () => {
        const quiet = stateFromFen('4k3/8/8/8/8/8/8/R3K2R w - - 99 60');
        expect(
            CHESS.legal(quiet, 0).some(
                candidate => 'claim' in candidate && candidate.claim === 'fifty-move',
            ),
        ).toBe(false);
        const claimable = stateFromFen('4k3/8/8/8/8/8/8/R3K2R w - - 100 60');
        expect(
            CHESS.legal(claimable, 0).some(
                candidate => 'claim' in candidate && candidate.claim === 'fifty-move',
            ),
        ).toBe(true);
        // The FIDE automatic backstop: nobody has to claim it.
        const forced = stateFromFen('4k3/8/8/8/8/8/8/R3K2R w - - 150 90');
        expect(CHESS.terminal(forced)).toEqual({
            winner: null,
            reasonKey: 'story.yard.chess.end.fifty-move',
        });
    });

    it('a pawn move clears the repetition window (it can never repeat again)', () => {
        let state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        state = move(state, 'e2', 'e4');
        expect(state.position.history).toHaveLength(1);
        expect(state.position.halfmove).toBe(0);
    });
});

describe('chess as a MinigameDef', () => {
    it('is pure — applying a move never touches the previous state', () => {
        const before: ChessState = { position: initialPosition(), moves: [], claimed: null };
        const snapshot = JSON.stringify(before);
        CHESS.apply(before, 0, { from: squareFromName('e2'), to: squareFromName('e4') });
        expect(JSON.stringify(before)).toBe(snapshot);
    });

    it('offers moves only to the side to move', () => {
        const state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        expect(CHESS.legal(state, 0)).toHaveLength(20);
        expect(CHESS.legal(state, 1)).toHaveLength(0);
    });

    it('pick(): first tap selects, second tap produces the move', () => {
        const state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        const e2 = squareFromName('e2');
        const e4 = squareFromName('e4');
        expect(CHESS.pick!(state, 0, e2, null)).toEqual({ select: e2 });
        expect(CHESS.pick!(state, 0, e4, e2)).toEqual({ move: { from: e2, to: e4 } });
        // Tapping a square with nothing playable clears the selection.
        expect(CHESS.pick!(state, 0, squareFromName('a5'), e2)).toEqual({ select: null });
    });

    it("view(): hints the selected piece's destinations, and marks ownership without colour", () => {
        const state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        const view = CHESS.view(state, { seat: 0, selected: squareFromName('e2') });
        expect(view.cols).toBe(8);
        expect(view.cells).toHaveLength(64);
        expect(view.cells[squareFromName('e4')].hint).toBe(true);
        expect(view.cells[squareFromName('e2')].selected).toBe(true);
        // Every occupied square carries a glyph, so ownership survives a
        // monochrome display (WCAG 2.2 AA).
        expect(view.cells[squareFromName('e1')].shape).toBeTruthy();
        expect(view.cells[squareFromName('e8')].shape).toBeTruthy();
        expect(view.cells[squareFromName('e1')].shape).not.toBe(
            view.cells[squareFromName('e8')].shape,
        );
    });

    it('view(): turns the board for black only (white and spectators read it from rank 1)', () => {
        const state: ChessState = { position: initialPosition(), moves: [], claimed: null };
        expect(CHESS.view(state, { seat: 0 }).flipped).toBe(false);
        expect(CHESS.view(state, { seat: null }).flipped).toBe(false);
        expect(CHESS.view(state).flipped).toBe(false);
        const black = CHESS.view(state, { seat: 1 });
        expect(black.flipped).toBe(true);
        // The cells stay in the engine's order: a turned view is drawn, not re-indexed.
        expect(black.cells[squareFromName('d1')].labelKey).toBe('story.yard.chess.cell.gang-queen');
        expect(black.cells[squareFromName('e1')].labelKey).toBe('story.yard.chess.cell.gang-king');
        expect(black.cells[squareFromName('d8')].labelKey).toBe('story.yard.chess.cell.rascal-queen');
        expect(black.cells[squareFromName('e8')].labelKey).toBe('story.yard.chess.cell.rascal-king');
    });

    it('makeMove leaves the source position untouched', () => {
        const position = initialPosition();
        const snapshot = JSON.stringify(position);
        makeMove(position, { from: squareFromName('d2'), to: squareFromName('d4') });
        expect(JSON.stringify(position)).toBe(snapshot);
    });
});
