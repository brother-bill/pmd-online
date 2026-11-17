import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { committedZoneMaps, zoneMapJson, zoneObstacles, zonePainting } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import type { MapReach, PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { RosterBody, SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES } from '../../../shared/config/home/house-registry';
import type { HouseDef, HouseId } from '../../../shared/config/home/house-registry';
import { CORE } from '../../../shared/config/home-zone-rows/core';
import { HOME_ZONE_IDS } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../core/scenes/district-kit/district-ground-surfaces';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

/**
 * Every home map passes the same acceptance list (#2613).
 *
 * The list is the Magnetic Quarry handoff's
 * (`docs/handoffs/home-fallback-magnetic-quarry.md`, held for that one map by
 * `zone-magnetic-quarry.geometry.spec.ts`), asked of every map at once with
 * the real helpers: the map reader, the reach flood with the roster's three
 * extreme bodies, the shipped tent and house, and the yard's own placement
 * rule. Seven batches add maps in parallel; none of them writes this list
 * again, and none of them can land a home that fails it.
 *
 * WHICH maps: every committed `public/maps/zone-*.json` that authors a `house`
 * point — offered or still dormant, so a batch's map is held to the list the
 * moment it is committed — plus every offered home, so an offered id whose
 * map lost its door fails here rather than drops out. A zone map with no
 * `house` (Waterfall Lake's zone scene, today) is not a home yet.
 *
 * What stays per map: the painted-hazard witnesses (a boulder, a cave, a
 * river cell that must NOT be standable) are facts about one painting, so
 * they live in each batch's own geometry spec.
 */

const HOME_MAPS = [...new Set([
    ...committedZoneMaps().filter(slug => readDistrictMap(zoneMapJson(slug)).anchors.has('house')),
    ...HOME_ZONE_IDS,
])].sort();

/** The tent stands at tier 0 and the house above it; both are checked. */
const STRUCTURES = HOUSES.filter(house => house.id === 'tent' || house.id === 'house');
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

function contains(rect: MapRect, point: MapPoint): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.w && point.y >= rect.y && point.y < rect.y + rect.h;
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function point(slug: string, name: string): MapPoint {
    const found = readDistrictMap(zoneMapJson(slug)).anchors.get(name);
    if (!found) throw new Error(`zone-${slug}.json has no '${name}' point`);
    return found;
}

function hubExit(slug: string): MapRect {
    const exit = readDistrictMap(zoneMapJson(slug)).exits.get('hub');
    if (!exit) throw new Error(`zone-${slug}.json has no 'hub' exit`);
    return exit;
}

/** What `PlotScene.promptTargets` hands the walk-up prompt: the door, the sign, and the pond where there is one. */
function promptTargets(slug: string): PromptTarget[] {
    const map = readDistrictMap(zoneMapJson(slug));
    return [
        { key: 'door', ...point(slug, 'house') },
        { key: 'sign', ...point(slug, 'sign') },
        ...(map.anchors.has('pond') ? [{ key: 'pond', ...point(slug, 'pond') }] : []),
    ];
}

type Check = 'prompts' | 'porch' | 'yard';

/**
 * Where a CORE map falls short of the list today — and only a core map.
 *
 * These twenty shipped before the list was written down, and the list is
 * stricter than the game in one respect: it floods with the house's solid
 * base as a wall (the W5b shell), where `PlotScene` still lets the walker
 * pass through it. Moving a door is a visible change, which #2613 is not,
 * so the gaps are named here per map, per structure and per check. Each one
 * is asserted to STILL fail: fixing a map fails this spec until its entry is
 * deleted, so the ledger only shrinks. A batch map never gets an entry.
 *
 * - `porch` on darkness-ridge, peanut-swamp and turtleshell-pond is also
 *   refused by the game's own admission (`PlotScene.districtMapReady`):
 *   the indoor return lands in a collider or off the canvas.
 * - `porch` on dragon-cave, mt-cleft, rub-a-dub-river and scorched-plains,
 *   and every `prompts`/`yard` gap, is the flood's: the return or the yard
 *   is cut off from the spawn by the canvas edge or the house's solid base.
 */
const CORE_GAPS: Readonly<Record<string, Partial<Record<HouseId, readonly Check[]>>>> = {
    'darkness-ridge': { tent: ['porch'], house: ['prompts', 'porch', 'yard'] },
    'dragon-cave': { tent: ['porch'], house: ['porch'] },
    'mt-cleft': { tent: ['porch', 'yard'], house: ['prompts', 'porch', 'yard'] },
    'peanut-swamp': { tent: ['porch'], house: ['porch'] },
    'rub-a-dub-river': { tent: ['porch'], house: ['porch'] },
    'scorched-plains': { house: ['porch', 'yard'] },
    'turtleshell-pond': { tent: ['porch'], house: ['porch'] },
};

/**
 * How many tier-one flowers the yard admits, each on a cell `validatePlacement`
 * accepts AND whose centre the walker can reach — the Magnetic Quarry rule.
 */
function tierOneYard(slug: string, structure: HouseDef, body: RosterBody, reach: MapReach): number {
    const fixture = zoneObstacles(slug);
    const door = point(slug, 'house');
    const size = exteriorSize(1);
    const origin = yardOrigin(door, 1);
    const blockedGround = blockedYardCells({
        size, origin, door, house: structure, colliders: fixture.colliders,
        mapWidthPx: fixture.mapWidth, mapHeightPx: fixture.mapHeight,
    });
    const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
    const flower = getFurnitureDef('flowers_town_3')!;
    const slots = BALANCE.homeExteriorSlotsByTier[1];
    for (let y = 0; y < size.h; y++) {
        for (let x = 0; x < size.w && room.placed.length < slots; x++) {
            const centre = {
                x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                y: origin.y + (y + 0.5) * CELL_PX - body.box.dy,
            };
            if (!reach.standable(centre)) continue;
            const candidate: PlacedItem = {
                instanceId: `flower-${x}-${y}`, furnitureId: flower.id, layer: flower.layer, x, y, rot: 0,
            };
            if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length, blockedGround }, candidate).ok) {
                room.placed.push(candidate);
            }
        }
    }
    return room.placed.length;
}

