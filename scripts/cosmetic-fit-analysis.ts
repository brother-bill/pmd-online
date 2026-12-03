/**
 * Where a cosmetic belongs on one sprite frame, read off the frame's own
 * pixels and SpriteCollab's dots (doc 45 §16.7; owner, 2026-12-02: "a piplup
 * with glasses down looks fine, but when looking to the side its far above
 * its eyes, same with its hat").
 *
 * The game hangs every piece off SpriteCollab's `black` (head) dot. That dot
 * is not one body part across facings: it is the mouth from the front, the
 * snout's tip in profile and the middle of the skull from behind. A single
 * offset from it therefore sits on the eyes in one facing and above them in
 * the next. This module finds the parts themselves, so the generator
 * (`audit-cosmetic-placement.ts`) can record, per body and facing, where a
 * hat and a pair of glasses go RELATIVE TO THE DOT, and the game keeps
 * reading the dot frame by frame:
 *
 * - the **crown**: the top of the silhouette over the head's middle (the
 *   median top across a few columns, so an ear tip or a horn one or two
 *   pixels wide does not lift it);
 * - the **head's middle** `hx`: the dot's x from the front and behind; in
 *   profile the dot is the snout, so the middle is behind the eye by three
 *   quarters of the snout's length;
 * - the **eyes**: small clusters of dark pixels that are not on the outline
 *   (all eight neighbors opaque), between the crown and the dot. From the
 *   front, the pair level with each other either side of the dot; in profile,
 *   the one nearest the dot. Facing away there are none to read: the
 *   generator carries the front's eye depth below the crown round to the
 *   back (`bodyFit`).
 *
 * Pure: frames in, numbers out. No Phaser, no I/O.
 */

export interface Point { x: number; y: number }
export type Dots = Partial<Record<'black' | 'green' | 'red' | 'blue', readonly Point[]>>;

/** One untrimmed frame: RGBA pixels, row-major, and its dots. */
export interface FitFrame {
    readonly width: number;
    readonly height: number;
    readonly rgba: Uint8Array | Uint8ClampedArray;
    readonly dots: Dots | undefined;
}

/** PMD sheet rows: down, down-right, right, up-right, up, up-left, left, down-left. */
export type FacingIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const FACING_COUNT = 8;

/** Which way the snout points on screen: +1 right, -1 left, 0 straight on or away. */
export function facingSide(facing: number): -1 | 0 | 1 {
    if (facing >= 1 && facing <= 3) return 1;
    if (facing >= 5 && facing <= 7) return -1;
    return 0;
}

/** The three facings whose eyes are hidden. */
export function isBackFacing(facing: number): boolean {
    return facing >= 3 && facing <= 5;
}

/** How deep a hat's brim row sits below the crown: its own row, plus one for a snug fit. */
export const HAT_SINK_PX = 2;
/** An eye is a small mark; a bigger dark cluster is a stripe, a mouth or a shadow. */
const MAX_EYE_CLUSTER_PX = 12;
/** Darker than this (mean of R, G, B) reads as an eye's dark. */
const EYE_DARK_LUMA = 70;

export interface FrameParts {
    /** The head dot (black centroid). */
    head: Point;
    /** Top of the silhouette over the head's middle. */
    crown: number;
    /** The head's middle, across. */
    hx: number;
    /** The eyes' middle (both of them from the front), or null where none read. */
    eye: Point | null;
    /** From the front, each eye of the pair, left one first (the eyewear report reads them), or absent. */
    eyes?: readonly [Point, Point];
    /** Head width at the eyes' row (or the dot's), in pixels. */
    headWidth: number;
}

function centroid(points: readonly Point[] | undefined): Point | null {
    if (!points?.length) return null;
    let x = 0;
    let y = 0;
    for (const point of points) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
        x += point.x;
        y += point.y;
    }
    return { x: x / points.length, y: y / points.length };
}

