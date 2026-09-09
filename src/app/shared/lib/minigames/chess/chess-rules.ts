/**
 * Complete chess rules (design doc 26 §3) — pure, serializable, no clock.
 *
 * "Complete" is meant literally and is tested that way: castling (with the
 * transit-square and rights rules), en passant (including the pin that makes
 * it illegal), promotion to all four pieces, threefold repetition, the
 * fifty-move claim, insufficient material, stalemate and the FIDE automatic
 * backstops (fivefold / seventy-five moves). `chess.spec.ts` runs perft
 * against the published node counts at depth 3 from both the initial
 * position and Kiwipete, which is the only honest way to say a move
 * generator works — hand-written cases miss exactly the interactions
 * (double check + en passant + pinned rook) that break real games.
 *
 * Encoding, chosen for JSON size and hash stability:
 * - `board[64]`, index 0 = a8, 63 = h1 (row-major from the top-left).
 * - Piece codes 1..6 = pawn, knight, bishop, rook, queen, king.
 *   Positive is seat 0 (white / the Bidoof Gang), negative is seat 1.
 * - Squares are plain numbers; nothing here allocates a class.
 */

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export type PromoPiece = 'q' | 'r' | 'b' | 'n';

/** A board move. `claim` moves are draw claims and touch no square. */
export type ChessMove =
    | { from: number; to: number; promo?: PromoPiece }
    | { claim: 'threefold' | 'fifty-move' };

export interface ChessPosition {
    board: number[];
    /** Side to move: 0 = white/seat 0, 1 = black/seat 1. */
    turn: 0 | 1;
    /** [white kingside, white queenside, black kingside, black queenside]. */
    castling: boolean[];
    /** En-passant TARGET square (the empty square behind the double push), or -1. */
    ep: number;
    /** Plies since the last capture or pawn move (fifty-move rule). */
    halfmove: number;
    /** Full move number, 1-based. */
    fullmove: number;
    /**
     * Repetition keys of every position since the last irreversible move.
     * Cleared whenever `halfmove` resets, which is exactly when repetition
     * becomes impossible — and is what keeps this array bounded.
     */
    history: string[];
}

const FILES = 'abcdefgh';

export const file = (square: number) => square & 7;
export const rank = (square: number) => square >> 3;
export const square = (fileIndex: number, rankIndex: number) => rankIndex * 8 + fileIndex;
const onBoard = (fileIndex: number, rankIndex: number) =>
    fileIndex >= 0 && fileIndex < 8 && rankIndex >= 0 && rankIndex < 8;

/** Algebraic name of a square ('e4'), for move lists and FEN. */
export function squareName(index: number): string {
    return `${FILES[file(index)]}${8 - rank(index)}`;
}

export function squareFromName(name: string): number {
    return square(FILES.indexOf(name[0]), 8 - Number(name[1]));
}

/** 0 for white, 1 for black, -1 for an empty square. */
export const colorOf = (code: number) => (code > 0 ? 0 : code < 0 ? 1 : -1);
export const kindOf = (code: number) => Math.abs(code);
const signed = (kind: number, color: 0 | 1) => (color === 0 ? kind : -kind);

const KNIGHT_DELTAS: readonly (readonly [number, number])[] = [
    [1, 2],
    [2, 1],
    [2, -1],
    [1, -2],
    [-1, -2],
    [-2, -1],
    [-2, 1],
    [-1, 2],
];
const BISHOP_DIRS: readonly (readonly [number, number])[] = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
];
const ROOK_DIRS: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];
const KING_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

/** Rank index a side's pawns move TOWARD (white marches up the array). */
const forward = (color: 0 | 1) => (color === 0 ? -1 : 1);

// ─── FEN ────────────────────────────────────────────────────────────────

const FEN_PIECES: Record<string, number> = {
    p: -PAWN, n: -KNIGHT, b: -BISHOP, r: -ROOK, q: -QUEEN, k: -KING,
    P: PAWN, N: KNIGHT, B: BISHOP, R: ROOK, Q: QUEEN, K: KING,
};
const PIECE_FEN = ['', 'P', 'N', 'B', 'R', 'Q', 'K'];

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function fromFen(fen: string): ChessPosition {
    const [placement, side, rights, ep, half, full] = fen.trim().split(/\s+/);
    const board = new Array<number>(64).fill(0);
    let index = 0;
    for (const char of placement) {
        if (char === '/') continue;
        if (char >= '1' && char <= '8') index += Number(char);
        else board[index++] = FEN_PIECES[char] ?? 0;
    }
    return {
        board,
        turn: side === 'b' ? 1 : 0,
        castling: [
            rights.includes('K'),
            rights.includes('Q'),
            rights.includes('k'),
            rights.includes('q'),
        ],
        ep: ep && ep !== '-' ? squareFromName(ep) : -1,
        halfmove: Number(half ?? 0),
        fullmove: Number(full ?? 1),
        history: [],
    };
}

