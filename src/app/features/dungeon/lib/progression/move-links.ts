import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Move linking (doc 30 §1.6), as pure data.
 *
 * ## The model, and why it is a bool per gap
 *
 * Explorers of Sky links ADJACENT moves: the moves menu draws a bracket down
 * the left of a run of slots, and firing the top of the run fires the whole
 * run on one turn. So a link is a property of the GAP between slot i and slot
 * i+1, and the whole of a Pokémon's link state is one boolean per gap —
 * `links[i] === true` means "slot i chains into slot i+1".
 *
 * That shape is chosen over a list of groups (`[[0,1],[2,3]]`) for three
 * reasons, all of them about the things that move a moveset underneath it:
 *
 * - it cannot express an illegal state (overlapping groups, a slot in two
 *   chains, a group whose members are not adjacent) — those are unmakeable
 *   rather than validated-against;
 * - it rides the save as a plain `boolean[]` parallel to `moves`, exactly
 *   the way `pp` already does, so a reader who knows how PP is stored knows
 *   how this is;
 * - a move REPLACED in place (the keep-4 flow, the relearner) keeps its
 *   slot's links, which is what a player who spent a turn arranging a chain
 *   expects, and a move APPENDED lands unlinked.
 *
 * Everything here is pure and dependency-free apart from BALANCE's cap — the
 * turn engine, the ground menu and the relearner dialog all read these same
 * functions rather than each re-deriving "where does this chain end".
 */

/** Link flags parallel to a moveset: `links[i]` = slot i chains into i+1. */
export type MoveLinks = readonly boolean[];

/** Where a player is arranging links: out in a dungeon, or at a hub counter. */
export type LinkSite = 'dungeon' | 'counter';

/**
 * Does a link made HERE cost a Link Box (owner, 2026-09-22)?
 *
 * The two flags behind this are `BALANCE.linkBoxRequiredInDungeon` (true —
 * Rescue Team's rule: a link in the field is an item you spent) and
 * `BALANCE.linkBoxRequiredAtCounter` (false — Sky's: Electivire links moves
 * for a fee and the fee is money). ONE function reads them so "what does a
 * link cost" is answerable in one place rather than by auditing every site
 * that can make one.
 *
 * The `'counter'` branch has no caller in the app today: the relearner
 * station swaps moves and only ever PRESERVES the flags around a slot
 * (`normalizeMoveLinks`, never `toggleMoveLink`), which is not a link
 * operation and must stay free whatever these flags say. It exists so that
 * the day the counter grows a Link Moves page, the switch is already the
 * owner's and not a code change.
 *
 * UNLINKING never asks: breaking a chain is free everywhere, so no caller
 * consults this for a gap it is turning off.
 */
export function linkBoxRequiredAt(site: LinkSite): boolean {
    return site === 'dungeon'
        ? BALANCE.linkBoxRequiredInDungeon
        : BALANCE.linkBoxRequiredAtCounter;
}

/**
 * Normalise a stored flag array against a moveset: trimmed to the gaps that
 * exist (`moves.length - 1` of them), coerced to real booleans, and with any
 * chain longer than `BALANCE.maxLinkedMoves` cut at the cap.
 *
 * Every reader goes through this, because the array arrives from three places
 * that can all be stale: a save written before the moveset shrank, an older
 * build, and a `maxLinkedMoves` the owner has just turned DOWN. The cut is
 * applied from the START of each chain — the chain the player built keeps its
 * head, and only the tail past the cap comes off.
 */
export function normalizeMoveLinks(moves: readonly string[], links?: MoveLinks): boolean[] {
    const gaps = Math.max(0, moves.length - 1);
    const out: boolean[] = [];
    let run = 1;
    for (let i = 0; i < gaps; i++) {
        const linked = links?.[i] === true && run < BALANCE.maxLinkedMoves;
        out.push(linked);
        run = linked ? run + 1 : 1;
    }
    return out;
}

/**
 * The chain a cast starting at `index` fires, as slot indices — always at
 * least the slot itself. Reads forward only: firing the MIDDLE of a chain in
 * EoS fires from there to the end, it does not reach back to moves the player
 * has already skipped past.
 */
export function chainFrom(moves: readonly string[], links: MoveLinks, index: number): number[] {
    if (index < 0 || index >= moves.length) return [];
    const normalized = normalizeMoveLinks(moves, links);
    const chain = [index];
    while (normalized[chain[chain.length - 1]] === true && chain.length < BALANCE.maxLinkedMoves) {
        chain.push(chain[chain.length - 1] + 1);
    }
    return chain;
}

/** The chain a cast of `moveName` fires, as move names (first slot wins). */
export function chainForMove(
    moves: readonly string[],
    links: MoveLinks,
    moveName: string,
): string[] {
    const index = moves.indexOf(moveName);
    if (index === -1) return [moveName];
    return chainFrom(moves, links, index).map(slot => moves[slot]);
}