function median(values: readonly number[]): number {
    if (values.length === 0) return NaN;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function alphaAt(frame: FitFrame, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return 0;
    return frame.rgba[(y * frame.width + x) * 4 + 3];
}

function lumaAt(frame: FitFrame, x: number, y: number): number {
    const i = (y * frame.width + x) * 4;
    return (frame.rgba[i] + frame.rgba[i + 1] + frame.rgba[i + 2]) / 3;
}

/**
 * The first SOLID row in column `x` (opaque, and the two below it too), or
 * Infinity. A speckle of gas or a spark over a head is not its top.
 */
export function columnTop(frame: FitFrame, x: number): number {
    const column = Math.round(x);
    for (let y = 0; y < frame.height; y++) {
        if (alphaAt(frame, column, y) && alphaAt(frame, column, y + 1) && alphaAt(frame, column, y + 2)) return y;
    }
    return Infinity;
}

/** The median top over columns `x - r .. x + r` (NaN over empty columns only). */
export function crownAt(frame: FitFrame, x: number, r: number): number {
    const tops: number[] = [];
    for (let c = Math.round(x) - r; c <= Math.round(x) + r; c++) {
        const top = columnTop(frame, c);
        if (Number.isFinite(top)) tops.push(top);
    }
    return median(tops);
}

/** The opaque run on row `y` containing column `x`, or the nearest one. */
export function runAt(frame: FitFrame, y: number, x: number): { a: number; b: number } | null {
    const row = Math.round(y);
    const column = Math.round(x);
    let best: { a: number; b: number; d: number } | null = null;
    for (let c = 0; c < frame.width;) {
        if (!alphaAt(frame, c, row)) {
            c++;
            continue;
        }
        let end = c;
        while (end + 1 < frame.width && alphaAt(frame, end + 1, row)) end++;
        const d = column < c ? c - column : column > end ? column - end : 0;
        if (!best || d < best.d) best = { a: c, b: end, d };
        c = end + 1;
    }
    return best ? { a: best.a, b: best.b } : null;
}

interface Cluster { x: number; y: number; size: number }

/** Dark, off-outline pixel clusters inside a box. */
function darkClusters(frame: FitFrame, x0: number, x1: number, y0: number, y1: number): Cluster[] {
    const marks = new Set<number>();
    for (let y = Math.max(1, y0); y <= Math.min(frame.height - 2, y1); y++) {
        for (let x = Math.max(1, x0); x <= Math.min(frame.width - 2, x1); x++) {
            if (!alphaAt(frame, x, y) || lumaAt(frame, x, y) >= EYE_DARK_LUMA) continue;
            let interior = true;
            for (let dy = -1; dy <= 1 && interior; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (!alphaAt(frame, x + dx, y + dy)) {
                        interior = false;
                        break;
                    }
                }
            }
            if (interior) marks.add(y * frame.width + x);
        }
    }
    const clusters: Cluster[] = [];
    const seen = new Set<number>();
    for (const start of marks) {
        if (seen.has(start)) continue;
        seen.add(start);
        const stack = [start];
        let sx = 0;
        let sy = 0;
        let size = 0;
        while (stack.length) {
            const at = stack.pop()!;
            const x = at % frame.width;
            const y = (at - x) / frame.width;
            sx += x;
            sy += y;
            size++;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const next = (y + dy) * frame.width + x + dx;
                    if (marks.has(next) && !seen.has(next)) {
                        seen.add(next);
                        stack.push(next);
                    }
                }
            }
        }
        if (size <= MAX_EYE_CLUSTER_PX) clusters.push({ x: sx / size, y: sy / size, size });
    }
    return clusters;
}

/** The pair of clusters level with each other (both eyes) above the mouth and straddling it, left one first. */
function frontEyes(clusters: readonly Cluster[], head: Point): readonly [Point, Point] | null {
    let best: { score: number; pair: readonly [Point, Point] } | null = null;
    for (let i = 0; i < clusters.length; i++) {
        for (let j = i + 1; j < clusters.length; j++) {
            const [a, b] = clusters[i].x < clusters[j].x ? [clusters[i], clusters[j]] : [clusters[j], clusters[i]];
            const dy = Math.abs(a.y - b.y);
            if (dy > 2 || b.x - a.x < 2) continue;
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            // The dot is the mouth: the eyes are above it, either side of it.
            if (mid.y > head.y - 1 || a.x > head.x + 0.5 || b.x < head.x - 0.5 || Math.abs(mid.x - head.x) > 1.5) continue;
            const score = dy + Math.abs(mid.x - head.x) + Math.hypot(mid.x - head.x, mid.y - head.y) / 4;
            if (!best || score < best.score) best = { score, pair: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] };
        }
    }
    return best?.pair ?? null;
}

const middleOf = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The head's middle across in profile: behind the eye by three quarters of the snout, else halfway to the run's middle. */
function profileMiddle(frame: FitFrame, head: Point, eye: Point | null): number {
    const run = runAt(frame, eye ? eye.y : head.y - 1, eye ? eye.x : head.x);
    if (eye) {
        const hx = eye.x - 0.75 * (head.x - eye.x);
        return run ? Math.min(Math.max(hx, run.a + 1), run.b - 1) : hx;
    }
    return run ? (head.x + (run.a + run.b) / 2) / 2 : head.x;
}

