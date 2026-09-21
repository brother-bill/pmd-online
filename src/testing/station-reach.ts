import { BALANCE } from '../app/shared/config/balance.config';
import type { ColliderSpec, MapPoint } from '../app/core/scenes/district/district-map';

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
 * - The player's collision box is Arcade's: `HubWorldPlayer` sets a 16×16 body
 *   at offset (8,16) on a 32×32 frame, so the body's centre is the walking
 *   sprite's (x, y + 8). Measured against the live scene, not inferred:
 *   walking west into the world bound parks the sprite at x=8 (body left 0)
 *   and walking south into the y=336 rail parks it at y=320 (body bottom 336).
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
 * ## A green run here is not "the obvious path is clear"
 *
 * Known gap (found 2026-09-20, Guild Grounds west lawn, placing the Stadium):
 * `approach` answers "is any octant near this point reachable from spawn at
 * all", not "is the octant a player would naturally use — walking straight in
 * from the nearest road — clear". An orphaned collider from a station that
 * had moved away sat unpainted on the lawn; two candidate spots passed every
 * octant here because the flood could route around the wall, but a straight
 * walk up from the town road still hit it. Turning that into an assertion
 * needs a notion of "the lane a player actually walks", which isn't data this
 * fixture has (an exit's rect isn't a direction) — so this is deliberately
 * not asserted yet. Treat a green run here as "reachable somehow", not "the
 * obvious path is unobstructed"; eyeball new placements against the collider
 * layer too.
 */

/** Walk-up interaction radius — the scenes' own knob. */
export const STATION_RADIUS = BALANCE.walkUpPromptRadiusPx;
/** Arcade body: 16×16, so ±8 from its centre. */
const HALF_BODY = 8;
/** Walking sprite (x,y) → body centre. */
const BODY_DY = 8;
/** Flood-fill resolution in px. Fine enough to find any gap a 16px body fits. */
const STEP = 2;

/** Compass octant labels, `atan2`-ordered (screen y grows downward). */
export const OCTANTS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;

/** What `emit:map-obstacles` writes. */
export interface ObstacleFixture {
    source?: string;
    mapWidth: number;
    mapHeight: number;
    colliders: ColliderSpec[];
    /** The map's own "Stations" points, when it has that layer. */
    stations?: { name: string; x: number; y: number }[];
    exits?: { name: string; x: number; y: number; w: number; h: number }[];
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
}

/**
 * Flood a map from its spawn and return the approach oracle.
 *
 * `spawn` is a SPRITE position (what a scene passes `HubWorldPlayer`), not a
 * body centre — the conversion is this file's business, and getting it wrong
 * silently shifts every route by 8px.
 */
export function mapReach(fixture: ObstacleFixture, spawn: MapPoint): MapReach {
    const { mapWidth: mapW, mapHeight: mapH, colliders } = fixture;

    /** Does the 16×16 body centred here overlap a collider or leave the map? */
    const blocked = (cx: number, cy: number): boolean => {
        const left = cx - HALF_BODY;
        const right = cx + HALF_BODY;
        const top = cy - HALF_BODY;
        const bottom = cy + HALF_BODY;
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

    /** Sprite position → flood-fill cell, or -1 when it is off the grid. */
    const cellAt = (point: MapPoint): number => {
        const gx = Math.floor(point.x / STEP);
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

    return {
        standable(point: MapPoint): boolean {
            const cell = cellAt(point);
            return cell >= 0 && !!open[cell];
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
                    const spriteX = gx * STEP + STEP / 2;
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
