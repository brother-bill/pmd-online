import { BALANCE } from '../../../shared/config/balance.config';
import type { ChessMove, ChessState } from '../../../shared/lib/minigames/chess/chess';
import { boardMoves } from '../../../shared/lib/minigames/chess/chess';
import {
    BISHOP,
    KNIGHT,
    PAWN,
    QUEEN,
    ROOK,
    colorOf,
    inCheck,
    kindOf,
    makeMove,
} from '../../../shared/lib/minigames/chess/chess-rules';
import type { ConcentrationState, ConcentrationMove } from '../../../shared/lib/minigames/concentration';
import { CONCENTRATION } from '../../../shared/lib/minigames/concentration';
import type { GummiDropMove, GummiDropState } from '../../../shared/lib/minigames/gummi-drop';
import { GUMMI_DROP, GUMMI_DROP_COLS, gummiThreats } from '../../../shared/lib/minigames/gummi-drop';
import type { MinigameDef } from '../../../shared/lib/minigames/minigame-def';

/**
 * Play Yard personas (design doc 26 §4) — the townsfolk who will sit down
 * with you when nobody else is online.
 *
 * They exist because the yard's promise is "there is always a game", and a
 * P2P game with no server cannot promise a person. What they are NOT is a
 * difficulty ladder: each persona plays one legible way, named in their own
 * dialogue, so losing to Alakazam and losing to Munchlax feel like different
 * events rather than the same event at two settings.
 *
 * Every brain MUST return a move drawn from `def.legal()` (or null when
 * there is none). `table-sim.spec.ts` asserts exactly that across thousands
 * of positions — an illegal persona move would be rejected by the table host
 * and the NPC would simply stop playing, which is the worst possible bug
 * here: silent, and only on someone else's screen.
 *
 * Randomness comes from the `rng` the caller supplies (seeded from the table
 * seed and the move number), never from `Math.random`, so a persona game
 * replays identically in a test.
 */

/** i18n line suffixes every persona must provide under its `keyBase`. */
export const PERSONA_LINE_SUFFIXES = ['name', 'greet', 'tell', 'win', 'lose', 'draw'] as const;

export interface YardPersona {
    id: string;
    species: string;
    dexNo: number;
    /**
     * Root of this persona's i18n keys — `${keyBase}.greet` and friends.
     * `scripts/validate-story-keys.ts` reads these values and checks every
     * suffix in `PERSONA_LINE_SUFFIXES` resolves, so a persona added without
     * its lines fails the content gate instead of shipping raw keys.
     */
    keyBase: string;
    /** Game ids this persona will sit down for. */
    games: readonly string[];
    /** Picks a move. Must come from `def.legal(state, seat)`. */
    brain: PersonaBrain;
}

export type PersonaBrain = <S, M>(
    def: MinigameDef<S, M>,
    state: S,
    seat: number,
    rng: () => number,
) => M | null;

// ─── shared helpers ─────────────────────────────────────────────────────

function randomLegal<S, M>(def: MinigameDef<S, M>, state: S, seat: number, rng: () => number): M | null {
    const moves = def.legal(state, seat);
    return moves.length === 0 ? null : moves[Math.floor(rng() * moves.length)];
}

/** Uniform pick from a non-empty candidate list, one draw. */
function pickOne<T>(items: readonly T[], rng: () => number): T {
    return items[Math.floor(rng() * items.length)];
}

// ─── chess ──────────────────────────────────────────────────────────────

const PIECE_VALUE: Record<number, number> = {
    [PAWN]: 100,
    [KNIGHT]: 320,
    [BISHOP]: 330,
    [ROOK]: 500,
    [QUEEN]: 900,
};

/**
 * Centre weighting by square, deliberately flat at the edges. Enough shape
 * to stop the search shuffling a rook back and forth at equal material,
 * without a real piece-square table's tuning burden.
 */
const CENTRE_BONUS = [0, 1, 2, 3, 3, 2, 1, 0];

