import { hashString } from '@singularity/pmd-contracts';

/**
 * The minigame contract (design doc 26 §1 — the Play Yard).
 *
 * A `MinigameDef` is a PURE, DETERMINISTIC, SERIALIZABLE rules module. It is
 * the whole reason chess, Gummi Drop and Concentration can share one table
 * protocol (`seq-table.ts`), one dialog and one AI harness: the table layer
 * never knows which game it is ordering moves for.
 *
 * The five rules a def must obey — every one of them is load-bearing for
 * multiplayer convergence, and `table-sim.spec.ts` fails loudly when one is
 * broken:
 *
 * 1. **Pure.** `init`/`apply`/`legal`/`terminal`/`view` never mutate their
 *    arguments and never read anything but them. Two peers replaying the
 *    same ordered move log MUST land on identical states.
 * 2. **Deterministic.** Randomness comes only from the table seed, drawn via
 *    `rng.ts` helpers (`chance/randInt/pick`, one draw each) inside `init` —
 *    or, for AI, from the `rng` argument the caller hands `ai()`.
 * 3. **Serializable.** State and moves are plain JSON: no `Map`, no `Set`, no
 *    class instances, no `undefined` in arrays. They ride Trystero as-is and
 *    are hashed field-by-field for desync detection.
 * 4. **No wall clock in state.** `Date.now()` in a game state would make two
 *    peers disagree the moment they read it. Clocks (doc 26 §5) live in the
 *    UI layer and are never an input to the rules.
 * 5. **`legal()` is the sole validator.** There is no second opinion. The
 *    table host accepts a move iff it appears in `legal(state, seat)`, which
 *    means a rules bug can never become a divergence — both peers reject the
 *    same thing.
 */

/** Which side won, or that nobody did. Seats are indices into the seat list. */
export interface MinigameOutcome {
    /** Winning seat, or null for a draw / no-winner finish. */
    winner: number | null;
    /** i18n key describing HOW it ended — a story.yard.*.end.* key. */
    reasonKey: string;
    /** Final scores by seat, when the game has them (Concentration pairs). */
    scores?: readonly number[];
}

/** Sprite the board cell should draw. Art is a hint; text is the source of truth. */
export type MinigameArt =
    /** Pokémon walk-sprite sheet (`sprites/{dex}/…`) — chess pieces. */
    | { kind: 'species'; dexNo: number }
    /** Portrait (`portraits/{dex}/…`) — Concentration cards. */
    | { kind: 'portrait'; dexNo: number }
    /** Item sprite (`item/{texture}.png`) — Gummi Drop discs. */
    | { kind: 'item'; texture: string };

/**
 * One cell of the rendered board. Everything an assistive technology needs
 * is in `labelKey`; `art`, `shape` and `owner` are the sighted affordances.
 * WCAG 2.2 AA: `shape` exists so seat ownership never rests on colour alone.
 */
export interface MinigameCell {
    /** i18n key naming the cell's contents — a story.yard.*.cell.* key. */
    labelKey: string;
    labelParams?: Record<string, string | number>;
    art?: MinigameArt;
    /** Non-colour ownership token rendered inside the cell ('●', '▲', '♦'). */
    shape?: string;
    /** Seat that owns the occupant, or null when the cell is empty/neutral. */
    owner?: number | null;
    /** This cell can start a move for the focused seat. */
    selectable?: boolean;
    /** This cell is a legal destination for the current selection. */
    hint?: boolean;
    /** Currently selected origin (chess). */
    selected?: boolean;
    /** Concentration: the card is face down (its art must NOT be sent). */
    faceDown?: boolean;
}

/** A rendered, game-agnostic board. The only thing `BoardGridComponent` reads. */
export interface MinigameView {
    cols: number;
    rows: number;
    /** Row-major, exactly `cols * rows` entries. */
    cells: readonly MinigameCell[];
    /**
     * Draw the board turned half a turn, for a seat that sits on the far
     * side of it (chess's black). Ranks AND files are reversed together, so
     * the board is the same board seen from the other chair, never a mirror
     * image. `cells` stay in the def's own order either way: the renderer
     * maps what it draws back, and every index it emits is a `cells` index.
     */
    flipped?: boolean;
    /** Accessible name for the grid as a whole. */
    labelKey: string;
    labelParams?: Record<string, string | number>;
    /** Seat to move, or null when the game is over. */
    turnSeat: number | null;
    /** Move list / status feed, newest last. Keys, never prose. */
    log: readonly { key: string; params?: Record<string, string | number> }[];
}

