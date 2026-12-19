import { CHESS_SETS } from '../../../config/yard-chess-sets';
import type { ChessPieceKind } from '../../../config/yard-chess-sets';
import type {
    MinigameCell,
    MinigameDef,
    MinigameOutcome,
    MinigameView,
} from '../minigame-def';
import type { ChessMove, ChessPosition } from './chess-rules';
import {
    BISHOP,
    KING,
    KNIGHT,
    PAWN,
    QUEEN,
    ROOK,
    colorOf,
    inCheck,
    initialPosition,
    insufficientMaterial,
    kindOf,
    legalMoves,
    makeMove,
    repetitionCount,
    squareName,
} from './chess-rules';

/**
 * Chess as a `MinigameDef` (design doc 26 §3) — the rules engine wrapped in
 * the Play Yard's contract, dressed as the Bidoof Gang against Team Rascal.
 *
 * Two decisions worth stating, because both are visible to players:
 *
 * - **Draws by repetition and the fifty-move rule are CLAIMS, not automatic.**
 *   They appear in `legal()` as `{ claim }` moves exactly when the condition
 *   holds, which means the table host validates them through the same single
 *   gate as every other move and no second rules implementation exists to
 *   disagree. The FIDE automatic backstops (fivefold, seventy-five moves) are
 *   still enforced in `terminal()` so an abandoned game cannot run forever.
 * - **`terminal()` ignores claim moves when deciding mate.** Checkmate is
 *   "no board move and in check"; a claimable draw sitting in the legal list
 *   must not make a mated king look like it still had options.
 */

export type { ChessMove } from './chess-rules';

export interface ChessState {
    position: ChessPosition;
    /** Coordinate move list ('e2e4', 'e7e8q'), for the move list panel. */
    moves: string[];
    /** Set when a claim ended the game (claims are moves, not outcomes). */
    claimed: 'threefold' | 'fifty-move' | null;
}

const KIND_NAMES: Record<number, ChessPieceKind> = {
    [PAWN]: 'pawn',
    [KNIGHT]: 'knight',
    [BISHOP]: 'bishop',
    [ROOK]: 'rook',
    [QUEEN]: 'queen',
    [KING]: 'king',
};

/**
 * Unicode piece glyphs — the non-colour ownership token (WCAG 2.2 AA). The
 * white/black glyph pairs differ in FILL, not hue, so the board still reads
 * on a monochrome display or to a player who cannot separate the two sides
 * by colour.
 */
const GLYPHS: Record<number, string> = {
    [PAWN]: '♙', [KNIGHT]: '♘', [BISHOP]: '♗', [ROOK]: '♖', [QUEEN]: '♕', [KING]: '♔',
    [-PAWN]: '♟', [-KNIGHT]: '♞', [-BISHOP]: '♝', [-ROOK]: '♜', [-QUEEN]: '♛', [-KING]: '♚',
};

/**
 * Per-piece cell keys as LITERAL strings so `validate-story-keys` can see
 * them by scanning (a template literal would be invisible to it).
 */
const CELL_KEYS: Record<number, string> = {
    [PAWN]: 'story.yard.chess.cell.gang-pawn',
    [KNIGHT]: 'story.yard.chess.cell.gang-knight',
    [BISHOP]: 'story.yard.chess.cell.gang-bishop',
    [ROOK]: 'story.yard.chess.cell.gang-rook',
    [QUEEN]: 'story.yard.chess.cell.gang-queen',
    [KING]: 'story.yard.chess.cell.gang-king',
    [-PAWN]: 'story.yard.chess.cell.rascal-pawn',
    [-KNIGHT]: 'story.yard.chess.cell.rascal-knight',
    [-BISHOP]: 'story.yard.chess.cell.rascal-bishop',
    [-ROOK]: 'story.yard.chess.cell.rascal-rook',
    [-QUEEN]: 'story.yard.chess.cell.rascal-queen',
    [-KING]: 'story.yard.chess.cell.rascal-king',
};

const isBoardMove = (move: ChessMove): move is { from: number; to: number; promo?: 'q' | 'r' | 'b' | 'n' } =>
    'from' in move;

/** Board moves only — what checkmate detection and the AI actually search. */
export function boardMoves(state: ChessState): { from: number; to: number; promo?: 'q' | 'r' | 'b' | 'n' }[] {
    return legalMoves(state.position).filter(isBoardMove);
}

function coordinate(move: { from: number; to: number; promo?: string }): string {
    return `${squareName(move.from)}${squareName(move.to)}${move.promo ?? ''}`;
}

