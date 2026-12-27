import { floorOf, type HomePlan, type HomeRoom } from './home-plan';
import type { FloorPoint } from './pack-room';
import type { FloorRect } from './pack-room-arrange';
import type { LivedRoom } from './pack-room-residents';

/** Who stands where in the shop, and how it is looked at. Free of three.js. */

/**
 * How a room of the shop is looked at: from its open front, a little to the
 * right. From a corner the hall's own wall stood before Bonsly, and half the
 * picture was the black outside (owner 2026-12-26).
 */
export const SHOP_VIEW = { az: 0.1, polar: 0.72, dist: 12.5, /** The view's middle comes no nearer the shop's front than this, m: past it is only black. */ front: 4 } as const;

/** The counter in the back left of the hall with Sudowoodo behind it, and before it whoever comes in, with Bonsly at their side: near enough together for a phone held upright. */
export function shopSpots({ minX, maxX, minZ, maxZ }: FloorRect): Readonly<Record<'counter' | 'keeper' | 'helper' | 'buyer', FloorPoint>> {
    const middle = (minX + maxX) / 2;
    const counter = { x: minX + 1.7, z: minZ + 1.9 };
    return {
        counter, keeper: { x: counter.x, z: counter.z - 1 },
        helper: { x: middle + 0.9, z: maxZ - 1.8 },
        buyer: { x: middle - 0.55, z: maxZ - 1.5 },
    };
}

/** What the view is brought to with a buyer in a room of the shop: its middle, a little toward them. */
export function shopLook(home: HomePlan, room: HomeRoom, buyer: FloorPoint): FloorPoint {
    const { minX, maxX, minZ, maxZ } = floorOf(home, room);
    const toward = (a: number, b: number, to: number): number => (a + b) / 2 + (to - (a + b) / 2) * 0.3;
    const front = Math.max(...home.rooms.map(each => floorOf(home, each).maxZ));
    return { x: toward(minX, maxX, buyer.x), z: Math.min(toward(minZ, maxZ, buyer.z), front - SHOP_VIEW.front) };
}

/** Where nobody of the shop's stops: the way in, along the counter's front, and at Sudowoodo's own place. */
export function keptClear(floor: FloorRect): readonly FloorPoint[] {
    const { counter, keeper, buyer } = shopSpots(floor);
    return [buyer, keeper, ...[-0.8, 0, 0.8].map(by => ({ x: counter.x + by, z: counter.z + 1.1 }))];
}

/** As near as that to one of those, m. */
const CLEAR = 0.9;

/**
 * The shop as Bonsly goes about it: a walk ends in the hall, where buyers
 * come in, and only something to look at takes them to the rooms round it.
 * Nothing is opened or sat on, for it is for sale.
 */
export function shopToWalk(room: LivedRoom, floor: FloorRect): LivedRoom {
    const clear = keptClear(floor);
    return {
        floor: {
            nearest: (...at) => room.floor.nearest(...at), path: (...ends) => room.floor.path(...ends),
            isOpen: (x, z) => x > floor.minX && x < floor.maxX && z > floor.minZ && z < floor.maxZ && room.floor.isOpen(x, z),
        },
        width: room.width, depth: room.depth, raised: room.raised, seated: room.seated,
        doorways: () => [...room.doorways(), ...clear],
        things: () => {
            const ways = [...room.doorways(), ...clear];
            return room.things().filter(({ from }) => ways.every(way => Math.hypot(way.x - from.x, way.z - from.z) > CLEAR)).map(({ id, at, from }) => ({ id, at, from, seat: null }));
        },
    };
}
