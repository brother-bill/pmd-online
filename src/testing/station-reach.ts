import { BALANCE } from '../app/shared/config/balance.config';
import { walkerBodyBox } from '../app/shared/class/walker-body';
import type { WalkerBodyBox } from '../app/shared/class/walker-body';
import type { ColliderSpec, Facing, MapPoint } from '../app/core/scenes/district/district-map';

/**
 * Can a player actually WALK to each station on an outdoor map? (doc 08, and
 * doc 32 §6 H1 which made it per-map.)
 *
 * Whiscash Pond shipped at (60,430) — inside the square's fenced-off
 * south-west scenery, with no route in from anywhere. The dialog worked, the
 * e2e hook opened it, `openHubStation('pond')` was green, and the station was
 * still impossible to use: an owner playtest (2026-09-12) is what caught it.
 * A station you cannot reach is a station that did not ship.
 *
 * So this floods a map's REAL collision geometry from its spawn point and
 * reports, for any coordinate, which octants a player can stand in within the
 * walk-up radius and how close they can get at all. Nothing here is modelled:
 *
 * - The colliders are the shipped map's own `obstacles` object layer, frozen
 *   by `pnpm run emit:map-obstacles <map>` — a spec may not read `public/` at
 *   runtime, so the committed fixture is the offline copy, the same
 *   arrangement as `sprite-load-meter.spec.ts` and its real-byte fixture.
 *   Re-run it when a map is re-cut.
 * - The player's collision box is Arcade's, and it is the GAME's own: the box
 *   comes from `walkerBodyBox()` (`shared/class/walker-body.ts`), which is the
 *   function `HubWorldPlayer` fits its body with, so a change to the walker's
 *   footprint re-floods every map here instead of drifting away from it. That
 *   is a 16×16 box centred on the sprite's (x, y + 8) — measured against the
 *   live scene, not inferred: walking west into the world bound parks the
 *   sprite at x=8 (body left 0) and walking south into the y=336 rail parks it
 *   at y=320 (body bottom 336).
 *
 *   Which FRAME that box is derived from is a parameter (`mapReach`'s third
 *   argument), and the answer has to be "it does not matter" — that is the
 *   Articuno bug, asserted rather than assumed. The walker's frame is per
 *   species AND per animation (24px for Diglett, 88px for Articuno's Walk,
 *   120px for its Swing), and the shipped body used to be `frameSize/2 - 8`
 *   off centre: zero on the 32px frame everything was calibrated against, 28px
 *   on a legendary. Every reach spec now runs its map twice, on the roster's
 *   largest and smallest real frames (`sprite-frames.ts`).
 * - The radius is the game's own `BALANCE.walkUpPromptRadiusPx`.
 *
 * The flood is clamped to the map. Arcade's world bounds are the GAME size, so
 * a player can technically wander off the east/south edge of a smaller map
 * into the void — a route no station may depend on. That makes this reachable
 * set a strict subset of the real one: it can call a walkable station
 * unwalkable, never the reverse.
 *
 * ## What this flood assumes, and what would break it
 *
 * The colliders above are the WHOLE of what is solid outdoors. That is a
 * claim about the game, not a modelling choice, and it is true today: the
 * only Arcade bodies a district ever creates are the map's own obstacle
 * objects (`buildColliders`) and the walker's own 16×16 (`HubWorldPlayer`).
 * No keeper, ghost, prop or townsfolk has one.
 *
 * **Give any of them a body and this file goes quietly optimistic** — it
 * would keep reporting a town that is fully walkable while the real one had
 * grown a wall the flood never saw. So a runtime body must arrive here in the
 * same change that creates it, as extra colliders passed into `mapReach`.
 *
 * The keeper place-swap (`district/keeper-swap.ts`, owner 2026-09-20)
 * deliberately does NOT add one: a swap changes who is standing where, never
 * what is solid, so the reachable set is untouched. What it does add is a new
 * thing the maps' reach specs have to prove, and `standable` is what proves
 * it — a swap puts the walker on the keeper's post, so every keeper declared
 * `swappable` must be standing on ground the walker could have reached on
 * foot anyway, and every keeper who is NOT (each one the painting puts behind
 * a counter) must not be declared.
 *
 * ## `approach` is "reachable somehow"; `lane` is "the walk is obvious"
 *
 * Found 2026-09-20 on the Guild Grounds west lawn, placing the Stadium:
 * `approach` answers "is any octant near this point reachable from spawn at
 * all", not "is the octant a player would naturally use — walking straight in
 * from the nearest road — clear". An orphaned collider from a station that had
 * moved away sat unpainted on the lawn; two candidate spots passed every octant
 * here because the flood could route AROUND the wall, but a straight walk up
 * from the town road still hit it. The fix at the time was to delete the rect
 * (`a9350bb`) and write the gap down.
 *
 * `lane` below closes it. It needed one thing the fixture did not carry — the
 * direction a player is walking when they come in — so `edgeFacing` now derives
 * that from the map's own geometry and `emit:map-obstacles` freezes it as
 * `entrances`. Read `lane`'s own doc for the model; the short version is that
 * the flood picks the route and the lane walks the last leg the dumb way.
 *
 * **It is a placement tool, not a standing invariant, and that is not a
 * shortcut.** There is no true map-wide "every station has a clear lane": the
 * Guild Grounds' juice bar, music shop and locator are behind the guildhall
 * from every door the map has, and walking round a painted building is the
 * route, not a bug. What `lane` is for is the question the Stadium's own
 * comment says "a human has to" answer — *is the lane in from the road clear at
 * this spot* — asked of a candidate before it ships, and asserted for the
 * placements that claim a straight walk-up. See `district-lane-reach.spec.ts`,
 * which re-runs the 2026-09-20 map against it.
 */