export const CHESS: MinigameDef<ChessState, ChessMove> = {
    id: 'chess',
    minSeats: 2,
    maxSeats: 2,
    spectators: true,

    init() {
        return { position: initialPosition(), moves: [], claimed: null };
    },

    legal(state, seat) {
        if (state.claimed || CHESS.terminal(state)) return [];
        if (state.position.turn !== seat) return [];
        const moves: ChessMove[] = legalMoves(state.position);
        // Claims are offered only while they are actually claimable, so the
        // host's "is it in the legal list" check IS the claim's validation.
        if (repetitionCount(state.position) >= 3) moves.push({ claim: 'threefold' });
        if (state.position.halfmove >= 100) moves.push({ claim: 'fifty-move' });
        return moves;
    },

    apply(state, _seat, move) {
        if ('claim' in move) return { ...state, claimed: move.claim };
        return {
            position: makeMove(state.position, move),
            moves: [...state.moves, coordinate(move)],
            claimed: null,
        };
    },

    terminal(state): MinigameOutcome | null {
        if (state.claimed) {
            return {
                winner: null,
                reasonKey:
                    state.claimed === 'threefold'
                        ? 'story.yard.chess.end.threefold'
                        : 'story.yard.chess.end.fifty-move',
            };
        }
        const position = state.position;
        if (legalMoves(position).filter(isBoardMove).length === 0) {
            return inCheck(position)
                ? {
                      winner: position.turn === 0 ? 1 : 0,
                      reasonKey: 'story.yard.chess.end.checkmate',
                  }
                : { winner: null, reasonKey: 'story.yard.chess.end.stalemate' };
        }
        if (insufficientMaterial(position)) {
            return { winner: null, reasonKey: 'story.yard.chess.end.material' };
        }
        // FIDE automatic backstops — nobody has to claim these, and without
        // them an abandoned table could shuffle kings forever.
        if (repetitionCount(position) >= 5) {
            return { winner: null, reasonKey: 'story.yard.chess.end.threefold' };
        }
        if (position.halfmove >= 150) {
            return { winner: null, reasonKey: 'story.yard.chess.end.fifty-move' };
        }
        return null;
    },

    view(state, focus): MinigameView {
        const seat = focus?.seat ?? null;
        const selected = focus?.selected ?? null;
        const mine = seat !== null && state.position.turn === seat ? boardMoves(state) : [];
        const origins = new Set(mine.map(move => move.from));
        const destinations = new Set(
            selected === null ? [] : mine.filter(move => move.from === selected).map(move => move.to),
        );

        const cells: MinigameCell[] = [];
        for (let index = 0; index < 64; index++) {
            const code = state.position.board[index];
            const name = squareName(index);
            if (code === 0) {
                cells.push({
                    labelKey: 'story.yard.chess.cell.empty',
                    labelParams: { square: name },
                    owner: null,
                    hint: destinations.has(index),
                    selectable: destinations.has(index),
                });
                continue;
            }
            const owner = colorOf(code) as 0 | 1;
            const kind = KIND_NAMES[kindOf(code)];
            cells.push({
                labelKey: CELL_KEYS[code],
                labelParams: { square: name },
                art: { kind: 'species', dexNo: CHESS_SETS[owner].pieces[kind].dexNo },
                shape: GLYPHS[code],
                owner,
                selectable: origins.has(index) || destinations.has(index),
                hint: destinations.has(index),
                selected: selected === index,
            });
        }

        return {
            cols: 8,
            rows: 8,
            cells,
            // Each player sees their own side nearest them: white (and a
            // spectator) with rank 1 at the bottom, black with rank 8 there.
            // Without it black read the board from white's chair, and their
            // own queen and king looked mirrored to them (Discord, 12-10).
            flipped: seat === 1,
            labelKey: 'story.yard.chess.board',
            turnSeat: CHESS.terminal(state) ? null : state.position.turn,
            log: state.moves.map((move, index) => ({
                key: 'story.yard.chess.log.move',
                params: { n: Math.floor(index / 2) + 1, move },
            })),
        };
    },

    /**
     * Tap-tap selection: first tap picks up a piece of yours, second tap
     * places it. Tapping another of your own pieces re-selects rather than
     * clearing, which is what makes the board usable with one thumb.
     * Promotions come back with `promo: 'q'` — the dialog notices the field
     * and offers the under-promotions before submitting.
     */
    pick(state, seat, cell, selected) {
        if (state.position.turn !== seat) return { select: null };
        const moves = boardMoves(state);
        if (selected !== null) {
            const move = moves.find(candidate => candidate.from === selected && candidate.to === cell);
            if (move) return { move };
        }
        const owner = colorOf(state.position.board[cell]);
        if (owner === seat && moves.some(move => move.from === cell)) return { select: cell };
        return { select: null };
    },
};
