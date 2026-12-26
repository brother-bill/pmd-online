import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { DecorPiece, DecorState } from './pack-room-decor';
import { PackPieces, yardGround } from './pack-room-pieces';
import { PackRoomEditor } from './pack-room-editor';
import { PackSet } from './pack-room-set';
import { wareId, waresRoom } from './pack-room-wares';
import { NATURE_FILE, YARD_ID, coveredCells, natureOf, piecePicture, pieceUrl, readNature, takenGround, yardSet } from './pack-yard';

/** A fence as the nature pack has one: a model of its own, off its own middle, that hangs under its origin. */
function fence(): THREE.Object3D {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, 0.2), new THREE.MeshStandardMaterial({ name: 'wood' }));
    mesh.position.set(3, 0.1, 0);
    root.add(mesh);
    return root;
}
const FENCE: DecorPiece = { id: 'a', file: NATURE_FILE, name: 'fence-1', x: 2, y: 0, z: 1, turn: 0, on: null };

describe('the yard, furnished as a room is', () => {
    const yard = { w: 7, d: 7, taken: takenGround(['0,0', '1,0', '3,2'], { w: 7, d: 7 }) };

    it('tells the ground that is taken from the camp’s cells, a cell a meter, the yard’s middle at nothing', () => {
        expect(yard.taken).toEqual([
            { minX: -3.5, maxX: -1.5, minZ: -3.5, maxZ: -2.5 },
            { minX: -0.5, maxX: 0.5, minZ: -1.5, maxZ: -0.5 },
        ]);
        expect(takenGround(['9,9', '-1,0'], { w: 7, d: 7 })).toEqual([]);
    });

    it('tells the cells its pieces cover, not one they only reach the edge of, and none past the yard', () => {
        const cells = coveredCells([{ minX: -1.55, maxX: 0.4, minZ: -0.5, maxZ: 0.45 }, { minX: 3, maxX: 4.2, minZ: 3, maxZ: 5 }], { w: 7, h: 7 });
        expect([...cells]).toEqual(['2,3', '3,3', '6,6']);
        expect(coveredCells(yard.taken, { w: 7, h: 7 })).toEqual(new Set(['0,0', '1,0', '3,2']));
    });

    it('is open ground as large as the yard, where a nature model stands by its lowest point', () => {
        const set = yardSet(yard);
        expect(set.id).toBe(YARD_ID);
        const pack = new PackPieces([{ part: set.parts[0], root: yardGround(yard) }]);
        expect(pack.first).toEqual([]);
        expect(pack.holds(FENCE)).toBe(false);
        pack.addFile(NATURE_FILE, fence(), 'fence-1');
        expect(pack.holds(FENCE)).toBe(true);
        expect(pack.holds({ file: NATURE_FILE, name: 'fence-2' })).toBe(false);
        expect(pack.ways(FENCE).mount).toBe('stand');
        const shown = new PackSet(pack.build([FENCE]));
        const box = shown.boxOf('a');
        expect(box.min.y).toBeCloseTo(0);
        expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(2);
        expect(box.getCenter(new THREE.Vector3()).z).toBeCloseTo(1);
        shown.dispose();
    });

    it('refuses a piece whose foot is on taken ground, and takes it beside that', () => {
        const pack = new PackPieces([{ part: yardSet(yard).parts[0], root: yardGround(yard) }]);
        pack.addFile(NATURE_FILE, fence(), 'fence-1');
        let set = new PackSet(pack.build([FENCE]));
        let state!: DecorState;
        const editor = new PackRoomEditor({
            set: () => set, pieces: () => pack, azimuth: () => 0, onKeep: () => undefined,
            onState: next => { state = next; },
            rebuild: next => { set = new PackSet(pack.build(next), set); },
        });
        const down = (x: number, z: number): THREE.Raycaster => new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
        editor.open([FENCE]);
        editor.take('a');
        editor.place(down(0, -1));
        expect(state.fits).toBe(false);
        editor.place(down(0, 1));
        expect(state.fits).toBe(true);
        set.dispose();
    });

    it('lets a piece reach into the house and stand in a bed, but not inside the one nor in the very place of the other', () => {
        const ground = { w: 7, d: 7, taken: [], stands: { bodies: [{ minX: -3, maxX: -1, minZ: -1, maxZ: 1 }], beds: [{ minX: 1, maxX: 3, minZ: -1, maxZ: 1 }] } };
        const pack = new PackPieces([{ part: yardSet(ground).parts[0], root: yardGround(ground) }]);
        pack.addFile(NATURE_FILE, fence(), 'fence-1');
        let set = new PackSet(pack.build([FENCE]));
        let state!: DecorState;
        const editor = new PackRoomEditor({
            set: () => set, pieces: () => pack, azimuth: () => 0, onKeep: () => undefined,
            onState: next => { state = next; },
            rebuild: next => { set = new PackSet(pack.build(next), set); },
        });
        editor.open([FENCE]);
        editor.take('a');
        const at = (x: number, z: number): boolean => {
            editor.place(new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)));
            return state.fits;
        };
        expect(at(-0.8, 0)).toBe(true);
        expect(at(-1.5, 0)).toBe(false);
        expect(at(1.5, 0.4)).toBe(true);
        expect(at(2, 0)).toBe(false);
        set.dispose();
    });

    it('knows a nature model by a ware of its own, which no shop sells', () => {
        const [piece] = readNature([{ id: 'fence-1', name: 'Fence 1', size: [1, 0.8, 0.2] }, { id: 4 }, null].filter(Boolean));
        expect(piece).toMatchObject({ name: 'fence-1', file: NATURE_FILE, label: 'Fence 1', size: [1, 0.2, 0.8] });
        expect(readNature({})).toEqual([]);
        expect(wareId(piece)).toBe('nature/fence-1');
        expect(natureOf(['410/Sign', 'nature/fence-1'])).toEqual(['fence-1']);
        expect(waresRoom(NATURE_FILE)).toBeUndefined();
        expect(pieceUrl(NATURE_FILE, 'fence-1')).toMatch(/nature\/models\/fence-1\.gltf$/);
        expect(pieceUrl(7, 'R7_Sofa_1')).toMatch(/rooms\/Room_7\.glb$/);
        expect(piecePicture(piece)).toMatch(/nature\/thumbs\/fence-1\.webp$/);
    });
});
