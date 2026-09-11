import { CHESS, boardMoves } from './chess';
import type { ChessState } from './chess';
import type { ChessMove } from './chess-rules';
import {
    fromFen,
    inCheck,
    initialPosition,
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

describe('chess move generation (doc 26 §3)', () => {
    // Perft is the ONLY honest test of a move generator: it exercises every
    // interaction (double check + en passant + pinned rook + castling through
    // an attacked square) that hand-written cases reliably miss. Numbers are
    // the published counts for the standard test positions.
    it('perft matches published counts to depth 3 from the initial position', () => {
        const start = initialPosition();
        expect(perft(start, 1)).toBe(20);
        expect(perft(start, 2)).toBe(400);
        expect(perft(start, 3)).toBe(8902);
    });

    it('perft matches published counts to depth 3 on Kiwipete (castling, en passant, pins)', () => {
        const kiwipete = fromFen(
            'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        );
        expect(perft(kiwipete, 1)).toBe(48);
        expect(perft(kiwipete, 2)).toBe(2039);
        expect(perft(kiwipete, 3)).toBe(97862);
    });

    it('perft matches published counts on the promotion and en-passant-pin positions', () => {
        // Position 3: the classic en-passant-is-illegal-because-of-the-pin case.
        const pinned = fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
        expect(perft(pinned, 3)).toBe(2812);
        // Position 4: under-promotions, castling rights, and a pinned queen.
        const promos = fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
        expect(perft(promos, 3)).toBe(9467);
    });

    it('FEN round-trips', () => {
        const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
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

    it('makeMove leaves the source position untouched', () => {
        const position = initialPosition();
        const snapshot = JSON.stringify(position);
        makeMove(position, { from: squareFromName('d2'), to: squareFromName('d4') });
        expect(JSON.stringify(position)).toBe(snapshot);
    });
});
