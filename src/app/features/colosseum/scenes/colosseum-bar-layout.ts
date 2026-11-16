/**
 * Where each fighter's HP bar goes so that it never sits over another
 * fighter's sprite (owner 2026-10-26: Squirtles packed in a column at the
 * blue line had their bars across each other's bodies).
 *
 * Above the head is the default, and it is kept whenever it is clear. When
 * it is not (a tight column, the 30v30's ranks), the bar tries beside the
 * head, left then right, then the ground just under its own feet, and takes
 * the spot covering the least of any other fighter's drawn body and of the
 * bars already placed. The presenter draws the bars UNDER the fighters, so
 * whatever overlap is left (sprites that themselves overlap leave none
 * clear) is hidden behind a body rather than laid over it.
 *
 * Pure, in world px, and deterministic: the fighters are placed in a fixed
 * order (top to bottom, then left to right), so a still formation keeps its
 * bars still.
 */

export interface BarBox {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export interface BarRequest {
    id: string;
    /** The sprite's x (the bar centres on it). */
    cx: number;
    /** World y of the top of the bar when it sits above the head. */
    aboveTop: number;
    /** Its drawn body, which no other fighter's bar may cover. */
    body: BarBox;
}

export interface BarSpot {
    x: number;
    y: number;
    /** Which candidate won ('above' when the head was clear). */
    at: 'above' | 'left' | 'right' | 'below';
}

function overlap(a: BarBox, b: BarBox): number {
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return w > 0 && h > 0 ? w * h : 0;
}

/** How far below the head's top a beside-the-head bar sits (world px). */
const BESIDE_DROP = 5;

/** Grid cell (world px) for the overlap lookups: about a tile and a bar. */
const CELL = 32;

interface GridEntry {
    id: string | null;
    box: BarBox;
    seen: number;
}

/** Boxes bucketed by grid cell, so a candidate only meets its neighbours. */
class BoxGrid {
    private readonly cells = new Map<number, GridEntry[]>();
    /** Bumped per query; an entry already counted this query carries it (no Set per call). */
    private stamp = 0;

    private static key(cx: number, cy: number): number {
        return (cx + 4096) * 8192 + (cy + 4096);
    }

    add(id: string | null, box: BarBox): void {
        const entry: GridEntry = { id, box, seen: 0 };
        for (let cx = Math.floor(box.x0 / CELL); cx <= Math.floor(box.x1 / CELL); cx++) {
            for (let cy = Math.floor(box.y0 / CELL); cy <= Math.floor(box.y1 / CELL); cy++) {
                const k = BoxGrid.key(cx, cy);
                const list = this.cells.get(k);
                if (list) list.push(entry);
                else this.cells.set(k, [entry]);
            }
        }
    }

    /** Overlap area of `box` with every stored box except `skip`'s, each counted once. */
    cover(box: BarBox, skip: string): number {
        let total = 0;
        const stamp = ++this.stamp;
        for (let cx = Math.floor(box.x0 / CELL); cx <= Math.floor(box.x1 / CELL); cx++) {
            for (let cy = Math.floor(box.y0 / CELL); cy <= Math.floor(box.y1 / CELL); cy++) {
                const list = this.cells.get(BoxGrid.key(cx, cy));
                if (!list) continue;
                for (const e of list) {
                    if (e.id === skip || e.seen === stamp) continue;
                    e.seen = stamp;
                    total += overlap(box, e.box);
                }
            }
        }
        return total;
    }
}

/**
 * Place every requested bar (`w` x `h`, outer size). `bodies` are every
 * standing fighter's drawn box, including fighters whose bars are hidden.
 * Bodies and placed bars sit in a spatial grid, so a 30v30 costs each
 * candidate only its few neighbours, not every fighter on the field.
 */
export function layoutBars(
    requests: readonly BarRequest[],
    bodies: ReadonlyMap<string, BarBox>,
    w: number,
    h: number,
): Map<string, BarSpot> {
    const order = [...requests].sort((a, b) => a.body.y1 - b.body.y1 || a.cx - b.cx || (a.id < b.id ? -1 : 1));
    const grid = new BoxGrid();
    for (const [id, body] of bodies) grid.add(id, body);
    const out = new Map<string, BarSpot>();
    for (const r of order) {
        const x = Math.round(r.cx - w / 2);
        // Beside the head, a little below its top: level with the face, so
        // a bar at a fighter's side reads as that fighter's and not as the
        // one standing a row above.
        const besideY = Math.round(r.body.y0 + Math.min(BESIDE_DROP, (r.body.y1 - r.body.y0) / 4));
        const candidates: BarSpot[] = [
            { x, y: r.aboveTop, at: 'above' },
            // Beside the head, just clear of its own body.
            { x: Math.floor(r.body.x0) - w - 1, y: besideY, at: 'left' },
            { x: Math.ceil(r.body.x1) + 1, y: besideY, at: 'right' },
            { x, y: Math.round(r.body.y1 + 1), at: 'below' },
        ];
        let best = candidates[0]!;
        let bestScore = Infinity;
        for (const c of candidates) {
            const box = { x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + h };
            // Other bodies, and bars already placed (a bar over another bar
            // is as unreadable as one over a body).
            let score = grid.cover(box, r.id);
            // Over its own body is the one thing never allowed.
            if (overlap(box, r.body) > 0) score += w * h * 100;
            if (score < bestScore) {
                best = c;
                bestScore = score;
                if (score === 0) break;
            }
        }
        out.set(r.id, best);
        grid.add(null, { x0: best.x, y0: best.y, x1: best.x + w, y1: best.y + h });
    }
    return out;
}
