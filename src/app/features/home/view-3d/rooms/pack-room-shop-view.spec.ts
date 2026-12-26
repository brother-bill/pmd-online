import { wareRoomsForDayKey } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_WALL_THICK, floorOf, roomById, stretches } from './home-plan';
import { holeOf } from './home-shell';
import { PackRoomFloor } from './pack-room';
import { RoomResidents, type HomeThing, type LivedRoom } from './pack-room-residents';
import { SHOP_VIEW, keptClear, shopLook, shopSpots, shopToWalk } from './pack-room-shop-view';
import { ROLLED_ROOMS, shopFloor } from './pack-room-wares';

/** One round of the day's rooms: every room is on show once. */
const DAYS = Array.from({ length: 36 }, (_, n) => new Date(Date.UTC(2026, 11, 26 + n)).toISOString().slice(0, 10));
const WALL_HIGH = 3.6;
/** Half as wide as a body is drawn, and how high, m. */
const BODY = { half: 0.6, high: 1.7 } as const;
const VIEWS = { desktop: [1600, 900], 'a phone held level': [844, 390], 'a phone held upright': [390, 844] } as const;

/** The shop of a day as it is walked into: its hall, its walls less what is cut out of them, who stands in it, and the lens. */
function arrival(day: string) {
    const { home, keeper } = shopFloor(wareRoomsForDayKey(ROLLED_ROOMS, day)).parts[0];
    const hall = roomById(home!, keeper!.room)!;
    const floor = floorOf(home!, hall);
    const spots = shopSpots(floor);
    const { x, z } = shopLook(home!, hall, spots.buyer);
    const { az, polar, dist } = SHOP_VIEW;
    const eye = new THREE.Vector3(x + Math.sin(polar) * Math.sin(az) * dist, HOME_3D.pivotRise + Math.cos(polar) * dist, z + Math.sin(polar) * Math.cos(az) * dist);
    // The walls are the plan's; the floor and all on it are about the shop's own middle.
    const offset = new THREE.Vector3(floor.minX - hall.x - HOME_WALL_THICK, 0, floor.minZ - hall.z - HOME_WALL_THICK);
    // The hole is left out of its wall by its sides; what is over an opening counts as wall, all along it.
    const walls = stretches(home!).flatMap(stretch => {
        const { side, line, from, to } = stretch;
        const box = (a: number, b: number, low: number): THREE.Box3 => (side === 'left'
            ? new THREE.Box3(new THREE.Vector3(line, low, a), new THREE.Vector3(line + HOME_WALL_THICK, WALL_HIGH, b))
            : new THREE.Box3(new THREE.Vector3(a, low, line), new THREE.Vector3(b, WALL_HIGH, line + HOME_WALL_THICK)));
        const hole = stretch.way.kind === 'window' ? null : holeOf(stretch, null);
        return hole ? [box(from, hole.from, 0), box(hole.to, to, 0), ...(hole.high < WALL_HIGH ? [box(hole.from, hole.to, hole.high)] : [])] : [box(from, to, 0)];
    }).map(box => box.translate(offset));
    const doorways = stretches(home!).flatMap(({ way, side, from, to, line }) => {
        if (way.kind !== 'door' && way.kind !== 'arch') return [];
        const along = (from + to) / 2 + way.at;
        const [x, z] = side === 'left' ? [line, along] : [along, line];
        return [{ x: x + offset.x, z: z + offset.z }];
    });
    return { floor, spots, eye, walls, doorways, target: new THREE.Vector3(x, HOME_3D.pivotRise, z) };
}

/** The edges of a body, which is drawn turned to the lens. */
const edges = ({ x, z }: { readonly x: number; readonly z: number }, az: number = SHOP_VIEW.az): THREE.Vector3[] => [-1, 0, 1].flatMap(side => [0.05, BODY.high / 2, BODY.high].map(y => new THREE.Vector3(x + side * BODY.half * Math.cos(az), y, z - side * BODY.half * Math.sin(az))));

/** Is a wall between the lens and a place? */
function walled(walls: readonly THREE.Box3[], eye: THREE.Vector3, to: THREE.Vector3): boolean {
    const ray = new THREE.Ray(eye, to.clone().sub(eye).normalize());
    return walls.some(wall => (ray.intersectBox(wall, new THREE.Vector3())?.distanceTo(eye) ?? Infinity) < to.distanceTo(eye));
}

