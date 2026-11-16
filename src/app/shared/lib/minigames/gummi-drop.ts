import { getItemDef } from '../../config/item-registry';
import { pick, randInt } from '../../../features/dungeon/lib/rng';
import type { MinigameCell, MinigameDef, MinigameOutcome, MinigameView } from './minigame-def';

/**
 * Gummi Drop (design doc 26 §3) — connect-four with the town's Gummi jar.
 *
 * Two players take turns dropping a Gummi into one of seven chutes; it
 * falls to the lowest free row. Four in a row (any direction) wins. The
 * 7×6 board and the four-in-a-row goal are the RULES of the game, not
 * tuning, so they live here; everything adjustable (AI look-ahead, reward
 * rates) is in `BALANCE`.
 *
 * The Gummi flavours each seat drops are drawn from the table seed, so both
 * peers render the same two colours without exchanging a word about it —
 * and because ownership is also carried as a `shape` token, the board reads
 * correctly for a player who cannot tell Red from Grass (WCAG 2.2 AA).
 */

export const GUMMI_DROP_COLS = 7;
export const GUMMI_DROP_ROWS = 6;
const CELL_COUNT = GUMMI_DROP_COLS * GUMMI_DROP_ROWS;
/** Discs in a line that wins. */
const LINE = 4;

/** Item ids of the flavours the yard's jar actually holds (all CDN-verified). */
const GUMMI_JAR = [
    'fire_gummi',
    'water_gummi',
    'grass_gummi',
    'electric_gummi',
    'psychic_gummi',
    'dark_gummi',
    'fairy_gummi',
    'ground_gummi',
] as const;

/** Non-colour ownership tokens — seat 0 is round, seat 1 is a diamond. */
const SEAT_SHAPES = ['●', '◆'];

export interface GummiDropState {
    /** Row-major, row 0 is the TOP. -1 = empty, else the owning seat. */
    cells: number[];
    /** Seat to move. */
    turn: number;
    /** Item id each seat drops, chosen from the seed. */
    gummis: string[];
    /** Cell indices of the winning line, once there is one. */
    winLine: number[] | null;
    /** Last cell filled (announced, and drawn with a marker). */
    lastCell: number | null;
    /** Plies played — the draw condition and the move list both read it. */
    plies: number;
}

export interface GummiDropMove {
    col: number;
}

const at = (col: number, row: number) => row * GUMMI_DROP_COLS + col;

/** Lowest free row in a column, or -1 when the chute is full. */
function landingRow(state: GummiDropState, col: number): number {
    for (let row = GUMMI_DROP_ROWS - 1; row >= 0; row--) {
        if (state.cells[at(col, row)] < 0) return row;
    }
    return -1;
}

/** The four ray directions a line can run along (the other four are mirrors). */
const RAYS: readonly (readonly [number, number])[] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
];

/** The winning line through (col,row) for `seat`, or null. */
function lineThrough(
    cells: readonly number[],
    col: number,
    row: number,
    seat: number,
): number[] | null {
    for (const [dx, dy] of RAYS) {
        const line = [at(col, row)];
        for (const sign of [1, -1]) {
            let x = col + dx * sign;
            let y = row + dy * sign;
            while (
                x >= 0 &&
                x < GUMMI_DROP_COLS &&
                y >= 0 &&
                y < GUMMI_DROP_ROWS &&
                cells[at(x, y)] === seat
            ) {
                line.push(at(x, y));
                x += dx * sign;
                y += dy * sign;
            }
        }
        if (line.length >= LINE) return line.sort((a, b) => a - b);
    }
    return null;
}

/**
 * Static evaluation for the persona AI: count open three-in-a-rows. Kept
 * tiny on purpose — Gummi Drop's personas are meant to be beatable by a
 * child, and the depth-limited search in `yard-personas.ts` supplies the
 * only real difficulty knob.
 */
export function gummiThreats(state: GummiDropState, seat: number): number {
    let threats = 0;
    for (let col = 0; col < GUMMI_DROP_COLS; col++) {
        const row = landingRow(state, col);
        if (row < 0) continue;
        const cells = [...state.cells];
        cells[at(col, row)] = seat;
        if (lineThrough(cells, col, row, seat)) threats++;
    }
    return threats;
}