/**
 * Material plus a whisper of centre control, from `seat`'s point of view.
 *
 * Kept O(64) ON PURPOSE. The obvious "add mobility" term calls `legalMoves`
 * at every leaf, which turns a depth-3 search from milliseconds into
 * seconds — and this AI runs synchronously on the UI thread (doc 26 §4), so
 * a slow eval is a frozen tab, not just a slow move.
 */
function evaluateChess(state: ChessState, seat: number): number {
    const board = state.position.board;
    let score = 0;
    for (let index = 0; index < 64; index++) {
        const code = board[index];
        if (code === 0) continue;
        const value = PIECE_VALUE[kindOf(code)];
        // Kings are excluded from both terms: they are never captured, and
        // rewarding a centralised king would walk it into the middlegame.
        if (value === undefined) continue;
        const centre = CENTRE_BONUS[index & 7] + CENTRE_BONUS[index >> 3];
        score += (colorOf(code) === seat ? 1 : -1) * (value + centre * 2);
    }
    return score;
}

interface SearchBudget {
    nodes: number;
}

function negamaxChess(
    state: ChessState,
    seat: number,
    depth: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    if (budget.nodes <= 0) return evaluateChess(state, seat);
    budget.nodes--;

    const toMove = state.position.turn;
    const moves = boardMoves(state);
    if (moves.length === 0) {
        // Mate is worth more the sooner it lands, so a forced mate is not
        // traded away for an equal-value quiet line.
        if (inCheck(state.position)) return toMove === seat ? -100_000 - depth : 100_000 + depth;
        return 0;
    }
    if (depth === 0) return evaluateChess(state, seat);

    let best = -Infinity;
    for (const move of moves) {
        const next: ChessState = {
            position: makeMove(state.position, move, false),
            moves: state.moves,
            claimed: null,
        };
        // Negamax from the MOVING side's perspective, flipped back at the end.
        const score = -negamaxChess(next, seat === 0 ? 1 : 0, depth - 1, -beta, -alpha, budget);
        if (score > best) best = score;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
        if (budget.nodes <= 0) break;
    }
    return best;
}

/** Depth-3 alpha-beta with a node ceiling — Alakazam's chess (doc 26 §4). */
function alakazamChess(state: ChessState, seat: number, rng: () => number): ChessMove | null {
    const moves = boardMoves(state);
    if (moves.length === 0) return null;
    const budget: SearchBudget = { nodes: BALANCE.yardAlakazamNodeCap };
    let best = -Infinity;
    let bestMoves: ChessMove[] = [];
    for (const move of moves) {
        const next: ChessState = {
            position: makeMove(state.position, move, false),
            moves: state.moves,
            claimed: null,
        };
        const score = -negamaxChess(
            next,
            seat === 0 ? 1 : 0,
            BALANCE.yardAlakazamDepth - 1,
            -Infinity,
            Infinity,
            budget,
        );
        if (score > best) {
            best = score;
            bestMoves = [move];
        } else if (score === best) {
            bestMoves.push(move);
        }
        // Out of budget: play the best of what we actually searched rather
        // than freezing the tab to finish the tree.
        if (budget.nodes <= 0) break;
    }
    return pickOne(bestMoves, rng);
}

/** One ply: take the most valuable thing on offer, otherwise move at random. */
function greedyChess(state: ChessState, _seat: number, rng: () => number): ChessMove | null {
    const moves = boardMoves(state);
    if (moves.length === 0) return null;
    let best = 0;
    let bestMoves: ChessMove[] = [];
    for (const move of moves) {
        const value = PIECE_VALUE[kindOf(state.position.board[move.to])] ?? 0;
        if (value > best) {
            best = value;
            bestMoves = [move];
        } else if (value === best && best > 0) {
            bestMoves.push(move);
        }
    }
    return bestMoves.length > 0 ? pickOne(bestMoves, rng) : pickOne(moves, rng);
}

/** Captures when one is going, random otherwise — Munchlax's whole game. */
function captureBiasChess(state: ChessState, _seat: number, rng: () => number): ChessMove | null {
    const moves = boardMoves(state);
    if (moves.length === 0) return null;
    const captures = moves.filter(move => state.position.board[move.to] !== 0);
    if (captures.length > 0 && rng() < BALANCE.yardMunchlaxCaptureBias) {
        return pickOne(captures, rng);
    }
    return pickOne(moves, rng);
}

