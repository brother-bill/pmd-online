import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { decorOnHost } from '../../../../../testing/decor-on-host';
import { furniture3dTopCells } from '../../config/furniture-3d-heights.config';
import { FURNITURE_3D_FIT } from '../../lib/furniture-3d-fit';
import { HOME_3D_MODEL_GRADE, home3dModelSpots, home3dSeat, home3dStandModel, type Home3dModelSpot } from './home-3d-models';
import { home3dPiece, home3dShell, type Home3dBox } from './home-3d-layout';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

const bed: PlacedItem = { instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed] };

describe('room furniture as 3D models', () => {
    it('turns a +x-facing Tripo bed to lie along its 2x3 footprint, headboard to the back wall', () => {
        const [spot] = home3dModelSpots(ROOM);
        expect(spot.modelId).toBe('bed');
        // Long on x with its headboard at -x, as the generated master is.
        const model = new THREE.Group();
        model.add(new THREE.Mesh(new THREE.BoxGeometry(3, 1, 2), new THREE.MeshBasicMaterial()));
        const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 2), new THREE.MeshBasicMaterial());
        headboard.position.x = -1.4;
        model.add(headboard);
        const box = new THREE.Box3().setFromObject(home3dStandModel(model, spot));
        // On the floor, inside its footprint, centred on it.
        expect(box.min.y).toBeCloseTo(0, 6);
        expect(box.max.x - box.min.x).toBeLessThanOrEqual(spot.w + 1e-6);
        expect((box.min.x + box.max.x) / 2).toBeCloseTo(spot.x, 6);
        expect(box.max.z - box.min.z).toBeGreaterThan(box.max.x - box.min.x);
        const head = new THREE.Box3().setFromObject(headboard).getCenter(new THREE.Vector3());
        expect(head.z).toBeLessThan((box.min.z + box.max.z) / 2);
    });

    it('grades the chair to the table it stands with, setting (not compounding) its shared material', () => {
        const material = new THREE.MeshStandardMaterial();
        const chair = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
        const spot = { instanceId: 'c', modelId: 'chair_wood', x: 0, z: 0, w: 1, d: 1, rot: 0, heading: 0, maxH: 1 };
        home3dStandModel(chair, spot);
        home3dStandModel(chair, { ...spot, instanceId: 'c2' });
        expect(material.color.toArray()).toEqual([...HOME_3D_MODEL_GRADE['chair_wood']!]);
        const table = new THREE.MeshStandardMaterial();
        home3dStandModel(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), table), { ...spot, modelId: 'table' });
        expect(table.color.getHex()).toBe(0xffffff);
    });

    it('caps a box piece by its picture, not its front strip, so a low, deep piece still fills its footprint', () => {
        // A pool table draws as a box whose front strip is a few px tall; its model is as tall as its picture.
        const table: PlacedItem = { instanceId: 'pool-1', furnitureId: 'pool_table', x: 1, y: 1, rot: 0, layer: 'object' };
        const room: RoomLayout = { ...ROOM, placed: [table] };
        const piece = home3dPiece(room, table) as Home3dBox;
        expect(piece.kind).toBe('box');
        expect(piece.height).toBeLessThan(piece.h);
        const [spot] = home3dModelSpots(room);
        expect(spot.maxH).toBe(piece.h);
        // A model shaped like the table (wide, low) comes out most of its footprint wide.
        const model = new THREE.Mesh(new THREE.BoxGeometry(1, 0.35, 0.66), new THREE.MeshBasicMaterial());
        const holder = home3dStandModel(model, spot);
        const width = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3()).x;
        expect(width).toBeGreaterThan(spot.w * 0.6);
    });

    it('holds a table to crate height: pressed down first, so it keeps its footprint (owner 2026-11-20)', () => {
        const table: PlacedItem = { instanceId: 'drift-1', furnitureId: 'driftwood_table', x: 1, y: 1, rot: 0, layer: 'object' };
        const [spot] = home3dModelSpots({ ...ROOM, placed: [table] });
        expect(spot.topH).toBeCloseTo(0.85 * HOME_3D.cellWorld);
        // A long-legged model: as tall as it is wide.
        const model = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
        const size = new THREE.Box3().setFromObject(home3dStandModel(model, spot)).getSize(new THREE.Vector3());
        expect(size.y).toBeCloseTo(spot.topH!);
        // Pressed to 0.7 and shrunk the rest of the way, not shrunk whole to half its footprint.
        expect(size.x).toBeGreaterThan(spot.w * 0.6);
        // A table already low is left as it is.
        const low = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 1), new THREE.MeshBasicMaterial());
        const lowSize = new THREE.Box3().setFromObject(home3dStandModel(low, spot)).getSize(new THREE.Vector3());
        expect(lowSize.x).toBeCloseTo(spot.w * FURNITURE_3D_FIT.footprintFill);
        expect(lowSize.y).toBeLessThan(spot.topH!);
    });

    it('holds every table to one top, and bounds nothing that is not a table', () => {
        expect(furniture3dTopCells(getFurnitureDef('kitchen_counter')!)).toBe(0.85);
        expect(furniture3dTopCells(getFurnitureDef('driftwood_table')!)).toBe(0.85);
        expect(furniture3dTopCells(getFurnitureDef('lamp')!)).toBeNull();
        expect(furniture3dTopCells(getFurnitureDef('bookshelf')!)).toBeNull();
    });

    it('stands a surface piece as a small model on its host model\'s top', () => {
        const table: PlacedItem = { instanceId: 'drift-1', furnitureId: 'driftwood_table', x: 1, y: 1, rot: 0, layer: 'object' };
        const candle: PlacedItem = { instanceId: 'candle-1', furnitureId: 'candle', x: 2, y: 1, rot: 0, layer: 'surface' };
        const layout: RoomLayout = { ...ROOM, placed: [table, candle] };
        const spots = home3dModelSpots(layout);
        const spot = spots.find(s => s.instanceId === 'candle-1')!;
        expect(spot.on).toBe('drift-1');
        expect(spot.w).toBeLessThan(HOME_3D.cellWorld);
        // With no host model it stands table high, never on the floor.
        expect(home3dSeat(spot, null)).toEqual({ x: spot.x, y: 0.85 * HOME_3D.cellWorld, z: spot.z });
        // A host model narrower than its footprint: the piece is pulled in over it, whole.
        const narrow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.3), new THREE.MeshBasicMaterial());
        narrow.position.set(spot.x - 0.5, 0.2, spot.z);
        narrow.updateMatrixWorld(true);
        const seat = home3dSeat(spot, narrow);
        expect(seat.y).toBeCloseTo(0.4);
        expect(seat.x).toBeLessThanOrEqual(spot.x - 0.35 + 1e-6);
        expect(seat.x).toBeGreaterThanOrEqual(spot.x - 0.65 - 1e-6);
        const host = home3dStandModel(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()), spots.find(s => s.instanceId === 'drift-1')!);
        const top = new THREE.Box3().setFromObject(host).max.y;
        expect(top).toBeCloseTo(0.85 * HOME_3D.cellWorld);
        expect(home3dSeat(spot, host).y).toBeCloseTo(top);
    });

    it("asks the placement, not the row (#4859): an object-layer row on a table's top stands as a surface model", () => {
        const { room: layout, host, decor, floor } = decorOnHost();
        expect(getFurnitureDef(decor.furnitureId)!.layer).toBe('object');
        const spots = home3dModelSpots(layout);
        const on = spots.find(s => s.instanceId === decor.instanceId)!;
        const side = HOME_3D.cellWorld * (FURNITURE_3D_FIT.surfaceFill / FURNITURE_3D_FIT.footprintFill);
        expect(on).toMatchObject({ modelId: decor.furnitureId, on: host.instanceId, w: side, d: side });
        expect(on.topH).toBeUndefined();
        expect(on.walls).toBeUndefined();
        // With no host model it stands table high, never on the floor.
        expect(home3dSeat(on, null).y).toBeCloseTo(0.85 * HOME_3D.cellWorld);
        // The same row on the floor fills its own cell, on no host.
        const own = spots.find(s => s.instanceId === floor.instanceId)!;
        expect(own.on).toBeUndefined();
        expect(own.w).toBeCloseTo(HOME_3D.cellWorld);
    });

});