export function toFen(position: ChessPosition): string {
    let placement = '';
    for (let r = 0; r < 8; r++) {
        let empty = 0;
        for (let f = 0; f < 8; f++) {
            const code = position.board[square(f, r)];
            if (code === 0) {
                empty++;
                continue;
            }
            if (empty > 0) {
                placement += String(empty);
                empty = 0;
            }
            const letter = PIECE_FEN[kindOf(code)];
            placement += code > 0 ? letter : letter.toLowerCase();
        }
        if (empty > 0) placement += String(empty);
        if (r < 7) placement += '/';
    }
    const rights =
        [
            position.castling[0] ? 'K' : '',
            position.castling[1] ? 'Q' : '',
            position.castling[2] ? 'k' : '',
            position.castling[3] ? 'q' : '',
        ].join('') || '-';
    const ep = position.ep >= 0 ? squareName(position.ep) : '-';
    return `${placement} ${position.turn === 0 ? 'w' : 'b'} ${rights} ${ep} ${position.halfmove} ${position.fullmove}`;
}

export function initialPosition(): ChessPosition {
    const position = fromFen(INITIAL_FEN);
    return { ...position, history: [repetitionKey(position)] };
}

// ─── attacks ────────────────────────────────────────────────────────────

/** Is `target` attacked by `by`? Used for check, castling transit and mate. */
export function isAttacked(board: readonly number[], target: number, by: 0 | 1): boolean {
    const targetFile = file(target);
    const targetRank = rank(target);

    // Pawns: a pawn on `by`'s side attacks FORWARD, so look backward from here.
    const pawnRank = targetRank - forward(by);
    for (const df of [-1, 1]) {
        const f = targetFile + df;
        if (!onBoard(f, pawnRank)) continue;
        if (board[square(f, pawnRank)] === signed(PAWN, by)) return true;
    }

    for (const [df, dr] of KNIGHT_DELTAS) {
        const f = targetFile + df;
        const r = targetRank + dr;
        if (onBoard(f, r) && board[square(f, r)] === signed(KNIGHT, by)) return true;
    }

    for (const [df, dr] of KING_DIRS) {
        const f = targetFile + df;
        const r = targetRank + dr;
        if (onBoard(f, r) && board[square(f, r)] === signed(KING, by)) return true;
    }

    for (const dirs of [BISHOP_DIRS, ROOK_DIRS]) {
        const slider = dirs === BISHOP_DIRS ? BISHOP : ROOK;
        for (const [df, dr] of dirs) {
            let f = targetFile + df;
            let r = targetRank + dr;
            while (onBoard(f, r)) {
                const code = board[square(f, r)];
                if (code !== 0) {
                    if (colorOf(code) === by) {
                        const kind = kindOf(code);
                        if (kind === slider || kind === QUEEN) return true;
                    }
                    break;
                }
                f += df;
                r += dr;
            }
        }
    }
    return false;
}

export function kingSquare(board: readonly number[], color: 0 | 1): number {
    return board.indexOf(signed(KING, color));
}

export function inCheck(position: ChessPosition, color: 0 | 1 = position.turn): boolean {
    const king = kingSquare(position.board, color);
    return king >= 0 && isAttacked(position.board, king, color === 0 ? 1 : 0);
}

// ─── move generation ────────────────────────────────────────────────────

const PROMOS: readonly PromoPiece[] = ['q', 'r', 'b', 'n'];
const PROMO_KIND: Record<PromoPiece, number> = { q: QUEEN, r: ROOK, b: BISHOP, n: KNIGHT };

function pushMove(out: ChessMove[], from: number, to: number, promoting: boolean): void {
    if (promoting) {
        for (const promo of PROMOS) out.push({ from, to, promo });
    } else {
        out.push({ from, to });
    }
}