// ─── Gummi Drop ─────────────────────────────────────────────────────────

/** Win now if possible, block their win if not — the honest floor for any persona. */
function gummiTactical(
    state: GummiDropState,
    seat: number,
    rng: () => number,
    lookahead: boolean,
): GummiDropMove | null {
    const moves = GUMMI_DROP.legal(state, seat);
    if (moves.length === 0) return null;
    const opponent = (seat + 1) % 2;

    for (const move of moves) {
        if (GUMMI_DROP.apply(state, seat, move).winLine) return move;
    }
    // Their threats are read off a board where it is THEIR turn.
    const mirrored: GummiDropState = { ...state, turn: opponent };
    for (const move of GUMMI_DROP.legal(mirrored, opponent)) {
        if (GUMMI_DROP.apply(mirrored, opponent, move).winLine) return move;
    }
    if (!lookahead) return pickOne(moves, rng);

    // One ply of shape: prefer the drop that leaves us the most open threes
    // and does not hand them a winning reply.
    let best = -Infinity;
    let bestMoves: GummiDropMove[] = [];
    for (const move of moves) {
        const after = GUMMI_DROP.apply(state, seat, move);
        const gives = GUMMI_DROP.legal(after, opponent).some(
            reply => GUMMI_DROP.apply(after, opponent, reply).winLine,
        );
        const centre = 3 - Math.abs(move.col - Math.floor(GUMMI_DROP_COLS / 2));
        const score =
            (gives ? -1000 : 0) +
            gummiThreats(after, seat) * 10 -
            gummiThreats(after, opponent) * 8 +
            centre;
        if (score > best) {
            best = score;
            bestMoves = [move];
        } else if (score === best) {
            bestMoves.push(move);
        }
    }
    return pickOne(bestMoves, rng);
}

// ─── Concentration ──────────────────────────────────────────────────────

const inPlay = (state: ConcentrationState, cell: number) => state.taken[cell] < 0;

/**
 * Memory with a `recall` probability. The state carries `seen` — the cells
 * everyone at the table watched turn over — and the persona remembers a
 * given pair only `recall` of the time. That is what keeps Alakazam sharp
 * without making him unlosable, and it is the only honest way to model
 * memory when the full deal is sitting in shared state.
 */
function memoryPlay(
    state: ConcentrationState,
    seat: number,
    rng: () => number,
    recall: number,
): ConcentrationMove | null {
    const moves = CONCENTRATION.legal(state, seat);
    if (moves.length === 0) return null;
    const playable = new Set(moves.map(move => move.cell));

    // Second flip of a pair: finish it if we remember where the partner is.
    if (state.revealed.length === 1 && rng() < recall) {
        const first = state.revealed[0];
        const partner = state.seen.find(
            cell => cell !== first && playable.has(cell) && state.cards[cell] === state.cards[first],
        );
        if (partner !== undefined) return { cell: partner };
    }

    // First flip: open a pair we have already watched, both halves still in play.
    if (state.revealed.length !== 1 && rng() < recall) {
        const known = state.seen.filter(cell => playable.has(cell) && inPlay(state, cell));
        const pairFirst = known.find(cell =>
            known.some(other => other !== cell && state.cards[other] === state.cards[cell]),
        );
        if (pairFirst !== undefined) return { cell: pairFirst };
    }

    // Otherwise turn over something we have never seen, if any are left —
    // flipping a card you already forgot twice is what makes an AI look daft.
    const fresh = moves.filter(move => !state.seen.includes(move.cell));
    return pickOne(fresh.length > 0 ? fresh : moves, rng);
}

// ─── the cast ───────────────────────────────────────────────────────────

/**
 * Builds a brain that dispatches on the game id. The `unknown` casts are the
 * one place the yard's type-erased protocol shows: `MinigameDef<S, M>` is
 * generic at the call site and each per-game function knows its own concrete
 * pair. Every path still returns a move produced by that game's own
 * generator, which is what the legality test actually checks.
 */
