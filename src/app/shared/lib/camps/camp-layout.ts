/**
 * Where a camp's residents stand and walk (doc 65 §5). Phaser-free, so
 * `camp-layout.spec.ts` stands every shipped camp map's cast on the map's own
 * collision and proves the owner's art bar for it: nobody inside a wall, on
 * a road's mouth, on the arrival spot or clipped by the painting's edge, and
 * every resident somewhere the player can actually walk up to.
 *
 * The ground is the map's real `obstacles` layer, and the body is the
 * walker's own (`walkerBodyBox`: a 16×16 feet box under the sprite's y), so a
 * resident stands only where the player could stand. That is the whole trick:
 * a spot the player's body fits is a spot a resident's feet are clear on, and
 * a spot the flood reached from the arrival is one the player can walk to.
 */

export interface CampPoint {
    readonly x: number;
    readonly y: number;
}

export interface CampRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export type CampCollider =
    | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
    | { readonly kind: 'circle'; readonly cx: number; readonly cy: number; readonly r: number };

export interface CampGround {
    readonly width: number;
    readonly height: number;
    readonly colliders: readonly CampCollider[];
    readonly exits: readonly CampRect[];
    /**
     * Authored points (house, sign …): kept clear, nobody stands on one. A
     * map also marks `keep-clear` points where the ground is walkable but no
     * resident should stand: stepping stones over water, the one stair up a
     * cliff (Tadpole Pond, Rainbow Peak).
     */
    readonly stations: readonly CampPoint[];
    /** Where the player arrives; the flood starts here. */
    readonly spawn: CampPoint;
    /**
     * Open water only a swimmer may stand in (the map's camp-only "Camp
     * water" layer). The player still cannot walk it: a swimmer out there is
     * talked to from the shore (`campOpenWater`, `CampSpot.talk`).
     */
    readonly water?: readonly CampRect[];
    /**
     * How much of the painting the camera shows at once, world px (the
     * camera's size over its zoom). A swimmer stands where the camera, which
     * follows the player along the shore, shows it whole. Without one, a
     * 16:9 screen fitted to the painting's width.
     */
    readonly view?: { readonly width: number; readonly height: number };
}

/** The flood's grid, px. Finer than a body, so narrow paths still connect. */
export const CAMP_CELL = 4;

/** How far each kind of thing is kept from a resident's feet, px. */
export const CAMP_CLEARANCE = {
    /**
     * Head room under the painting's top edge. A PMD sprite is drawn centred
     * on its (x, y), and the camera stops at the painting's edge, so a frame
     * taller than twice this would be drawn with its head cut off. 80px
     * covers every walking frame but the few giants (Wailord, Onix's line
     * of tall Idle frames stays under it).
     */
    top: 40,
    side: 16,
    bottom: 20,
    /** The arrival spot: the player must not land on somebody. */
    spawn: 40,
    station: 24,
    exit: 24,
    /** Between two residents' feet. */
    neighbour: 28,
} as const;

/** The walker's feet box relative to its (x, y): 16 wide, from y to y + 16. */
const BODY = { left: -8, right: 8, top: 0, bottom: 16 } as const;

function bodyHits(p: CampPoint, collider: CampCollider): boolean {
    const left = p.x + BODY.left;
    const right = p.x + BODY.right;
    const top = p.y + BODY.top;
    const bottom = p.y + BODY.bottom;
    if (collider.kind === 'rect') {
        return left < collider.x + collider.w && right > collider.x && top < collider.y + collider.h && bottom > collider.y;
    }
    const nx = Math.min(Math.max(collider.cx, left), right);
    const ny = Math.min(Math.max(collider.cy, top), bottom);
    return (collider.cx - nx) ** 2 + (collider.cy - ny) ** 2 < collider.r ** 2;
}

/** Could the walker's body stand at `p`? Inside the map and clear of every collider. */
export function bodyFits(p: CampPoint, ground: CampGround): boolean {
    if (p.x + BODY.left < 0 || p.x + BODY.right > ground.width) return false;
    if (p.y + BODY.top < 0 || p.y + BODY.bottom > ground.height) return false;
    return !ground.colliders.some(collider => bodyHits(p, collider));
}

const key = (p: CampPoint) => `${p.x},${p.y}`;

