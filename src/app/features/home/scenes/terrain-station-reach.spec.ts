import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { DEFAULT_BODY, INTENT_FACING, STATION_RADIUS, campSolidBoxes, mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { PLOT_PROP_COLLIDER_TERRAINS } from '../../../shared/config/camp-3d-pilot.config';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { campYardLimit } from '../../../shared/config/home/yard-plots.config';
import { inYardRect, overlapsYardRect, yardRect, yardSweep } from '../../../../testing/yard-sizes';
import { campDressingItems } from '../config/camp-dressing.config';
import { blockedYardCells, footprintYardCells, yardOrigin } from './base-ground';
import { yardPieceBox } from './plot-prop-colliders';

/**
 * Can you walk to your own front door? (design doc 33 §3, W5a.)
 *
 * The same question `district-station-reach.spec.ts` asks of the Guild
 * Grounds and the Landing, asked of all seven camps a base can stand on —
 * and it is the question W5a most needed asked, because the walk-up points on
 * each of those maps were authored against the shipped collision rather than
 * against a screenshot, and "authored against" has to mean something a spec
 * checks.
 *
 * The geometry is the maps' own, frozen by `pnpm run emit:map-obstacles
 * <camp>` (a spec may not read `public/` at runtime). The flood starts at the
 * camp's `spawn` point, which is where the square's west road puts the player
 * down — so every assertion below is "from where you ARRIVE", not "from
 * somewhere on this map".
 *
 * A second question rides along, and it is the one a reach harness is
 * uniquely able to answer: how much of the YARD is real ground? The yard grid
 * is derived from the tier, not from the map, so on a camp with a river
 * through it some of those cells are water. The editor refuses them one at a
 * time (`not-your-ground`), which is correct and also invisible — so the
 * floor asserted here is that a tier-1 yard has somewhere to put the four
 * pieces tier 1 grants.
 */

/** A point off a camp's fixture, by name — never typed, so re-picking follows. */
function marker(id: TerrainId, name: string): { x: number; y: number } {
    const point = terrainObstacles(id).stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

/** One flood per camp and body for the whole file: a `MapReach` is read-only, and canyon's costs ~30ms. */
const floods = new Map<string, ReturnType<typeof mapReach>>();

/**
 * The camp flooded from its arrival spawn, with the house standing as solid
 * on a pilot camp (`PLOT_PROP_COLLIDER_TERRAINS`, ticket #3303 step 3) and
 * as the drawing it is everywhere else.
 */
function campReach(id: TerrainId, body: Parameters<typeof mapReach>[2] = DEFAULT_BODY) {
    const key = `${id}|${body.dx},${body.dy},${body.halfWidth},${body.halfHeight}`;
    let reach = floods.get(key);
    if (!reach) {
        reach = mapReach(terrainObstacles(id), marker(id, 'spawn'), body, campSolidBoxes(id, marker(id, 'house')));
        floods.set(key, reach);
    }
    return reach;
}

/**
 * What the plot scene hands its walk-up prompt (`PlotScene.promptTargets`):
 * the camp's own points, `house` renamed `door`, and `pond` only on a camp
 * the registry says has water (`onMapRead`).
 */
function promptTargets(id: TerrainId, water: boolean): PromptTarget[] {
    return [
        { key: 'door', ...marker(id, 'house') },
        { key: 'sign', ...marker(id, 'sign') },
        ...(water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
    ];
}

describe('every camp can be lived on (doc 33 §3, W5a)', () => {
    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the house and the sign are both walk-up-able from the spawn',
        (id, terrain) => {
            const reach = campReach(id);
            const points = ['house', 'sign', ...(terrain.water ? ['pond'] : [])];
            for (const name of points) {
                const point = marker(id, name);
                const { octants, closest } = reach.approach(point);
                expect(
                    octants.length,
                    `'${name}' at (${point.x},${point.y}) on ${id} is walled off from the ` +
                        `arrival spawn — the nearest the player can stand is ` +
                        `${closest.toFixed(0)}px, and the walk-up prompt needs ${STATION_RADIUS}px`,
                ).toBeGreaterThan(0);
            }
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: the door is approached from the FRONT, the way a door is',
        id => {
            // The structure is drawn feet-anchored on this point with its art
            // above it, so the cell you press E on is the doorway and the
            // ground you press it from is below. A door only reachable from
            // the north is a door behind a house.
            const reach = campReach(id);
            const { octants } = reach.approach(marker(id, 'house'));
            expect(octants, `${id} door approach`).toContain('S');
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: arrival can walk west into camp and east into the road home',
        id => {
            const spawn = marker(id, 'spawn');
            const reach = campReach(id);
            const exit = terrainObstacles(id).exits?.find(rect => rect.name === 'hub');
            expect(exit, `${id}.json 'hub' exit`).toBeDefined();
            // A 16px body must actually OVERLAP the exit, not just get close
            // enough to show a station prompt. Its centre is (x, y + 8).
            expect(spawn.x + 8).toBeLessThan(exit!.x);
            expect(spawn.y + 16).toBeGreaterThan(exit!.y);
            expect(spawn.y).toBeLessThan(exit!.y + exit!.h);
            expect(reach.standable({ x: spawn.x - 16, y: spawn.y })).toBe(true);
            for (let x = spawn.x; x < exit!.x; x += 2) {
                expect(reach.standable({ x, y: spawn.y }), `${id} road at x=${x}`).toBe(true);
            }
            // The trigger sits at the eastern walkable boundary, before the
            // solid scenery/world bound, so holding right can leave the map.
            expect(reach.standable({ x: exit!.x + exit!.w, y: spawn.y })).toBe(false);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: every walk-up point is OFFERED somewhere the player can stand',
        (id, terrain) => {
            // Reachable is not the same as offered. The prompt names the
            // NEAREST target in reach, so a sign whose whole radius is nearer
            // the tent than the sign is a sign the player walks up to and is
            // offered the tent.
            const reach = campReach(id);
            const targets = promptTargets(id, terrain.water);
            for (const target of targets) {
                expect(
                    reach.promptSpot(target.key, targets),
                    `${id}: nowhere reachable does the prompt name '${target.key}'`,
                ).not.toBeNull();
            }
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: holding the road-home key from the arrival crosses into the hub rect',
        (id, terrain) => {
            // `plot-round-trip.spec.ts`'s last leg: arrive, hold the exit's
            // own intent key, and the body overlaps the trigger — which is
            // what `maybeDepart` fires on. The spec still holds the key in the
            // browser (the handoff is its subject); this is what says the
            // key it holds leads there on every camp, not just the one a
            // fresh save stands on.
            const spawn = marker(id, 'spawn');
            const exit = terrainObstacles(id).exits?.find(rect => rect.name === 'hub');
            const intent = terrain.descriptor.exits['hub']?.intent;
            expect(exit, `${id}.json 'hub' exit`).toBeDefined();
            expect(intent, `${id} road home intent`).toBeDefined();
            const walked = campReach(id).walkInto(
                spawn,
                exit!,
                INTENT_FACING[intent!],
            );
            expect(
                walked.arrived,
                `${id}: holding ${intent} from the spawn stopped at ` +
                    `(${walked.end.x},${walked.end.y}) short of the road home`,
            ).toBe(true);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: a tier-1 yard has room for everything tier 1 grants',
        id => {
            // The grid is the tier's, the ground is the camp's. A yard whose
            // free cells are fewer than the slots the tier hands out is a
            // yard the player cannot finish filling — which is a balance
            // statement made by collision geometry, and therefore one nothing
            // else in the codebase would ever notice.
            const door = marker(id, 'house');
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1);
            const blocked = blockedYardCells({
                size,
                origin,
                door,
                house: getHouse('house')!,
                colliders: terrainObstacles(id).colliders,
                mapWidthPx: terrainObstacles(id).mapWidth,
                mapHeightPx: terrainObstacles(id).mapHeight,
            });
            const free = size.w * size.h - blocked.size;
            expect(
                free,
                `${id}'s tier-1 yard has ${free} usable cells of ${size.w * size.h} — ` +
                    `tier 1 grants ${BALANCE.homeExteriorSlotsByTier[1]} pieces`,
            ).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: the arrival, the road home and the road sign stand off the yard at every size it can be',
        id => {
            // Each tier's default and every `YARD_PLOTS` row up to this camp's
            // limit, offered or not (#4606, #6142). A yard is ground the owner builds on, so the spot the
            // west road puts a player down on, the trigger that takes them
            // home and the visiting signpost all stay off it, however far
            // the yard is bought up.
            const door = marker(id, 'house');
            const spawn = marker(id, 'spawn');
            const sign = marker(id, 'sign');
            const exit = terrainObstacles(id).exits!.find(rect => rect.name === 'hub')!;
            for (const size of yardSweep(id)) {
                const rect = yardRect(door, size);
                expect(inYardRect(rect, spawn), `${id}: the arrival on the ${size.label} yard`).toBe(false);
                expect(overlapsYardRect(rect, exit), `${id}: the road home on the ${size.label} yard`).toBe(false);
                expect(inYardRect(rect, sign), `${id}: the road sign on the ${size.label} yard`).toBe(false);
            }
        },
    );

    /**
     * Camps whose ground past the house is narrower than a 2×2 piece and a
     * cell either side, with why. On these the piece must still fit, and
     * standing it may cut no ground off: every cell round it a walker could
     * reach before, it still reaches.
     */
    const NARROW_YARDS: Partial<Record<TerrainId, string>> = {
        garden: 'the path past the house is three cells wide (x 176 to 232, edged by the map\'s 8px colliders)',
    };

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: a 2×2 outdoor piece fits the default yard with every cell around it walkable from the door',
        id => {
            // The 7×7 default (#4606) exists so a first yard can hold a real
            // piece, not only flower cells: a 2×2 solid one, refused nothing
            // by the yard's rules, with the ring of cells round it ground a
            // walker reaches from the door, the piece standing. The ring may
            // run off the grid: the ground round a yard is walked on too.
            const fixture = terrainObstacles(id);
            const door = marker(id, 'house');
            const porch = { x: door.x, y: door.y + CELL_PX };
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1, size);
            const blocked = blockedYardCells({
                size, origin, door, house: getHouse('house')!,
                colliders: fixture.colliders, mapWidthPx: fixture.mapWidth, mapHeightPx: fixture.mapHeight,
            });
            for (const cell of footprintYardCells(campDressingItems(id, size))) blocked.add(cell);
            const def = getFurnitureDef('well')!;
            expect([def.footprint.w, def.footprint.h, def.outdoors, def.walkable ?? false]).toEqual([2, 2, true, false]);
            const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            // The sprite position that puts the walker's body on a cell's centre.
            const centre = (x: number, y: number) => ({
                x: origin.x + (x + 0.5) * CELL_PX - DEFAULT_BODY.dx,
                y: origin.y + (y + 0.5) * CELL_PX - DEFAULT_BODY.dy,
            });
            // Flooded from the arrival, so "from the door" is the porch below it in the same flood.
            const before = campReach(id);
            const narrow = NARROW_YARDS[id];
            let fits: { x: number; y: number } | null = null;
            for (let y = 0; y < size.h - 1 && !fits; y++) {
                for (let x = 0; x < size.w - 1 && !fits; x++) {
                    const ring: { x: number; y: number }[] = [];
                    for (let dy = -1; dy <= 2; dy++) {
                        for (let dx = -1; dx <= 2; dx++) {
                            if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
                            ring.push(centre(x + dx, y + dy));
                        }
                    }
                    // A standing piece only takes ground away, so ground the flood
                    // without it does not reach, the flood with it cannot reach either.
                    // Asking that first leaves canyon at most two re-floods of its 180k cells
                    // instead of thirteen, the ones that timed the case out on a busy
                    // gate runner (2026-11-29). The verdict is the same.
                    if (!before.standable(porch)) continue;
                    if (narrow ? !ring.some(at => before.standable(at)) : !ring.every(at => before.standable(at))) continue;
                    const piece: PlacedItem = { instanceId: 'well-0', furnitureId: def.id, x, y, rot: 0, layer: def.layer };
                    if (!validatePlacement({ room, tier: 1, placedInBucket: 0, blockedGround: blocked }, piece).ok) continue;
                    // The box a standing piece is on a solid-prop camp (`yardPieceBox`), stood on every camp.
                    const box = yardPieceBox(piece, origin)!;
                    const reach = mapReach(fixture, marker(id, 'spawn'), undefined, [...campSolidBoxes(id, door), box]);
                    if (!reach.standable(porch)) continue;
                    const open = narrow
                        ? ring.every(at => !before.standable(at) || reach.standable(at)) && ring.some(at => reach.standable(at))
                        : ring.every(at => reach.standable(at));
                    if (open) fits = { x, y };
                }
            }
            expect(fits, `${id}: no cell of the ${size.w}×${size.h} yard takes a 2×2 piece a walker can go round` +
                (narrow ? ` (narrow: ${narrow})` : '')).not.toBeNull();
        },
    );

    it('lists a narrow yard only where the strict ring really cannot fit', () => {
        // An exception that stops being needed is one to delete: a camp on
        // NARROW_YARDS must have no cell whose whole ring is open ground.
        for (const id of Object.keys(NARROW_YARDS) as TerrainId[]) {
            const door = marker(id, 'house');
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1, size);
            const reach = campReach(id);
            const open = (x: number, y: number) => reach.standable({
                x: origin.x + (x + 0.5) * CELL_PX - DEFAULT_BODY.dx,
                y: origin.y + (y + 0.5) * CELL_PX - DEFAULT_BODY.dy,
            });
            // Four open cells side by side on one row is the least a 2×2 piece and its ring need.
            let widest = 0;
            for (let y = -1; y <= size.h; y++) {
                let run = 0;
                for (let x = -1; x <= size.w; x++) {
                    run = open(x, y) ? run + 1 : 0;
                    widest = Math.max(widest, run);
                }
            }
            expect(widest, id).toBeLessThan(4);
        }
    });

    it('keeps the Garden at 15×15: a bigger yard there adds less than one ring of ground', () => {
        // #6142 follow-up C (2026-12-13, doc 67 §4.1). The Garden's yard is
        // the path past the house, so a 17×17 or a 19×19 is almost all
        // refused cells: 53 free at 15×15, 63 at 17×17, 73 at 19×19, against
        // the 64 one ring adds. Raising it would also move the sign and the
        // road home out of the arrival clearing. If the map's path widens
        // and this fails, the Garden's `YARD_LIMIT_BY_CAMP` row is worth
        // raising: re-measure, then delete this case.
        const fixture = terrainObstacles('garden');
        const door = marker('garden', 'house');
        const free = (side: number) => {
            const size = { w: side, h: side };
            const blocked = blockedYardCells({
                size, origin: yardOrigin(door, 1, size), door, house: getHouse('house')!,
                colliders: fixture.colliders, mapWidthPx: fixture.mapWidth, mapHeightPx: fixture.mapHeight,
            });
            for (const cell of footprintYardCells(campDressingItems('garden', size))) blocked.add(cell);
            return side * side - blocked.size;
        };
        const limit = campYardLimit('garden');
        expect([limit.w, limit.h]).toEqual([15, 15]);
        const ring = 17 * 17 - 15 * 15;
        expect(free(17) - free(15), 'a 17×17 on the Garden').toBeLessThan(ring);
        expect(free(19) - free(15), 'a 19×19 on the Garden').toBeLessThan(ring);
    });

    describe.each(
        rosterBodies(FRAMES as SpriteFrameSizes).map(body => [body.label, body] as const),
    )('a walker on the %s', (_label, body) => {
        // Seven camps, re-flooded with the roster's real frame extremes. A
        // camp is the tightest map in the game — the house and the sign sit
        // in a clearing cut out of PMDO scenery — so this is where a
        // collider that drifted with the sprite's frame would show first.
        // See `walker-body.ts` for the bug it is guarding.
        it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
            '%s: the house and the sign are still walk-up-able',
            (id, terrain) => {
                const reach = campReach(id, body.box);
                for (const name of ['house', 'sign', ...(terrain.water ? ['pond'] : [])]) {
                    const point = marker(id, name);
                    const { octants, closest } = reach.approach(point);
                    expect(
                        closest,
                        `'${name}' at (${point.x},${point.y}) on ${id} is ${closest.toFixed(0)}px ` +
                            `from the nearest ground a ${body.id} (${body.frame[0]}×` +
                            `${body.frame[1]}px frame) can stand on, and the prompt needs ` +
                            `${STATION_RADIUS}px`,
                    ).toBeLessThan(STATION_RADIUS);
                    expect(octants.length, `${id} '${name}'`).toBeGreaterThan(0);
                }
                // …and the road home is still a road: the arrival spawn is
                // ground, and the walk east to the exit trigger is clear.
                expect(reach.standable(marker(id, 'spawn')), `${id} spawn`).toBe(true);
            },
        );
    });

    it('floods a pilot camp with its house standing: no walking through it', () => {
        // Every question above is asked of the camp the player gets, so on a
        // camp whose house is solid (ticket #3303 step 3) the flood has to
        // carry the house — or it would call the ground under it open.
        expect(PLOT_PROP_COLLIDER_TERRAINS.length).toBeGreaterThan(0);
        for (const id of PLOT_PROP_COLLIDER_TERRAINS) {
            const door = marker(id, 'house');
            expect(campSolidBoxes(id, door).length, id).toBeGreaterThan(0);
            expect(campReach(id).standable({ x: door.x, y: door.y - CELL_PX * 2 }), `${id}: inside the house`).toBe(false);
            expect(campReach(id).standable(door), `${id}: the door point`).toBe(true);
        }
        for (const terrain of TERRAINS.filter(t => !PLOT_PROP_COLLIDER_TERRAINS.includes(t.id))) {
            expect(campSolidBoxes(terrain.id, marker(terrain.id, 'house')), terrain.id).toEqual([]);
        }
    });

    it('puts the house in the middle of its own yard, on every camp', () => {
        // The door cell IS the centre of the grid (that is what a radius
        // means), so the yard's origin has to land half a cell short of
        // `radius` whole cells from the door — off by one and every yard on
        // every camp is drawn a cell up and to the left of the house.
        for (const terrain of TERRAINS) {
            const door = marker(terrain.id, 'house');
            for (const tier of [1, 2, 3, 4]) {
                const size = exteriorSize(tier);
                const origin = yardOrigin(door, tier);
                const centre = {
                    x: origin.x + Math.floor(size.w / 2) * CELL_PX + CELL_PX / 2,
                    y: origin.y + Math.floor(size.h / 2) * CELL_PX + CELL_PX / 2,
                };
                expect(centre, `${terrain.id} tier ${tier}`).toEqual(door);
            }
        }
    });

    it('keeps the walk-up points far enough apart to be told apart', () => {
        // The walk-up prompt offers the NEAREST target within the radius, so
        // two points closer together than the radius are two stations the
        // player cannot reliably choose between — the square's four-Kecleon
        // knot, which doc 32 §1 filed and H4 untangled.
        for (const terrain of TERRAINS) {
            const names = ['house', 'sign', ...(terrain.water ? ['pond'] : [])];
            const points = names.map(name => ({ name, ...marker(terrain.id, name) }));
            for (let i = 0; i < points.length; i++) {
                for (let j = i + 1; j < points.length; j++) {
                    const distance = Math.hypot(
                        points[i].x - points[j].x,
                        points[i].y - points[j].y,
                    );
                    expect(
                        distance,
                        `${terrain.id}: '${points[i].name}' and '${points[j].name}' are ` +
                            `${distance.toFixed(0)}px apart, inside the ${STATION_RADIUS}px ` +
                            `walk-up radius`,
                    ).toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
                }
            }
        }
    });
});
