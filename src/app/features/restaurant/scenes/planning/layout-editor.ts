import type { BlueprintDef, CellKind } from '../../config/restaurant/blueprints';
import { blueprintKinds } from '../../lib/kitchen/kitchen-grid';
import type { KitchenLayout } from '../../lib/kitchen/kitchen-layout';
import type { LayoutVerdict } from '../../lib/kitchen/kitchen-layout-validator';
import { owned } from '../../lib/kitchen/kitchen-layout';
import { validateLayout } from '../../lib/kitchen/kitchen-layout-validator';
import { clamp } from '../../../../shared/lib/util/clamp';

/**
 * The planning phase's layout editor (doc 45 §15.2, R11) as a pure reducer.
 *
 * The home editor's interaction model — a cursor over the real room, a
 * docked palette, one `dispatch(action)` that every keyboard, pad and touch
 * route ends in — but not its placement code: home furniture has footprints
 * (`shared/lib/home-layout/placement.ts`) and this is a one-glyph-per-cell kitchen
 * in the blueprint's own legend. Nothing here is Phaser or Angular, so the
 * spec drives the exact code the panel and the scene layer call.
 *
 * - **Pick up** (A / Enter / tap) takes the station under the cursor, or the
 *   table a seat belongs to WITH both its seats, and leaves floor.
 * - **Put down** on floor places it; on another single-cell station it
 *   SWAPS the two — the other piece goes back where the held one came from,
 *   so swapping a sink and its rack is two presses rather than a juggle.
 * - **Rotate** (R / X) turns a held table: seats beside it, or above and below.
 * - **Cancel** (B / Esc) puts a held piece back where it was, or back in the
 *   palette if that is where it came from. A held inside wall (`partition`,
 *   R21) always goes to the palette: that is how a wall comes DOWN, and
 *   *take* puts it back up anywhere the rules allow.
 *
 * Fixed cells — the outer walls, the door, the customers' path and queue, the passes,
 * the chef spawns — refuse a piece outright, because no move could ever make
 * one valid. Everything else is ALLOWED mid-edit even when it breaks a rule
 * (a swap passes through an invalid room); `verdict()` is `validateLayout`
 * itself, so *Done* greys out with the machine's own reasons and the host
 * input it commits is one the reducer on every client will accept.
 */

/**
 * Kinds a piece may never be put on, and never be picked up from. A potted
 * plant is one: it is the blueprint's (`plants`), not a piece of the layout.
 */
const FIXED: ReadonlySet<CellKind> = new Set<CellKind>(['wall', 'door', 'path', 'pass', 'plant']);

/** Is `kind` one no piece is ever picked up from or put down on? */
export function isFixedKind(kind: CellKind): boolean {
    return FIXED.has(kind);
}

/**
 * Kinds that wait in the palette when owned but not placed (§15.1) — and
 * the inside walls a layout took down (R21).
 */
export type PaletteKind = 'table' | 'counter' | 'hatch' | 'bell' | 'mop' | 'partition';

export const PALETTE_KINDS: readonly PaletteKind[] = ['table', 'counter', 'hatch', 'bell', 'mop', 'partition'];

/**
 * The upgrade that adds each palette kind, and whether the blueprint's own
 * count is the floor. A partition has no upgrade: the blueprint's own walls
 * are all there is, listed whenever the blueprint authors one.
 */
const PALETTE_UPGRADE: Readonly<Record<PaletteKind, { upgrade?: string; authored: boolean }>> = {
    table: { upgrade: 'extra_table', authored: true },
    counter: { upgrade: 'extra_counter', authored: true },
    hatch: { upgrade: 'serving_hatch', authored: false },
    bell: { upgrade: 'call_bell', authored: false },
    mop: { upgrade: 'mop', authored: false },
    partition: { authored: true },
};

/** A table's seats: 0 = left and right of it, 1 = above and below. */
export type TableRotation = 0 | 1;

export interface HeldPiece {
    /** The cell kind as authored (slots stay slots — they resolve in the grid). */
    kind: CellKind;
    rot: TableRotation;
    /** The pot or pan a stove carries with it. */
    vessel?: 'pot' | 'pan';
    /** The cell it was taken from; -1 = the palette. */
    from: number;
}

