import { floorOf, type HomePlan, type HomeRoom } from './home-plan';
import type { FloorPoint } from './pack-room';
import type { FloorRect } from './pack-room-arrange';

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
