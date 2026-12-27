import * as THREE from 'three';

import { floorOf, roomById, type HomePlan } from './home-plan';
import type { FloorPoint, Keeper, PackRoomPart } from './pack-room';
import { arrangeRoom, type ArrangedPiece } from './pack-room-arrange';
import type { DecorPiece } from './pack-room-decor';
import { needsShape, shapeOf } from './pack-room-footprint';
import type { PackPieces } from './pack-room-pieces';
import { shopSpots } from './pack-room-shop-view';
import { clearWays, walledRight, waysInto, type PieceShape } from './pack-room-shop-ways';

/** What stands in the walk-in shop: the day's rooms, and the counter it is kept from. */

/** What the pieces of one of the shop's rooms are called by. */
function stockId(room: string): string {
    return `stock${room}`;
}

/** A shop's rooms, each furnished as a room of the pack is. */
export function stocked(pack: PackPieces, home: HomePlan, stock: Readonly<Record<number, number>>): DecorPiece[] {
    const openings = pack.openings(pack.parts[0]);
    return Object.entries(stock).flatMap(([id, file]) => {
        const after = pack.furnished(file);
        const room = roomById(home, Number(id));
        return after && room ? arrangeRoom({ id: stockId(id), room: floorOf(home, room), own: [], openings, after, open: true }).pieces : [];
    });
}

/** The shop's counter with all that is on it, in the back left of its room, and the place behind it. */
export function counterOf(pack: PackPieces, home: HomePlan, { room, file, register }: NonNullable<PackRoomPart['keeper']>): { readonly pieces: DecorPiece[]; readonly keepers: readonly { readonly who: Keeper; readonly at: FloorPoint }[] } | null {
    const its = pack.furnished(file)?.pieces ?? [];
    const till = its.find(({ name }) => name === register);
    const under = its.find(({ id }) => id === till?.on) ?? till;
    if (!under) return null;
    const { counter: { x, z }, keeper, helper } = shopSpots(floorOf(home, roomById(home, room)!));
    // Its front, which the pack has away from its wall, to whoever comes in.
    const turn = under.faces === 90 ? -90 : 0;
    const angle = THREE.MathUtils.degToRad(turn);
    const family = its.filter(({ id, on }) => id === under.id || on === under.id);
    return {
        keepers: [{ who: 'keeper', at: keeper }, { who: 'helper', at: helper }],
        pieces: family.map(piece => {
            const [dx, dz] = [piece.x - under.x, piece.z - under.z];
            return {
                id: `till/${piece.id}`, file, name: piece.name, turn, on: piece === under ? null : `till/${under.id}`, y: piece.y,
                x: x + dx * Math.cos(angle) + dz * Math.sin(angle), z: z - dx * Math.sin(angle) + dz * Math.cos(angle),
            };
        }),
    };
}

/** The shop's rooms as they were furnished (`stock`, by the room's id), cleared to be walked about; their pieces are in memory. */
export function clearedShop(pack: PackPieces, home: HomePlan, stock: Readonly<Record<number, number>>, pieces: readonly DecorPiece[]): DecorPiece[] {
    const openings = pack.openings(pack.parts[0]);
    const shapes = new Map<string, PieceShape | null>();
    const shapeOfPiece = (from: ReadonlyMap<string, ArrangedPiece>) => ({ file, name, y }: ArrangedPiece): PieceShape | null => {
        const { size } = from.get(name)!;
        if (!needsShape(size)) return null;
        const key = `${file}/${name}/${y}`;
        if (!shapes.has(key)) {
            const root = pack.single(file, name);
            shapes.set(key, root && shapeOf(root, size, y));
        }
        return shapes.get(key)!;
    };
    const left = new Set(pieces);
    const cleared = Object.entries(stock).flatMap(([id, file]) => {
        const room = roomById(home, Number(id));
        const from = new Map(pack.furnished(file)?.pieces.map(piece => [piece.name, piece]));
        const mine = pieces.filter(piece => piece.id.startsWith(`${stockId(id)}/`) && from.has(piece.name));
        if (!room || !mine.length) return [];
        for (const piece of mine) left.delete(piece);
        return clearWays({
            room: floorOf(home, room), openings, ways: waysInto(home, room.id), walled: walledRight(home, room.id),
            pieces: mine.map(piece => ({ ...from.get(piece.name)!, ...piece })), shapeOf: shapeOfPiece(from),
        }).pieces.map(({ id: own, file: of, name, x, y, z, turn, on }) => ({ id: own, file: of, name, x, y, z, turn, on }));
    });
    return [...cleared, ...left];
}
