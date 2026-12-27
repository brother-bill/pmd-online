import { floorOf, roomAt, roomById, boundsOf, type HomePlan } from './home-plan';
import { BODY, PackRoomFloor } from './pack-room';
import type { ArrangedPiece, FloorRect } from './pack-room-arrange';

/** Walking about the shop, for its spec and for `pnpm run check:shop-ways`. */

/** The places round the hall, and the ones only reached through one. */
export const PLACES = [2, 3, 4, 5, 6] as const;
export type ShopPlace = (typeof PLACES)[number];
const BEYOND: Readonly<Partial<Record<ShopPlace, ShopPlace>>> = { 3: 5, 4: 6 };
/** Less than this of a room is only its doorway, square meters. */
const LEAST = 1;

/** Rooms to look at in the spec: the ones that were the hardest to clear. */
export const HARD_ROOMS: readonly number[] = [3, 6, 10, 11, 12, 15, 102, 105, 109, 162, 163, 211, 212, 260, 264, 309, 319, 356, 362, 365, 366, 401, 403, 416];

/** The shop's cells a body cannot be over, by the furniture and walls marked in them. */
export class ShopCells {
    readonly cells: Uint8Array;
    private readonly cols: number;
    private readonly w: number;
    private readonly d: number;

    constructor(private readonly home: HomePlan, from?: ShopCells) {
        const { w, d } = boundsOf(home);
        [this.w, this.d] = [w, d];
        this.cols = Math.round(w / PackRoomFloor.CELL);
        this.cells = from ? from.cells.slice() : new Uint8Array(this.cols * Math.round(d / PackRoomFloor.CELL));
    }

    /** Something stands here, the set's space. */
    mark(x: number, z: number): void {
        const at = this.at(x, z);
        if (at >= 0) this.cells[at] = 1;
    }

    /** `whole`: what is walked to from the largest part of it, as the shop has it. */
    floor(whole: boolean): PackRoomFloor {
        const { x: left, z: back } = boundsOf(this.home);
        return new PackRoomFloor(-this.w / 2, -this.d / 2, this.w, this.d, (x, z) => this.cells[this.at(x, z)] === 1 || !roomAt(this.home, x + this.w / 2 + left, z + this.d / 2 + back), BODY, whole);
    }

    private at(x: number, z: number): number {
        const [col, row] = [Math.floor((x + this.w / 2) / PackRoomFloor.CELL), Math.floor((z + this.d / 2) / PackRoomFloor.CELL)];
        return col < 0 || row < 0 || col >= this.cols || row * this.cols + col >= this.cells.length ? -1 : row * this.cols + col;
    }
}

export interface Walk {
    readonly place: ShopPlace;
    /** What of the room can be stood on, and what of that is walked to from the hall, square meters. */
    readonly free: number;
    readonly reached: number;
    /** Is there a way in; and one on, to the room beyond? */
    readonly into: boolean;
    readonly onward: boolean;
}

/** Of each room, how much is walked to from the hall. */
export function walkShop(home: HomePlan, cells: ShopCells): Walk[] {
    const [all, main] = [cells.floor(false), cells.floor(true)];
    const { CELL } = PackRoomFloor;
    const walks = PLACES.map(place => {
        const { minX, maxX, minZ, maxZ } = floorOf(home, roomById(home, place)!);
        let [free, reached] = [0, 0];
        for (let x = minX + CELL / 2; x < maxX; x += CELL) {
            for (let z = minZ + CELL / 2; z < maxZ; z += CELL) {
                if (all.isOpen(x, z)) free += CELL ** 2;
                if (main.isOpen(x, z)) reached += CELL ** 2;
            }
        }
        return { place, free, reached };
    });
    const isIn = (place: ShopPlace): boolean => walks.some(each => each.place === place && each.reached > Math.max(LEAST, each.free / 2));
    return walks.map(walk => ({ ...walk, into: isIn(walk.place), onward: isIn(BEYOND[walk.place] ?? walk.place) }));
}

/** A room of the pack as the spec reads it: names, places and sizes, and what the large pieces fill of their boxes. No art. */
export interface FurnishedRoom {
    readonly file: number;
    readonly room: FloorRect;
    readonly pieces: readonly ArrangedPiece[];
    /** By the piece's name: `[cols, rows, the levels of its cells as "count*bits,…"]`. */
    readonly shapes: Readonly<Record<string, readonly [number, number, string]>>;
}
