import type { WalkerBodyBox } from '../app/shared/class/walker-body';
import type { ColliderSpec, MapPoint } from '../app/features/town/scenes/district/district-map';
import {
    poiInspectInteractable,
    poiNpcInteractable,
    poiNpcPoint,
    poiPropPoint,
    poiSolidRects,
    resolvePoiAnchor,
} from '../app/features/town/scenes/district/district-poi';
import type { DistrictPoi } from '../app/features/town/scenes/district/district-poi';
import { DEFAULT_BODY, mapReach } from './station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from './station-reach';

/**
 * Where a map's points of interest stand, judged against the map's own
 * obstacle fixture (`district/district-poi.ts`, ticket #1887).
 *
 * A point of interest has no behaviour that can fail loudly: a cart parked
 * in a roof, a notice nobody can walk up to, or a well whose footprint
 * closes the only lane to a counter all just look wrong — or quietly cost a
 * station — to whoever walks past. So a map that lists rows calls this from
 * its own spec and expects no problems back:
 *
 * ```ts
 * expect(poiPlacementProblems(SQUARE_ROWS, { map, fixture, spawn, stations })).toEqual([]);
 * ```
 *
 * The rules, each a `PoiPlacementRule`:
 *
 * - **`anchor`** — a row anchored by name names a point the map has;
 *   **`duplicate`** — no two rows share an id (their keys would collide).
 * - **`off-map`**, **`ground`**, **`water`** — every prop and townsfolk is on
 *   the map; a `ground` prop stands on no collider and a `water` prop on one.
 *   The `hub-ambient-props.spec.ts` rule, on the same strict interior test.
 *   Only the MAP's colliders count: a prop on another prop's footprint (a
 *   basket on a table) is how a table is dressed.
 * - **`covers-station`** — no prop or townsfolk stands within
 *   `POI_STATION_CLEARANCE` of a station, where it would be drawn over the
 *   keeper and under their label (the same rule, and the Guild Grounds'
 *   townsfolk filter's).
 * - **`spawn`** — no footprint covers the map's spawn.
 * - **`unreachable`** / **`never-offered`** — every interactable (each
 *   `inspect`, each townsfolk) can be stood within the prompt radius of, and
 *   the prompt actually NAMES it somewhere a player can walk to: within 56px
 *   is not enough when a counter is nearer from every one of those spots.
 * - **`station-sealed`** / **`station-unoffered`** — with every `solid`
 *   footprint added to the flood and every new interactable competing for
 *   the prompt, each station that could be reached and was offered before
 *   still is. Judged against the map WITHOUT the rows, so a station the
 *   painting already walls off is not blamed on them.
 *
 * Everything runs on `station-reach.ts`'s flood and the scene's own
 * `nearestWithin`, so "reachable" means what it means for a counter.
 */

/**
 * How close a prop or townsfolk may stand to a station point. A station is a
 * keeper's 32px sprite with a label above it; inside ~24px scenery is drawn
 * over the one and under the other. The number `hub-ambient-props.spec.ts`
 * and the Guild Grounds' `ambientNpcPlacements` call use.
 */
export const POI_STATION_CLEARANCE = 24;

export type PoiPlacementRule =
    | 'anchor'
    | 'duplicate'
    | 'off-map'
    | 'ground'
    | 'water'
    | 'covers-station'
    | 'spawn'
    | 'unreachable'
    | 'never-offered'
    | 'station-sealed'
    | 'station-unoffered';

export interface PoiPlacementProblem {
    /**
     * The row's id; an interactable's key for `unreachable` /
     * `never-offered`; `station:<key>` for a station the rows cost.
     */
    subject: string;
    rule: PoiPlacementRule;
    /** Where, and by how much — enough to move the row without a debugger. */
    detail: string;
}

/** The map a set of rows is judged on. */
export interface PoiPlacementMap {
    /** The map's key: the interactables' namespace (`descriptor.key`). */
    map: string;
    /** The frozen obstacle layer (`pnpm run emit:map-obstacles <map>`). */
    fixture: ObstacleFixture;
    /** Sprite position the flood starts from (`descriptor.spawnDefault`). */
    spawn: MapPoint;
    /** Every station on the map, at its keeper's point. */
    stations: readonly PromptTarget[];
    /**
     * Named points a row may anchor to. Defaults to the fixture's own
     * "Stations" layer, read the way `anchorPointsFrom` reads it.
     */
    anchors?: ReadonlyMap<string, MapPoint>;
    /**
     * Walk-up targets already on the map that are not stations — another
     * table's townsfolk, a sitter's talk — which compete for the prompt.
     */
    interactables?: readonly PromptTarget[];
    /** The walker's box; the 32px frame's by default. */
    body?: WalkerBodyBox;
}

