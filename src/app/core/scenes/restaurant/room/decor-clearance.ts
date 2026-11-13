import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import type { RoomPiece } from './room-art';

/**
 * The owner's art bar for the café's free-standing decor (#1341's review:
 * "potted plants drawn on top of seat or stool positions", "customers
 * overlap the radio"): a piece of decor stands where nothing a customer
 * uses is under it, beside it or in front of it. Pure, so `room-art.spec.ts`
 * can hold every layout to it.
 *
 * Decor is the potted plants and the radio — the pieces a layout places for
 * looks rather than for the kitchen's work. For each one:
 *
 * - **its own cell** is not a seat, a table, the runner, the door or a
 *   queue cell;
 * - **its height**: a piece taller than its cell (the plant's 23 px, the
 *   radio's 20) reaches into the cell above, and that cell may not be one
 *   of those either;
 * - **in front of it**: whoever stands on the cell BELOW rises into this one
 *   (a Pokémon is drawn about a cell tall above its feet), so that cell is
 *   not a seat, the runner, the door or the queue — the Terrace's radio sat
 *   over the queue's third cell;
 * - **beside it**: a seated customer is wider than the stool, so neither
 *   side is a seat, the door or a queue cell;
 * - **the door lane**: nothing within one cell of the doorway;
 * - **other furniture**: its frame does not overlap any other standing
 *   piece's (a counter's 4 px top, a crate, a stool), so it never reads as
 *   stacked on something.
 *
 * And for the whole room, `collisionClashes` below: what is drawn and what
 * collides are the same cells.
 */

const PX = 16;

/** The frames that are decor. */
export const DECOR_FRAMES: ReadonlySet<string> = new Set(['plant', 'station_radio']);

export interface DecorClash {
    frame: string;
    cell: number;
    why: string;
}

export interface DecorRoom {
    w: number;
    h: number;
    kinds: readonly CellKind[];
    door: number;
    /** The queue's cells, head first. */
    queue: readonly number[];
}

function rect(p: RoomPiece): { x0: number; y0: number; x1: number; y1: number } {
    const x0 = p.x - p.w * p.originX;
    const y0 = p.y - p.h * p.originY;
    return { x0, y0, x1: x0 + p.w, y1: y0 + p.h };
}

/** Every way the room's decor breaks the bar; empty when it holds. */
export function decorClashes(room: DecorRoom, pieces: readonly RoomPiece[]): DecorClash[] {
    const { w, h, kinds, door, queue } = room;
    const queued = new Set(queue);
    const kindAt = (x: number, y: number): CellKind | undefined => (x < 0 || y < 0 || x >= w || y >= h ? undefined : kinds[y * w + x]);
    const customer = (x: number, y: number) => {
        const kind = kindAt(x, y);
        return kind === 'seat' || kind === 'path' || kind === 'door' || queued.has(y * w + x);
    };
    const used = (x: number, y: number) => customer(x, y) || kindAt(x, y) === 'table';
    const clashes: DecorClash[] = [];
    const props = pieces.filter(p => p.band === 'prop');

    for (const piece of props.filter(p => DECOR_FRAMES.has(p.frame))) {
        const clash = (why: string) => clashes.push({ frame: piece.frame, cell: piece.cell, why });
        const x = piece.cell % w;
        const y = Math.floor(piece.cell / w);
        const box = rect(piece);

        if (used(x, y)) clash('stands on a seat, a table, the runner, the door or the queue');
        for (let row = Math.floor(box.y0 / PX); row < y; row++) {
            if (used(x, row)) clash(`reaches up into a seat, a table, the runner, the door or the queue at row ${row}`);
        }
        if (customer(x, y + 1)) clash('a customer standing in front of it rises over it');
        if (customer(x - 1, y) || customer(x + 1, y)) clash('a customer sits or queues beside it');
        const dx = Math.abs(x - (door % w));
        const dy = Math.abs(y - Math.floor(door / w));
        if (Math.max(dx, dy) <= 1) clash('stands in the door lane');

        for (const other of props) {
            if (other === piece) continue;
            const o = rect(other);
            if (box.x0 < o.x1 && o.x0 < box.x1 && box.y0 < o.y1 && o.y0 < box.y1) {
                clash(`overlaps ${other.frame} at cell ${other.cell}`);
            }
        }
    }
    return clashes;
}

/**
 * The room's other half of the bar (owner playtest 2026-11-13: "the
 * hitboxes weren't matching the layout" on a real shift): what is drawn
 * standing in the room and what a Pokémon collides with are the same cells.
 *
 * - **every drawn blocker has collision**: each wall tile and each standing
 *   piece (`prop`) covers only cells the walker or chef cannot enter. A
 *   piece covers the cells of its feet row whose centre it spans, so the
 *   dining table's 19 px tuck over its stools stays one cell and the
 *   chef's table's 32 px is two;
 * - **every solid cell has something drawn on it**: a wall tile or a
 *   standing piece, or a kind a service layer draws (`LAYER_DRAWN_KINDS`).
 *
 * `walkableFrames` names the pieces the walker may stand on all the same:
 * the lobby walker walks the stools (nobody is eating), a chef never does.
 * Pure, so `room-art.spec.ts` holds every layout to it in the lobby and on
 * shift, and replays the bug (the Open Kitchen drawn over the Diner's grid).
 */
export interface CollisionRoom {
    w: number;
    /** The grid the walker or the machine collides with. */
    kinds: readonly CellKind[];
    /** Can nothing stand on cell `c`? */
    solid(c: number): boolean;
    /** Kinds drawn by a layer rather than by the room's pieces. */
    layerDrawn: ReadonlySet<CellKind>;
}

export interface CollisionClash {
    cell: number;
    why: string;
}

/** The cells a drawn piece stands on: its own for a wall tile, its feet row's cells it spans for a prop. */
export function pieceCells(piece: RoomPiece, w: number): number[] {
    if (piece.cell < 0) return [];
    if (piece.band !== 'prop') return [piece.cell];
    const row = Math.floor(piece.cell / w);
    const x0 = piece.x - piece.w * piece.originX;
    const x1 = x0 + piece.w;
    const cells: number[] = [];
    for (let x = Math.floor(x0 / PX); x * PX < x1; x++) {
        const centre = x * PX + PX / 2;
        if (x >= 0 && x < w && centre >= x0 && centre <= x1) cells.push(row * w + x);
    }
    return cells;
}

/** Every disagreement between the drawn room and its collision; empty when they match. */
export function collisionClashes(
    room: CollisionRoom,
    pieces: readonly RoomPiece[],
    walkableFrames: ReadonlySet<string> = new Set(),
): CollisionClash[] {
    const { w, kinds, solid, layerDrawn } = room;
    const clashes: CollisionClash[] = [];
    const drawn = new Set<number>();
    for (const piece of pieces) {
        if (piece.band !== 'prop' && piece.band !== 'wall') continue;
        for (const c of pieceCells(piece, w)) {
            if (c >= kinds.length) continue;
            drawn.add(c);
            if (!solid(c) && !walkableFrames.has(piece.frame)) {
                clashes.push({ cell: c, why: `${piece.frame} is drawn on (${c % w}, ${Math.floor(c / w)}) but nothing collides there` });
            }
        }
    }
    kinds.forEach((kind, c) => {
        if (solid(c) && !drawn.has(c) && !layerDrawn.has(kind)) {
            clashes.push({ cell: c, why: `(${c % w}, ${Math.floor(c / w)}) is solid (${kind}) but nothing is drawn there` });
        }
    });
    return clashes;
}
