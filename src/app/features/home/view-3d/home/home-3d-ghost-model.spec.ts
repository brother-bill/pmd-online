import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { Home3dCursor, type Home3dCursorState, type Home3dGhostModel, type Home3dGhostModels } from './home-3d-cursor';
import { home3dCursorRect, home3dPiece, home3dPieces, home3dShell } from './home-3d-layout';
import { home3dModelShapeKey, home3dModelSpot, home3dModelSpots } from './home-3d-models';
import { Home3dRoom, type Home3dModelSource } from './home-3d-room';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * Owner playtest 2026-11-21: "when decorating in 3d mode, when lifting an
 * item, it switches to its 2d preview." The piece in hand is drawn as the
 * view draws the placed piece, its model, through lift, move, turn and a
 * take from the bag, and a piece put down or moved never shows its 2D
 * picture before its model stands again.
 */

const bed: PlacedItem = { instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const noArt = { load: () => Promise.reject(new Error('no art in this spec')) };

function build(layout: RoomLayout = ROOM): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: () => null,
    }, noArt);
}

/** A library clone: shared geometry and material, its file named as the library names it. */
function clone(file = 'bed.glb'): { model: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial({ color: 0x88aa66 });
    const model = new THREE.Mesh(geometry, material);
    model.userData[MODEL_FILE] = file;
    return { model, geometry, material };
}

/** The editor's state with the bed in hand at `cell`, turned `rot`. */
function holding(cell: { x: number; y: number }, rot: PlacedItem['rot'] = 0, valid = true): Home3dCursorState {
    const item: PlacedItem = { ...bed, instanceId: 'home-3d-ghost', x: cell.x, y: cell.y, rot };
    const piece = home3dPiece(ROOM, item)!;
    return { rect: home3dCursorRect(ROOM, cell, 2, 3), valid, ghost: { piece, art: null, item } };
}

/** A ghost-model source over a controllable answer: `answer` resolves the latest ask. */
function source(stood: () => THREE.Object3D | null) {
    const asks: ((model: THREE.Object3D | null) => void)[] = [];
    const placed = vi.fn<(model: THREE.Object3D, item: PlacedItem) => void>((model, item) => model.position.set(item.x, 0, item.y));
    const models: Home3dGhostModels = item => {
        const ghost: Home3dGhostModel = {
            key: `bed:r${item.rot}`,
            stand: () => new Promise(resolve => asks.push(resolve)),
            place: model => placed(model, item),
        };
        return ghost;
    };
    return { models, placed, asks, answer: () => asks.at(-1)!(stood()) };
}

/** Every mesh in the cursor that is the piece's PICTURE (`home3dPieceMesh`'s ghost). */
function pictures(cursor: Home3dCursor): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    cursor.group.traverse(node => { if (node.name === 'home-3d-ghost') out.push(node); });
    return out;
}