export interface LayoutDraft {
    rows: string[];
    vessels: Record<string, 'pot' | 'pan'>;
    cursor: number;
    held: HeldPiece | null;
}

/** What the draft is checked against: the blueprint, and the run's menu and upgrades. */
export interface EditorContext {
    blueprint: BlueprintDef;
    menu: readonly string[];
    upgrades: readonly string[];
}

export type EditorAction =
    | { kind: 'move'; dx: number; dy: number }
    /** A tap: the cursor jumps there, and `act` then picks up or puts down. */
    | { kind: 'point'; cell: number; act?: boolean }
    | { kind: 'confirm' }
    | { kind: 'rotate' }
    | { kind: 'cancel' }
    | { kind: 'take'; piece: PaletteKind };

/**
 * What the last action did or refused, as an i18n key — shown on screen and
 * spoken by the live region at once (WCAG 4.1.3), because a refusal that
 * says why is the difference between a rule and a bug.
 */
export interface EditorEcho {
    key: string;
    params?: Record<string, string>;
    refused: boolean;
}

export interface EditorResult {
    draft: LayoutDraft;
    echo: EditorEcho | null;
}

/** Literal keys, so `validate:story-keys` sees every one. */
export const EDITOR_ECHO_KEYS = {
    picked: 'story.restaurant.planning.layout.echo.picked',
    placed: 'story.restaurant.planning.layout.echo.placed',
    swapped: 'story.restaurant.planning.layout.echo.swapped',
    returned: 'story.restaurant.planning.layout.echo.returned',
    stowed: 'story.restaurant.planning.layout.echo.stowed',
    taken: 'story.restaurant.planning.layout.echo.taken',
    rotated: 'story.restaurant.planning.layout.echo.rotated',
    fixed: 'story.restaurant.planning.layout.echo.fixed',
    spawn: 'story.restaurant.planning.layout.echo.spawn',
    empty: 'story.restaurant.planning.layout.echo.empty',
    occupied: 'story.restaurant.planning.layout.echo.occupied',
    outside: 'story.restaurant.planning.layout.echo.outside',
    handFull: 'story.restaurant.planning.layout.echo.handFull',
    noneLeft: 'story.restaurant.planning.layout.echo.noneLeft',
    noRotate: 'story.restaurant.planning.layout.echo.noRotate',
    nothingHeld: 'story.restaurant.planning.layout.echo.nothingHeld',
} as const;

/** Every cell kind's name, for the echo and the "under the cursor" line. */
export const PIECE_NAME_KEYS: Readonly<Record<CellKind, string>> = {
    wall: 'story.restaurant.planning.piece.wall',
    floor: 'story.restaurant.planning.piece.floor',
    crate: 'story.restaurant.planning.piece.crate',
    stove: 'story.restaurant.planning.piece.stove',
    board: 'story.restaurant.planning.piece.board',
    counter: 'story.restaurant.planning.piece.counter',
    rack: 'story.restaurant.planning.piece.rack',
    sink: 'story.restaurant.planning.piece.sink',
    bin: 'story.restaurant.planning.piece.bin',
    press: 'story.restaurant.planning.piece.press',
    pass: 'story.restaurant.planning.piece.pass',
    table: 'story.restaurant.planning.piece.table',
    seat: 'story.restaurant.planning.piece.seat',
    door: 'story.restaurant.planning.piece.door',
    path: 'story.restaurant.planning.piece.path',
    stoveSlot: 'story.restaurant.planning.piece.stoveSlot',
    boardSlot: 'story.restaurant.planning.piece.boardSlot',
    radio: 'story.restaurant.planning.piece.radio',
    hatch: 'story.restaurant.planning.piece.hatch',
    bell: 'story.restaurant.planning.piece.bell',
    mop: 'story.restaurant.planning.piece.mop',
    partition: 'story.restaurant.planning.piece.partition',
    plant: 'story.restaurant.planning.piece.plant',
};