/**
 * Would toggling the gap after `index` ON produce a legal chain? False when
 * there is no slot after it, or when joining the two runs it sits between
 * would exceed `BALANCE.maxLinkedMoves`. A gap that is already on answers
 * true, because turning one OFF is always legal.
 */
export function canLinkAt(moves: readonly string[], links: MoveLinks, index: number): boolean {
    if (index < 0 || index >= moves.length - 1) return false;
    const normalized = normalizeMoveLinks(moves, links);
    if (normalized[index]) return true;
    return (
        runLengthEndingAt(normalized, index) + runLengthStartingAt(normalized, index + 1) <=
        BALANCE.maxLinkedMoves
    );
}

/**
 * Flip the gap after `index`, returning a NEW array (never mutating the one
 * passed in — the engine hands its live links to the HUD snapshot). An
 * illegal ON is refused by returning the input's normalised form, so a caller
 * that ignores `canLinkAt` gets "nothing happened" rather than a chain over
 * the cap.
 */
export function toggleMoveLink(
    moves: readonly string[],
    links: MoveLinks,
    index: number,
): boolean[] {
    const normalized = normalizeMoveLinks(moves, links);
    if (index < 0 || index >= normalized.length) return normalized;
    if (!normalized[index] && !canLinkAt(moves, normalized, index)) return normalized;
    normalized[index] = !normalized[index];
    return normalized;
}

/**
 * Accuracy multiplier for one cast in a chain of `chainLength` moves.
 *
 * EoS taxes the WHOLE link, not the moves after the first, so every cast in a
 * two-or-more chain takes the same scale — which is what makes a three-link a
 * real decision rather than a free extra turn. A chain of one is an ordinary
 * move and pays nothing.
 */
export function linkAccuracyScale(chainLength: number): number {
    return chainLength > 1 ? BALANCE.linkedMoveAccuracyScale : 1;
}

/**
 * Links after a move was APPENDED to the moveset: one more gap, unlinked.
 *
 * There is deliberately no `linksAfterReplace` beside it: a move overwritten
 * IN PLACE (the keep-4 flow, the relearner's swap) leaves the flags alone,
 * because the gaps it sits between are unchanged. Only an append adds a gap,
 * and the new slot joining whatever chain happened to end above it would
 * link two moves the player never chose to link.
 */
export function linksAfterAppend(moves: readonly string[], links: MoveLinks): boolean[] {
    return normalizeMoveLinks(moves, [...links, false]);
}

/** One step up the list (-1, towards slot 1) or down it (+1). */
export type MoveStep = -1 | 1;

/**
 * The linked chain slot `index` belongs to, as its first and last slot
 * (inclusive). A move no link touches is a chain of one: `{ start: index,
 * end: index }`. Unlike `chainFrom` this reads BACKWARDS too, because
 * reordering moves the whole chain, not the part a cast would fire.
 */
export function chainBlockAt(
    moves: readonly string[],
    links: MoveLinks,
    index: number,
): { start: number; end: number } {
    const normalized = normalizeMoveLinks(moves, links);
    let start = index;
    while (start > 0 && normalized[start - 1] === true) start--;
    let end = index;
    while (end < moves.length - 1 && normalized[end] === true) end++;
    return { start, end };
}

/**
 * Can slot `index` take one step in `step`'s direction? False at the end of
 * the list, where the step would have nowhere to go; the chain the slot is
 * in is what has to fit, so the middle of a chain at the top of the list
 * cannot move up either.
 */
export function canMoveSlot(
    moves: readonly string[],
    links: MoveLinks,
    index: number,
    step: MoveStep,
): boolean {
    if (index < 0 || index >= moves.length) return false;
    const block = chainBlockAt(moves, links, index);
    return step < 0 ? block.start > 0 : block.end < moves.length - 1;
}

/** A moveset after `moveSlot`: every parallel array in its new order. */
export interface MovedSlots<P> {
    readonly moves: string[];
    readonly links: boolean[];
    /** The PP array passed in, in the new order; absent when none was. */
    readonly pp: P[] | undefined;
    /**
     * `order[i]` is the slot the move now in slot `i` came FROM. Anything
     * else stored parallel to the moveset follows its move through
     * `reorderParallel(values, order)`.
     */
    readonly order: number[];
    /** Where the move that was in slot `from` is now. */
    readonly to: number;
}

