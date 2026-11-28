import { WALKER_BODY_DY } from '../../class/walker-body';
import type { StageRect } from './stage-frame';

/**
 * The ground a cutscene's cast walks on: the scene's own collision, so a
 * staged actor goes round a building instead of through it.
 *
 * Owner report 2026-11-06: Team Alakazam walked through the square's walls
 * and props. `StageActor.walkTo` was one straight tween to a spot the script
 * had worked out as an offset (`gate.x - 40`, `meet.x + 40`), and nothing
 * between the two ends, or under either, was ever asked. This is what is
 * asked now, once, for every staged walk on an outdoor map:
 *
 * - **Spots** land on ground a walker can stand on, and on the SAME ground
 *   as the player (`home`): a formation offset that falls in a wall, or in a
 *   painted garden nobody can walk into, moves to the nearest spot that is
 *   not (`nearest`).
 * - **Walks** go round what is solid (`route`): A* over a grid of the
 *   walker's body positions, then pulled tight to the fewest straight legs
 *   that are clear end to end, so a walk with nothing in the way is still
 *   the one straight line it always was.
 *
 * The collision is the walker's own: the obstacle bodies the scene built
 * for the player (the map's layer plus every solid stood up at runtime),
 * tested against the walker's 16×16 feet box (`walker-body.ts`, the box
 * `station-reach.ts` floods with) with `CLEARANCE` to spare. So anywhere an
 * actor stands or walks, the player could too.
 *
 * Phaser-free, so a spec can stand a map's real collision up from its
 * fixture and walk every scene's cast over it.
 */

/** A world-pixel point (structurally `StagePoint`). */
export interface GroundPoint {
    x: number;
    y: number;
}

/** One solid shape: the two an outdoor map's colliders come in (`ColliderSpec`). */
export type GroundCollider =
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'circle'; cx: number; cy: number; r: number };

export interface StageGroundSpec {
    /** The map's size in px; its edges are walls. */
    width: number;
    height: number;
    colliders: readonly GroundCollider[];
    /**
     * Somewhere a walker is standing (the player): spots and routes keep to
     * the ground joined to it, never a sealed pocket.
     */
    home: GroundPoint;
}

export interface StageGround {
    /**
     * The map's extent, world px: the art a story's cast stands on, which a
     * `CutsceneStage` with this ground holds its actors to (`stage-frame.ts`).
     */
    readonly bounds: StageRect;
    /** Does a walker's body fit here, on the ground joined to `home`? */
    standable(point: GroundPoint): boolean;
    /** `point` when it is standable, else the nearest standable spot. */
    nearest(point: GroundPoint): GroundPoint;
    /** Can a body walk the straight line from `a` to `b` without touching anything? */
    lineClear(a: GroundPoint, b: GroundPoint): boolean;
    /**
     * The legs of a walk from `from` toward `to`: the turns and then the
     * end, which is `nearest(to)`. When `from` is not standable (an actor
     * stood on a keeper's post behind a counter), the first leg is the
     * straight step off it onto `nearest(from)`.
     */
    route(from: GroundPoint, to: GroundPoint): GroundPoint[];
}

/** Grid resolution in px: a quarter of the body, fine enough for any gap it fits. */
const STEP = 4;
/** Collider buckets for the exact test, in px. */
const BUCKET = 32;
/** Sampling along a straight leg, in px. Below every collider's thickness. */
const LINE_STEP = 1;

/**
 * Slack around the body, px a side. Without it the cast threads gaps the
 * walker fits only pixel-perfect: the shipped square has a slot exactly 16px
 * wide at x=120, which the router used and `station-reach.ts`'s flood (whose
 * body centres sit on odd px) never reaches. With 2px a side, any gap the
 * cast takes is one the flood takes too, and a big sprite does not scrape
 * the art on its way through.
 */
const CLEARANCE = 2;
/** The walker's feet box around a sprite position (`walkerBodyBox`: centred on x, top at y), with the slack. */
const HALF = WALKER_BODY_DY + CLEARANCE;
const BODY_DY = WALKER_BODY_DY;