/** Walk-up interaction radius — the scenes' own knob. */
export const STATION_RADIUS = BALANCE.walkUpPromptRadiusPx;
/** The body a 32×32 frame produces — Phaser's own `__MISSING` size. */
export const DEFAULT_BODY = walkerBodyBox(32, 32);
/** Flood-fill resolution in px. Fine enough to find any gap a 16px body fits. */
const STEP = 2;

/** Compass octant labels, `atan2`-ordered (screen y grows downward). */
export const OCTANTS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;

/**
 * A door onto the map, and the direction a player is walking when they come
 * through it — `edgeFacing`'s answer, frozen by `emit:map-obstacles`.
 */
export interface Entrance extends MapPoint {
    name: string;
    into: Facing;
}

/** What `emit:map-obstacles` writes. */
export interface ObstacleFixture {
    source?: string;
    mapWidth: number;
    mapHeight: number;
    colliders: ColliderSpec[];
    /** The map's own "Stations" points, when it has that layer. */
    stations?: { name: string; x: number; y: number }[];
    exits?: { name: string; x: number; y: number; w: number; h: number }[];
    /** Every edge door, with its inward direction. See `Entrance`. */
    entrances?: Entrance[];
}

/** Unit step per compass facing, in the direction a player ENTERS. */
const INTO: Record<Facing, MapPoint> = {
    N: { x: 0, y: -1 },
    S: { x: 0, y: 1 },
    E: { x: 1, y: 0 },
    W: { x: -1, y: 0 },
};

/** Why a straight walk-in did not get there. */
export type LaneStall =
    /** It did: the player ended up inside the walk-up radius. */
    | 'arrives'
    /** Nothing on the lane's own line is reachable from this door at all. */
    | 'no-foot'
    /** Walked into something and could not slide past it. */
    | 'stuck'
    /** Slid back over its own tracks — a detour, not a walk-up. */
    | 'loop';

export interface Lane {
    clear: boolean;
    reason: LaneStall;
    /** Where the player turned off the road to walk in, or null. */
    foot: MapPoint | null;
    /** Where the straight walk gave up, or null when it arrived. */
    stalledAt: MapPoint | null;
}