describe('every home map passes the acceptance list (#2613)', () => {
    it('finds the offered homes among the maps it checks', () => {
        expect(HOME_MAPS.length).toBeGreaterThanOrEqual(HOME_ZONE_IDS.length);
        for (const id of HOME_ZONE_IDS) expect(HOME_MAPS).toContain(id);
        // At least four pieces is the floor the list asks for.
        expect(BALANCE.homeExteriorSlotsByTier[1]).toBeGreaterThanOrEqual(4);
    });

    it('excuses only core maps', () => {
        const core = CORE.offered.map(row => row.id as string);
        for (const slug of Object.keys(CORE_GAPS)) expect(core, `${slug} is not a core home`).toContain(slug);
    });

    describe.each(HOME_MAPS)('%s', slug => {
        it('is its painting at native size, and its fixture is the map\'s own geometry', () => {
            const map = readDistrictMap(zoneMapJson(slug));
            const fixture = zoneObstacles(slug);
            const painting = zonePainting(slug);
            expect(painting, `${slug} in zone-manifest.json`).toBeDefined();
            expect(map.belowImage).toBe(painting!.image);
            expect([map.widthPx, map.heightPx]).toEqual([painting!.width, painting!.height]);
            expect([fixture.mapWidth, fixture.mapHeight]).toEqual([map.widthPx, map.heightPx]);
            // Re-emit with `pnpm run emit:map-obstacles zone-<slug>`, never by
            // hand. The fixture is the map as it mounts natively: water under
            // an authored ground support (a bridge) is ground, exactly as
            // `mountDistrictMap` builds it.
            const supports = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
            expect(fixture.colliders).toEqual(supportedGroundColliders(map.rawColliders, supports, map.supportableWater));
            expect(fixture.stations).toEqual(map.stations.map(({ name, x, y }) => ({ name, x, y })));
            expect(fixture.exits).toEqual([...map.exits].map(([name, rect]) => ({ name, ...rect })));
        });

        it('authors spawn, house and sign, no wares stall, and the road home', () => {
            const map = readDistrictMap(zoneMapJson(slug));
            for (const name of ['spawn', 'house', 'sign']) {
                expect(map.anchors.get(name), `'${name}' point`).toBeDefined();
            }
            expect(map.anchors.get('wares'), 'a wares point (the stall left the base)').toBeUndefined();
            expect(map.exits.get('hub'), "'hub' exit").toBeDefined();
        });

        it('fits the tent and the house on the canvas, their solid ground clear of spawn, road and sign', () => {
            const map = readDistrictMap(zoneMapJson(slug));
            const door = point(slug, 'house');
            for (const structure of STRUCTURES) {
                const art = houseArtBox(door, structure);
                expect(art.x, `${structure.id} art left`).toBeGreaterThanOrEqual(0);
                expect(art.y, `${structure.id} art top`).toBeGreaterThanOrEqual(0);
                expect(art.x + art.w, `${structure.id} art right`).toBeLessThanOrEqual(map.widthPx);
                expect(art.y + art.h, `${structure.id} art bottom`).toBeLessThanOrEqual(map.heightPx);
                const solid = houseSolidBox(door, structure);
                expect(contains(solid, point(slug, 'spawn')), `${structure.id} on the spawn`).toBe(false);
                expect(contains(solid, point(slug, 'sign')), `${structure.id} on the sign`).toBe(false);
                expect(overlaps(solid, hubExit(slug)), `${structure.id} on the road home`).toBe(false);
            }
        });

        describe.each(STRUCTURES)('with the $id', structure => {
            const gaps = CORE_GAPS[slug]?.[structure.id] ?? [];

            describe.each(BODIES)('a walker with the $label', body => {
                const fixture = zoneObstacles(slug);
                const spawn = point(slug, 'spawn');
                const door = point(slug, 'house');
                const reach = mapReach(fixture, spawn, body.box, [houseSolidBox(door, structure)]);

                it('stands on the spawn and walks into the road home', () => {
                    expect(reach.standable(spawn), 'spawn').toBe(true);
                    expect(reach.walkInto(spawn, hubExit(slug), 'E').arrived).toBe(true);
                });

                const checks: Readonly<Record<Check, () => string | null>> = {
                    prompts: () => {
                        const targets = promptTargets(slug);
                        const missing = targets.filter(target => !reach.promptSpot(target.key, targets));
                        return missing.length ? `nowhere reachable offers ${missing.map(t => t.key).join(', ')}` : null;
                    },
                    // `PlotScene` returns a player from the room one cell below
                    // the door; that cell has to be ground they can have walked
                    // to, or they come out inside the scenery.
                    porch: () => reach.standable({ x: door.x, y: door.y + CELL_PX })
                        ? null : `the indoor return (${door.x},${door.y + CELL_PX}) is not standable`,
                    yard: () => {
                        const placed = tierOneYard(slug, structure, body, reach);
                        const slots = BALANCE.homeExteriorSlotsByTier[1];
                        return placed >= slots ? null : `${placed} of ${slots} tier-one pieces fit on reachable ground`;
                    },
                };

                it.each(Object.keys(checks) as Check[])('%s', check => {
                    const failure = checks[check]();
                    if (gaps.includes(check)) {
                        expect(failure, `${slug} passes '${check}' now: delete it from CORE_GAPS`).not.toBeNull();
                    } else {
                        expect(failure).toBeNull();
                    }
                });
            });
        });
    });
});
