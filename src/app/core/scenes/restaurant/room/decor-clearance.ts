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