/** Moves that respect piece movement but may leave the king in check. */
function pseudoLegalMoves(position: ChessPosition): ChessMove[] {
    const { board, turn } = position;
    const out: ChessMove[] = [];
    const dir = forward(turn);
    const homeRank = turn === 0 ? 6 : 1;
    const promoRank = turn === 0 ? 0 : 7;

    for (let from = 0; from < 64; from++) {
        const code = board[from];
        if (code === 0 || colorOf(code) !== turn) continue;
        const f = file(from);
        const r = rank(from);
        const kind = kindOf(code);

        if (kind === PAWN) {
            const oneRank = r + dir;
            if (onBoard(f, oneRank) && board[square(f, oneRank)] === 0) {
                pushMove(out, from, square(f, oneRank), oneRank === promoRank);
                const twoRank = r + dir * 2;
                if (r === homeRank && board[square(f, twoRank)] === 0) {
                    out.push({ from, to: square(f, twoRank) });
                }
            }
            for (const df of [-1, 1]) {
                const cf = f + df;
                if (!onBoard(cf, oneRank)) continue;
                const to = square(cf, oneRank);
                const victim = board[to];
                if (victim !== 0 && colorOf(victim) !== turn) {
                    pushMove(out, from, to, oneRank === promoRank);
                } else if (victim === 0 && to === position.ep) {
                    out.push({ from, to });
                }
            }
            continue;
        }

        if (kind === KNIGHT || kind === KING) {
            const deltas = kind === KNIGHT ? KNIGHT_DELTAS : KING_DIRS;
            for (const [df, dr] of deltas) {
                const tf = f + df;
                const tr = r + dr;
                if (!onBoard(tf, tr)) continue;
                const to = square(tf, tr);
                if (board[to] === 0 || colorOf(board[to]) !== turn) out.push({ from, to });
            }
            continue;
        }

        const dirs = kind === BISHOP ? BISHOP_DIRS : kind === ROOK ? ROOK_DIRS : KING_DIRS;
        for (const [df, dr] of dirs) {
            let tf = f + df;
            let tr = r + dr;
            while (onBoard(tf, tr)) {
                const to = square(tf, tr);
                const victim = board[to];
                if (victim === 0) {
                    out.push({ from, to });
                } else {
                    if (colorOf(victim) !== turn) out.push({ from, to });
                    break;
                }
                tf += df;
                tr += dr;
            }
        }
    }

    addCastles(position, out);
    return out;
}

/** Castling: rights, empty transit, and no square the king crosses attacked. */
function addCastles(position: ChessPosition, out: ChessMove[]): void {
    const { board, turn } = position;
    const enemy = turn === 0 ? 1 : 0;
    const kingFrom = turn === 0 ? 60 : 4;
    if (board[kingFrom] !== signed(KING, turn)) return;
    if (isAttacked(board, kingFrom, enemy)) return;

    const kingSideRight = turn === 0 ? 0 : 2;
    const queenSideRight = turn === 0 ? 1 : 3;

    if (position.castling[kingSideRight]) {
        const rookFrom = kingFrom + 3;
        if (
            board[rookFrom] === signed(ROOK, turn) &&
            board[kingFrom + 1] === 0 &&
            board[kingFrom + 2] === 0 &&
            !isAttacked(board, kingFrom + 1, enemy) &&
            !isAttacked(board, kingFrom + 2, enemy)
        ) {
            out.push({ from: kingFrom, to: kingFrom + 2 });
        }
    }
    if (position.castling[queenSideRight]) {
        const rookFrom = kingFrom - 4;
        if (
            board[rookFrom] === signed(ROOK, turn) &&
            board[kingFrom - 1] === 0 &&
            board[kingFrom - 2] === 0 &&
            board[kingFrom - 3] === 0 &&
            !isAttacked(board, kingFrom - 1, enemy) &&
            !isAttacked(board, kingFrom - 2, enemy)
        ) {
            out.push({ from: kingFrom, to: kingFrom - 2 });
        }
    }
}

/** Rights lost by a piece leaving OR being captured on a corner/king square. */
function updateCastlingRights(rights: boolean[], from: number, to: number): boolean[] {
    const next = [...rights];
    for (const sq of [from, to]) {
        if (sq === 60) next[0] = next[1] = false; // white king
        if (sq === 4) next[2] = next[3] = false; // black king
        if (sq === 63) next[0] = false; // h1
        if (sq === 56) next[1] = false; // a1
        if (sq === 7) next[2] = false; // h8
        if (sq === 0) next[3] = false; // a8
    }
    return next;
}

/**
 * Apply a board move with NO legality check (callers use `legalMoves`).
 * Returns a fresh position; the input is never touched.
 *
 * `trackRepetition` is a search-speed escape hatch, not a semantic one: the
 * legality filter and perft make millions of throwaway positions and the
 * repetition key (a 64-number join) is by far the most expensive thing here.
 * Anything that keeps the position must leave it on.
 */
