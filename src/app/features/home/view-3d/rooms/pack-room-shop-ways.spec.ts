import { wareRoomsForDayKey } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_WALL_THICK, boundsOf, floorOf, roomById, stretches, type HomePlan } from './home-plan';
import { holeOf } from './home-shell';
import { IN_THE_WAY, STEPPED_OVER, PackRoomFloor } from './pack-room';
import { arrangeRoom, boxOf, type ArrangedPiece, type Box } from './pack-room-arrange';
import { FRAME } from './pack-room-doorway';
import { keptClear } from './pack-room-shop-view';
import rooms from './pack-room-shop-walk.fixture.json';
import { HARD_ROOMS, PLACES, ShopCells, walkShop, type FurnishedRoom, type ShopPlace } from './pack-room-shop-walk.testing';
import { SHAPE_CELL, clearWays, levelsOf, walledRight, waysInto, type ClearedRoom, type PieceShape, type ShopRoom } from './pack-room-shop-ways';
import { ROLLED_ROOMS, shopFloor } from './pack-room-wares';

/** Written by `pnpm run check:shop-ways -- --write`, which walks all of the day's rooms by their real surfaces. */
const ROOMS = rooms as unknown as readonly FurnishedRoom[];
const planOf = (file: number): HomePlan => shopFloor([file, file, file, file, file]).parts[0].home!;

/** The shape of a piece out of the list, by its name. */
function shapesOf({ shapes }: FurnishedRoom): ShopRoom['shapeOf'] {
    const known = new Map<string, PieceShape>(Object.entries(shapes).map(([name, [cols, rows, runs]]) => [name, {
        cols, rows, levels: Uint8Array.from(runs.split(',').flatMap(run => { const [count, bits] = run.split('*').map(Number); return Array.from({ length: count }, () => bits); })),
    }]));
    return ({ name }) => known.get(name) ?? null;
}

/** The doorways of the shop, posts and all, as boxes the set's space. */
function doorwaysOf(home: HomePlan): Box[] {
    const { x, z, w, d } = boundsOf(home);
    return stretches(home).flatMap(stretch => {
        const hole = stretch.way.kind === 'window' ? null : holeOf(stretch, null);
        if (!hole) return [];
        const [line, from, to] = stretch.side === 'left' ? [stretch.line - x - w / 2, hole.from - z - d / 2, hole.to - z - d / 2] : [stretch.line - z - d / 2, hole.from - x - w / 2, hole.to - x - w / 2];
        return [stretch.side === 'left'
            ? { min: { x: line, y: 0, z: from }, max: { x: line + HOME_WALL_THICK, y: hole.high, z: to } }
            : { min: { x: from, y: 0, z: line }, max: { x: to, y: hole.high, z: line + HOME_WALL_THICK } }];
    });
}

/** One room in one place: as it was furnished, and cleared. */
function laidOut(each: FurnishedRoom, home: HomePlan, place: ShopPlace): { readonly before: readonly ArrangedPiece[]; readonly after: ClearedRoom } {
    const room = floorOf(home, roomById(home, place)!);
    const openings = doorwaysOf(home).map(({ min, max }) => new THREE.Box3(new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(max.x, max.y, max.z)));
    const from = new Map(each.pieces.map(piece => [piece.name, piece]));
    const before = arrangeRoom({ id: `stock${place}`, room, own: [], openings, after: each, open: true }).pieces.map(piece => ({ ...from.get(piece.name)!, ...piece }));
    return { before, after: clearWays({ room, pieces: before, openings, ways: waysInto(home, place), walled: walledRight(home, place), shapeOf: shapesOf(each) }) };
}

/** The walls of the shop, all of them but what is between a doorway's posts. */
function walls(home: HomePlan): ShopCells {
    const cells = new ShopCells(home);
    const { w, d } = boundsOf(home);
    const open = doorwaysOf(home);
    for (let a = 0.05; a < w; a += PackRoomFloor.CELL) {
        for (let b = 0.05; b < d; b += PackRoomFloor.CELL) {
            const [px, pz] = [a - w / 2, b - d / 2];
            const indoors = home.rooms.some(room => { const floor = floorOf(home, room); return px > floor.minX && px < floor.maxX && pz > floor.minZ && pz < floor.maxZ; });
            const between = open.some(({ min, max }) => (max.x - min.x > max.z - min.z ? px > min.x + FRAME && px < max.x - FRAME && pz > min.z - 0.1 && pz < max.z + 0.1 : pz > min.z + FRAME && pz < max.z - FRAME && px > min.x - 0.1 && px < max.x + 0.1));
            if (!indoors && !between) cells.mark(px, pz);
        }
    }
    return cells;
}

/** Mark what of some furniture is in a body's way. */
function stand(cells: ShopCells, pieces: readonly ArrangedPiece[], shapeOf: ShopRoom['shapeOf']): void {
    const LOW = levelsOf(IN_THE_WAY.from + 0.01, IN_THE_WAY.to);
    const step = SHAPE_CELL / 2;
    for (const piece of pieces) {
        const { min, max } = boxOf(piece);
        const shape = shapeOf(piece);
        if (shape) {
            const angle = THREE.MathUtils.degToRad(piece.turn);
            shape.levels.forEach((bits, i) => {
                if (!(bits & LOW)) return;
                const [x, z] = [((i % shape.cols) + 0.5 - shape.cols / 2) * SHAPE_CELL, (Math.floor(i / shape.cols) + 0.5 - shape.rows / 2) * SHAPE_CELL];
                cells.mark(piece.x + x * Math.cos(angle) + z * Math.sin(angle), piece.z - x * Math.sin(angle) + z * Math.cos(angle));
            });
        } else if (max.y > IN_THE_WAY.from && min.y < IN_THE_WAY.to && Math.max(...piece.size) >= STEPPED_OVER) {
            for (let x = min.x + 0.01; x < max.x; x += step) for (let z = min.z + 0.01; z < max.z; z += step) cells.mark(x, z);
        }
    }
}