export const GUMMI_DROP: MinigameDef<GummiDropState, GummiDropMove> = {
    id: 'gummi-drop',
    minSeats: 2,
    maxSeats: 2,
    spectators: true,

    // The caller runs init inside `withSeededRng(tableSeed, …)`, so the two
    // draws below reproduce on every peer without touching the global stream.
    init() {
        // Two DISTINCT flavours, two seeded draws (rng.ts contract: one draw
        // per helper call, so the sequence is reproducible on every peer).
        const jar = [...GUMMI_JAR];
        const first = randInt(jar.length);
        const a = jar[first];
        jar.splice(first, 1);
        const b = pick(jar);
        return {
            cells: new Array<number>(CELL_COUNT).fill(-1),
            turn: 0,
            gummis: [a, b],
            winLine: null,
            lastCell: null,
            plies: 0,
        };
    },

    legal(state, seat) {
        if (state.winLine || state.turn !== seat) return [];
        const moves: GummiDropMove[] = [];
        for (let col = 0; col < GUMMI_DROP_COLS; col++) {
            if (landingRow(state, col) >= 0) moves.push({ col });
        }
        return moves;
    },

    apply(state, seat, move) {
        const row = landingRow(state, move.col);
        const cells = [...state.cells];
        const cell = at(move.col, row);
        cells[cell] = seat;
        return {
            ...state,
            cells,
            turn: (seat + 1) % 2,
            winLine: lineThrough(cells, move.col, row, seat),
            lastCell: cell,
            plies: state.plies + 1,
        };
    },

    terminal(state): MinigameOutcome | null {
        if (state.winLine) {
            return {
                winner: state.cells[state.winLine[0]],
                reasonKey: 'story.yard.gummi.end.line',
            };
        }
        if (state.plies >= CELL_COUNT) {
            return { winner: null, reasonKey: 'story.yard.gummi.end.full' };
        }
        return null;
    },

    view(state, focus): MinigameView {
        const legalCols = new Set(
            focus?.seat === null || focus?.seat === undefined
                ? []
                : GUMMI_DROP.legal(state, focus.seat).map(move => move.col),
        );
        const cells: MinigameCell[] = [];
        for (let row = 0; row < GUMMI_DROP_ROWS; row++) {
            for (let col = 0; col < GUMMI_DROP_COLS; col++) {
                const index = at(col, row);
                const owner = state.cells[index];
                const landing = landingRow(state, col) === row && legalCols.has(col);
                cells.push(
                    owner < 0
                        ? {
                              labelKey: 'story.yard.gummi.cell.empty',
                              labelParams: { col: col + 1, row: GUMMI_DROP_ROWS - row },
                              owner: null,
                              selectable: landing,
                              hint: landing,
                          }
                        : {
                              labelKey: 'story.yard.gummi.cell.filled',
                              labelParams: {
                                  col: col + 1,
                                  row: GUMMI_DROP_ROWS - row,
                                  gummi: getItemDef(state.gummis[owner])?.name ?? '',
                                  seat: owner + 1,
                              },
                              art: {
                                  kind: 'item',
                                  texture: getItemDef(state.gummis[owner])?.texture ?? '',
                              },
                              shape: SEAT_SHAPES[owner],
                              owner,
                              selected: state.lastCell === index,
                          },
                );
            }
        }
        return {
            cols: GUMMI_DROP_COLS,
            rows: GUMMI_DROP_ROWS,
            cells,
            labelKey: 'story.yard.gummi.board',
            turnSeat: state.winLine ? null : state.turn,
            log:
                state.lastCell === null
                    ? []
                    : [
                          {
                              key: 'story.yard.gummi.log.drop',
                              params: {
                                  seat: state.cells[state.lastCell] + 1,
                                  col: (state.lastCell % GUMMI_DROP_COLS) + 1,
                              },
                          },
                      ],
        };
    },

    /** Any board cell in a playable column drops there — one tap, no selection. */
    pick(state, seat, cell) {
        const col = cell % GUMMI_DROP_COLS;
        const legal = GUMMI_DROP.legal(state, seat).some(move => move.col === col);
        return legal ? { move: { col } } : { select: null };
    },
};