/** Snap a point to the flood's grid. */
export function campCell(p: CampPoint): CampPoint {
    return { x: Math.round(p.x / CAMP_CELL) * CAMP_CELL, y: Math.round(p.y / CAMP_CELL) * CAMP_CELL };
}

/**
 * Every grid point the walker can reach from the arrival, as `"x,y"` keys.
 * Empty when the arrival itself is blocked (a broken map, which the spec
 * fails loudly on rather than this guessing).
 */
export function campReach(ground: CampGround): Set<string> {
    const start = campCell(ground.spawn);
    const seen = new Set<string>();
    if (!bodyFits(start, ground)) return seen;
    const queue: CampPoint[] = [start];
    seen.add(key(start));
    while (queue.length > 0) {
        const at = queue.pop()!;
        for (const [dx, dy] of [[CAMP_CELL, 0], [-CAMP_CELL, 0], [0, CAMP_CELL], [0, -CAMP_CELL]] as const) {
            const next = { x: at.x + dx, y: at.y + dy };
            const id = key(next);
            if (seen.has(id) || !bodyFits(next, ground)) continue;
            seen.add(id);
            queue.push(next);
        }
    }
    return seen;
}

function nearRect(p: CampPoint, rect: CampRect, by: number): boolean {
    return p.x >= rect.x - by && p.x <= rect.x + rect.w + by && p.y >= rect.y - by && p.y <= rect.y + rect.h + by;
}

/** May a resident stand at `p` (ignoring the other residents)? */
export function campSpotAllowed(p: CampPoint, ground: CampGround, reach: ReadonlySet<string>): boolean {
    const c = CAMP_CLEARANCE;
    if (!reach.has(key(campCell(p)))) return false;
    if (p.y < c.top || p.y > ground.height - c.bottom) return false;
    if (p.x < c.side || p.x > ground.width - c.side) return false;
    if (Math.hypot(p.x - ground.spawn.x, p.y - ground.spawn.y) < c.spawn) return false;
    if (ground.stations.some(s => Math.hypot(s.x - p.x, s.y - p.y) < c.station)) return false;
    return !ground.exits.some(rect => nearRect(p, rect, c.exit));
}

/** Small deterministic PRNG (mulberry32), so a camp looks the same each visit of the day. */
export function campRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Up to `count` home spots, spread over the camp — `campCast` for residents
 * of no particular size.
 */
export function campSpots(ground: CampGround, count: number, seed: number): CampPoint[] {
    return campCast(ground, Array.from({ length: Math.max(0, count) }, () => CAMP_NO_EXTENT), seed)
        .filter((p): p is CampPoint => p !== null);
}

/**
 * A resident's home spot. One standing out in the camp's water also has
 * `talk`: the point on the player's ground its walk-up prompt fires from,
 * the nearest bit of shore no other resident's prompt is on.
 */
export interface CampSpot extends CampPoint {
    readonly talk?: CampPoint;
}

/**
 * A home spot for each resident, by its extent: the biggest placed first,
 * the first one random (by `seed`), every next one the allowed point
 * farthest from the arrival and from everyone already placed, and only
 * where every frame it can show stays on the painting (`campShowsWhole`).
 * Null for a resident the ground has no room left for — a crowded camp
 * shows fewer residents, never two in one spot and never one cut off by the
 * edge.
 *
 * A resident that `swims` goes out into the camp's open water when the
 * camp has any for its size (`campOpenWater`), and only there. Out there its
 * body (`bodies`: the pixels it really draws, a PMD frame's padding left
 * out) is kept off everybody else's, and it gets a shore point of
 * its own to be talked to from (`campShorePoint`); one with no free shore
 * point left is not shown, so every resident shown can be talked to.
 */