/** What the view should highlight — UI selection state, never game state. */
export interface MinigameFocus {
    /** The seat whose perspective is being rendered (spectators pass null). */
    seat: number | null;
    /** Row-major index of the cell the player has selected, if any. */
    selected?: number | null;
}

/**
 * The result of touching a cell: either it produces a move, or it changes
 * (or clears) the selection. Lets one grid component drive tap-tap chess,
 * one-tap Gummi Drop and flip-two Concentration without knowing the game.
 */
export interface MinigamePick<M> {
    move?: M;
    /** New selection (null clears). Ignored when `move` is present. */
    select?: number | null;
}

/**
 * A complete game. `S` is the state, `M` the move — both plain JSON.
 */
export interface MinigameDef<S, M> {
    id: string;
    minSeats: number;
    maxSeats: number;
    /** Whether non-seated peers may watch (they receive events only). */
    spectators: boolean;

    /** Fresh state for `seats` players. Only source of randomness: `seed`. */
    init(seed: number, seats: number): S;

    /** Every move `seat` may legally play right now. Empty when it isn't their turn. */
    legal(state: S, seat: number): M[];

    /** Advance the state. Callers guarantee `move` came from `legal()`. */
    apply(state: S, seat: number, move: M): S;

    /** The outcome once the game is over, else null. */
    terminal(state: S): MinigameOutcome | null;

    /**
     * Live score by seat, for games that keep one (Concentration pairs).
     * Needed mid-game: when a seat walks away from a three-player table the
     * protocol has to award the remaining seats from somewhere, and
     * `terminal()` is still null at that point.
     */
    score?(state: S): readonly number[];

    /**
     * Persona move for an NPC seat. MUST return a move from `legal()` (or
     * null when there is none) — `table-sim.spec.ts` asserts exactly that.
     * `rng` is a seeded stream owned by the caller.
     */
    ai?(state: S, seat: number, rng: () => number): M | null;

    /** Pure projection for the UI. */
    view(state: S, focus?: MinigameFocus): MinigameView;

    /** Map a board interaction to a move or a selection change. */
    pick?(state: S, seat: number, cell: number, selected: number | null): MinigamePick<M>;
}

/**
 * Canonical serialization of a move, used to compare a submitted move
 * against the legal list. Object key order is normalized so `{a,b}` and
 * `{b,a}` — which two peers' JS engines can produce for the "same" move —
 * compare equal.
 */
export function moveKey(move: unknown): string {
    // Hot: the café hashes its whole state through this every 20 ticks on
    // every client, so it builds one string without the entries/filter/map
    // arrays. The text is unchanged — `JSON.stringify` for every scalar (a
    // non-finite number is `null`), a hole is empty, `undefined` fields are
    // skipped, keys in code-unit order.
    if (move === null || typeof move !== 'object') {
        if (typeof move === 'number') return Number.isFinite(move) ? String(move) : 'null';
        return JSON.stringify(move) ?? 'null';
    }
    if (Array.isArray(move)) {
        let text = '[';
        for (let i = 0; i < move.length; i++) {
            if (i > 0) text += ',';
            if (i in move) text += moveKey(move[i]);
        }
        return text + ']';
    }
    const record = move as Record<string, unknown>;
    let text = '{';
    let first = true;
    for (const key of Object.keys(record).sort()) {
        const value = record[key];
        if (value === undefined) continue;
        if (!first) text += ',';
        first = false;
        text += key + ':' + moveKey(value);
    }
    return text + '}';
}

/**
 * THE validator (contract rule 5). A move is legal iff it is in the list the
 * def itself produced — no parallel rule implementation exists to disagree.
 */
export function isLegalMove<S, M>(def: MinigameDef<S, M>, state: S, seat: number, move: M): boolean {
    const wanted = moveKey(move);
    return def.legal(state, seat).some(candidate => moveKey(candidate) === wanted);
}

/**
 * Structural hash of any serializable game state (FNV-1a over the canonical
 * form). Sibling of `floorStateHash` — same job, same 32-bit output, for the
 * table protocol's periodic desync fingerprint.
 */
export function hashSerializable(value: unknown): number {
    return hashString(moveKey(value));
}