/** A fresh draft of `layout`, the cursor on the first chef spawn. */
export function startDraft(blueprint: BlueprintDef, layout: KitchenLayout): LayoutDraft {
    const w = widthOf(blueprint);
    const [sx, sy] = blueprint.chefSpawns[0] ?? [1, 1];
    return {
        rows: [...layout.rows],
        vessels: { ...layout.vessels },
        cursor: sy * w + sx,
        held: null,
    };
}

/** The draft as the `layout` host input carries it. */
export function draftLayout(draft: LayoutDraft): KitchenLayout {
    return { rows: [...draft.rows], vessels: { ...draft.vessels } };
}

/** The machine's own verdict on the draft — the one *Done* waits for. */
export function draftVerdict(draft: LayoutDraft, ctx: EditorContext): LayoutVerdict {
    return validateLayout(ctx.blueprint, draftLayout(draft), ctx.menu, ctx.upgrades);
}

/** Has the draft moved anything? */
export function draftChanged(draft: LayoutDraft, layout: KitchenLayout): boolean {
    if (draft.held) return true;
    if (draft.rows.some((row, y) => row !== layout.rows[y])) return true;
    const a = Object.entries(draft.vessels).sort().join('|');
    const b = Object.entries(layout.vessels).sort().join('|');
    return a !== b;
}

export function draftKinds(draft: Pick<LayoutDraft, 'rows'>, blueprint: BlueprintDef): CellKind[] {
    return blueprintKinds(blueprint, draft.rows);
}

/** Cells a held piece would cover with its origin at `cell` (a table brings its seats). */
export function footprint(blueprint: BlueprintDef, piece: Pick<HeldPiece, 'kind' | 'rot'>, cell: number): number[] {
    if (piece.kind !== 'table') return [cell];
    const w = widthOf(blueprint);
    const h = blueprint.rows.length;
    const x = cell % w;
    const y = Math.floor(cell / w);
    const seats =
        piece.rot === 0
            ? [
                  [x - 1, y],
                  [x + 1, y],
              ]
            : [
                  [x, y - 1],
                  [x, y + 1],
              ];
    const out = [cell];
    for (const [sx, sy] of seats) out.push(sx < 0 || sx >= w || sy < 0 || sy >= h ? -1 : sy * w + sx);
    return out;
}

export interface PaletteEntry {
    kind: PaletteKind;
    /** Owned and not in the room (nor in hand). */
    count: number;
}

/**
 * The palette: every placeable piece the run owns that is not in the room.
 * Derived, so a buy on the Upgrades tab shows up here without an event.
 * Only kinds the run could ever have one of are listed.
 */
export function paletteOf(draft: LayoutDraft, ctx: EditorContext): PaletteEntry[] {
    const kinds = draftKinds(draft, ctx.blueprint);
    const base = blueprintKinds(ctx.blueprint);
    const out: PaletteEntry[] = [];
    for (const kind of PALETTE_KINDS) {
        const rule = PALETTE_UPGRADE[kind];
        const extra = rule.upgrade ? owned(ctx.upgrades, rule.upgrade) : 0;
        const floor = rule.authored ? base.filter(k => k === kind).length : 0;
        if (floor + extra === 0 || (rule.upgrade && extra === 0)) continue;
        const placed = kinds.filter(k => k === kind).length + (draft.held?.kind === kind ? 1 : 0);
        out.push({ kind, count: Math.max(0, floor + extra - placed) });
    }
    return out;
}

