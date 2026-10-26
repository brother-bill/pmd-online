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
 * Up to `count` home spots, spread over the camp: the first one random (by
 * `seed`), every next one the allowed point farthest from the arrival and
 * from everyone already placed. Fewer than `count` when the ground runs out —
 * a crowded camp shows fewer residents, never two in one spot.
 */
export function campSpots(ground: CampGround, count: number, seed: number): CampPoint[] {
    const reach = campReach(ground);
    const candidates: CampPoint[] = [];
    for (const id of reach) {
        const [x, y] = id.split(',').map(Number);
        const p = { x, y };
        // Every other grid point is plenty of choice and halves the search.
        if ((x / CAMP_CELL) % 2 !== 0 || (y / CAMP_CELL) % 2 !== 0) continue;
        if (campSpotAllowed(p, ground, reach)) candidates.push(p);
    }
    // Reach is a Set in flood order; sort so the layout does not depend on it.
    candidates.sort((a, b) => a.y - b.y || a.x - b.x);
    if (candidates.length === 0 || count <= 0) return [];
    const rand = campRandom(seed);
    const spots: CampPoint[] = [candidates[Math.floor(rand() * candidates.length)]];
    while (spots.length < count) {
        let best: CampPoint | null = null;
        let bestScore = -1;
        for (const p of candidates) {
            let nearest = Math.hypot(p.x - ground.spawn.x, p.y - ground.spawn.y);
            for (const s of spots) nearest = Math.min(nearest, Math.hypot(p.x - s.x, p.y - s.y));
            if (nearest < CAMP_CLEARANCE.neighbour) continue;
            // A little noise breaks ties between equally far points, so the
            // cast does not line up on the painting's edge every time.
            const score = nearest + rand() * 6;
            if (score > bestScore) {
                bestScore = score;
                best = p;
            }
        }
        if (!best) break;
        spots.push(best);
    }
    return spots;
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
 * spots and targets). Null when nothing qualifies — it stays put this beat.
 */
export function campWanderTarget(
    from: CampPoint,
    home: CampPoint,
    radius: number,
    ground: CampGround,
    reach: ReadonlySet<string>,
    others: readonly CampPoint[],
    rand: () => number,
    extent?: CampExtent,
): CampPoint | null {
    for (let attempt = 0; attempt < 12; attempt++) {
        const angle = rand() * Math.PI * 2;
        const distance = radius * (0.35 + rand() * 0.65);
        const p = campCell({ x: home.x + Math.cos(angle) * distance, y: home.y + Math.sin(angle) * distance });
        if (Math.hypot(p.x - from.x, p.y - from.y) < CAMP_CELL * 2) continue;
        if (!campSpotAllowed(p, ground, reach)) continue;
        if (extent && !campShowsWhole(p, extent, ground)) continue;
        if (others.some(o => Math.hypot(o.x - p.x, o.y - p.y) < CAMP_CLEARANCE.neighbour)) continue;
        if (!campWalkClear(from, p, reach)) continue;
        return p;
    }
    return null;
}

/** Half a resident's drawn frame, measured once its sprite is up. */
export interface CampExtent {
    readonly halfWidth: number;
    readonly halfHeight: number;
}

/**
 * Is the whole frame inside the painting? A PMD sprite is drawn centred on
 * its point and the camera stops at the painting's edge, so a giant
 * (Groudon, Rayquaza, Ho-Oh) a clearance's width from the edge would be
 * drawn cut in half. The clearances in `CAMP_CLEARANCE` hold every
 * ordinary frame; this holds the rest.
 */
export function campShowsWhole(p: CampPoint, extent: CampExtent, ground: CampGround): boolean {
    return p.x - extent.halfWidth >= 0 && p.x + extent.halfWidth <= ground.width && p.y - extent.halfHeight >= 0;
}

/**
 * A home spot moved in from the painting's edge until the resident's whole
 * frame shows: straight in, onto the nearest cell that is still an allowed
 * spot and still apart from the other residents. The spot as it was when no
 * such cell exists (the frame is wider than the ground there).
 */
export function campInset(
    p: CampPoint,
    extent: CampExtent,
    ground: CampGround,
    reach: ReadonlySet<string>,
    others: readonly CampPoint[],
): CampPoint {
    if (campShowsWhole(p, extent, ground)) return p;
    const up = (v: number) => Math.ceil(v / CAMP_CELL) * CAMP_CELL;
    const down = (v: number) => Math.floor(v / CAMP_CELL) * CAMP_CELL;
    const moved = {
        x: Math.min(Math.max(p.x, up(extent.halfWidth)), down(ground.width - extent.halfWidth)),
        y: Math.max(p.y, up(extent.halfHeight)),
    };
    if (!campShowsWhole(moved, extent, ground) || !campSpotAllowed(moved, ground, reach)) return p;
    if (others.some(o => Math.hypot(o.x - moved.x, o.y - moved.y) < CAMP_CLEARANCE.neighbour)) return p;
    return moved;
}

/** The parts of a mounted district map (`DistrictMapData`) a camp reads. */
export interface CampMapLike {
    readonly widthPx: number;
    readonly heightPx: number;
    readonly colliders: readonly CampCollider[];
    readonly exits: ReadonlyMap<string, CampRect>;
    readonly stations: readonly (CampPoint & { readonly name: string })[];
}

/** A camp's ground from its map: every authored point but the arrival is kept clear. */
export function campGroundOf(map: CampMapLike, spawn: CampPoint): CampGround {
    return {
        width: map.widthPx,
        height: map.heightPx,
        colliders: map.colliders,
        exits: [...map.exits.values()],
        stations: map.stations.filter(station => station.name !== 'spawn'),
        spawn,
    };
}