/**
 * The head's top over column `hx`: the silhouette's, or, scanning up from
 * `from` (just above an eye that was read), the head's own outline under a
 * part behind it.
 */
function crownOver(frame: FitFrame, hx: number, head: Point, from: number | null): number {
    const top = crownAt(frame, hx, 2);
    if (!Number.isFinite(top) || top > head.y + 1) return NaN;
    return (from === null ? null : innerCrown(frame, hx, top, from)) ?? top;
}

/** What a body's other facings already settled, for the frame being read. */
export interface ReadingHints {
    /** The eyes' depth below the crown, from the front (`frontEyeDepth`). */
    eyeDepth?: number;
    /** The head's middle from the dot, across, when the facing does not read it itself (a three-quarter view). */
    hxOffset?: number;
}

/**
 * The parts of one frame, or null when it has no head dot or no silhouette
 * over it.
 * - Straight on (down): both eyes, a level pair either side of the mouth.
 * - Profile: the dark mark behind the snout within two pixels of the eye
 *   line `hints.eyeDepth` puts under the crown; the head's middle from it.
 * - Three-quarter and back views read no eye: their middle is
 *   `hints.hxOffset` from the dot (half the profile's), straight away the dot.
 * Only where an eye was read is the crown looked for under a part behind the
 * head (`innerCrown`): the scan starts above that eye, never on it.
 */
export function quarterEyes(frame: FitFrame, facing: number): Point | null {
    const pair = quarterEyePair(frame, facing);
    return pair ? middleOf(pair) : null;
}

/** A three-quarter view's level eye pair, left one first (`quarterEyes` is its middle), or null. */
export function quarterEyePair(frame: FitFrame, facing: number): readonly [Point, Point] | null {
    // Measuring only (the audit's target in a three-quarter view): a level pair above the dot.
    const head = centroid(frame.dots?.black);
    if (!head || (facing !== 1 && facing !== 7)) return null;
    const crown0 = crownAt(frame, head.x, 3);
    if (!Number.isFinite(crown0) || crown0 > head.y) return null;
    const reach = Math.max(4, Math.round(Math.max(3, head.y - crown0) * 1.4));
    const clusters = darkClusters(frame, Math.round(head.x) - reach, Math.round(head.x) + reach, Math.floor(crown0) + 1, Math.round(head.y));
    let best: { score: number; pair: readonly [Point, Point] } | null = null;
    for (let i = 0; i < clusters.length; i++) {
        for (let j = i + 1; j < clusters.length; j++) {
            const a = clusters[i];
            const b = clusters[j];
            if (Math.abs(a.y - b.y) > 1.5 || Math.abs(a.x - b.x) < 2) continue;
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            if (mid.y > head.y - 1) continue;
            const score = Math.hypot(mid.x - head.x, mid.y - head.y);
            const [l, r] = a.x < b.x ? [a, b] : [b, a];
            if (!best || score < best.score) best = { score, pair: [{ x: l.x, y: l.y }, { x: r.x, y: r.y }] };
        }
    }
    return best?.pair ?? null;
}

export function frameParts(frame: FitFrame, facing: number, hints: ReadingHints = {}): FrameParts | null {
    const head = centroid(frame.dots?.black);
    if (!head) return null;
    const crown0 = crownAt(frame, head.x, 3);
    if (!Number.isFinite(crown0) || crown0 > head.y) return null;
    const span = Math.max(3, head.y - crown0);
    const side = facingSide(facing);
    const profile = facing === 2 || facing === 6;
    let hx = head.x + (side !== 0 && !profile ? hints.hxOffset ?? 0 : 0);
    if (profile) hx = profileMiddle(frame, head, null);
    let crown = crownOver(frame, hx, head, null);
    if (!Number.isFinite(crown)) return null;
    let eye: Point | null = null;
    let eyes: readonly [Point, Point] | undefined;
    if (facing === 0 || profile) {
        const reach = Math.max(4, Math.round(span * 1.4));
        const clusters = darkClusters(frame,
            Math.round(head.x) - reach, Math.round(head.x) + reach,
            Math.floor(Math.min(crown, crown0)) + 1, Math.round(head.y) + 1)
            // In profile an eye never sits in front of the snout's tip.
            .filter(c => side === 0 || (c.x - head.x) * side <= 0.5);
        if (facing === 0) {
            eyes = frontEyes(clusters, head) ?? undefined;
            eye = eyes ? middleOf(eyes) : null;
        } else if (hints.eyeDepth !== undefined && Number.isFinite(hints.eyeDepth)) {
            // The line from the head's own top: under a part behind it when there is one.
            let best: { score: number; c: Cluster } | null = null;
            for (const c of clusters) {
                const own = crownOver(frame, hx, head, Math.round(c.y) - 2);
                const miss = Math.abs(c.y - (own + hints.eyeDepth));
                if (miss > 2) continue;
                const score = miss + Math.hypot(c.x - head.x, c.y - head.y) / 4;
                if (!best || score < best.score) best = { score, c };
            }
            eye = best ? { x: best.c.x, y: best.c.y } : null;
            if (eye) hx = profileMiddle(frame, head, eye);
        }
        if (eye) {
            const again = crownOver(frame, hx, head, Math.round(eye.y) - 2);
            if (Number.isFinite(again)) crown = again;
        }
    }
    const run = runAt(frame, eye ? eye.y : head.y - 1, eye ? eye.x : head.x);
    return { head, crown, hx, eye, ...(eyes ? { eyes } : {}), headWidth: run ? run.b - run.a + 1 : 0 };
}