export function stageGround(spec: StageGroundSpec): StageGround {
    const { width, height, colliders } = spec;
    const cols = Math.floor(width / STEP) + 1;
    const rows = Math.floor(height / STEP) + 1;

    // ── The exact test: the body at a sprite position against every collider near it.
    const bucketCols = Math.ceil(width / BUCKET) + 1;
    const bucketRows = Math.ceil(height / BUCKET) + 1;
    const buckets: number[][] = Array.from({ length: bucketCols * bucketRows }, () => []);
    colliders.forEach((collider, index) => {
        const box = colliderBox(collider);
        const [c0, c1] = span(box.left - HALF, box.right + HALF, BUCKET, bucketCols);
        const [r0, r1] = span(box.top - HALF, box.bottom + HALF, BUCKET, bucketRows);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * bucketCols + c].push(index);
    });

    const clear = (x: number, y: number): boolean => {
        const cx = x;
        const cy = y + BODY_DY;
        const left = cx - HALF, right = cx + HALF, top = cy - HALF, bottom = cy + HALF;
        if (left < 0 || top < 0 || right > width || bottom > height) return false;
        const bucket = buckets[Math.floor(cy / BUCKET) * bucketCols + Math.floor(cx / BUCKET)];
        for (const index of bucket ?? []) {
            if (bodyTouches(colliders[index], left, right, top, bottom)) return false;
        }
        return true;
    };

    const lineClear = (a: GroundPoint, b: GroundPoint): boolean => {
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / LINE_STEP));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            if (!clear(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
        }
        return true;
    };

    // ── The grid: which sample positions a body fits at, and which of those home can walk to.
    const fits = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) fits[r * cols + c] = clear(c * STEP, r * STEP) ? 1 : 0;
    }
    const at = (cell: number): GroundPoint => ({ x: (cell % cols) * STEP, y: Math.floor(cell / cols) * STEP });
    const neighbours = (cell: number, visit: (next: number, cost: number) => void): void => {
        const c = cell % cols, r = Math.floor(cell / cols);
        for (const [dc, dr] of NEIGHBOURS) {
            const nc = c + dc, nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
            const next = nr * cols + nc;
            if (!fits[next]) continue;
            // No corner cutting: a diagonal needs both of its sides open.
            if (dc !== 0 && dr !== 0 && (!fits[r * cols + nc] || !fits[nr * cols + c])) continue;
            visit(next, dc !== 0 && dr !== 0 ? Math.SQRT2 : 1);
        }
    };

    /** Grid cells around a point, nearest first, that `accept` takes and a straight step reaches. */
    const nearestCell = (point: GroundPoint, accept: (cell: number) => boolean): number => {
        const pc = Math.round(point.x / STEP), pr = Math.round(point.y / STEP);
        let best = -1;
        let bestD = Infinity;
        const maxRing = Math.max(cols, rows);
        for (let ring = 0; ring <= maxRing; ring++) {
            // Every cell in a ring is at least (ring - 1) steps off the point.
            if (best >= 0 && (ring - 1) * STEP > bestD) break;
            for (let r = pr - ring; r <= pr + ring; r++) {
                if (r < 0 || r >= rows) continue;
                const edge = r === pr - ring || r === pr + ring;
                for (let c = pc - ring; c <= pc + ring; c += edge ? 1 : 2 * ring || 1) {
                    if (c < 0 || c >= cols) continue;
                    const cell = r * cols + c;
                    if (!accept(cell)) continue;
                    const d = Math.hypot(c * STEP - point.x, r * STEP - point.y);
                    if (d < bestD) {
                        best = cell;
                        bestD = d;
                    }
                }
            }
        }
        return best;
    };

    const open = new Uint8Array(cols * rows);
    const homeCell = nearestCell(spec.home, cell => fits[cell] === 1);
    if (homeCell >= 0) {
        open[homeCell] = 1;
        const queue = [homeCell];
        for (let head = 0; head < queue.length; head++) {
            neighbours(queue[head], next => {
                if (open[next]) return;
                open[next] = 1;
                queue.push(next);
            });
        }
    }

    /** An open cell a straight step from `point` reaches, or -1. */
    const footCell = (point: GroundPoint): number => {
        const c0 = Math.floor(point.x / STEP), r0 = Math.floor(point.y / STEP);
        const corners = [
            [c0, r0], [c0 + 1, r0], [c0, r0 + 1], [c0 + 1, r0 + 1],
        ]
            .filter(([c, r]) => c >= 0 && r >= 0 && c < cols && r < rows)
            .map(([c, r]) => r * cols + c)
            .sort((a, b) => dist(at(a), point) - dist(at(b), point));
        return corners.find(cell => open[cell] && lineClear(point, at(cell))) ?? -1;
    };

    const standable = (point: GroundPoint): boolean => clear(point.x, point.y) && footCell(point) >= 0;

    const nearest = (point: GroundPoint): GroundPoint => {
        if (standable(point)) return { x: point.x, y: point.y };
        const cell = nearestCell(point, candidate => open[candidate] === 1);
        return cell >= 0 ? at(cell) : { x: point.x, y: point.y };
    };

    const route = (from: GroundPoint, to: GroundPoint): GroundPoint[] => {
        const end = nearest(to);
        const legs: GroundPoint[] = [];
        let start: GroundPoint = { x: from.x, y: from.y };
        if (!standable(start)) {
            start = nearest(start);
            if (dist(start, from) > 0) legs.push(start);
        }
        if (dist(start, end) < 1) return legs.length > 0 ? legs : [end];
        if (lineClear(start, end)) return [...legs, end];
        const path = aStar(footCell(start), footCell(end));
        if (!path) return [...legs, end];
        // Pull the grid path tight: from each corner, the furthest point still
        // in a clear straight line becomes the next corner.
        const points = [start, ...path.map(at), end];
        let anchor = 0;
        while (anchor < points.length - 1) {
            let reach = anchor + 1;
            while (reach + 1 < points.length && lineClear(points[anchor], points[reach + 1])) reach++;
            legs.push(points[reach]);
            anchor = reach;
        }
        return legs;
    };

    const aStar = (startCell: number, goalCell: number): number[] | null => {
        if (startCell < 0 || goalCell < 0) return null;
        if (startCell === goalCell) return [];
        const goal = at(goalCell);
        const g = new Float64Array(cols * rows).fill(Infinity);
        const parent = new Int32Array(cols * rows).fill(-1);
        const closed = new Uint8Array(cols * rows);
        const heap = new MinHeap();
        g[startCell] = 0;
        heap.push(startCell, octile(at(startCell), goal));
        while (heap.size > 0) {
            const cell = heap.pop();
            if (cell === goalCell) {
                const path: number[] = [];
                for (let step = parent[goalCell]; step >= 0 && step !== startCell; step = parent[step]) path.push(step);
                return path.reverse();
            }
            if (closed[cell]) continue;
            closed[cell] = 1;
            neighbours(cell, (next, cost) => {
                if (!open[next] || closed[next]) return;
                const tentative = g[cell] + cost * STEP;
                if (tentative >= g[next]) return;
                g[next] = tentative;
                parent[next] = cell;
                heap.push(next, tentative + octile(at(next), goal));
            });
        }
        return null;
    };

    return { bounds: { x: 0, y: 0, width, height }, standable, nearest, lineClear, route };
}

