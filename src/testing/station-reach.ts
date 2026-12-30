import { BALANCE } from '../app/shared/config/balance.config';
import { walkerBodyBox } from '../app/shared/class/walker-body';
import type { WalkerBodyBox } from '../app/shared/class/walker-body';
import { HOUSES, type HouseDef } from '../app/shared/config/home/house-registry';
import { waresStallBox, waresStallCollider, waresStallFor } from '../app/features/home/config/wares-stall';
import { terrainObstacles } from './home-zone-maps';
import { hasPlotPropColliders } from '../app/shared/config/camp-3d-pilot.config';
import { terrainFor, type TerrainId } from '../app/shared/config/terrain-registry';
import { fitHouseModel, houseColliderBoxes, scaleHouseModel, type PlotHouse } from '../app/features/home/scenes/plot-prop-colliders';
import { withHouseModel } from '../app/features/home/lib/house-model-footprint';
import { nearestWithin } from '../app/core/scenes/district-kit/district-map';
import type { ColliderSpec, Facing, MapPoint, MapRect } from '../app/core/scenes/district-kit/district-map';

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
 * objects (`buildColliders`), the walker's own 16×16 (`HubWorldPlayer`) and
 * the declared prop footprints below. No keeper, ghost or townsfolk has one.
 *
 * **Give any of them a body and this file goes quietly optimistic** — it
 * would keep reporting a town that is fully walkable while the real one had
 * grown a wall the flood never saw. So a runtime body must arrive here in the
 * same change that creates it, as extra colliders passed into `mapReach`.
 *
 * One family does: a point of interest's prop may declare a `solid`
 * footprint (`district/district-poi.ts`), which the scene adds to its
 * obstacle group. Those rects are `mapReach`'s / `reachGrid`'s `extra`
 * argument, and `poi-placement.ts` is what passes them — a map's POI spec
 * floods with them added and proves every station is still reachable.
 *
 * A second family does on a pilot camp (`PLOT_PROP_COLLIDER_TERRAINS`,
 * ticket #3303 step 3): the house's foot box and every standing yard piece
 * (`plot/plot-prop-colliders.ts`). The house is `houseFootBoxes` below, and
 * the camp's reach specs pass it as `extra` on those terrains; the pieces
 * are the module's own guard's business, flooded with this file in
 * `plot-prop-colliders.spec.ts`.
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
 * Guild Grounds' juice bar, music shop and locator are behind the post office
 * from every door the map has, and walking round a painted building is the
 * route, not a bug. What `lane` is for is the question the Stadium's own
 * comment says "a human has to" answer — *is the lane in from the road clear at
 * this spot* — asked of a candidate before it ships, and asserted for the
 * placements that claim a straight walk-up. See `district-lane-reach.spec.ts`,
 * which re-runs the 2026-09-20 map against it.
 *
 * ## `walk`, `walkInto` and `promptAt`: the e2e walks, offline
 *
 * The browser suite used to prove a route by WALKING it — arrow keys, a
 * canvas, a leg that can cost minutes on a 4fps runner (`e2e/helpers/walk.ts`).
 * Most of those walks were never the spec's subject; they were the way to a
 * dialog. So the route itself is asserted here instead, with the same model
 * `lane` already uses for its last leg: hold the stick at a waypoint, slide
 * along whatever you hit, and either get there or say where you stopped.
 * `walkInto` is the road handoff — one direction held until the body overlaps
 * an exit rect, which is what `maybeDepart` fires on — and `promptAt` is the
 * game's own `nearestWithin` asked at a point, so "the prompt names the pond
 * here" is a claim about the same function the scene calls every frame.
 * One walking spec stays in the browser (`landing-round-trip`), because
 * that the walk and the handoff work at RUNTIME is its subject.
 */

/** Walk-up interaction radius — the scenes' own knob. */
export const STATION_RADIUS = BALANCE.walkUpPromptRadiusPx;
/** The body a 32×32 frame produces — Phaser's own `__MISSING` size. */
export const DEFAULT_BODY = walkerBodyBox(32, 32);
/**
 * The house's foot box on a camp, for `mapReach`'s `extra`: the boxes every
 * structure the deed can build stands up on a pilot camp
 * (`houseColliderBoxes`: the ground its own 3D model stands on, front on
 * the door line, owner 2026-11-21), each on `door`. The map's own layer
 * carries no house — the plot draws one wherever the door point is — so a
 * spec that floods a camp WITHOUT these calls ground under the house
 * reachable. One box per structure rather than the biggest: their union is
 * the strictest ground, whichever one the owner builds, and every one of
 * them ends on the door line, so the door point and the porch stay open.
 *
 * Yard pieces are not here: `plotPropColliders` refuses any piece whose box
 * would cut a route, and `plot-prop-colliders.spec.ts` floods a full yard.
 */
export function houseFootBoxes(door: MapPoint): MapRect[] {
    return HOUSES.flatMap(house => houseColliderBoxes(door, withHouseModel(house)));
}

/**
 * What a camp's reach spec floods with as `extra`: on a pilot camp
 * (`PLOT_PROP_COLLIDER_TERRAINS`), where the plot stands the house up as
 * solid, every structure's box at the size it stands at on THIS camp
 * (`campHouse`), and Sudowoodo's stall's box (`wares-stall.ts`), which the
 * plot stands solid on the owner's camp; nothing anywhere else, where it
 * does not.
 */
export function campSolidBoxes(id: TerrainId, door: MapPoint): MapRect[] {
    const stall = hasPlotPropColliders(id) ? waresStallFor(id) : null;
    return [...campHouseBoxes(id, door), ...(stall ? [waresStallBox(stall)] : [])];
}

/** `campSolidBoxes` without the stall: the house alone, for a spec about the map's own ground. */
export function campHouseBoxes(id: TerrainId, door: MapPoint): MapRect[] {
    return hasPlotPropColliders(id) ? HOUSES.flatMap(house => houseColliderBoxes(door, campHouse(id, door, house))) : [];
}

const fitted = new Map<string, PlotHouse>();

/**
 * A structure as the plot stands it on camp `id` with its door at `door`:
 * its own model's ground (`withHouseModel`), at the size that keeps the
 * camp's routes open (`fitHouseModel`), read off the camp's frozen map with
 * the walk-ups the scene hands it (the sign, the pond on a camp with water,
 * Sudowoodo's stall). Memoized: each fit floods the map.
 */
export function campHouse(id: TerrainId, door: MapPoint, house: HouseDef): PlotHouse {
    const key = `${id}|${door.x},${door.y}|${house.id}`;
    const known = fitted.get(key);
    if (known) return known;
    const fixture = terrainObstacles(id);
    const marker = (name: string): MapPoint | undefined => fixture.stations?.find(station => station.name === name);
    const plotHouse = withHouseModel(house);
    const pond = terrainFor(id).water ? marker('pond') : undefined;
    // Sudowoodo's stall, as the plot fits the house: its box solid, its point a walk-up.
    const stall = waresStallFor(id) ?? undefined;
    const scale = fitHouseModel({
        door,
        house: plotHouse,
        map: { colliders: stall ? [...fixture.colliders, waresStallCollider(stall)] : fixture.colliders, widthPx: fixture.mapWidth, heightPx: fixture.mapHeight },
        spawn: marker('spawn') ?? door,
        stations: [marker('sign'), pond, stall].filter((point): point is MapPoint => point !== undefined),
        exit: fixture.exits?.find(rect => rect.name === 'hub'),
    });
    const out = scaleHouseModel(plotHouse, scale);
    fitted.set(key, out);
    return out;
}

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

/**
 * An exit's walking `intent` (`DistrictExit.intent`) as the facing
 * `walkInto` holds — the key `maybeDepart` wants held.
 */
export const INTENT_FACING: Record<'up' | 'down' | 'left' | 'right', Facing> = {
    up: 'N',
    down: 'S',
    left: 'W',
    right: 'E',
};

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

/** How a held stick ended: at the target, or stopped with a reason. */
export interface Walk {
    arrived: boolean;
    reason: Exclude<LaneStall, 'no-foot'>;
    /** Where the walker stands at the end — the next leg starts here. */
    end: MapPoint;
}

/** A walk-up target, as the scene hands `nearestWithin` its prompt targets. */
export interface PromptTarget extends MapPoint {
    key: string;
    /** Its own reach, when nearer than the radius (`DistrictStationDef.promptReachPx`). */
    reachPx?: number;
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

    /**
     * Hold the stick at `to` from `from` — `lane`'s second move, on its own.
     *
     * Arrives when the sprite is within `within` px of `to` (default: one
     * flood step, i.e. ON the point). Slides along what it runs into, exactly
     * as `lane` does, and stops with `stuck` or `loop` otherwise. `from` must
     * be a point this flood reached; a route chains `end` into the next leg.
     */
    walk(from: MapPoint, to: MapPoint, within?: number): Walk;

    /**
     * Hold ONE direction from `from` until the walker's body overlaps `rect`
     * — the walked-INTO-it road handoff (`maybeDepart`). No sliding: a key
     * held against a wall does not steer, so `stuck` is where it stopped.
     */
    walkInto(from: MapPoint, rect: MapRect, into: Facing): Walk;

    /**
     * The key the walk-up prompt names with the walker standing at `at` —
     * the scene's own `nearestWithin` over `targets` at the game's radius.
     */
    promptAt(at: MapPoint, targets: readonly PromptTarget[]): string | null;

    /**
     * Somewhere reachable from the spawn where the walk-up prompt names
     * `key` — the spot closest to the target — or null if there is none. A
     * station can be reachable and still never be OFFERED, when another
     * target is nearer from every spot in its radius.
     */
    promptSpot(key: string, targets: readonly PromptTarget[]): MapPoint | null;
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

/** A map's own collision, sampled once, to flood as often as a caller likes (`reachGround`). */
export interface ReachGround {
    readonly body: WalkerBodyBox;
    /** `reachGrid` from this spawn, with these boxes standing on the map besides its own. */
    flood(spawn: MapPoint, extra?: readonly MapRect[]): ReachGrid;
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
    extra: readonly MapRect[] = [],
): ReachGrid {
    return reachGround(fixture, body).flood(spawn, extra);
}

/**
 * The half of `reachGrid` that does not depend on what else stands on the
 * map: every cell against every one of the map's own colliders, which is
 * nearly all of a flood's time. A spec that asks about one map with a box
 * in many places (`camp-spots-check.spec.ts`) takes this once and floods it
 * per place, where a box costs only the cells it covers.
 */
export function reachGround(fixture: ObstacleFixture, body: WalkerBodyBox = DEFAULT_BODY): ReachGround {
    const { mapWidth: mapW, mapHeight: mapH } = fixture;
    const { dx: BODY_DX, dy: BODY_DY, halfWidth, halfHeight } = body;

    /** Does the body centred here overlap one of these, or leave the map? */
    const hits = (cx: number, cy: number, colliders: readonly ColliderSpec[]): boolean => {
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
    const ground = new Uint8Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
            ground[gy * cols + gx] = hits(gx * STEP + STEP / 2, gy * STEP + STEP / 2, fixture.colliders) ? 0 : 1;
        }
    }

    const cellAt = (point: MapPoint): number => {
        const gx = Math.floor((point.x + BODY_DX) / STEP);
        const gy = Math.floor((point.y + BODY_DY) / STEP);
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return -1;
        return gy * cols + gx;
    };

    return {
        body,
        flood(spawn, extra = []) {
            const boxes = extra.map(rect => ({ kind: 'rect' as const, ...rect }));
            const colliders: readonly ColliderSpec[] = [...fixture.colliders, ...boxes];
            const walkable = ground.slice();
            for (const box of boxes) {
                // The cells whose body could touch the box; `hits` decides.
                const gx0 = Math.max(0, Math.floor((box.x - halfWidth) / STEP) - 1);
                const gy0 = Math.max(0, Math.floor((box.y - halfHeight) / STEP) - 1);
                const gx1 = Math.min(cols - 1, Math.ceil((box.x + box.w + halfWidth) / STEP));
                const gy1 = Math.min(rows - 1, Math.ceil((box.y + box.h + halfHeight) / STEP));
                for (let gy = gy0; gy <= gy1; gy++) {
                    for (let gx = gx0; gx <= gx1; gx++) {
                        if (hits(gx * STEP + STEP / 2, gy * STEP + STEP / 2, [box])) walkable[gy * cols + gx] = 0;
                    }
                }
            }
            const startCell = cellAt(spawn);
            if (!walkable[startCell]) {
                throw new Error(
                    `spawn point (${spawn.x},${spawn.y}) is inside a collider on ${fixture.source ?? 'this map'}`,
                );
            }
            return {
                cols,
                rows,
                step: STEP,
                walkable,
                open: spread(walkable, cols, startCell),
                blocked: (cx, cy) => hits(cx, cy, colliders),
                cellAt,
            };
        },
    };
}

/** Every walkable cell joined to `start`: 1 where it is. */
function spread(walkable: Uint8Array, cols: number, start: number): Uint8Array {
    const open = new Uint8Array(walkable.length);
    // Each cell is queued once at most.
    const queue = new Int32Array(walkable.length);
    let tail = 0;
    const visit = (cell: number): void => {
        if (!walkable[cell] || open[cell]) return;
        open[cell] = 1;
        queue[tail++] = cell;
    };
    visit(start);
    for (let head = 0; head < tail; head++) {
        const cell = queue[head];
        const gx = cell % cols;
        // 4-way: a diagonal that only fits cornerwise is not a route Arcade
        // would actually slide the body through.
        if (gx > 0) visit(cell - 1);
        if (gx < cols - 1) visit(cell + 1);
        if (cell >= cols) visit(cell - cols);
        if (cell + cols < walkable.length) visit(cell + cols);
    }
    return open;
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
 *
 * `extra` is solid ground the map's own layer does not carry — a point of
 * interest's prop footprints (`poiSolidRects`), each a rect in map px —
 * flooded exactly like the fixture's own rects.
 */
export function mapReach(
    fixture: ObstacleFixture,
    spawn: MapPoint,
    body: WalkerBodyBox = DEFAULT_BODY,
    extra: readonly MapRect[] = [],
): MapReach {
    return mapReachOn(reachGround(fixture, body), spawn, extra);
}

/** `mapReach` on ground already sampled, for a spec that asks it many times over one map. */
export function mapReachOn(ground: ReachGround, spawn: MapPoint, extra: readonly MapRect[] = []): MapReach {
    const { blocked, cellAt, open, cols, rows } = ground.flood(spawn, extra);
    const { dx: BODY_DX, dy: BODY_DY, halfWidth, halfHeight } = ground.body;

    /** Is this SPRITE position flood-reachable from the spawn? */
    const reached = (point: MapPoint): boolean => {
        const cell = cellAt(point);
        return cell >= 0 && !!open[cell];
    };

    /**
     * Hold the stick at `target` from `start` until `arrived` says so.
     *
     * Each step is `STEP` px straight at the target; when that is blocked,
     * try the two axes alone, dominant first, which is how Arcade separates a
     * body that has run into something. Sliding is deliberately kept: a
     * player scraping along the front of a building still gets there. What
     * is NOT a walk is stopping dead (`stuck`) or sliding back over your own
     * tracks (`loop`), and `end` is that spot in map pixels.
     */
    const holdStick = (
        start: MapPoint,
        target: MapPoint,
        arrived: (at: MapPoint) => boolean,
    ): Walk => {
        let x = start.x + BODY_DX;
        let y = start.y + BODY_DY;
        const targetX = target.x + BODY_DX;
        const targetY = target.y + BODY_DY;
        const here = (): MapPoint => ({ x: x - BODY_DX, y: y - BODY_DY });
        // Half-pixel keys: the walk is float, and a slide that retraces its
        // own line has to hash to the same cell to be caught.
        const seen = new Set<string>();
        for (;;) {
            if (arrived(here())) return { arrived: true, reason: 'arrives', end: here() };
            const dx = targetX - x;
            const dy = targetY - y;
            const away = Math.hypot(dx, dy);
            // On the point and still not "arrived" — nowhere left to push.
            if (away === 0) return { arrived: false, reason: 'stuck', end: here() };
            const key = `${Math.round(x * 2)},${Math.round(y * 2)}`;
            if (seen.has(key)) return { arrived: false, reason: 'loop', end: here() };
            seen.add(key);

            // Never step past the point: a leg aiming ON a waypoint would
            // otherwise overshoot it by up to a step and walk back.
            const stride = Math.min(STEP, away);
            const ux = (dx / away) * stride;
            const uy = (dy / away) * stride;
            if (!blocked(x + ux, y + uy)) {
                x += ux;
                y += uy;
                continue;
            }
            // Arcade separates per axis, so a body that cannot go diagonally
            // still slides along whichever wall it met.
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
            if (!slide) return { arrived: false, reason: 'stuck', end: here() };
            x += slide[0];
            y += slide[1];
        }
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
            const walked = holdStick(foot, point, at =>
                Math.hypot(at.x - point.x, at.y - point.y) < STATION_RADIUS,
            );
            return walked.arrived
                ? { clear: true, reason: 'arrives', foot, stalledAt: null }
                : { clear: false, reason: walked.reason, foot, stalledAt: walked.end };
        },

        walk(from: MapPoint, to: MapPoint, within = STEP): Walk {
            if (!reached(from)) {
                throw new Error(
                    `walk starts at (${from.x},${from.y}), which the flood never reached`,
                );
            }
            return holdStick(from, to, at => Math.hypot(at.x - to.x, at.y - to.y) < within);
        },

        walkInto(from: MapPoint, rect: MapRect, into: Facing): Walk {
            if (!reached(from)) {
                throw new Error(
                    `walk starts at (${from.x},${from.y}), which the flood never reached`,
                );
            }
            const step = INTO[into];
            let x = from.x + BODY_DX;
            let y = from.y + BODY_DY;
            const here = (): MapPoint => ({ x: x - BODY_DX, y: y - BODY_DY });
            for (;;) {
                // Arcade's overlap test: strict, box against box.
                if (
                    x + halfWidth > rect.x &&
                    x - halfWidth < rect.x + rect.w &&
                    y + halfHeight > rect.y &&
                    y - halfHeight < rect.y + rect.h
                ) {
                    return { arrived: true, reason: 'arrives', end: here() };
                }
                const nx = x + step.x * STEP;
                const ny = y + step.y * STEP;
                if (blocked(nx, ny)) return { arrived: false, reason: 'stuck', end: here() };
                x = nx;
                y = ny;
            }
        },

        promptAt(at: MapPoint, targets: readonly PromptTarget[]): string | null {
            return nearestWithin(at.x, at.y, STATION_RADIUS, targets)?.key ?? null;
        },

        promptSpot(key: string, targets: readonly PromptTarget[]): MapPoint | null {
            const target = targets.find(candidate => candidate.key === key);
            if (!target) throw new Error(`no prompt target named '${key}'`);
            let best: MapPoint | null = null;
            let bestDist = Infinity;
            // Only a spot inside the prompt radius can be offered the target
            // (`nearestWithin` is strict), so the scan is that window rather
            // than the whole map, and in the same row-major order, so a tie
            // still goes to the first cell. The map-wide scan was most of the
            // reach specs' time.
            const firstCell = (centre: number, offset: number) =>
                Math.floor((centre - STATION_RADIUS + offset - STEP / 2) / STEP);
            const lastCell = (centre: number, offset: number) =>
                Math.ceil((centre + STATION_RADIUS + offset - STEP / 2) / STEP);
            const gy1 = Math.min(rows - 1, lastCell(target.y, BODY_DY));
            const gx1 = Math.min(cols - 1, lastCell(target.x, BODY_DX));
            for (let gy = Math.max(0, firstCell(target.y, BODY_DY)); gy <= gy1; gy++) {
                for (let gx = Math.max(0, firstCell(target.x, BODY_DX)); gx <= gx1; gx++) {
                    if (!open[gy * cols + gx]) continue;
                    const spriteX = gx * STEP + STEP / 2 - BODY_DX;
                    const spriteY = gy * STEP + STEP / 2 - BODY_DY;
                    // Whether it is nearer than the best so far is the cheaper question.
                    const dist = Math.hypot(spriteX - target.x, spriteY - target.y);
                    if (dist >= bestDist || nearestWithin(spriteX, spriteY, STATION_RADIUS, targets)?.key !== key) {
                        continue;
                    }
                    bestDist = dist;
                    best = { x: spriteX, y: spriteY };
                }
            }
            return best;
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
