import { randInt } from '../../../features/dungeon/lib/rng';
import type { MinigameCell, MinigameDef, MinigameOutcome, MinigameView } from './minigame-def';

/**
 * Concentration (design doc 26 §3) — the town's face-down memory game,
 * played with portraits of Pokémon the player actually knows.
 *
 * Two to four seats, so it is the yard's game for a crowd (the acceptance
 * case is three seats with two personas). Flip two: a pair scores and you
 * go again, a miss passes the turn.
 *
 * **No timers.** A mismatched pair stays face up until the NEXT flip turns
 * it back — contract rule 4 forbids the clock from being an input to the
 * rules, and "the cards flip back after 1.2 seconds" would desync two peers
 * on different frame budgets the moment one of them was in a background tab.
 * The pause a sighted player wants is a UI animation over a state that has
 * already settled, and a player who needs longer simply takes longer.
 *
 * **The deal is public.** State is shared and seeded, so a determined peer
 * could read the whole layout out of memory. That is inherent to a
 * client-authoritative P2P game with no server (doc 09) and is accepted here
 * on purpose: this is a yard game between friends, it awards the same
 * capped tickets as every other table, and hiding the deal would mean a
 * host that the other seats have to trust instead.
 */

export const CONCENTRATION_COLS = 6;
export const CONCENTRATION_ROWS = 4;
const CELL_COUNT = CONCENTRATION_COLS * CONCENTRATION_ROWS;
const PAIRS = CELL_COUNT / 2;

/**
 * Portrait pool — town regulars and starter-adjacent species, all of which
 * have portrait manifests on the CDN. Larger than `PAIRS` so two deals in a
 * row do not look like the same game.
 */
const PORTRAIT_POOL: readonly number[] = [
    4, 7, 25, 35, 40, 52, 54, 63, 92, 104, 113, 115, 133, 143, 155, 158, 172, 175,
    179, 183, 192, 194, 202, 255, 258, 261, 287, 293, 300, 315, 341, 352, 358, 387,
    390, 393, 399, 417, 427, 441, 446, 453,
];

/** Non-colour ownership tokens, one per seat (WCAG 2.2 AA). */
const SEAT_SHAPES = ['●', '◆', '▲', '■'];

export interface ConcentrationState {
    /** Dex number on each card, row-major. */
    cards: number[];
    /** Seat that claimed each card, or -1 while it is still in play. */
    taken: number[];
    /** Face-up unresolved cells: 0, 1 or 2 entries. */
    revealed: number[];
    turn: number;
    scores: number[];
    /** Pairs still on the table. */
    remaining: number;
    /**
     * Cells that have been face up at least once. Public knowledge — every
     * seat watched them turn — and it is what gives the personas an HONEST
     * memory model: a persona that could read `cards` directly would be
     * unbeatable, so `yard-personas.ts` recalls from here, imperfectly.
     */
    seen: number[];
    /** Last resolved flip, for the log ('matched' / 'missed'). */
    lastResult: 'match' | 'miss' | null;
    /** Seat that made it — a miss has already passed the turn by then. */
    lastSeat: number;
}

export interface ConcentrationMove {
    cell: number;
}

/** A miss stays face up until the next flip clears it — see the header note. */
function clearedRevealed(state: ConcentrationState): number[] {
    return state.revealed.length === 2 ? [] : [...state.revealed];
}

