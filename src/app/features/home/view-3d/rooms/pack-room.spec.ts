import { describe, expect, it } from 'vitest';

import {
    ROOM_KIND_OF_FILE, PACK_ROOM_KINDS, PACK_ROOM_ROOMS, PACK_ROOM_SETS, PackRoomFloor, relatedFiles, packRoomWall, type MeshBox,
} from './pack-room';
import { PACK_ROOM_EXTRAS } from './pack-room-extras';

const box = (x: [number, number], y: [number, number], z: [number, number]): MeshBox => ({
    min: { x: x[0], y: y[0], z: z[0] },
    max: { x: x[1], y: y[1], z: z[1] },
});

describe('the furnished rooms: the list', () => {
    it('offers every room of the packs once, the joined homes first, and no two by one name', () => {
        expect(PACK_ROOM_SETS.slice(0, 2).every(set => set.parts.length > 1)).toBe(true);
        const files = PACK_ROOM_ROOMS.map(({ parts: [part] }) => part.file);
        expect(PACK_ROOM_SETS.slice(2)).toEqual(PACK_ROOM_ROOMS);
        expect(new Set(files).size).toBe(files.length);
        for (let file = 1; file <= 20; file++) expect(files, `the interactive pack's room ${file}`).toContain(file);
        expect(files.filter(file => file > 100)).toHaveLength(160);
        expect(new Set(PACK_ROOM_ROOMS.map(({ labelKey, number }) => `${labelKey} ${number}`)).size).toBe(files.length);
        expect(PACK_ROOM_KINDS.filter(kind => ![...ROOM_KIND_OF_FILE.values()].includes(kind))).toEqual([]);
    });

    it('fits one room\'s plan to another only where the floors are as large', () => {
        const long = PACK_ROOM_ROOMS.find(({ parts: [part] }) => part.file === 1)!.parts[0];
        const square = PACK_ROOM_ROOMS.find(({ parts: [part] }) => part.file === 201)!.parts[0];
        expect(long.size).toBeUndefined();
        expect(square.size?.[0]).toBeCloseTo(square.size![1], 0);
    });

    it('keeps the packs that are only on show out of the rooms, under names and files of their own', () => {
        const rooms = new Set(PACK_ROOM_SETS.map(set => set.id));
        expect(PACK_ROOM_EXTRAS.filter(set => rooms.has(set.id))).toEqual([]);
        expect(new Set(PACK_ROOM_EXTRAS.map(set => set.id)).size).toBe(PACK_ROOM_EXTRAS.length);
        expect(PACK_ROOM_EXTRAS.every(({ parts: [part] }) => part.file > 1000 && part.size)).toBe(true);
        expect(relatedFiles(1).like.concat(relatedFiles(1).same).filter(file => file > 1000)).toEqual([]);
    });
});

describe('the furnished rooms: the joined homes', () => {
    it('gives every room past the first a doorway in a wall it shares', () => {
        for (const { parts } of PACK_ROOM_SETS.slice(0, 2)) {
            for (const part of parts) expect(part.doors?.length ?? 0, `Room_${part.file}`).toBeGreaterThanOrEqual(part.col > 0 ? 1 : 0);
            // The rows are joined too.
            const rows = Math.max(...parts.map(part => part.row));
            expect(parts.filter(part => part.row > 0 && (part.doors?.length ?? 0) > 1).length).toBeGreaterThanOrEqual(rows);
        }
    });
});

describe('the furnished rooms: what is a wall', () => {
    it('counts a wall and its windows, not the furniture against it', () => {
        expect(packRoomWall('R1_Wall_3', box([-2.1, 2.3], [0.6, 4.1], [-4.4, -3.8]))).toBe(true);
        expect(packRoomWall('R1_Window_1', box([-2.5, -1.8], [0.7, 3.6], [2.6, 4]))).toBe(true);
        expect(packRoomWall('R1_Sofa', box([-2.1, -1], [0.56, 1.4], [0.5, 2]))).toBe(false);
    });
});

describe('the furnished rooms: the walk', () => {
    // A 4 by 4 floor cut by a wall at x = 2 with a way round it at the front.
    const floor = new PackRoomFloor(0, 0, 4, 4, (x, z) => x > 1.9 && x < 2.1 && z < 3);

    it('keeps a body its own radius off furniture and off the edge', () => {
        expect(floor.isOpen(1, 1)).toBe(true);
        expect(floor.isOpen(1.8, 1)).toBe(false);
        expect(floor.isOpen(0.05, 1)).toBe(false);
        expect(floor.isOpen(-1, 1)).toBe(false);
    });

    it('walks round what is in the way, never through it', () => {
        const { way, cut } = floor.path({ x: 1, z: 1 }, { x: 3, z: 1 });
        expect(cut).toBe(false);
        expect(way.every(point => floor.isOpen(point.x, point.z))).toBe(true);
        expect(Math.max(...way.map(point => point.z))).toBeGreaterThan(3);
        expect(way.at(-1)!.x).toBeCloseTo(3, 0);
        expect(way.at(-1)!.z).toBeCloseTo(1, 0);
    });

    it('slides along a wall rather than stopping at it', () => {
        const at = floor.slide({ x: 1.55, z: 1.05 }, 0.2, 0.1);
        expect(at.x).toBeCloseTo(1.55);
        expect(at.z).toBeCloseTo(1.15);
    });

    it('finds a spot clear of whoever stands there already', () => {
        const spot = floor.nearest(1, 1, [{ x: 1, z: 1 }], 0.8)!;
        expect(floor.isOpen(spot.x, spot.z)).toBe(true);
        expect(Math.hypot(spot.x - 1, spot.z - 1)).toBeGreaterThanOrEqual(0.8);
    });

    it('starts everyone on the largest part, and is at once where no walk leads', () => {
        const split = new PackRoomFloor(0, 0, 4, 2, x => x > 1.5 && x < 1.8);
        expect(split.nearest(0.5, 1, [], 0, 1)!.x).toBeGreaterThan(1.8);
        const { way, cut } = split.path({ x: 3, z: 1 }, { x: 0.8, z: 1 });
        expect(cut).toBe(true);
        expect(way).toHaveLength(1);
        expect(way[0].x).toBeCloseTo(0.8, 0);
        // Right behind the wall, this side of it does as well.
        expect(split.path({ x: 3, z: 1 }, { x: 1.7, z: 1 }).cut).toBe(false);
    });

    it('is only what can be walked to where nobody may be shut in: the shop', () => {
        const cut = (x: number): boolean => x > 1.5 && x < 1.8;
        expect(new PackRoomFloor(0, 0, 4, 2, cut).isOpen(0.7, 1)).toBe(true);
        const shop = new PackRoomFloor(0, 0, 4, 2, cut, undefined, true);
        expect(shop.isOpen(0.7, 1)).toBe(false);
        expect(shop.path({ x: 3, z: 1 }, { x: 0.7, z: 1 }).cut).toBe(false);
    });

    it('leaves a pocket too small to turn round in blocked', () => {
        const nook = new PackRoomFloor(0, 0, 4, 2, (x, z) => x < 1.2 && (x > 0.9 || z > 0.9));
        expect(nook.isOpen(0.45, 0.45)).toBe(false);
        expect(nook.isOpen(3, 1)).toBe(true);
    });
});