/** Strictly inside a collider — the ambient props' test. */
function insideCollider(point: MapPoint, colliders: readonly ColliderSpec[]): boolean {
    return colliders.some(c =>
        c.kind === 'rect'
            ? point.x > c.x && point.x < c.x + c.w && point.y > c.y && point.y < c.y + c.h
            : (point.x - c.cx) ** 2 + (point.y - c.cy) ** 2 < c.r * c.r,
    );
}

function fixtureAnchors(fixture: ObstacleFixture): Map<string, MapPoint> {
    return new Map(
        (fixture.stations ?? []).map(station => [
            station.name,
            { x: Math.round(station.x), y: Math.round(station.y) },
        ]),
    );
}

function at(point: MapPoint): string {
    return `(${point.x},${point.y})`;
}

/** Every problem with these rows on this map; empty when they all stand. */
export function poiPlacementProblems(
    pois: readonly DistrictPoi[],
    placement: PoiPlacementMap,
): PoiPlacementProblem[] {
    const { fixture, spawn, stations, map } = placement;
    const anchors = placement.anchors ?? fixtureAnchors(fixture);
    const body = placement.body ?? DEFAULT_BODY;
    const problems: PoiPlacementProblem[] = [];
    const flag = (subject: string, rule: PoiPlacementRule, detail: string): void => {
        problems.push({ subject, rule, detail });
    };

    const seen = new Set<string>();
    const rows: PromptTarget[] = [];
    for (const poi of pois) {
        if (seen.has(poi.id)) flag(poi.id, 'duplicate', 'another row has this id');
        seen.add(poi.id);
        const anchor = resolvePoiAnchor(poi, anchors);
        if (!anchor) {
            flag(poi.id, 'anchor', `no point named '${String(poi.anchor)}' on ${map}`);
            continue;
        }

        const standing: { what: string; point: MapPoint }[] = [];
        for (const [index, prop] of (poi.props ?? []).entries()) {
            const point = poiPropPoint(anchor, prop);
            const what = `prop ${index} (${prop.sheet})`;
            standing.push({ what, point });
            const over = prop.over ?? 'ground';
            if (insideCollider(point, fixture.colliders) !== (over === 'water')) {
                flag(
                    poi.id,
                    over,
                    over === 'water'
                        ? `${what} at ${at(point)} is not on the water`
                        : `${what} at ${at(point)} stands inside a collider`,
                );
            }
        }
        for (const [index, npc] of (poi.npcs ?? []).entries()) {
            standing.push({ what: `npc ${npc.id ?? index} (${npc.species})`, point: poiNpcPoint(anchor, npc) });
            rows.push(poiNpcInteractable(map, poi, npc, index, anchor));
        }
        const inspect = poiInspectInteractable(map, poi, anchor);
        if (inspect) rows.push(inspect);

        for (const { what, point } of standing) {
            if (point.x <= 0 || point.y <= 0 || point.x >= fixture.mapWidth || point.y >= fixture.mapHeight) {
                flag(poi.id, 'off-map', `${what} at ${at(point)} is off the ${fixture.mapWidth}×${fixture.mapHeight} map`);
            }
            for (const station of stations) {
                const distance = Math.hypot(station.x - point.x, station.y - point.y);
                if (distance < POI_STATION_CLEARANCE) {
                    flag(
                        poi.id,
                        'covers-station',
                        `${what} at ${at(point)} is ${distance.toFixed(1)}px from '${station.key}' ` +
                            `(at least ${POI_STATION_CLEARANCE})`,
                    );
                }
            }
        }
    }

    const before: PromptTarget[] = [...stations, ...(placement.interactables ?? [])];
    const after: PromptTarget[] = [...before, ...rows];
    let reach: MapReach;
    try {
        reach = mapReach(fixture, spawn, body, poiSolidRects(pois, anchors));
    } catch (error) {
        flag('*', 'spawn', error instanceof Error ? error.message : String(error));
        return problems;
    }

    for (const row of rows) {
        const approach = reach.approach(row);
        if (approach.octants.length === 0) {
            flag(
                row.key,
                'unreachable',
                `${at(row)}: nearest standable spot is ${approach.closest.toFixed(1)}px away`,
            );
        } else if (!reach.promptSpot(row.key, after)) {
            flag(row.key, 'never-offered', `${at(row)}: something nearer takes the prompt from every spot`);
        }
    }

    const bare = mapReach(fixture, spawn, body);
    for (const station of stations) {
        if (bare.approach(station).octants.length === 0) continue;
        if (reach.approach(station).octants.length === 0) {
            flag(`station:${station.key}`, 'station-sealed', `${at(station)} is walled off by a solid footprint`);
        } else if (bare.promptSpot(station.key, before) && !reach.promptSpot(station.key, after)) {
            flag(
                `station:${station.key}`,
                'station-unoffered',
                `${at(station)}: a point of interest takes its prompt from every spot`,
            );
        }
    }
    return problems;
}