export interface Approach {
    /** Octants a player can stand in within `STATION_RADIUS`. */
    octants: string[];
    /** How close a player can get at all, in px. */
    closest: number;
}

export interface MapReach {
    /** How the walk-up prompt sees a point on this map. */
    approach(point: MapPoint): Approach;
    /**
     * Can the walker's body stand at this SPRITE position, having walked
     * there from the spawn?
     *
     * `approach` answers "can this station be reached at all", which is the
     * question that caught Whiscash Pond. This answers the one the square's
     * two-Kecleon stall asks (doc 32 §3, owner playtest 2026-09-15): the
     * brothers are 24px apart behind one counter, and which one the walk-up
     * prompt offers depends on which side of the alcove in front of them the
     * player is standing. Naming the alcove's two walls — the last standable
     * px each way — is how that split is asserted against the real collider
     * geometry instead of against a tolerance.
     */
    standable(point: MapPoint): boolean;

    /**
     * Walking IN from this map's door, the naive way, does the player get
     * there — or is there something in the lane?
     *
     * `approach` floods: it will happily route a player the long way round a
     * wall and still call the station reachable. This models the walk a player
     * actually makes, in two moves that both come off the door's direction
     * (`into`, from the fixture's `entrances`) and invent nothing:
     *
     * 1. **The foot** — where they turn off the road. A player coming in
     *    through a south gate walks up the road to the station's x and then
     *    turns north, so the foot is the station's cross-axis coordinate at
     *    the door's own axis coordinate, slid INWARD along `into` until it
     *    lands on ground this flood can reach. The sliding is what makes it
     *    honest: pinning the foot to the door's exact edge coordinate puts it
     *    inside the scenery band every painted map has along its border (on
     *    `north.json` that is 21 of 23 station lanes), so the foot is instead
     *    the first point on that line a player could be standing on at all.
     * 2. **The walk** — from the foot, hold the stick at the station. Each
     *    step is `STEP` px straight at it; when that is blocked, try the two
     *    axes alone, dominant first, which is how Arcade separates a body that
     *    has run into something. Sliding is deliberately kept: a player
     *    scraping along the front of a building still arrives at the counter,
     *    and that is a perfectly good walk-up. What is NOT is stopping dead
     *    (`stuck`) or sliding back over your own tracks (`loop`) — both mean
     *    backing off and going around, which is what the mission_board's
     *    unpainted wall made a player do.
     *
     * Nothing here is a tolerance: no lane length, no detour budget, no
     * clearance number. Either the walk arrives or it stops somewhere, and
     * `stalledAt` is that spot in map pixels.
     *
     * The flood is `mapReach`'s own, so pass the door that spawn IS:
     * `mapReach(fixture, gate)` and then `lane(point, gate.into)`.
     */
    lane(point: MapPoint, into: Facing): Lane;
}

/** The flood itself, for a tool that wants the GRID and not the oracle. */
export interface ReachGrid {
    cols: number;
    rows: number;
    /** Grid resolution in px. */
    step: number;
    /** 1 where the body fits at all. */
    walkable: Uint8Array;
    /** 1 where the body fits AND the spawn can walk to it. */
    open: Uint8Array;
    /** Does the body centred at these map px overlap a collider or the edge? */
    blocked(cx: number, cy: number): boolean;
    /** Sprite position → cell index, or -1 when it is off the grid. */
    cellAt(point: MapPoint): number;
}

/**
 * Flood a map's real collision from a spawn point.
 *
 * `mapReach` is the question-answering face of this; `audit-map-collision.ts`
 * wants the raw grid, because the things IT looks for are the cells nobody
 * asked about — sealed pockets no station happens to sit in, and free-standing
 * colliders with reachable ground all the way round them.
 */