describe('the shop as it is walked into', () => {
    it('has other rooms round the hall on each of the 36 days', () => {
        expect(new Set(DAYS.map(day => wareRoomsForDayKey(ROLLED_ROOMS, day).join())).size).toBe(DAYS.length);
    });

    it.each(DAYS)('has no wall, and nothing of another room, before Sudowoodo, Bonsly or the buyer: %s', day => {
        const { floor, spots, eye, walls } = arrival(day);
        for (const who of ['keeper', 'helper', 'buyer'] as const) {
            for (const edge of edges(spots[who])) {
                const way = edge.clone().sub(eye);
                expect(walled(walls, eye, edge), who).toBe(false);
                // In by the open front and over the hall's own floor: no furniture of the rooms beside it is ever in between.
                const at = (floor.maxZ - eye.z) / way.z;
                const entry = eye.x + way.x * Math.min(1, at);
                expect(entry, who).toBeGreaterThan(floor.minX);
                expect(entry, who).toBeLessThan(floor.maxX);
            }
        }
    });

    it('would be told of the wall before Bonsly in the view from the corner', () => {
        const { floor, walls } = arrival(DAYS[0]);
        const [x, z] = [(floor.minX + floor.maxX) / 2, (floor.minZ + floor.maxZ) / 2 + 0.52];
        const flat = Math.sin(SHOP_VIEW.polar) * SHOP_VIEW.dist * Math.SQRT1_2;
        const eye = new THREE.Vector3(x + flat, HOME_3D.pivotRise + Math.cos(SHOP_VIEW.polar) * SHOP_VIEW.dist, z + flat);
        const bonsly = { x: floor.maxX - 1.3, z: floor.maxZ - 1.5 };
        expect(edges(bonsly, Math.PI / 4).some(edge => walled(walls, eye, edge))).toBe(true);
    });

    it.each(Object.entries(VIEWS))('has all three in the picture, clear of the row along the top, and little of the black outside: %s', (_, [w, h]) => {
        const { floor, spots, eye, target } = arrival(DAYS[0]);
        const lens = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, w / h, HOME_3D.cameraNear, HOME_3D.cameraFar);
        lens.position.copy(eye);
        lens.lookAt(target);
        lens.updateMatrixWorld();
        for (const who of ['keeper', 'helper', 'buyer'] as const) {
            for (const edge of edges(spots[who])) {
                const { x, y } = edge.project(lens);
                expect(Math.abs(x), who).toBeLessThan(1);
                expect(y, who).toBeGreaterThan(-0.85);
                expect(y, who).toBeLessThan(0.7);
            }
        }
        // The hall's front edge is in the lowest fifth of the picture.
        for (const x of [floor.minX, floor.maxX]) expect(new THREE.Vector3(x, 0, floor.maxZ).project(lens).y).toBeLessThan(-0.6);
    });

    it('has nobody on another\'s place, and Sudowoodo behind the counter', () => {
        const { buyer, helper, keeper, counter } = arrival(DAYS[0]).spots;
        expect(Math.hypot(buyer.x - helper.x, buyer.z - helper.z)).toBeGreaterThan(2 * BODY.half);
        expect(keeper.z).toBeLessThan(counter.z);
        expect(Math.min(buyer.z, helper.z)).toBeGreaterThan(counter.z + 1);
    });
});

describe('Bonsly about the shop', () => {
    const { floor, spots, doorways } = arrival(DAYS[0]);
    /** The hall with the counter in it, and as much again to its right with a cupboard at the far end. */
    function shop(calm = false) {
        const counter = (x: number, z: number): boolean => Math.abs(x - spots.counter.x) < 1 && Math.abs(z - spots.counter.z) < 0.4;
        const wall = (x: number, z: number): boolean => Math.abs(x - floor.maxX) < 0.15 && !doorways.some(way => Math.abs(way.x - floor.maxX) < 0.5 && Math.abs(way.z - z) < 0.6);
        const ajar = vi.fn();
        const shelf = { x: floor.maxX + 2, z: floor.maxZ - 1 };
        const things: HomeThing[] = [
            { id: 'cupboard', at: { x: shelf.x + 0.6, z: shelf.z }, from: shelf, seat: null, ajar },
            { id: 'stool', at: spots.counter, from: { x: spots.counter.x, z: spots.counter.z + 0.8 }, seat: 'sit' },
        ];
        const room: LivedRoom = {
            floor: new PackRoomFloor(floor.minX, floor.minZ, (floor.maxX - floor.minX) * 2, floor.maxZ - floor.minZ, (x, z) => counter(x, z) || wall(x, z)),
            width: 5, depth: 5, raised: new Map(), seated: new Map(), things: () => things, doorways: () => doorways,
        };
        let seed = 7;
        const residents = new RoomResidents({
            tuning: BALANCE.waresHelper, calm, stays: i => i === 0, idOf: String, spotOn: () => null,
            random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
        });
        residents.place([spots.keeper, spots.helper], shopToWalk(room, floor));
        return { residents, room, shelf, ajar };
    }

    it('walks round, looks at a cupboard and opens nothing, and stops neither in the way in nor at the counter', () => {
        const { residents, room, shelf, ajar } = shop();
        const [sudowoodo, bonsly] = residents.bodies;
        let [moved, looked, stood, home] = [0, 0, 0, 0];
        for (let t = 0; t < 1200; t += 1 / 30) {
            residents.step(1 / 30, [{ ...spots.buyer, seat: null }]);
            expect(room.floor.isOpen(bonsly.x, bonsly.z)).toBe(true);
            if (bonsly.moving) moved++;
            else for (const { x, z } of [...keptClear(floor), ...doorways]) expect(Math.hypot(bonsly.x - x, bonsly.z - z)).toBeGreaterThan(0.85);
            if (!bonsly.moving) stood++;
            if (!bonsly.moving && bonsly.x < floor.maxX) home++;
            if (!bonsly.moving && !bonsly.idle && Math.hypot(bonsly.x - shelf.x, bonsly.z - shelf.z) < 0.3) looked++;
        }
        expect(moved).toBeGreaterThan(300);
        expect(looked).toBeGreaterThan(0);
        // Mostly where buyers come in.
        expect(home / stood).toBeGreaterThan(0.6);
        expect(ajar).not.toHaveBeenCalled();
        expect(sudowoodo).toMatchObject({ ...spots.keeper, moving: false, dir: 'down' });
    });

    it('stays put with reduced motion, and only looks about', () => {
        const { residents } = shop(true);
        const seen = new Set<string>();
        for (let t = 0; t < 200; t += 1 / 30) {
            residents.step(1 / 30, []);
            seen.add(residents.bodies[1].dir);
        }
        expect(residents.bodies[1]).toMatchObject(spots.helper);
        expect(seen.size).toBeGreaterThan(1);
    });
});