describe('the piece in hand in 3D is its model, never its 2D picture (owner playtest 2026-11-21)', () => {
    it('stands the model as the ghost, see-through in its own copies, and never builds the picture', async () => {
        const { model, geometry, material } = clone();
        const ghosts = source(() => model);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }));
        // Asked; nothing stands meanwhile, and above all no picture.
        expect(cursor.ghostKind).toBeNull();
        expect(pictures(cursor)).toEqual([]);
        ghosts.answer();
        await settle();
        expect(cursor.ghostKind).toBe('model');
        expect(cursor.ghostObject).toBe(model);
        expect(cursor.ghostMesh).toBeNull();
        expect(pictures(cursor)).toEqual([]);
        expect(model.parent).toBe(cursor.group);
        // The library's geometry, the cursor's own see-through material; the library's untouched.
        expect(model.geometry).toBe(geometry);
        const own = model.material as THREE.MeshStandardMaterial;
        expect(own).not.toBe(material);
        expect([own.transparent, own.opacity, own.depthWrite]).toEqual([true, HOME_3D.cursor.ghostOpacity, false]);
        expect([material.transparent, material.opacity, material.depthWrite]).toEqual([false, 1, true]);
        expect(model.renderOrder).toBe(999);
        expect(model.castShadow).toBe(false);
        cursor.dispose();
    });

    it('moves the same model with the cursor, asking once', async () => {
        const { model } = clone();
        const ghosts = source(() => model);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }));
        ghosts.answer();
        await settle();
        cursor.set(holding({ x: 4, y: 1 }));
        cursor.set(holding({ x: 5, y: 2 }));
        expect(ghosts.asks).toHaveLength(1);
        expect(cursor.ghostObject).toBe(model);
        expect([model.position.x, model.position.z]).toEqual([5, 2]);
        cursor.dispose();
    });

    it('keeps the model up through a turn until the turned one lands, then frees the old copies', async () => {
        const first = clone();
        const second = clone();
        let next = first.model;
        const ghosts = source(() => next);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }, 0));
        ghosts.answer();
        await settle();
        const copy = first.model.material as THREE.Material;
        const freed = vi.spyOn(copy, 'dispose');
        next = second.model;
        cursor.set(holding({ x: 2, y: 2 }, 1));
        expect(ghosts.asks).toHaveLength(2);
        // Still the first model, never a picture, while the turn is asked for.
        expect(cursor.ghostObject).toBe(first.model);
        expect(pictures(cursor)).toEqual([]);
        ghosts.answer();
        await settle();
        expect(cursor.ghostObject).toBe(second.model);
        expect(first.model.parent).toBeNull();
        expect(freed).toHaveBeenCalled();
        cursor.dispose();
    });

    it('drops the ghost at once for another piece or empty hands, and an answer that came too late stands nothing', async () => {
        const { model } = clone();
        const ghosts = source(() => model);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }));
        cursor.set({ rect: home3dCursorRect(ROOM, { x: 2, y: 2 }, 1, 1), valid: true, ghost: null });
        ghosts.answer();
        await settle();
        expect(cursor.ghostObject).toBeNull();
        expect(model.parent).toBeNull();
        cursor.dispose();
    });

    it('draws the picture only where the view has no model for the piece', async () => {
        const ghosts = source(() => null);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }));
        expect(pictures(cursor)).toEqual([]);
        ghosts.answer();
        await settle();
        expect(cursor.ghostKind).toBe('picture');
        expect(cursor.ghostMesh?.name).toBe('home-3d-ghost');
        // A view with no model source at all: the picture, as before.
        const plain = new Home3dCursor(ROOM, noArt);
        plain.set(holding({ x: 2, y: 2 }));
        expect(plain.ghostKind).toBe('picture');
        cursor.dispose();
        plain.dispose();
    });

    it('frees its copies on dispose, never the library\'s geometry', async () => {
        const { model, geometry } = clone();
        const ghosts = source(() => model);
        const cursor = new Home3dCursor(ROOM, noArt, ghosts.models);
        cursor.set(holding({ x: 2, y: 2 }));
        ghosts.answer();
        await settle();
        const copy = vi.spyOn(model.material as THREE.Material, 'dispose');
        const shared = vi.spyOn(geometry, 'dispose');
        cursor.dispose();
        expect(copy).toHaveBeenCalled();
        expect(shared).not.toHaveBeenCalled();
        expect(model.parent).toBeNull();
    });
});

describe('the room never shows a placed piece\'s picture while its model is asked for', () => {
    it('holds a piece put down after the first stand hidden until the answer, and stands it only on a miss', async () => {
        const room = build({ ...ROOM, placed: [] });
        room.syncModels([], { load: () => Promise.resolve(null) });
        room.sync(home3dPieces(ROOM));
        let resolve!: (model: THREE.Object3D | null) => void;
        const pending: Home3dModelSource = { load: () => new Promise(r => { resolve = r; }) };
        room.syncModels(home3dModelSpots(ROOM), pending);
        const picture = room.standingPieces().get('bed-1')!;
        expect((picture.material as THREE.Material).visible).toBe(false);
        resolve(null);
        await settle();
        expect((picture.material as THREE.Material).visible).toBe(true);
        room.dispose();
    });

    it('a piece put down somewhere new shows no picture between its old model and its new one', async () => {
        const room = build();
        room.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(clone().model) });
        await settle();
        const moved: RoomLayout = { ...ROOM, placed: [{ ...bed, x: 4 }] };
        room.sync(home3dPieces(moved));
        let resolve!: (model: THREE.Object3D | null) => void;
        room.syncModels(home3dModelSpots(moved), { load: () => new Promise(r => { resolve = r; }) });
        const picture = room.standingPieces().get('bed-1')!;
        expect((picture.material as THREE.Material).visible).toBe(false);
        resolve(clone().model);
        await settle();
        expect(room.modelled()).toEqual(['bed-1']);
        expect((picture.material as THREE.Material).visible).toBe(false);
        room.dispose();
    });
});