export function reachGrid(
    fixture: ObstacleFixture,
    spawn: MapPoint,
    body: WalkerBodyBox = DEFAULT_BODY,
): ReachGrid {
    const { mapWidth: mapW, mapHeight: mapH, colliders } = fixture;
    const { dx: BODY_DX, dy: BODY_DY, halfWidth, halfHeight } = body;

    /** Does the body centred here overlap a collider or leave the map? */
    const blocked = (cx: number, cy: number): boolean => {
        const left = cx - halfWidth;
        const right = cx + halfWidth;
        const top = cy - halfHeight;
        const bottom = cy + halfHeight;
        if (left < 0 || top < 0 || right > mapW || bottom > mapH) return true;
        for (const c of colliders) {
            if (c.kind === 'rect') {
                if (right > c.x && left < c.x + c.w && bottom > c.y && top < c.y + c.h) return true;
            } else {
                // Arcade separates a circle body by its circle, not its box:
                // nearest point on the body's AABB vs the centre.
                const nx = Math.min(Math.max(c.cx, left), right);
                const ny = Math.min(Math.max(c.cy, top), bottom);
                const dx = c.cx - nx;
                const dy = c.cy - ny;
                if (dx * dx + dy * dy < c.r * c.r) return true;
            }
        }
        return false;
    };

    const cols = Math.floor(mapW / STEP);
    const rows = Math.floor(mapH / STEP);
    const walkable = new Uint8Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
            const cx = gx * STEP + STEP / 2;
            const cy = gy * STEP + STEP / 2;
            walkable[gy * cols + gx] = blocked(cx, cy) ? 0 : 1;
        }
    }

    const cellAt = (point: MapPoint): number => {
        const gx = Math.floor((point.x + BODY_DX) / STEP);
        const gy = Math.floor((point.y + BODY_DY) / STEP);
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return -1;
        return gy * cols + gx;
    };

    const open = new Uint8Array(cols * rows);
    const startCell = cellAt(spawn);
    if (!walkable[startCell]) {
        throw new Error(
            `spawn point (${spawn.x},${spawn.y}) is inside a collider on ${fixture.source ?? 'this map'}`,
        );
    }
    open[startCell] = 1;
    const queue = [startCell];
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        const gx = cell % cols;
        const gy = (cell - gx) / cols;
        // 4-way: a diagonal that only fits cornerwise is not a route Arcade
        // would actually slide the body through.
        const around = [
            gx > 0 ? cell - 1 : -1,
            gx < cols - 1 ? cell + 1 : -1,
            gy > 0 ? cell - cols : -1,
            gy < rows - 1 ? cell + cols : -1,
        ];
        for (const next of around) {
            if (next >= 0 && walkable[next] && !open[next]) {
                open[next] = 1;
                queue.push(next);
            }
        }
    }

    return { cols, rows, step: STEP, walkable, open, blocked, cellAt };
}

/**
 * Flood a map from its spawn and return the approach oracle.
 *
 * `spawn` is a SPRITE position (what a scene passes `HubWorldPlayer`), not a
 * body centre — the conversion is this file's business, and getting it wrong
 * silently shifts every route by 8px.
 *
 * `body` is the walker's box, defaulting to the one a 32×32 frame gives.
 * Pass `walkerBodyBox(width, height)` for a real roster frame to ask the
 * question for a species of that size; see this file's header.
 */