const HOME = planOf(ROOMS[0].file);
const WALLS = walls(HOME);
const LAID = new Map(ROOMS.map(each => [each.file, PLACES.map(place => laidOut(each, HOME, place))]));
const walked = (each: FurnishedRoom, pieces: (laid: ReturnType<typeof laidOut>) => readonly ArrangedPiece[]): ReturnType<typeof walkShop> => {
    const cells = new ShopCells(HOME, WALLS);
    for (const laid of LAID.get(each.file)!) stand(cells, pieces(laid), shapesOf(each));
    return walkShop(HOME, cells);
};
const overlap = (a: Box, b: Box): number => Math.min(...(['x', 'y', 'z'] as const).map(axis => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis])));

describe('the rooms of the walk-in shop, cleared to be walked about', () => {
    it('has the rooms it was written for', () => {
        expect(ROOMS.map(({ file }) => file).sort((a, b) => a - b)).toEqual([...HARD_ROOMS].sort((a, b) => a - b));
        expect(ROOMS.every(({ file }) => ROLLED_ROOMS.some(room => room.file === file))).toBe(true);
    });

    it('walks everywhere in the shop while it is empty, and to the counter', () => {
        for (const { free, reached, into, onward } of walkShop(HOME, WALLS)) {
            expect(into && onward).toBe(true);
            expect(reached).toBeCloseTo(free, 5);
        }
        const main = new ShopCells(HOME, WALLS).floor(true);
        for (const { x, z } of keptClear(floorOf(HOME, roomById(HOME, 1)!))) expect(main.isOpen(x, z)).toBe(true);
    });

    it('is needed: as the pack has them, most of these rooms are shut off somewhere', () => {
        const blocked = ROOMS.filter(each => walked(each, ({ before }) => before).some(({ into, onward }) => !into || !onward));
        expect(blocked.length).toBeGreaterThan(ROOMS.length / 2);
    });

    it.each(ROOMS.map(each => [each.file, each] as const))('has a way into room %i in each of the five places, and on to the next', (_, each) => {
        const blocked = walked(each, ({ after }) => after.pieces).filter(({ into, onward }) => !into || !onward);
        expect(blocked).toEqual([]);
    });

    it.each(ROOMS.map(each => [each.file, each] as const))('moves the furniture of room %i whole: on the floor, in the room, and not into other pieces', (_, each) => {
        LAID.get(each.file)!.forEach(({ before, after }, i) => {
            const was = new Map(before.map(piece => [piece.id, piece]));
            const { minX, maxX, minZ, maxZ } = floorOf(HOME, roomById(HOME, PLACES[i])!);
            const ids = new Set(after.pieces.map(({ id }) => id));
            const roots = after.pieces.filter(({ on }) => on === null);
            const shapeOf = shapesOf(each);
            for (const piece of after.pieces) {
                const old = was.get(piece.id)!;
                expect(piece.y, piece.id).toBe(old.y);
                if (piece.on === null) continue;
                // What stands on another is on it still, as far from its middle as before.
                expect(ids.has(piece.on), piece.id).toBe(true);
                const [under, below] = [after.pieces.find(({ id }) => id === piece.on)!, was.get(piece.on)!];
                expect(Math.hypot(piece.x - under.x, piece.z - under.z), piece.id).toBeCloseTo(Math.hypot(old.x - below.x, old.z - below.z), 5);
            }
            for (const id of after.moved) {
                const piece = after.pieces.find(each => each.id === id)!;
                const { min, max } = boxOf(piece);
                expect(min.x > minX - 0.03 && max.x < maxX + 0.03 && min.z > minZ - 0.03 && max.z < maxZ + 0.03, id).toBe(true);
                // A large one's box is not its shape; for the rest, no more in another than it was before.
                for (const other of roots) {
                    if (other.id === id || shapeOf(piece) || shapeOf(other) || Math.min(piece.size[1], other.size[1]) < 0.09) continue;
                    const more = overlap(boxOf(piece), boxOf(other));
                    if (more > 0.12) expect(more, `${id} in ${other.id}`).toBeLessThanOrEqual(overlap(boxOf(was.get(id)!), boxOf(was.get(other.id)!)) + 0.01);
                }
            }
        });
    });

    it('leaves out little, and says what', () => {
        let [all, left] = [0, 0];
        for (const laid of LAID.values()) {
            for (const { before, after } of laid) {
                const here = new Set(after.pieces.map(({ id }) => id));
                const gone = before.filter(({ id, on }) => on === null && !here.has(id)).map(({ id }) => id);
                expect([...after.left].sort()).toEqual(gone.sort());
                all += before.filter(({ on }) => on === null).length;
                left += gone.length;
            }
        }
        expect(left / all).toBeLessThan(0.03);
    });

    it('is the same shop for everyone', () => {
        for (const each of ROOMS.slice(0, 6)) {
            const again = laidOut(each, HOME, 4).after;
            expect(again).toEqual(LAID.get(each.file)![PLACES.indexOf(4)].after);
        }
    });

    it('does not touch what the day sells', () => {
        const day = wareRoomsForDayKey(ROLLED_ROOMS, '2026-12-26');
        expect(Object.values(shopFloor(day).parts[0].stock!)).toEqual(day);
    });
});