function brainFor(handlers: {
    chess?: (state: ChessState, seat: number, rng: () => number) => ChessMove | null;
    gummi?: (state: GummiDropState, seat: number, rng: () => number) => GummiDropMove | null;
    memory?: (
        state: ConcentrationState,
        seat: number,
        rng: () => number,
    ) => ConcentrationMove | null;
}): PersonaBrain {
    return <S, M>(def: MinigameDef<S, M>, state: S, seat: number, rng: () => number): M | null => {
        const handler =
            def.id === 'chess'
                ? handlers.chess
                : def.id === 'gummi-drop'
                  ? handlers.gummi
                  : def.id === 'concentration'
                    ? handlers.memory
                    : undefined;
        if (!handler) return randomLegal(def, state, seat, rng);
        const move = (handler as (s: unknown, seat: number, rng: () => number) => unknown)(
            state,
            seat,
            rng,
        );
        return (move as M | null) ?? randomLegal(def, state, seat, rng);
    };
}

export const YARD_PERSONAS: readonly YardPersona[] = [
    {
        // The yard's host. Grabs whatever is in front of him and announces
        // his plan first, every time — doc 20 §8 calls him a terrible liar,
        // and his `tell` line is that trait made mechanical.
        id: 'munchlax',
        species: 'Munchlax',
        dexNo: 446,
        keyBase: 'story.yard.persona.munchlax',
        games: ['chess', 'gummi-drop', 'concentration'],
        brain: brainFor({
            chess: captureBiasChess,
            gummi: (state, seat, rng) => gummiTactical(state, seat, rng, false),
            memory: (state, seat, rng) => memoryPlay(state, seat, rng, 0.15),
        }),
    },
    {
        // Three plies and a node ceiling. Beatable, and beating him means
        // something — which is the entire point of having exactly one hard
        // persona rather than a slider.
        id: 'alakazam',
        species: 'Alakazam',
        dexNo: 65,
        keyBase: 'story.yard.persona.alakazam',
        games: ['chess', 'gummi-drop', 'concentration'],
        brain: brainFor({
            chess: alakazamChess,
            gummi: (state, seat, rng) => gummiTactical(state, seat, rng, true),
            memory: (state, seat, rng) => memoryPlay(state, seat, rng, 0.9),
        }),
    },
    {
        // Plays for the fun of playing. The gentlest seat at the table, and
        // the one a new player should meet first.
        id: 'bidoof',
        species: 'Bidoof',
        dexNo: 399,
        keyBase: 'story.yard.persona.bidoof',
        games: ['gummi-drop', 'concentration'],
        brain: brainFor({
            gummi: (state, seat, rng) => gummiTactical(state, seat, rng, false),
            memory: (state, seat, rng) => memoryPlay(state, seat, rng, 0.05),
        }),
    },
    {
        // Greedy to a fault: takes the biggest thing on the board and never
        // asks what happens next. Loud about it, too.
        id: 'chatot',
        species: 'Chatot',
        dexNo: 441,
        keyBase: 'story.yard.persona.chatot',
        games: ['chess', 'gummi-drop'],
        brain: brainFor({
            chess: greedyChess,
            gummi: (state, seat, rng) => gummiTactical(state, seat, rng, false),
        }),
    },
    {
        // Remembers about half of what he sees and mirrors the rest. A fair
        // third seat for Concentration, which is the game that needs one.
        id: 'wobbuffet',
        species: 'Wobbuffet',
        dexNo: 202,
        keyBase: 'story.yard.persona.wobbuffet',
        games: ['concentration', 'gummi-drop'],
        brain: brainFor({
            gummi: (state, seat, rng) => gummiTactical(state, seat, rng, false),
            memory: (state, seat, rng) => memoryPlay(state, seat, rng, 0.5),
        }),
    },
];

export function getPersona(id: string): YardPersona | undefined {
    return YARD_PERSONAS.find(persona => persona.id === id);
}

/** Personas willing to play `gameId`, in cast order. */
export function personasFor(gameId: string): YardPersona[] {
    return YARD_PERSONAS.filter(persona => persona.games.includes(gameId));
}
