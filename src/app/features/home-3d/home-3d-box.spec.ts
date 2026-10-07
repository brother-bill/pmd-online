import { home3dFiveFaceBoxMesh } from './home-3d-box';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { FURNITURE_REGISTRY } from '../../shared/config/furniture-registry';
import { furniture3dKind } from '../../shared/lib/home/furniture-3d-kind';
import type { PlacedItem, RoomLayout } from '../../shared/lib/home/placement';
import { home3dPiece } from './home-3d-layout';
import { home3dPieceMesh } from './home-3d-room';

describe('home 3D boxes from the cut registry rows', () => {
    it('draws every real box at every rotation with complete geometry and one textured material', async () => {
        const defs = Object.values(FURNITURE_REGISTRY).filter(def => furniture3dKind(def) === 'box');
        expect(defs.length).toBeGreaterThan(0);
        for (const def of defs) {
            for (const rot of [0, 1, 2, 3] as const) {
                const placed: PlacedItem = { instanceId: `${def.id}-${rot}`, furnitureId: def.id, x: 2, y: 2, rot, layer: def.layer };
                const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [placed] };
                const piece = home3dPiece(room, placed)!;
                expect(piece.kind, def.id).toBe('box');
                const texture = new THREE.Texture();
                const mesh = home3dPieceMesh(piece, { kind: 'image', image: 'fixture.png', region: null }, {
                    load: () => Promise.resolve(texture),
                }, () => true);
                expect(mesh.visible).toBe(false);
                await Promise.resolve();
                expect(mesh.visible).toBe(true);
                expect(mesh.geometry.getIndex()!.count).toBe(24);
                expect(mesh.geometry.groups).toHaveLength(0);
                for (const name of ['position', 'uv', 'color']) {
                    const attribute = mesh.geometry.getAttribute(name);
                    expect(attribute.count, `${def.id}: ${name}`).toBe(16);
                    expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
                }
                expect(Array.from(mesh.geometry.getAttribute('uv').array).every(value => value >= 0 && value <= 1), def.id).toBe(true);
                expect(Array.isArray(mesh.material)).toBe(false);
                const material = mesh.material as THREE.MeshBasicMaterial;
                expect(material.map).toBe(texture);
                expect(material.vertexColors).toBe(true);
                expect(material.alphaTest).toBe(0.5);
                mesh.geometry.computeBoundingBox();
                expect(mesh.geometry.boundingBox!.max.y, def.id).toBeGreaterThan(0);
                mesh.geometry.dispose();
                material.dispose();
                texture.dispose();
            }
        }
    });
});

// The five-face implementation is separate until the room renderer's wiring lands.
describe('five-face box renderer', () => {
    it('uses one mesh, one material and five quads at every rotation', () => {
        const def = FURNITURE_REGISTRY['table'];
        for (const rot of [0, 1, 2, 3] as const) {
            const placed: PlacedItem = { instanceId: 'box', furnitureId: def.id, x: 2, y: 2, rot, layer: def.layer };
            const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [placed] };
            const box = home3dPiece(room, placed)!;
            if (box.kind !== 'box') throw new Error('expected box');
            const data = new Uint8Array(32 * 32 * 4).fill(255);
            data.set([123, 45, 67, 255], 0);
            const mesh = home3dFiveFaceBoxMesh(box, { width: 32, height: 32, data });
            expect(mesh.geometry.getAttribute('position').count).toBe(20);
            expect(mesh.geometry.getIndex()!.count).toBe(30);
            expect(mesh.geometry.groups).toHaveLength(0);
            const position = mesh.geometry.getAttribute('position');
            let x = box.w / 2;
            let z = -box.depth / 2;
            for (let i = 0; i < rot; i++) [x, z] = [-z, x];
            expect(position.getX(16)).toBeCloseTo(x, 6);
            expect(position.getY(16)).toBe(0);
            expect(position.getZ(16)).toBeCloseTo(z, 6);
            const uv = mesh.geometry.getAttribute('uv');
            expect([uv.getX(16), uv.getX(17), uv.getY(18)]).toEqual([0.5, 1, 1]);
            expect(Array.isArray(mesh.material)).toBe(false);
            const material = mesh.material as THREE.MeshBasicMaterial;
            const atlas = material.map!.image as { width: number; data: Uint8Array };
            expect(atlas.width).toBe(64);
            expect(Array.from(atlas.data.slice(31 * 64 * 4, 31 * 64 * 4 + 4))).toEqual([123, 45, 67, 255]);
            expect(mesh.position.toArray()).toEqual([box.x, box.y, box.z]);
            mesh.geometry.dispose();
            material.map!.dispose();
            material.dispose();
        }
    });
});