/**
 * `stageGround` for a scene that draws its walker `scale` times larger in
 * world px (the Stadium: bodies at ×3 under a zoom-1 camera, where an
 * outdoor map draws them at ×1 under zoom 3). Arcade scales the walker's
 * 16×16 feet box with its sprite, so there it is `16 × scale` square, still
 * centred on the sprite's x with its top on the sprite's y: exactly the
 * box `stageGround` models, `scale` times over. So the ground is built in
 * the scene's px divided by `scale`, where the body is the outdoor 16, and
 * every point in and out is converted. The clearance and the grid step
 * scale with it, which keeps "any gap the cast takes, the flood takes too".
 * `scale` 1 is `stageGround` itself.
 */
export function scaledStageGround(spec: StageGroundSpec, scale: number): StageGround {
    if (!(scale > 0) || scale === 1) return stageGround(spec);
    const down = (point: GroundPoint): GroundPoint => ({ x: point.x / scale, y: point.y / scale });
    const up = (point: GroundPoint): GroundPoint => ({ x: point.x * scale, y: point.y * scale });
    const ground = stageGround({
        width: spec.width / scale,
        height: spec.height / scale,
        colliders: spec.colliders.map(collider =>
            collider.kind === 'rect'
                ? { kind: 'rect', x: collider.x / scale, y: collider.y / scale, w: collider.w / scale, h: collider.h / scale }
                : { kind: 'circle', cx: collider.cx / scale, cy: collider.cy / scale, r: collider.r / scale },
        ),
        home: down(spec.home),
    });
    return {
        bounds: { x: 0, y: 0, width: spec.width, height: spec.height },
        standable: point => ground.standable(down(point)),
        nearest: point => up(ground.nearest(down(point))),
        lineClear: (a, b) => ground.lineClear(down(a), down(b)),
        route: (from, to) => ground.route(down(from), down(to)).map(up),
    };
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
    [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

function dist(a: GroundPoint, b: GroundPoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The 8-way grid's own distance: never over-estimates, so A* stays shortest. */
function octile(a: GroundPoint, b: GroundPoint): number {
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

/** Bucket indices `[first, last]` a px range covers, clamped to the grid. */
function span(from: number, to: number, size: number, count: number): [number, number] {
    return [
        Math.min(count - 1, Math.max(0, Math.floor(from / size))),
        Math.min(count - 1, Math.max(0, Math.floor(to / size))),
    ];
}

function colliderBox(collider: GroundCollider): { left: number; right: number; top: number; bottom: number } {
    return collider.kind === 'rect'
        ? { left: collider.x, right: collider.x + collider.w, top: collider.y, bottom: collider.y + collider.h }
        : { left: collider.cx - collider.r, right: collider.cx + collider.r, top: collider.cy - collider.r, bottom: collider.cy + collider.r };
}

/**
 * Arcade's separation test, as `station-reach.ts` floods with it: boxes
 * overlap strictly (touching edges do not collide), and a circle body is
 * met by its circle, not its bounding box.
 */
function bodyTouches(collider: GroundCollider, left: number, right: number, top: number, bottom: number): boolean {
    if (collider.kind === 'rect') {
        return right > collider.x && left < collider.x + collider.w && bottom > collider.y && top < collider.y + collider.h;
    }
    const nx = Math.min(Math.max(collider.cx, left), right);
    const ny = Math.min(Math.max(collider.cy, top), bottom);
    const dx = collider.cx - nx, dy = collider.cy - ny;
    return dx * dx + dy * dy < collider.r * collider.r;
}

/** A binary min-heap of cells by score, for A*'s open list. */
class MinHeap {
    private readonly cells: number[] = [];
    private readonly scores: number[] = [];

    get size(): number {
        return this.cells.length;
    }

    push(cell: number, score: number): void {
        let i = this.cells.length;
        this.cells.push(cell);
        this.scores.push(score);
        while (i > 0) {
            const up = (i - 1) >> 1;
            if (this.scores[up] <= score) break;
            this.cells[i] = this.cells[up];
            this.scores[i] = this.scores[up];
            i = up;
        }
        this.cells[i] = cell;
        this.scores[i] = score;
    }

    pop(): number {
        const top = this.cells[0];
        const lastCell = this.cells.pop()!;
        const lastScore = this.scores.pop()!;
        const n = this.cells.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                const l = 2 * i + 1, r = l + 1;
                let m = i;
                let best = lastScore;
                if (l < n && this.scores[l] < best) {
                    m = l;
                    best = this.scores[l];
                }
                if (r < n && this.scores[r] < best) m = r;
                if (m === i) break;
                this.cells[i] = this.cells[m];
                this.scores[i] = this.scores[m];
                i = m;
            }
            this.cells[i] = lastCell;
            this.scores[i] = lastScore;
        }
        return top;
    }
}