export function campCast(
    ground: CampGround,
    extents: readonly CampExtent[],
    seed: number,
    swims: readonly boolean[] = [],
    bodies: readonly CampExtent[] = extents,
): (CampSpot | null)[] {
    const reach = campReach(ground);
    const shore = [...reach].map(id => {
        const [x, y] = id.split(',').map(Number);
        return { x, y };
    });
    const pick = (ids: Iterable<string>, allowed: ReadonlySet<string>, every = 2): CampPoint[] => {
        const out: CampPoint[] = [];
        for (const id of ids) {
            const [x, y] = id.split(',').map(Number);
            const p = { x, y };
            // Every other grid point is plenty of choice on land and halves the search.
            if ((x / CAMP_CELL) % every !== 0 || (y / CAMP_CELL) % every !== 0) continue;
            if (campSpotAllowed(p, ground, allowed)) out.push(p);
        }
        // Reach is a Set in flood order; sort so the layout does not depend on it.
        return out.sort((a, b) => a.y - b.y || a.x - b.x);
    };
    const land = pick(reach, reach);
    const waterSpots = new Map<string, CampPoint[]>();
    const waterFor = (extent: CampExtent): CampPoint[] => {
        const id = `${extent.halfWidth},${extent.up},${extent.down}`;
        let found = waterSpots.get(id);
        if (!found) {
            const open = campOpenWater(ground, reach, extent);
            // Open water is scarcer for a big swimmer: every grid point counts.
            found = pick(open, open, 1);
            waterSpots.set(id, found);
        }
        return found;
    };
    const spots: (CampSpot | null)[] = extents.map(() => null);
    const size = (e: CampExtent) => e.halfWidth * (e.up + e.down);
    const order = extents.map((_, i) => i).sort((a, b) => size(extents[b]) - size(extents[a]) || a - b);
    const rand = campRandom(seed);
    const placed: { p: CampPoint; box: CampRect; wet: boolean; talk: CampPoint }[] = [];
    const choose = (candidates: readonly CampPoint[], extent: CampExtent, body: CampExtent, wet: boolean): CampSpot | null => {
        let best: CampSpot | null = null;
        let bestScore = -1;
        const first: CampSpot[] = [];
        for (const p of candidates) {
            if (!campShowsWhole(p, extent, ground)) continue;
            const box = campDrawnBox(p, body);
            // Nothing a swimmer draws lies on anybody else's drawing.
            if (placed.some(q => (wet || q.wet) && rectsOverlap(box, q.box))) continue;
            let nearest = Math.hypot(p.x - ground.spawn.x, p.y - ground.spawn.y);
            for (const q of placed) nearest = Math.min(nearest, Math.hypot(p.x - q.p.x, p.y - q.p.y));
            if (placed.length > 0 && nearest < CAMP_CLEARANCE.neighbour) continue;
            // A little noise breaks ties between equally far points, so the
            // cast does not line up on the painting's edge every time.
            if (placed.length === 0) {
                // The first one anywhere it fits, by the seed.
                const talk = wet ? campShorePoint(p, shore, []) : null;
                if (!wet || talk) first.push(talk ? { x: p.x, y: p.y, talk } : p);
                continue;
            }
            const score = nearest + rand() * 6;
            if (score <= bestScore) continue;
            let talk: CampPoint | null = null;
            if (wet) {
                talk = campShorePoint(p, shore, placed.map(q => q.talk));
                if (!talk) continue;
            }
            bestScore = score;
            best = talk ? { x: p.x, y: p.y, talk } : p;
        }
        return placed.length === 0 ? (first.length > 0 ? first[Math.floor(rand() * first.length)] : null) : best;
    };
    for (const i of order) {
        const extent = extents[i];
        const body = bodies[i] ?? extent;
        const water = swims[i] ? waterFor(body) : [];
        // A swimmer with open water to go to stays out of the player's way:
        // when the lake is full it is not shown, rather than crowding the shore.
        const spot = water.length > 0 ? choose(water, extent, body, true) : choose(land, extent, body, false);
        if (!spot) continue;
        spots[i] = spot;
        placed.push({ p: spot, box: campDrawnBox(spot, body), wet: !!spot.talk, talk: spot.talk ?? spot });
    }
    return spots;
}

