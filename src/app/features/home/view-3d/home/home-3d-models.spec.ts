import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { decorOnHost } from '../../../../../testing/decor-on-host';
import { furniture3dTopCells } from '../../config/furniture-3d-heights.config';
import { FURNITURE_3D_FIT } from '../../lib/furniture-3d-fit';
import { HOME_3D_MODEL_GRADE, home3dModelKey, home3dModelShapeKey, home3dModelSpots, home3dSeat, home3dStandModel, type Home3dModelSpot } from './home-3d-models';
import { home3dPiece, home3dPieces, home3dShell, type Home3dBox } from './home-3d-layout';
import { Home3dRoom, home3dTurnKey, type Home3dModelSource } from './home-3d-room';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

const bed: PlacedItem = { instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed] };

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function build(layout: RoomLayout = ROOM): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: () => null,
    }, { load: () => Promise.reject(new Error('no art in this spec')) });
}

/** One unit cube standing for every model. */
const cubes: Home3dModelSource = {
    load: () => Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())),
};

describe('room furniture as 3D models', () => {
    it('stands a loaded model on its piece\'s footprint and hides the picture for good: highlighted or see-through it stays its model (owner 2026-11-20)', async () => {
        const room = build();
        const spots = home3dModelSpots(ROOM);
        expect(spots.map(spot => spot.modelId)).toEqual(['bed']);
        const loads = vi.fn(cubes.load);
        room.syncModels(spots, { load: loads });
        await settle();
        expect(room.modelled()).toEqual(['bed-1']);

        const holder = room.group.getObjectByName('home-3d-model:bed-1')!;
        const box = new THREE.Box3().setFromObject(holder);
        // On the floor, inside its footprint, centred on it.
        expect(box.min.y).toBeCloseTo(0, 6);
        expect(box.max.x - box.min.x).toBeLessThanOrEqual(spots[0].w + 1e-6);
        expect((box.min.x + box.max.x) / 2).toBeCloseTo(spots[0].x, 6);
        const picture = room.standingPieces().get('bed-1')!;
        expect((picture.material as THREE.Material).visible).toBe(false);
        const mesh = holder.getObjectByProperty('isMesh', true) as THREE.Mesh;
        const { geometry, material } = mesh;

        // Hovered: the same model, meshes, geometry and material, no picture, no second ask.
        room.setHighlight('bed-1');
        expect(room.modelled()).toEqual(['bed-1']);
        expect(room.pieceObjects('bed-1')).toEqual([holder]);
        expect([(picture.material as THREE.Material).visible, mesh.geometry, mesh.material]).toEqual([false, geometry, material]);
        room.setHighlight(null);
        // See-through: it fades in place, in the room's own copy of the library's material.
        room.setSeeThrough(new Set(['bed-1']));
        expect(room.modelled()).toEqual(['bed-1']);
        expect((picture.material as THREE.Material).visible).toBe(false);
        const copy = mesh.material as THREE.MeshBasicMaterial;
        expect(copy).not.toBe(material);
        expect([copy.opacity, copy.transparent, copy.depthWrite]).toEqual([HOME_3D.seeThrough.opacity, true, false]);
        expect([(material as THREE.Material).opacity, (material as THREE.Material).transparent]).toEqual([1, false]);
        room.setSeeThrough(new Set());
        expect([copy.opacity, copy.transparent, copy.depthWrite]).toEqual([1, false, true]);
        expect(mesh.geometry).toBe(geometry);
        expect(loads).toHaveBeenCalledTimes(1);

        // Gone from the room: the model comes down, never freed (the library owns it), its copy freed.
        const freed = vi.spyOn(copy, 'dispose');
        room.syncModels([], cubes);
        expect(room.group.getObjectByName('home-3d-model:bed-1')).toBeUndefined();
        expect(freed).toHaveBeenCalled();
        room.dispose();
    });

    it('turns a +x-facing Tripo bed to lie along its 2x3 footprint, headboard to the back wall', async () => {
        const room = build();
        const spots = home3dModelSpots(ROOM);
        // Long on x with its headboard at -x, as the generated master is.
        const model = new THREE.Group();
        model.add(new THREE.Mesh(new THREE.BoxGeometry(3, 1, 2), new THREE.MeshBasicMaterial()));
        const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 2), new THREE.MeshBasicMaterial());
        headboard.position.x = -1.4;
        model.add(headboard);
        room.syncModels(spots, { load: () => Promise.resolve(model) });
        await settle();
        const box = new THREE.Box3().setFromObject(room.group.getObjectByName('home-3d-model:bed-1')!);
        expect(box.max.z - box.min.z).toBeGreaterThan(box.max.x - box.min.x);
        const head = new THREE.Box3().setFromObject(headboard).getCenter(new THREE.Vector3());
        expect(head.z).toBeLessThan((box.min.z + box.max.z) / 2);
        room.dispose();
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

    it('stands a surface piece as a small model on its host model\'s top', async () => {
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
        const room = build(layout);
        room.syncModels(spots, { load: () => Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())) });
        await settle();
        const holders = new Map<string, THREE.Object3D>();
        room.group.traverse(node => { if (node.name.startsWith('home-3d-model:')) holders.set(node.name.slice('home-3d-model:'.length), node); });
        const top = new THREE.Box3().setFromObject(holders.get('drift-1')!).max.y;
        expect(top).toBeCloseTo(0.85 * HOME_3D.cellWorld);
        expect(holders.get('candle-1')!.position.y).toBeCloseTo(top);
        room.dispose();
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

    it('keeps the picture when there is no model', async () => {
        const room = build();
        room.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(null) });
        await settle();
        expect(room.modelled()).toEqual([]);
        expect((room.standingPieces().get('bed-1')!.material as THREE.Material).visible).toBe(true);
        room.dispose();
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

    it('reads the walls off the room: a bookshelf on row 1 carries the back wall, and its ghost re-stands on and off it', () => {
        const shelf: PlacedItem = { instanceId: 'shelf-1', furnitureId: 'bookshelf', x: 3, y: 1, rot: 0, layer: 'object' };
        const [on] = home3dModelSpots({ ...ROOM, placed: [shelf] });
        const [off] = home3dModelSpots({ ...ROOM, placed: [{ ...shelf, y: 3 }] });
        expect(on.walls).toEqual({ back: true });
        expect(off.walls).toBeUndefined();
        expect(home3dModelShapeKey(on)).not.toBe(home3dModelShapeKey(off));
    });
});