export const CONCENTRATION: MinigameDef<ConcentrationState, ConcentrationMove> = {
    id: 'concentration',
    minSeats: 2,
    maxSeats: 4,
    spectators: true,

    // Run inside `withSeededRng(tableSeed, …)`: every draw below is seeded,
    // so all seats deal an identical table without exchanging the layout.
    init(_seed, seats) {
        const pool = [...PORTRAIT_POOL];
        const chosen: number[] = [];
        for (let index = 0; index < PAIRS; index++) {
            chosen.push(...pool.splice(randInt(pool.length), 1));
        }
        const cards = [...chosen, ...chosen];
        // Fisher-Yates, one seeded draw per swap.
        for (let index = cards.length - 1; index > 0; index--) {
            const swap = randInt(index + 1);
            [cards[index], cards[swap]] = [cards[swap], cards[index]];
        }
        return {
            cards,
            taken: new Array<number>(CELL_COUNT).fill(-1),
            revealed: [],
            turn: 0,
            scores: new Array<number>(seats).fill(0),
            remaining: PAIRS,
            seen: [],
            lastResult: null,
            lastSeat: 0,
        };
    },

    legal(state, seat) {
        if (state.remaining === 0 || state.turn !== seat) return [];
        const facing = clearedRevealed(state);
        const moves: ConcentrationMove[] = [];
        for (let cell = 0; cell < CELL_COUNT; cell++) {
            if (state.taken[cell] < 0 && !facing.includes(cell)) moves.push({ cell });
        }
        return moves;
    },

    apply(state, seat, move) {
        const revealed = [...clearedRevealed(state), move.cell];
        const seen = state.seen.includes(move.cell) ? state.seen : [...state.seen, move.cell];
        if (revealed.length < 2) {
            return { ...state, seen, revealed, lastResult: null, lastSeat: seat };
        }
        const [first, second] = revealed;
        if (state.cards[first] !== state.cards[second]) {
            // Miss: both stay face up so everyone can see them, and the next
            // flip (by the next seat) is what turns them back.
            return {
                ...state,
                seen,
                revealed,
                turn: (seat + 1) % state.scores.length,
                lastResult: 'miss',
                lastSeat: seat,
            };
        }
        const taken = [...state.taken];
        taken[first] = seat;
        taken[second] = seat;
        const scores = [...state.scores];
        scores[seat] += 1;
        return {
            ...state,
            seen,
            taken,
            scores,
            revealed: [],
            remaining: state.remaining - 1,
            lastResult: 'match',
            lastSeat: seat,
        };
    },

    terminal(state): MinigameOutcome | null {
        if (state.remaining > 0) return null;
        const best = Math.max(...state.scores);
        const leaders = state.scores.filter(score => score === best).length;
        return {
            winner: leaders === 1 ? state.scores.indexOf(best) : null,
            reasonKey:
                leaders === 1 ? 'story.yard.memory.end.pairs' : 'story.yard.memory.end.tied',
            scores: [...state.scores],
        };
    },

    score: state => state.scores,

    view(state, focus): MinigameView {
        const seat = focus?.seat ?? null;
        const playable = new Set(
            seat === null ? [] : CONCENTRATION.legal(state, seat).map(move => move.cell),
        );
        const facing = clearedRevealed(state);
        const cells: MinigameCell[] = [];
        for (let cell = 0; cell < CELL_COUNT; cell++) {
            const owner = state.taken[cell];
            const faceUp = owner >= 0 || facing.includes(cell) || state.revealed.includes(cell);
            cells.push(
                faceUp
                    ? {
                          labelKey:
                              owner >= 0
                                  ? 'story.yard.memory.cell.claimed'
                                  : 'story.yard.memory.cell.up',
                          labelParams: { n: cell + 1, seat: owner + 1 },
                          art: { kind: 'portrait', dexNo: state.cards[cell] },
                          shape: owner >= 0 ? SEAT_SHAPES[owner] : '◇',
                          owner: owner >= 0 ? owner : null,
                          // A missed pair is still face up but back in play —
                          // it has to stay reachable or the two cards that
                          // just turned over become permanently unclickable.
                          selectable: playable.has(cell),
                          hint: playable.has(cell),
                      }
                    : {
                          labelKey: 'story.yard.memory.cell.down',
                          labelParams: { n: cell + 1 },
                          // Face-down cards carry NO art: the layout must not
                          // be readable out of the rendered DOM.
                          shape: '?',
                          owner: null,
                          faceDown: true,
                          selectable: playable.has(cell),
                          hint: playable.has(cell),
                      },
            );
        }
        return {
            cols: CONCENTRATION_COLS,
            rows: CONCENTRATION_ROWS,
            cells,
            labelKey: 'story.yard.memory.board',
            turnSeat: state.remaining === 0 ? null : state.turn,
            log:
                state.lastResult === null
                    ? []
                    : [
                          {
                              key:
                                  state.lastResult === 'match'
                                      ? 'story.yard.memory.log.match'
                                      : 'story.yard.memory.log.miss',
                              params: { seat: state.lastSeat + 1 },
                          },
                      ],
        };
    },

    /** One tap flips one card — no selection state to carry. */
    pick(state, seat, cell) {
        const legal = CONCENTRATION.legal(state, seat).some(move => move.cell === cell);
        return legal ? { move: { cell } } : { select: null };
    },
};