describe('the room stands the ghost as it stands the placed piece', () => {
    it('stands the ghost on the spot the placed piece would take, its shape key blind to where it is', () => {
        const room = build({ ...ROOM, placed: [] });
        const at = (x: number) => home3dModelSpot(ROOM, { ...bed, instanceId: 'home-3d-ghost', x })!;
        expect(home3dModelShapeKey(at(1))).toBe(home3dModelShapeKey(at(4)));
        expect(home3dModelShapeKey(at(1))).not.toBe(home3dModelShapeKey(home3dModelSpot(ROOM, { ...bed, rot: 1 })!));
        const spot = at(4);
        const holder = room.standGhostModel(clone().model, spot);
        expect([holder.position.x, holder.position.y, holder.position.z]).toEqual([spot.x, 0, spot.z]);
        room.dispose();
    });

    it('seats a piece in hand on its host table\'s model, as the placed candle is seated', async () => {
        const table: PlacedItem = { instanceId: 'drift-1', furnitureId: 'driftwood_table', x: 1, y: 1, rot: 0, layer: 'object' };
        const layout: RoomLayout = { ...ROOM, placed: [table] };
        const room = build(layout);
        room.syncModels(home3dModelSpots(layout), { load: () => Promise.resolve(clone().model) });
        await settle();
        const candle: PlacedItem = { instanceId: 'home-3d-ghost', furnitureId: 'candle', x: 2, y: 1, rot: 0, layer: 'surface' };
        const spot = home3dModelSpot(layout, candle)!;
        expect(spot.on).toBe('drift-1');
        const holder = room.standGhostModel(clone('candle.glb').model, spot);
        const top = new THREE.Box3().setFromObject(room.group.getObjectByName('home-3d-model:drift-1')!).max.y;
        expect(holder.position.y).toBeCloseTo(top);
        room.dispose();
    });

    it('lays the ghost model\'s contact shadow under its base, as the room lays the placed piece\'s (owner 2026-11-23: a pot floating over its shadow)', async () => {
        const room = build({ ...ROOM, placed: [] });
        const tall: PlacedItem = { instanceId: 'home-3d-ghost', furnitureId: 'plant_tall', x: 3, y: 1, rot: 0, layer: 'object' };
        const piece = home3dPiece(ROOM, tall)!;
        const spot = home3dModelSpot(ROOM, tall)!;
        const ghosts: Home3dGhostModels = () => ({
            key: home3dModelShapeKey(spot),
            stand: () => Promise.resolve(room.standGhostModel(clone('plant_tall.glb').model, spot)),
            place: holder => room.placeGhostModel(holder, spot),
        });
        const cursor = new Home3dCursor(ROOM, noArt, ghosts);
        cursor.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 1 }, 1, 2), valid: true, ghost: { piece, art: null, item: tall } });
        // While the model is on its way, the picture's blob, on the picture's contact line.
        const picture = piece.kind === 'card' ? piece.shadow! : null;
        expect(cursor.ghostShadow!.position.z).toBeCloseTo(picture!.z, 6);
        await settle();
        expect(cursor.ghostKind).toBe('model');
        const base = new THREE.Box3().setFromObject(cursor.ghostObject!).getCenter(new THREE.Vector3());
        expect(cursor.ghostShadow!.position.x).toBeCloseTo(base.x, 6);
        expect(cursor.ghostShadow!.position.z).toBeCloseTo(base.z, 6);
        // Over the model's visible base, reaching past it (#4819), as the room lays the placed piece's.
        const size = new THREE.Box3().setFromObject(cursor.ghostObject!).getSize(new THREE.Vector3());
        expect(cursor.ghostShadow!.scale.x).toBeCloseTo(size.x * HOME_3D.contactShadow.footprint.reach, 6);
        expect(cursor.ghostShadow!.scale.z).toBeCloseTo(size.z * HOME_3D.contactShadow.footprint.reach, 6);
        cursor.dispose();
        room.dispose();
    });
});