describe('3D pieces off the grid (doc 73 H3)', () => {
    it('stands a model at its float anchor on the middle of its turned box, turned by the heading, keyed by it', () => {
        // 30° turns the 2×3 bed's box out to 3.25 × 3.625 tiles.
        const free: PlacedItem = { ...bed, x: 1.5, y: 1.25, rot: 0, heading: 30 };
        const room: RoomLayout = { ...ROOM, placed: [free] };
        const [spot] = home3dModelSpots(room);
        const grid = home3dShell(room).grid;
        expect(spot.x).toBeCloseTo((1.5 + 3.25 / 2 - grid.w / 2) * grid.cellWorld, 12);
        expect(spot.z).toBeCloseTo((1.25 + 3.625 / 2 - grid.h / 2) * grid.cellWorld, 12);
        expect(spot.w).toBeCloseTo(3.25 * grid.cellWorld, 12);
        expect([spot.rot, spot.heading]).toEqual([0, 30]);
        expect(home3dModelKey(spot)).toBe(`bed-1@${spot.x},${spot.z}:r0h30`);
        const holder = home3dStandModel(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()), spot);
        expect(holder.children[0].rotation.y).toBeCloseTo(-Math.PI / 6, 12);
    });

    it('keys a quarter-turn as it always was, with a heading or without', () => {
        const [plain] = home3dModelSpots({ ...ROOM, placed: [{ ...bed, rot: 1 }] });
        const [headed] = home3dModelSpots({ ...ROOM, placed: [{ ...bed, rot: 1, heading: 90 }] });
        expect(home3dModelKey(plain)).toBe(`bed-1@${plain.x},${plain.z}:r1`);
        expect(home3dModelKey(headed)).toBe(home3dModelKey(plain));
        expect(home3dStandModel(new THREE.Group(), plain).children[0].rotation.y).toBe(-Math.PI / 2);
    });

    it('turns a box\'s shadow with it, and draws it anew when only its heading changes', () => {
        const shelf: PlacedItem = { instanceId: 'shelf-1', furnitureId: 'bookcase_wide', x: 2, y: 2, rot: 0, layer: 'object' };
        const at = (heading?: number): RoomLayout => ({ ...ROOM, placed: [{ ...shelf, ...(heading === undefined ? {} : { heading }) }] });
        const square = home3dPiece(at(), shelf) as Home3dBox;
        expect(square.kind).toBe('box');
        expect(home3dTurnKey(square)).toBe(':r0');
        expect(home3dTurnKey(home3dPiece(at(0), shelf)!)).toBe(':r0');
        const room = new Home3dRoom(home3dShell(at(20)), home3dPieces(at(20)), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, { load: () => Promise.reject(new Error('no art in this spec')) });
        const shadows = () => room.shadowBlobs();
        expect(shadows()).toHaveLength(1);
        // An instance matrix is Float32.
        expect(shadows()[0].yaw).toBeCloseTo(-Math.PI / 9, 6);
        const before = room.standingPieces().get('shelf-1');
        room.sync(home3dPieces(at(25)));
        expect(room.standingPieces().get('shelf-1')).not.toBe(before);
        expect(shadows()).toHaveLength(1);
        expect(shadows()[0].yaw).toBeCloseTo(-(25 * Math.PI) / 180, 6);
        // Square to the grid again: no yaw at all, as before doc 73.
        room.sync(home3dPieces(at()));
        expect(shadows()[0].yaw).toBe(0);
        room.dispose();
    });
});