/** A part behind the head is at least this tall above the head's outline before it counts as one. */
const MIN_PART_ABOVE_PX = 3;
/** And the outline between them is a line, not a mark: this many dark pixels of the nine across the middle. */
const MIN_PART_EDGE_PX = 5;
const EDGE_WINDOW_PX = 4;

/**
 * The head's own top when something else rises behind it (Bulbasaur's bulb,
 * a shell's rim, a raised wing): scanning up the head's middle from just
 * above the eyes, the first row whose dark outline covers at least
 * `MIN_PART_EDGE_PX` of the nine across the middle, with an opaque part at least
 * `MIN_PART_ABOVE_PX` tall over it. Null when the scan meets the sky first
 * (the silhouette's top IS the head's), or meets a shorter mark (a tuft's
 * edge, a stripe), which the hat rides over.
 */
export function innerCrown(frame: FitFrame, hx: number, top: number, from: number): number | null {
    const x = Math.round(hx);
    const dark = (c: number, y: number) => alphaAt(frame, c, y) > 0 && lumaAt(frame, c, y) < EYE_DARK_LUMA;
    for (let y = from; y > top + MIN_PART_ABOVE_PX; y--) {
        let clear = 0;
        for (let c = x - 1; c <= x + 1; c++) if (!alphaAt(frame, c, y)) clear++;
        if (clear >= 2) return null;
        if (![x - 1, x, x + 1].some(c => dark(c, y))) continue;
        // Highlights break an outline into dashes: count its dark pixels across the head's middle.
        let count = 0;
        for (let c = x - EDGE_WINDOW_PX; c <= x + EDGE_WINDOW_PX; c++) if (dark(c, y)) count++;
        if (count < MIN_PART_EDGE_PX) continue;
        for (let up = 1; up <= MIN_PART_ABOVE_PX; up++) if (!alphaAt(frame, x, y - up)) return null;
        return y;
    }
    return null;
}

/** Where a slot's piece is seated, relative to the head dot (frame pixels). */
export interface FacingSeats {
    hat: Point | null;
    face: Point | null;
}

/** Every frame's parts, facing by facing, read in the order each facing needs the others. */
export interface BodyReading {
    eyeDepth: number;
    parts: (FrameParts | null)[][];
    /** Three-quarter views (1, 7): each frame's level eye pair and head dot, the pairs found only. */
    quarter: Point[][];
    quarterDots: Point[][];
}

/** The eyes' depth below the crown, from the front (both eyes on half the frames or more), or NaN. */
export function frontEyeDepth(front: readonly (FrameParts | null)[]): number {
    const read = front.filter((p): p is FrameParts => !!p);
    const depths = read.filter(p => p.eye).map(p => p.eye!.y - p.crown);
    return depths.length * 2 >= read.length && depths.length > 0 ? median(depths) : NaN;
}