function rectsOverlap(a: CampRect, b: CampRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * How far apart two residents' walk-up points are kept, px: the player
 * standing on one is always nearer it than the next, so each is its own.
 */
export const CAMP_SHORE_SPACING = 24;

/**
 * Where on the player's ground (`shore`, the reach) a swimmer at `p` is
 * talked to from: the nearest point at least `CAMP_SHORE_SPACING` from
 * every walk-up point already `taken`. Null when there is none.
 */
export function campShorePoint(p: CampPoint, shore: readonly CampPoint[], taken: readonly CampPoint[]): CampPoint | null {
    let best: CampPoint | null = null;
    let bestDistance = Infinity;
    for (const s of shore) {
        const distance = Math.hypot(s.x - p.x, s.y - p.y);
        if (distance >= bestDistance) continue;
        if (taken.some(t => Math.hypot(t.x - s.x, t.y - s.y) < CAMP_SHORE_SPACING)) continue;
        best = s;
        bestDistance = distance;
    }
    return best;
}

/** Without a measured camera: a 16:9 screen fitted to the painting's width. */
export const CAMP_VIEW_ASPECT = 9 / 16;

/** The player's drawing at the arrival, from the spawn point, px: no swimmer's drawing lies on it. */
export const CAMP_ARRIVAL_BOX: CampExtent = { halfWidth: 20, up: 32, down: 16 };

function inWater(x: number, y: number, water: readonly CampRect[]): boolean {
    return water.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

/**
 * On a camp whose water lies below the shore (Waterfall Lake), the camera
 * looks out over it: it keeps the player this far under the view's top
 * edge, px, rather than in the middle, so the lake fills the rest. Room
 * for the player and its walk-up label over its head.
 */
export const CAMP_LOOK_MARGIN = 56;

/** Does the camp's open water lie below the player's ground (the camera looks down at it)? */
export function campLooksDown(ground: CampGround, reach: ReadonlySet<string>): boolean {
    const water = ground.water ?? [];
    if (water.length === 0 || reach.size === 0) return false;
    let area = 0;
    let wetY = 0;
    for (const r of water) {
        area += r.w * r.h;
        wetY += r.w * r.h * (r.y + r.h / 2);
    }
    let dryY = 0;
    for (const id of reach) dryY += Number(id.split(',')[1]);
    return wetY / area > dryY / reach.size;
}

/** How far below the player the camera centres when it looks down at the water, px. */
export function campLookOffset(viewHeight: number): number {
    return Math.max(0, viewHeight / 2 - CAMP_LOOK_MARGIN);
}

/**
 * What the camera can show while the player stands somewhere in `reach`: it
 * follows the player (looking down at the water, `campLooksDown`) and stops
 * at the painting's edges, so this is every window it can frame, kept
 * `CAMP_VIEW_MARGIN` in from its edges. A painting smaller than the view on
 * an axis is shown whole on it.
 */
export function campShoreView(ground: CampGround, reach: ReadonlySet<string>): CampRect {
    const view = ground.view ?? { width: ground.width, height: ground.width * CAMP_VIEW_ASPECT };
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const id of reach) {
        const [x, y] = id.split(',').map(Number);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
    }
    if (x0 > x1) return { x: 0, y: 0, w: 0, h: 0 };
    const axis = (lo: number, hi: number, span: number, size: number, ahead: number): [number, number] => {
        if (span >= size) return [0, size];
        const start = (p: number) => Math.min(Math.max(0, p + ahead - span / 2), size - span);
        return [start(lo) + CAMP_VIEW_MARGIN, start(hi) + span - CAMP_VIEW_MARGIN];
    };
    const [left, right] = axis(x0, x1, view.width, ground.width, 0);
    const down = campLooksDown(ground, reach) ? campLookOffset(view.height) : 0;
    const [top, bottom] = axis(y0, y1, view.height, ground.height, down);
    return { x: left, y: top, w: right - left, h: bottom - top };
}

/** How far inside the camera's edge a swimmer's drawing is kept, px. */
export const CAMP_VIEW_MARGIN = 8;

/**
 * Where a swimmer whose body reaches `extent` may stand out in the camp's
 * water: off the player's ground, its whole body and feet over the water
 * (so never on a cliff, a bank or the waterfall), on the painting, inside
 * what the camera shows from the shore (`campShoreView`), and off the
 * player's drawing at the arrival. Empty for a camp with no water.
 */
export function campOpenWater(ground: CampGround, reach: ReadonlySet<string>, extent: CampExtent): Set<string> {
    const water = ground.water ?? [];
    const out = new Set<string>();
    if (water.length === 0 || reach.size === 0) return out;
    // A summed table of wet 4px cells answers "is this whole box wet" at once.
    const cols = Math.ceil(ground.width / CAMP_CELL);
    const rows = Math.ceil(ground.height / CAMP_CELL);
    const sum = new Int32Array((cols + 1) * (rows + 1));
    const at = (i: number, j: number) => sum[j * (cols + 1) + i];
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const wet = inWater(i * CAMP_CELL + CAMP_CELL / 2, j * CAMP_CELL + CAMP_CELL / 2, water) ? 1 : 0;
            sum[(j + 1) * (cols + 1) + i + 1] = wet + at(i + 1, j) + at(i, j + 1) - at(i, j);
        }
    }
    const allWet = (box: CampRect): boolean => {
        const i0 = Math.floor(box.x / CAMP_CELL);
        const j0 = Math.floor(box.y / CAMP_CELL);
        const i1 = Math.ceil((box.x + box.w) / CAMP_CELL);
        const j1 = Math.ceil((box.y + box.h) / CAMP_CELL);
        if (i0 < 0 || j0 < 0 || i1 > cols || j1 > rows) return false;
        return at(i1, j1) - at(i0, j1) - at(i1, j0) + at(i0, j0) === (i1 - i0) * (j1 - j0);
    };
    const view = campShoreView(ground, reach);
    const arrival = campDrawnBox(ground.spawn, CAMP_ARRIVAL_BOX);
    for (let y = 0; y <= ground.height; y += CAMP_CELL) {
        for (let x = 0; x <= ground.width; x += CAMP_CELL) {
            if (reach.has(`${x},${y}`)) continue;
            const drawn = campDrawnBox({ x, y }, extent);
            const left = Math.min(drawn.x, x + BODY.left);
            const top = Math.min(drawn.y, y + BODY.top);
            const right = Math.max(drawn.x + drawn.w, x + BODY.right);
            const bottom = Math.max(drawn.y + drawn.h, y + BODY.bottom);
            const box = { x: left, y: top, w: right - left, h: bottom - top };
            if (!inside(box, ground) || box.x < view.x || box.x + box.w > view.x + view.w || box.y < view.y || box.y + box.h > view.y + view.h) continue;
            if (rectsOverlap(box, arrival) || !allWet(box)) continue;
            out.add(`${x},${y}`);
        }
    }
    return out;
}