/** The one reducer: every keyboard, pad and touch route ends here. */
export function editLayout(draft: LayoutDraft, action: EditorAction, ctx: EditorContext): EditorResult {
    const w = widthOf(ctx.blueprint);
    const h = ctx.blueprint.rows.length;
    switch (action.kind) {
        case 'move': {
            const x = clamp((draft.cursor % w) + action.dx, 0, w - 1);
            const y = clamp(Math.floor(draft.cursor / w) + action.dy, 0, h - 1);
            return { draft: { ...draft, cursor: y * w + x }, echo: null };
        }
        case 'point': {
            if (!Number.isInteger(action.cell) || action.cell < 0 || action.cell >= w * h) {
                return refuse(draft, EDITOR_ECHO_KEYS.outside);
            }
            const moved = { ...draft, cursor: action.cell };
            return action.act ? confirm(moved, ctx) : { draft: moved, echo: null };
        }
        case 'confirm':
            return confirm(draft, ctx);
        case 'rotate': {
            if (!draft.held || draft.held.kind !== 'table') return refuse(draft, EDITOR_ECHO_KEYS.noRotate);
            const held = { ...draft.held, rot: (draft.held.rot === 0 ? 1 : 0) as TableRotation };
            return { draft: { ...draft, held }, echo: { key: EDITOR_ECHO_KEYS.rotated, refused: false } };
        }
        case 'cancel':
            return cancel(draft, ctx);
        case 'take': {
            if (draft.held) return refuse(draft, EDITOR_ECHO_KEYS.handFull);
            const entry = paletteOf(draft, ctx).find(e => e.kind === action.piece);
            if (!entry || entry.count <= 0) return refuse(draft, EDITOR_ECHO_KEYS.noneLeft);
            return {
                draft: { ...draft, held: { kind: action.piece, rot: 0, from: -1 } },
                echo: { key: EDITOR_ECHO_KEYS.taken, params: { piece: PIECE_NAME_KEYS[action.piece] }, refused: false },
            };
        }
    }
}

// ─── pick up / put down ───

function confirm(draft: LayoutDraft, ctx: EditorContext): EditorResult {
    return draft.held ? putDown(draft, draft.held, ctx) : pickUp(draft, ctx);
}

function pickUp(draft: LayoutDraft, ctx: EditorContext): EditorResult {
    const { blueprint } = ctx;
    const w = widthOf(blueprint);
    const kinds = draftKinds(draft, blueprint);
    const check = checkPick(kinds, w, draft.cursor);
    if (!check.ok) return refuse(draft, check.refusal.key, check.refusal.params);
    const { at, kind } = check;
    const rows = [...draft.rows];
    const vessels = { ...draft.vessels };
    const floor = charFor(blueprint, 'floor');
    const held: HeldPiece = { kind, rot: 0, from: at };
    if (kind === 'table') {
        const seats = orthogonal(w, kinds.length, at).filter(c => kinds[c] === 'seat');
        const vertical = seats.some(c => c % w === at % w);
        const horizontal = seats.some(c => Math.floor(c / w) === Math.floor(at / w));
        held.rot = vertical && !horizontal ? 1 : 0;
        for (const seat of footprint(blueprint, held, at).slice(1)) {
            if (seat >= 0 && kinds[seat] === 'seat') setCell(rows, w, seat, floor);
        }
    }
    const key = vesselKey(w, at);
    if (vessels[key]) {
        held.vessel = vessels[key];
        delete vessels[key];
    }
    setCell(rows, w, at, floor);
    return {
        draft: { ...draft, rows, vessels, held },
        echo: { key: EDITOR_ECHO_KEYS.picked, params: { piece: PIECE_NAME_KEYS[kind] }, refused: false },
    };
}

function putDown(draft: LayoutDraft, held: HeldPiece, ctx: EditorContext): EditorResult {
    const { blueprint } = ctx;
    const w = widthOf(blueprint);
    const kinds = draftKinds(draft, blueprint);
    const check = checkDrop(kinds, blueprint, held, draft.cursor);
    if (!check.ok) return refuse(draft, check.refusal.key, check.refusal.params);

    const target = draft.cursor;
    const other = kinds[target];
    const rows = [...draft.rows];
    const vessels = { ...draft.vessels };
    const name = { piece: PIECE_NAME_KEYS[held.kind] };

    if (!check.swap) {
        place(rows, vessels, w, blueprint, held, target);
        return {
            draft: { ...draft, rows, vessels, held: null },
            echo: { key: EDITOR_ECHO_KEYS.placed, params: name, refused: false },
        };
    }
    // A swap: one single-cell station for another (`checkDrop`).
    const displaced: HeldPiece = { kind: other, rot: 0, from: held.from };
    const key = vesselKey(w, target);
    if (vessels[key]) {
        displaced.vessel = vessels[key];
        delete vessels[key];
    }
    place(rows, vessels, w, blueprint, held, target);
    const echo = {
        key: EDITOR_ECHO_KEYS.swapped,
        params: { piece: PIECE_NAME_KEYS[held.kind], other: PIECE_NAME_KEYS[other] },
        refused: false,
    };
    if (held.from >= 0) {
        // The other piece goes where this one came from, which picking it up left floor.
        place(rows, vessels, w, blueprint, displaced, held.from);
        return { draft: { ...draft, rows, vessels, held: null }, echo };
    }
    // Out of the palette there is nowhere to send it back to: it is in hand now.
    return { draft: { ...draft, rows, vessels, held: displaced }, echo };
}