/**
 * Move slot `from` one step up (-1) or down (+1), returning the moveset, its
 * links and its PP in the new order, or null when the step is not possible
 * (`canMoveSlot`). Never mutates what it is given.
 *
 * ## A chain moves as one block (owner, 2026-12-04)
 *
 * A link is something the player paid a Link Box for in a dungeon, so no
 * reorder may ever break one. The step therefore swaps two WHOLE chains:
 * the one `from` is in, and the neighboring chain in the direction of the
 * step. Picking up any move of a linked run carries the whole run, and a
 * single move stepping past a run jumps over all of it in one step. Each
 * chain keeps its own links inside it, and the boundaries between chains
 * stay unlinked, so no link is ever made either: the cap (`maxLinkedMoves`)
 * holds with no check, because every chain keeps its length.
 *
 * ## Everything parallel to the moveset travels with its move
 *
 * PP is stored as an array parallel to `moves` (the roster entry, the run's
 * PP snapshot), so it is reordered here with them, and a caller holding any
 * other parallel data reorders it with `order`. The PP array is expected to
 * be as long as `moves`; a slot it does not have comes back undefined at the
 * move's new index, so a caller holding a short save fills it first.
 */
export function moveSlot<P = number>(
    moves: readonly string[],
    links: MoveLinks,
    pp: readonly P[] | undefined,
    from: number,
    step: MoveStep,
): MovedSlots<P> | null {
    if (!canMoveSlot(moves, links, from, step)) return null;
    const normalized = normalizeMoveLinks(moves, links);
    const mine = chainBlockAt(moves, normalized, from);
    const theirs = chainBlockAt(moves, normalized, step < 0 ? mine.start - 1 : mine.end + 1);
    const upper = step < 0 ? theirs : mine;
    const lower = step < 0 ? mine : theirs;
    const order: number[] = [];
    for (let i = 0; i < upper.start; i++) order.push(i);
    for (let i = lower.start; i <= lower.end; i++) order.push(i);
    for (let i = upper.start; i <= upper.end; i++) order.push(i);
    for (let i = lower.end + 1; i < moves.length; i++) order.push(i);

    // A gap is linked after the swap exactly when both slots beside it came
    // from the same chain and sat next to each other in it.
    const nextLinks = order.slice(0, -1).map(
        (old, i) => order[i + 1] === old + 1 && normalized[old] === true,
    );
    return {
        moves: reorderParallel(moves, order),
        links: nextLinks,
        pp: pp ? reorderParallel(pp, order) : undefined,
        order,
        to: order.indexOf(from),
    };
}

/** `values` in the order `moveSlot` returned (`order[i]` = old slot). */
export function reorderParallel<T>(values: readonly T[], order: readonly number[]): T[] {
    return order.map(old => values[old]);
}

/** A moveset as a roster entry stores it: moves, PP and links, PP and links optional. */
export interface StoredMoveset {
    readonly moves: readonly string[];
    /** Remaining PP parallel to `moves`; absent = fully rested. */
    readonly pp?: readonly number[];
    readonly moveLinks?: readonly boolean[];
}

/**
 * The roster patch for one reorder step at the team desk: `moveSlot` over the
 * entry's own moves, links and PP. PP absent (fully rested) stays absent; a
 * PP array shorter than the moveset is filled from `maxPpOf` first, since a
 * slot it does not have is a rested one and must not come back undefined at
 * the move's new index. Null for a step off the end.
 */
export function storedMovesetAfterStep(
    entry: StoredMoveset,
    from: number,
    step: MoveStep,
    maxPpOf: (move: string) => number,
): { moves: string[]; moveLinks: boolean[]; pp?: number[] } | null {
    const stored = entry.pp;
    const pp = stored ? entry.moves.map((move, i) => stored[i] ?? maxPpOf(move)) : undefined;
    const moved = moveSlot(entry.moves, entry.moveLinks ?? [], pp, from, step);
    if (!moved) return null;
    return { moves: moved.moves, moveLinks: moved.links, ...(moved.pp ? { pp: moved.pp } : {}) };
}

/**
 * The chain bracket a moves list draws beside slot `index`: the top of a
 * chain, a middle, or its foot, and '' for a slot no link passes through.
 */
export function chainGlyph(links: MoveLinks, index: number): '┌' | '├' | '└' | '' {
    const into = links[index] === true;
    const from = index > 0 && links[index - 1] === true;
    if (from && into) return '├';
    if (from) return '└';
    if (into) return '┌';
    return '';
}

/** Longest run of linked slots ENDING at the gap before `index`, inclusive. */
function runLengthEndingAt(links: readonly boolean[], index: number): number {
    let length = 1;
    for (let i = index - 1; i >= 0 && links[i]; i--) length++;
    return length;
}

/** Longest run of linked slots STARTING at `index`. */
function runLengthStartingAt(links: readonly boolean[], index: number): number {
    let length = 1;
    for (let i = index; i < links.length && links[i]; i++) length++;
    return length;
}