/** Is the straight walk from `a` to `b` on reachable ground the whole way? */
export function campWalkClear(a: CampPoint, b: CampPoint, reach: ReadonlySet<string>): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CAMP_CELL / 2)));
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (!reach.has(key(campCell({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })))) return false;
    }
    return true;
}

/**
 * Where a resident at `from` strolls next: an allowed point within `radius`
 * of its home spot, reached in a straight line over walkable ground, and not
 * within a neighbour's distance of anybody else (`others`, their CURRENT
 * spots and targets), nor with its `body` on any box in `apart` (what a
 * swimmer keeps off). Null when nothing qualifies — it stays put this beat.
 */
export function campWanderTarget(
    from: CampPoint,
    home: CampPoint,
    radius: number,
    ground: CampGround,
    reach: ReadonlySet<string>,
    others: readonly CampPoint[],
    rand: () => number,
    extent: CampExtent = CAMP_NO_EXTENT,
    apart: readonly CampRect[] = [],
    body: CampExtent = extent,
): CampPoint | null {
    for (let attempt = 0; attempt < 12; attempt++) {
        const angle = rand() * Math.PI * 2;
        const distance = radius * (0.35 + rand() * 0.65);
        const p = campCell({ x: home.x + Math.cos(angle) * distance, y: home.y + Math.sin(angle) * distance });
        if (Math.hypot(p.x - from.x, p.y - from.y) < CAMP_CELL * 2) continue;
        if (!campSpotAllowed(p, ground, reach)) continue;
        if (!campShowsWhole(p, extent, ground)) continue;
        if (others.some(o => Math.hypot(o.x - p.x, o.y - p.y) < CAMP_CLEARANCE.neighbour)) continue;
        if (apart.some(box => rectsOverlap(campDrawnBox(p, body), box))) continue;
        if (!campWalkClear(from, p, reach)) continue;
        return p;
    }
    return null;
}

/**
 * How far a resident's drawing reaches from its point, px. A PMD frame is
 * drawn centred on the point, so this is half the WIDEST frame of any
 * animation it plays (Idle, Walk, its sleep pose: a tail, a wing or a long
 * body lying down) across, and half the TALLEST above and below. Frames are
 * whole cells, so everything the art draws is inside them.
 */
export interface CampExtent {
    readonly halfWidth: number;
    readonly up: number;
    readonly down: number;
}

/** No drawing at all: only the clearances apply. */
export const CAMP_NO_EXTENT: CampExtent = { halfWidth: 0, up: 0, down: 0 };