describe('one fit rule: flush neighbors and wall anchoring (owner 2026-11-24)', () => {
    const fill = FURNITURE_3D_FIT.footprintFill;
    const boxOf = (holder: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(holder);
    const cube = (x: number, y: number, z: number): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(x, y, z), new THREE.MeshBasicMaterial());
    const spotAt = (over: Partial<Home3dModelSpot> = {}): Home3dModelSpot => ({
        instanceId: 'p', modelId: 'crate', x: 0, z: 0, w: 1, d: 1, rot: 0, heading: 0, maxH: 10, ...over,
    });

    it('two counters side by side meet at a hair between their footprints', () => {
        const left = boxOf(home3dStandModel(cube(1, 1, 1), spotAt({ instanceId: 'a', x: -0.5 })));
        const right = boxOf(home3dStandModel(cube(1, 1, 1), spotAt({ instanceId: 'b', x: 0.5 })));
        expect(right.min.x - left.max.x).toBeCloseTo(1 - fill, 9);
        expect(right.min.x - left.max.x).toBeGreaterThan(0);
    });

    it('stretches the short axis in world terms, whatever the quarter-turn', () => {
        for (const heading of [0, 90, 180, 270]) {
            const size = boxOf(home3dStandModel(cube(1, 1, 1), spotAt({ d: 1.05, heading, rot: heading / 90 }))).getSize(new THREE.Vector3());
            expect(size.x, `${heading}`).toBeCloseTo(fill, 9);
            expect(size.z, `${heading}`).toBeCloseTo(1.05 * fill, 9);
        }
    });

    it('stands a shelf against the back wall, and in the middle of the same footprint off it', () => {
        // A thin model in a deep footprint: half a unit of slack front to back.
        const walls = { back: true as const };
        const against = boxOf(home3dStandModel(cube(1, 1, 0.3), spotAt({ walls })));
        expect(against.min.z).toBeCloseTo(-0.5 + (1 - fill) / 2, 9);
        const free = boxOf(home3dStandModel(cube(1, 1, 0.3), spotAt()));
        expect((free.min.z + free.max.z) / 2).toBeCloseTo(0, 9);
    });

    it('stands a narrow model against a side wall, whatever its heading', () => {
        for (const heading of [0, 90]) {
            const left = boxOf(home3dStandModel(cube(0.3, 1, 0.3), spotAt({ walls: { left: true }, heading, rot: heading / 90 })));
            expect(left.min.x, `${heading}`).toBeCloseTo(-0.5 + (1 - fill) / 2, 9);
            const right = boxOf(home3dStandModel(cube(0.3, 1, 0.3), spotAt({ walls: { right: true }, heading, rot: heading / 90 })));
            expect(right.max.x, `${heading}`).toBeCloseTo(0.5 - (1 - fill) / 2, 9);
        }
    });

    it('reads the walls off the room: a bookshelf on row 1 carries the back wall, and off it none', () => {
        const shelf: PlacedItem = { instanceId: 'shelf-1', furnitureId: 'bookshelf', x: 3, y: 1, rot: 0, layer: 'object' };
        const [on] = home3dModelSpots({ ...ROOM, placed: [shelf] });
        const [off] = home3dModelSpots({ ...ROOM, placed: [{ ...shelf, y: 3 }] });
        expect(on.walls).toEqual({ back: true });
        expect(off.walls).toBeUndefined();
    });
});