// ─── what can be picked up, and where a held piece can go ───

/** Why a pick or a drop is refused: an echo key and its params. */
export interface EditorRefusal {
    key: string;
    params?: Record<string, string>;
}

export type PickCheck = { ok: true; at: number; kind: CellKind } | { ok: false; refusal: EditorRefusal };

export type DropCheck = { ok: true; swap: boolean } | { ok: false; refusal: EditorRefusal };

/**
 * What picking up at `cell` would lift — the piece's own cell and kind (a
 * seat lifts the table it belongs to) — or why it can't. `kinds` is the
 * draft's grid (`draftKinds`), `w` the room's width.
 */
export function checkPick(kinds: readonly CellKind[], w: number, cell: number): PickCheck {
    const kind = kinds[cell];
    if (kind === undefined || !Number.isInteger(cell)) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.outside } };
    if (FIXED.has(kind)) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.fixed, params: { piece: PIECE_NAME_KEYS[kind] } } };
    if (kind === 'floor') return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.empty } };
    if (kind === 'seat') {
        // A seat is half of a table: lift the table it belongs to.
        const table = orthogonal(w, kinds.length, cell).find(c => kinds[c] === 'table');
        if (table === undefined) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.empty } };
        return { ok: true, at: table, kind: 'table' };
    }
    return { ok: true, at: cell, kind };
}

/**
 * Can `held` be put down with its origin at `cell`, and is that a swap?
 * Refused: a footprint off the room, any fixed cell under it, a chef spawn
 * under it, or a piece under it that is not a single-cell station to swap
 * with (tables and seats only ever go on floor, and a table only on floor).
 */
export function checkDrop(kinds: readonly CellKind[], blueprint: BlueprintDef, held: Pick<HeldPiece, 'kind' | 'rot'>, cell: number): DropCheck {
    const w = widthOf(blueprint);
    if (kinds[cell] === undefined || !Number.isInteger(cell)) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.outside } };
    const cells = footprint(blueprint, held, cell);
    if (cells.some(c => c < 0)) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.outside } };
    const blocked = cells.find(c => FIXED.has(kinds[c]));
    if (blocked !== undefined) {
        return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.fixed, params: { piece: PIECE_NAME_KEYS[kinds[blocked]] } } };
    }
    const spawns = new Set(blueprint.chefSpawns.map(([x, y]) => y * w + x));
    if (cells.some(c => spawns.has(c))) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.spawn } };
    if (cells.every(c => kinds[c] === 'floor')) return { ok: true, swap: false };
    const other = kinds[cell];
    const swappable = held.kind !== 'table' && other !== 'table' && other !== 'seat' && other !== 'floor';
    if (!swappable) return { ok: false, refusal: { key: EDITOR_ECHO_KEYS.occupied, params: { piece: PIECE_NAME_KEYS[other] } } };
    return { ok: true, swap: true };
}

/** Does a pick at `cell` lift something? */
export function canPick(draft: Pick<LayoutDraft, 'rows'>, blueprint: BlueprintDef, cell: number): boolean {
    return checkPick(draftKinds(draft, blueprint), widthOf(blueprint), cell).ok;
}

/** Would a put-down of `held` at `cell` place it or swap it? */
export function canDrop(draft: Pick<LayoutDraft, 'rows'>, blueprint: BlueprintDef, held: Pick<HeldPiece, 'kind' | 'rot'>, cell: number): boolean {
    return checkDrop(draftKinds(draft, blueprint), blueprint, held, cell).ok;
}