/** The extent of a resident whose animations use these `[width, height]` frames. */
export function campExtentOf(frames: readonly (readonly number[])[]): CampExtent {
    const width = Math.max(0, ...frames.map(f => f[0]));
    const height = Math.max(0, ...frames.map(f => f[1]));
    return { halfWidth: width / 2, up: height / 2, down: height / 2 };
}

/**
 * The chat bubble a resident says its line in, world px: at most `width`
 * across (the 96px wrap and its padding) and `height` tall (two wrapped
 * lines, tail included), its tail tip `gap` over the frame's top edge.
 * Sideways it slides along the painting to stay on it
 * (`createSpeechBubble`'s `bounds`), as far as its tail lets it: the tail
 * stays `tailReach` inside the box.
 */
export const CAMP_BUBBLE = { gap: 2, width: 104, height: 32, tailReach: 8 } as const;

/** The box every frame of a resident standing at `p` is drawn inside. */
export function campDrawnBox(p: CampPoint, extent: CampExtent): CampRect {
    return { x: p.x - extent.halfWidth, y: p.y - extent.up, w: extent.halfWidth * 2, h: extent.up + extent.down };
}

function inside(box: CampRect, ground: CampGround): boolean {
    return box.x >= 0 && box.y >= 0 && box.x + box.w <= ground.width && box.y + box.h <= ground.height;
}

/**
 * Is every frame the resident can show inside the painting? The camera
 * stops at the painting's edge, and on a painting narrower than the view the
 * margin beyond it is bare, so anything past the edge is either cut off or
 * drawn on nothing.
 */
export function campShowsWhole(p: CampPoint, extent: CampExtent, ground: CampGround): boolean {
    return inside(campDrawnBox(p, extent), ground);
}

/**
 * Where a resident's bubble is drawn, standing at `p`: centred over it, slid
 * along the painting as the bubble does at run time (no further than its
 * tail allows), on top of the tallest frame.
 */
export function campBubbleBox(p: CampPoint, extent: CampExtent, ground: CampGround): CampRect {
    const { width, height, gap, tailReach } = CAMP_BUBBLE;
    const maxShift = width / 2 - tailReach;
    let left = p.x - width / 2;
    if (left < 0) left = Math.min(0, left + maxShift);
    else if (left + width > ground.width) left = Math.max(ground.width - width, left - maxShift);
    return { x: left, y: p.y - extent.up - gap - height, w: width, h: height };
}

/**
 * May a resident standing at `p` say something? Only where its bubble stays
 * on the painting too; one standing under the painting's top edge, or
 * hard against a side, keeps its thoughts to itself.
 */
export function campBubbleFits(p: CampPoint, extent: CampExtent, ground: CampGround): boolean {
    return inside(campBubbleBox(p, extent, ground), ground);
}

/**
 * The "zzZ" a sleeper's letters drift through, from its point, px: up to
 * `right` to its right and `up` over its frame's top (`sleeperLetter`'s
 * float, plus the largest letter).
 */
export const CAMP_SLEEP_LETTERS = { right: 26, up: 20 } as const;

/** May a resident standing at `p` sleep there, its letters on the painting? */
export function campLettersFit(p: CampPoint, extent: CampExtent, ground: CampGround): boolean {
    return p.x + CAMP_SLEEP_LETTERS.right <= ground.width && p.y - extent.up - CAMP_SLEEP_LETTERS.up >= 0;
}

/** The parts of a mounted district map (`DistrictMapData`) a camp reads. */
export interface CampMapLike {
    readonly widthPx: number;
    readonly heightPx: number;
    readonly campWater?: readonly CampRect[];
    readonly colliders: readonly CampCollider[];
    readonly exits: ReadonlyMap<string, CampRect>;
    readonly stations: readonly (CampPoint & { readonly name: string })[];
}

/** A camp's ground from its map: every authored point but the arrival is kept clear. */
export function campGroundOf(map: CampMapLike, spawn: CampPoint, view?: { width: number; height: number }): CampGround {
    return {
        width: map.widthPx,
        height: map.heightPx,
        colliders: map.colliders,
        exits: [...map.exits.values()],
        stations: map.stations.filter(station => station.name !== 'spawn'),
        spawn,
        water: map.campWater ?? [],
        ...(view ? { view } : {}),
    };
}