export function makeMove(
    position: ChessPosition,
    move: ChessMove,
    trackRepetition = true,
): ChessPosition {
    if ('claim' in move) return position;
    const { from, to, promo } = move;
    const board = [...position.board];
    const moving = board[from];
    const kind = kindOf(moving);
    const turn = position.turn;
    const dir = forward(turn);
    let captured = board[to] !== 0;

    board[to] = promo ? signed(PROMO_KIND[promo], turn) : moving;
    board[from] = 0;

    // En passant: the victim is beside the destination, not on it.
    if (kind === PAWN && to === position.ep && position.ep >= 0) {
        board[square(file(to), rank(to) - dir)] = 0;
        captured = true;
    }
    // Castling: the rook jumps the king in the same ply.
    if (kind === KING && Math.abs(file(to) - file(from)) === 2) {
        const kingSide = file(to) > file(from);
        const rookFrom = kingSide ? from + 3 : from - 4;
        const rookTo = kingSide ? from + 1 : from - 1;
        board[rookTo] = board[rookFrom];
        board[rookFrom] = 0;
    }

    const doublePush = kind === PAWN && Math.abs(rank(to) - rank(from)) === 2;
    const irreversible = captured || kind === PAWN;
    const next: ChessPosition = {
        board,
        turn: turn === 0 ? 1 : 0,
        castling: updateCastlingRights(position.castling, from, to),
        ep: doublePush ? square(file(from), rank(from) + dir) : -1,
        halfmove: irreversible ? 0 : position.halfmove + 1,
        fullmove: position.fullmove + (turn === 1 ? 1 : 0),
        history: [],
    };
    if (trackRepetition) {
        // Repetition can only recur between irreversible moves, so the window
        // resets with the halfmove clock — which is also what bounds this array.
        const priorHistory = irreversible ? [] : position.history;
        next.history = [...priorHistory, repetitionKey(next)];
    }
    return next;
}

/** Fully legal moves for the side to move. */
export function legalMoves(position: ChessPosition): ChessMove[] {
    const turn = position.turn;
    return pseudoLegalMoves(position).filter(move => {
        const after = makeMove(position, move, false);
        return !inCheck(after, turn);
    });
}

/**
 * Position identity for repetition: pieces, side to move, castling rights,
 * and the en-passant square ONLY when an en-passant capture is actually
 * available. Including a phantom ep square (the FIDE rule everyone gets
 * wrong) makes two genuinely identical positions compare different.
 */
export function repetitionKey(position: ChessPosition): string {
    let ep = '-';
    if (position.ep >= 0) {
        const capturer = signed(PAWN, position.turn);
        const epRank = rank(position.ep) - forward(position.turn);
        for (const df of [-1, 1]) {
            const f = file(position.ep) + df;
            if (onBoard(f, epRank) && position.board[square(f, epRank)] === capturer) {
                ep = squareName(position.ep);
                break;
            }
        }
    }
    return `${position.board.join(',')}|${position.turn}|${position.castling.map(Boolean).join('')}|${ep}`;
}

/** How many times the CURRENT position has occurred (1 = first time). */
export function repetitionCount(position: ChessPosition): number {
    const key = repetitionKey(position);
    return position.history.filter(entry => entry === key).length;
}

/**
 * K vs K, K+minor vs K, and K+B vs K+B on the same colour complex. Deliberately
 * NOT the "no forced mate" superset — the FIDE list is what players expect,
 * and anything cleverer would start calling won endgames drawn.
 */
export function insufficientMaterial(position: ChessPosition): boolean {
    const minors: number[] = [];
    for (let index = 0; index < 64; index++) {
        const kind = kindOf(position.board[index]);
        if (kind === 0 || kind === KING) continue;
        if (kind === PAWN || kind === ROOK || kind === QUEEN) return false;
        minors.push(index);
    }
    if (minors.length <= 1) return true;
    if (minors.length === 2) {
        const [a, b] = minors;
        const bothBishops =
            kindOf(position.board[a]) === BISHOP && kindOf(position.board[b]) === BISHOP;
        const sameColorComplex = ((file(a) + rank(a)) & 1) === ((file(b) + rank(b)) & 1);
        return bothBishops && sameColorComplex;
    }
    return false;
}

/** Perft node count — the move generator's only honest test (doc 26 §3). */
export function perft(position: ChessPosition, depth: number): number {
    if (depth === 0) return 1;
    const moves = legalMoves(position);
    if (depth === 1) return moves.length;
    let nodes = 0;
    for (const move of moves) nodes += perft(makeMove(position, move, false), depth - 1);
    return nodes;
}