describe('3D pieces off the grid (doc 73 H3)', () => {
    it('stands a model at its float anchor on the middle of its turned box, turned by the heading', () => {
        // 30° turns the 2×3 bed's box out to 3.25 × 3.625 tiles.
        const free: PlacedItem = { ...bed, x: 1.5, y: 1.25, rot: 0, heading: 30 };
        const room: RoomLayout = { ...ROOM, placed: [free] };
        const [spot] = home3dModelSpots(room);
        const grid = home3dShell(room).grid;
        expect(spot.x).toBeCloseTo((1.5 + 3.25 / 2 - grid.w / 2) * grid.cellWorld, 12);
        expect(spot.z).toBeCloseTo((1.25 + 3.625 / 2 - grid.h / 2) * grid.cellWorld, 12);
        expect(spot.w).toBeCloseTo(3.25 * grid.cellWorld, 12);
        expect([spot.rot, spot.heading]).toEqual([0, 30]);
        const holder = home3dStandModel(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()), spot);
        expect(holder.children[0].rotation.y).toBeCloseTo(-Math.PI / 6, 12);
    });

    it('stands a quarter-turn the same, with a heading or without', () => {
        const [plain] = home3dModelSpots({ ...ROOM, placed: [{ ...bed, rot: 1 }] });
        const [headed] = home3dModelSpots({ ...ROOM, placed: [{ ...bed, rot: 1, heading: 90 }] });
        expect(headed).toEqual(plain);
        expect(home3dStandModel(new THREE.Group(), plain).children[0].rotation.y).toBe(-Math.PI / 2);
    });

});