export function readBody(framesByFacing: readonly (readonly FitFrame[])[]): BodyReading {
    const parts: (FrameParts | null)[][] = Array.from({ length: FACING_COUNT }, () => []);
    const read = (facing: number, hints: ReadingHints) => {
        parts[facing] = (framesByFacing[facing] ?? []).map(frame => frameParts(frame, facing, hints));
    };
    read(0, {});
    const eyeDepth = frontEyeDepth(parts[0]);
    read(2, { eyeDepth });
    read(6, { eyeDepth });
    const offset = (facing: number) => {
        const list = parts[facing].filter((p): p is FrameParts => !!p).map(p => p.hx - p.head.x);
        return list.length ? median(list) : 0;
    };
    // A three-quarter view turns the head half as far as a profile does.
    const right = offset(2) / 2;
    const left = offset(6) / 2;
    for (const facing of [1, 3]) read(facing, { eyeDepth, hxOffset: right });
    for (const facing of [5, 7]) read(facing, { eyeDepth, hxOffset: left });
    read(4, { eyeDepth });
    const quarter: Point[][] = Array.from({ length: FACING_COUNT }, () => []);
    const quarterDots: Point[][] = Array.from({ length: FACING_COUNT }, () => []);
    for (const facing of [1, 7]) {
        for (const frame of framesByFacing[facing] ?? []) {
            const pair = quarterEyes(frame, facing);
            const dot = centroid(frame.dots?.black);
            if (pair && dot) {
                quarter[facing].push(pair);
                quarterDots[facing].push(dot);
            }
        }
    }
    return { eyeDepth, parts, quarter, quarterDots };
}

/**
 * A body's seats in each facing, from every frame read in that facing.
 *
 * A hat sits `HAT_SINK_PX` into the crown over the head's middle. Glasses
 * sit on the eye line: its depth below the crown is read from the front,
 * where both eyes show level above the mouth, and carried to every facing,
 * since a profile's single eye is the hardest mark to tell from a nostril or
 * a mouth corner. Across, they sit between the eyes from the front, on the
 * eye in profile when it reads on half the frames (never further forward than
 * `frontmostFaceX`, the default seat unless the generator says otherwise), on the head's middle
 * from behind, and on the default seat's x (`defaultFaceX`) in a
 * three-quarter view. With no front reading at all the face keeps its default.
 */
export function bodyFit(
    framesByFacing: readonly (readonly FitFrame[])[],
    defaultFaceX: (facing: number) => number = () => 0,
    frontmostFaceX: (facing: number) => number = defaultFaceX,
): FacingSeats[] {
    return seatsOf(readBody(framesByFacing), defaultFaceX, frontmostFaceX);
}

/**
 * `frontmostFaceX` is how far forward of the dot a turned face seat may go
 * (the default seat unless given): the generator gives a profile the seat
 * that puts its one lens's front rim on the snout's tip (`eyewear-lenses.ts`),
 * so the lens covers an eye close behind the snout without poking past it.
 */
export function seatsOf(
    reading: BodyReading,
    defaultFaceX: (facing: number) => number = () => 0,
    frontmostFaceX: (facing: number) => number = defaultFaceX,
): FacingSeats[] {
    const { eyeDepth } = reading;
    return reading.parts.map((all, facing): FacingSeats => {
        const list = all.filter((p): p is FrameParts => !!p);
        if (list.length === 0) return { hat: null, face: null };
        const hat = {
            x: Math.round(median(list.map(p => p.hx - p.head.x))),
            y: Math.round(median(list.map(p => p.crown + HAT_SINK_PX - p.head.y))),
        };
        if (!Number.isFinite(eyeDepth)) return { hat, face: null };
        // A three-quarter view: its crown may be a part behind the head, so the eye line is its
        // own level pair (`quarterEyes`) on half the frames or more, and the default seat otherwise.
        if (facing === 1 || facing === 7) {
            const pairs = reading.quarter[facing].filter((p): p is Point => !!p);
            if (pairs.length === 0 || pairs.length * 2 < all.length) return { hat, face: null };
            return {
                hat,
                face: {
                    x: Math.round(median(pairs.map((p, i) => p.x - (reading.quarterDots[facing][i]?.x ?? 0)))),
                    y: Math.round(median(pairs.map((p, i) => p.y - (reading.quarterDots[facing][i]?.y ?? 0)))),
                },
            };
        }
        const seen = list.filter(p => p.eye);
        const reads = (facing === 0 || facing === 2 || facing === 6) && seen.length * 2 >= list.length;
        // On the eye where it reads on half the frames or more; the front's depth under the crown elsewhere.
        const y = Math.round(reads
            ? median(seen.map(p => p.eye!.y - p.head.y))
            : median(list.map(p => p.crown + eyeDepth - p.head.y)));
        const side = facingSide(facing);
        let x: number;
        if (isBackFacing(facing)) x = hat.x;
        else if (reads) x = Math.round(median(seen.map(p => p.eye!.x - p.head.x)));
        else x = defaultFaceX(facing);
        if (side !== 0 && !isBackFacing(facing)) x = side > 0 ? Math.min(x, frontmostFaceX(facing)) : Math.max(x, frontmostFaceX(facing));
        return { hat, face: { x, y } };
    });
}