/**
 * The cells a press would act on right now, for the scene's overlay: empty-
 * handed, every cell holding a piece that lifts (a table's seats included);
 * holding, every cell the held piece's origin can go down on.
 */
export function actionableCells(draft: Pick<LayoutDraft, 'rows' | 'held'>, blueprint: BlueprintDef): number[] {
    const kinds = draftKinds(draft, blueprint);
    const w = widthOf(blueprint);
    const held = draft.held;
    const out: number[] = [];
    for (let c = 0; c < kinds.length; c++) {
        if (held ? checkDrop(kinds, blueprint, held, c).ok : checkPick(kinds, w, c).ok) out.push(c);
    }
    return out;
}

function cancel(draft: LayoutDraft, ctx: EditorContext): EditorResult {
    const held = draft.held;
    if (!held) return refuse(draft, EDITOR_ECHO_KEYS.nothingHeld);
    const name = { piece: PIECE_NAME_KEYS[held.kind] };
    if (held.from < 0 || held.kind === 'partition') {
        return { draft: { ...draft, held: null }, echo: { key: EDITOR_ECHO_KEYS.stowed, params: name, refused: false } };
    }
    const { blueprint } = ctx;
    const w = widthOf(blueprint);
    const kinds = draftKinds(draft, blueprint);
    const cells = footprint(blueprint, held, held.from);
    if (cells.some(c => c < 0 || kinds[c] !== 'floor')) {
        // Only reachable if something else landed on the origin; a palette
        // kind can still go back to the palette, anything else must be put down.
        if ((PALETTE_KINDS as readonly string[]).includes(held.kind)) {
            return { draft: { ...draft, held: null }, echo: { key: EDITOR_ECHO_KEYS.stowed, params: name, refused: false } };
        }
        return refuse(draft, EDITOR_ECHO_KEYS.occupied, { piece: PIECE_NAME_KEYS[kinds[held.from]] });
    }
    const rows = [...draft.rows];
    const vessels = { ...draft.vessels };
    place(rows, vessels, w, blueprint, held, held.from);
    return {
        draft: { ...draft, rows, vessels, held: null, cursor: held.from },
        echo: { key: EDITOR_ECHO_KEYS.returned, params: name, refused: false },
    };
}

function place(
    rows: string[],
    vessels: Record<string, 'pot' | 'pan'>,
    w: number,
    blueprint: BlueprintDef,
    piece: HeldPiece,
    at: number,
): void {
    setCell(rows, w, at, charFor(blueprint, piece.kind));
    if (piece.kind === 'table') {
        const seat = charFor(blueprint, 'seat');
        for (const c of footprint(blueprint, piece, at).slice(1)) setCell(rows, w, c, seat);
    }
    if (piece.vessel) vessels[vesselKey(w, at)] = piece.vessel;
}

// ─── helpers ───

function refuse(draft: LayoutDraft, key: string, params?: Record<string, string>): EditorResult {
    return { draft, echo: { key, params, refused: true } };
}

function widthOf(blueprint: BlueprintDef): number {
    return blueprint.rows[0].length;
}

function vesselKey(w: number, c: number): string {
    return `${c % w},${Math.floor(c / w)}`;
}

function setCell(rows: string[], w: number, c: number, ch: string): void {
    const x = c % w;
    const y = Math.floor(c / w);
    rows[y] = rows[y].slice(0, x) + ch + rows[y].slice(x + 1);
}

/** Up, right, down, left — in the grid's fixed neighbour order. */
function orthogonal(w: number, n: number, c: number): number[] {
    const x = c % w;
    const out: number[] = [];
    if (c - w >= 0) out.push(c - w);
    if (x + 1 < w) out.push(c + 1);
    if (c + w < n) out.push(c + w);
    if (x > 0) out.push(c - 1);
    return out;
}

/** The blueprint's legend character for `kind`. Every launch legend has one for each. */
export function charFor(blueprint: BlueprintDef, kind: CellKind): string {
    for (const [ch, k] of Object.entries(blueprint.legend)) if (k === kind) return ch;
    throw new Error(`blueprint ${blueprint.id} has no legend character for ${kind}`);
}
