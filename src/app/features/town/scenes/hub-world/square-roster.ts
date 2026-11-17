import type { SquareTownsfolk } from './square-pois';
import type { SquarePresenceMap } from './square-presence';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';

/**
 * Who stands in a contract-built square (v4, v5): the shipped square's whole
 * cast, every time (owner 2026-10-23: "there used to be much more pokemon in
 * the hub world plaza like the blue psyduck"). v4 stood only the townsfolk
 * its contract happened to name, which was none of them.
 *
 * Each row stands where the art says when it says (`placed`: v4's
 * `stations.<id>`, v5's `ambient`), else on the shipped square's spot carried
 * across by the presence field (`presence.fromWire`, the same map that moves
 * a peer between the squares), then nudged to the nearest free ground when
 * that lands on something: a collider (a wall, a counter, a hedge), a
 * keeper's spot, a sleeper's, a road's mouth, or a neighbour already stood
 * up. The story still decides who is THERE (`townsfolkPresent`); this
 * decides only where.
 *
 * Phaser-free: `square-roster.spec.ts` stands the cast on a fixture.
 */

export interface RosterGround {
    readonly size: { readonly width: number; readonly height: number };
    readonly colliders: readonly MapRect[];
    /** Keepers' spots (and the visitor's): nobody stands on a counter. */
    readonly stations: readonly MapPoint[];
    /** Road mouths and the gate's strip. */
    readonly exits: readonly MapRect[];
    /**
     * Where a sleeper lies: the tree's (`contract.sleeper`) and Jirachi's on
     * the stone (`v4JirachiStone`), kept clear whether or not it is there
     * today, so the cast never shifts with the story.
     */
    readonly sleepers?: readonly MapPoint[];
}

/** How far a townsfolk's feet keep from each kind of thing, px. */
export const ROSTER_CLEARANCE = {
    collider: 6,
    station: 24,
    /**
     * A sleeper lies on its side, wider than it stands: Snorlax asleep
     * reaches 18 px either side of its point, and Jigglypuff, nudged 27 px
     * from it on v5, stood 2 px inside it (`square-actors.spec.ts`).
     */
    sleeper: 32,
    exit: 16,
    /**
     * Two townsfolk side by side: a Psyduck or a Lotad stands 24 px wide, and
     * at 18 the v5 nudge stood two pairs inside each other
     * (`square-actors.spec.ts`).
     */
    neighbour: 24,
    edge: 12,
} as const;

/** The furthest a spot is nudged, px; past it the row keeps its mapped spot. */
export const ROSTER_SEARCH_PX = 96;

function grown(rect: MapRect, by: number, p: MapPoint): boolean {
    return p.x >= rect.x - by && p.x <= rect.x + rect.w + by && p.y >= rect.y - by && p.y <= rect.y + rect.h + by;
}

/** Is `p` somewhere a townsfolk may stand, given who already stands? */
export function rosterSpotFree(p: MapPoint, ground: RosterGround, taken: readonly MapPoint[]): boolean {
    const c = ROSTER_CLEARANCE;
    if (p.x < c.edge || p.y < c.edge || p.x > ground.size.width - c.edge || p.y > ground.size.height - c.edge) return false;
    if (ground.colliders.some(rect => grown(rect, c.collider, p))) return false;
    if (ground.exits.some(rect => grown(rect, c.exit, p))) return false;
    if (ground.stations.some(s => Math.hypot(s.x - p.x, s.y - p.y) < c.station)) return false;
    if (ground.sleepers?.some(s => Math.hypot(s.x - p.x, s.y - p.y) < c.sleeper)) return false;
    return !taken.some(s => Math.hypot(s.x - p.x, s.y - p.y) < c.neighbour);
}

/**
 * The nearest free spot to `p`: `p` itself if it is free, else rings 4 px
 * apart, 16 headings a ring, east first and counter-clockwise (deterministic,
 * so every client stands the cast on the same ground). Null if none within
 * `ROSTER_SEARCH_PX`.
 */
export function nearestFreeSpot(p: MapPoint, ground: RosterGround, taken: readonly MapPoint[]): MapPoint | null {
    const start = { x: Math.round(p.x), y: Math.round(p.y) };
    if (rosterSpotFree(start, ground, taken)) return start;
    for (let r = 4; r <= ROSTER_SEARCH_PX; r += 4) {
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const q = { x: Math.round(start.x + Math.cos(a) * r), y: Math.round(start.y - Math.sin(a) * r) };
            if (rosterSpotFree(q, ground, taken)) return q;
        }
    }
    return null;
}

/**
 * Every row, stood on this square: `placed[id]` where the art names one (as
 * given: the art is the authority), else the shipped spot mapped and nudged.
 * A row with nowhere free near its mapped spot keeps the mapped spot rather
 * than leaving the square: one awkward neighbour beats a missing one.
 */
export function rosterTownsfolk(
    rows: readonly SquareTownsfolk[],
    ground: RosterGround,
    presence: SquarePresenceMap,
    placed: Readonly<Record<string, MapPoint & { facing?: SquareTownsfolk['facing'] }>> = {},
): SquareTownsfolk[] {
    const taken: MapPoint[] = [];
    const out: SquareTownsfolk[] = [];
    // The art's own spots first, so a nudged row never takes one.
    for (const row of rows) {
        const at = placed[row.id];
        if (at) taken.push({ x: at.x, y: at.y });
    }
    for (const row of rows) {
        const at = placed[row.id];
        if (at) {
            out.push({ ...row, x: at.x, y: at.y, ...(at.facing ? { facing: at.facing } : {}) });
            continue;
        }
        const mapped = presence.fromWire({ x: row.x, y: row.y });
        const spot = nearestFreeSpot(mapped, ground, taken) ?? { x: Math.round(mapped.x), y: Math.round(mapped.y) };
        taken.push(spot);
        out.push({ ...row, x: spot.x, y: spot.y });
    }
    return out;
}
