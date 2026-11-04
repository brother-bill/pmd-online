import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { PlacedItem, RoomLayout } from '../../shared/lib/home/placement';
import { HOME_3D_MODEL_GRADE, home3dModelSpots, home3dStandModel } from './home-3d-models';
import { home3dPieces, home3dShell } from './home-3d-layout';
import { Home3dRoom, type Home3dModelSource } from './home-3d-room';

const bed: PlacedItem = { instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed] };

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function build(): Home3dRoom {
    return new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM), {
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
    it('stands a loaded model on its piece\'s footprint and hides the picture, which comes back for the editor\'s highlight', async () => {
        const room = build();
        const spots = home3dModelSpots(ROOM);
        expect(spots.map(spot => spot.modelId)).toEqual(['bed']);
        room.syncModels(spots, cubes);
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

        room.setHighlight('bed-1');
        expect(room.modelled()).toEqual([]);
        expect((picture.material as THREE.Material).visible).toBe(true);
        room.setHighlight(null);
        expect(room.modelled()).toEqual(['bed-1']);

        // Gone from the room: the model comes down, never freed (the library owns it).
        room.syncModels([], cubes);
        expect(room.group.getObjectByName('home-3d-model:bed-1')).toBeUndefined();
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
        const spot = { instanceId: 'c', modelId: 'chair_wood', x: 0, z: 0, w: 1, d: 1, rot: 0, maxH: 1 };
        home3dStandModel(chair, spot);
        home3dStandModel(chair, { ...spot, instanceId: 'c2' });
        expect(material.color.toArray()).toEqual([...HOME_3D_MODEL_GRADE['chair_wood']!]);
        const table = new THREE.MeshStandardMaterial();
        home3dStandModel(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), table), { ...spot, modelId: 'table' });
        expect(table.color.getHex()).toBe(0xffffff);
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