export function mapReach(
    fixture: ObstacleFixture,
    spawn: MapPoint,
    body: WalkerBodyBox = DEFAULT_BODY,
): MapReach {
    const grid = reachGrid(fixture, spawn, body);
    const { blocked, cellAt, open, cols, rows } = grid;
    const { dx: BODY_DX, dy: BODY_DY } = body;

    /** Is this SPRITE position flood-reachable from the spawn? */
    const reached = (point: MapPoint): boolean => {
        const cell = cellAt(point);
        return cell >= 0 && !!open[cell];
    };

    return {
        standable: reached,

        lane(point: MapPoint, into: Facing): Lane {
            const step = INTO[into];
            // Where the lane meets the road: the station's cross-axis
            // coordinate, at the door's own axis coordinate.
            let foot: MapPoint | null = {
                x: step.x === 0 ? point.x : spawn.x,
                y: step.y === 0 ? point.y : spawn.y,
            };
            // …slid inward to the first point a player could stand on. Give up
            // once it has gone past the station: a lane whose whole line into
            // the map is sealed has no foot, and that is `no-foot`, not a
            // walk that failed.
            const past = (p: MapPoint): boolean =>
                step.x === 0
                    ? step.y < 0
                        ? p.y < point.y
                        : p.y > point.y
                    : step.x < 0
                      ? p.x < point.x
                      : p.x > point.x;
            while (!reached(foot)) {
                foot = { x: foot.x + step.x * STEP, y: foot.y + step.y * STEP };
                if (past(foot)) return { clear: false, reason: 'no-foot', foot: null, stalledAt: null };
            }

            // Hold the stick at the station from there.
            let x = foot.x + BODY_DX;
            let y = foot.y + BODY_DY;
            const targetX = point.x + BODY_DX;
            const targetY = point.y + BODY_DY;
            const here = (): MapPoint => ({ x: x - BODY_DX, y: y - BODY_DY });
            // Half-pixel keys: the walk is float, and a slide that retraces
            // its own line has to hash to the same cell to be caught.
            const seen = new Set<string>();
            for (;;) {
                const dx = targetX - x;
                const dy = targetY - y;
                const away = Math.hypot(dx, dy);
                if (away < STATION_RADIUS) {
                    return { clear: true, reason: 'arrives', foot, stalledAt: null };
                }
                const key = `${Math.round(x * 2)},${Math.round(y * 2)}`;
                if (seen.has(key)) {
                    return { clear: false, reason: 'loop', foot, stalledAt: here() };
                }
                seen.add(key);

                const ux = (dx / away) * STEP;
                const uy = (dy / away) * STEP;
                if (!blocked(x + ux, y + uy)) {
                    x += ux;
                    y += uy;
                    continue;
                }
                // Arcade separates per axis, so a body that cannot go
                // diagonally still slides along whichever wall it met.
                const slides =
                    Math.abs(ux) >= Math.abs(uy)
                        ? [
                              [ux, 0],
                              [0, uy],
                          ]
                        : [
                              [0, uy],
                              [ux, 0],
                          ];
                const slide = slides.find(
                    ([sx, sy]) => (sx !== 0 || sy !== 0) && !blocked(x + sx, y + sy),
                );
                if (!slide) {
                    return { clear: false, reason: 'stuck', foot, stalledAt: here() };
                }
                x += slide[0];
                y += slide[1];
            }
        },

        approach(point: MapPoint): Approach {
            const octants = new Set<string>();
            let closest = Infinity;
            // Whole-grid scan, not a window around the station: when a station
            // IS walled off, how far away the nearest standable tile is is the
            // number that tells you whether it drifted or landed in a sealed
            // pocket.
            for (let gy = 0; gy < rows; gy++) {
                for (let gx = 0; gx < cols; gx++) {
                    if (!open[gy * cols + gx]) continue;
                    // The prompt measures sprite→station, so convert back.
                    const spriteX = gx * STEP + STEP / 2 - BODY_DX;
                    const spriteY = gy * STEP + STEP / 2 - BODY_DY;
                    const dist = Math.hypot(spriteX - point.x, spriteY - point.y);
                    if (dist < closest) closest = dist;
                    if (dist < STATION_RADIUS) {
                        const deg =
                            ((((Math.atan2(spriteY - point.y, spriteX - point.x) * 180) /
                                Math.PI) %
                                360) +
                                360) %
                            360;
                        octants.add(OCTANTS[Math.floor(deg / 45)]);
                    }
                }
            }
            return { octants: [...octants], closest };
        },
    };
}
