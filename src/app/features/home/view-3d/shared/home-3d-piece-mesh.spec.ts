import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../../shared/lib/home-layout/placement';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';
import { home3dPiece } from './home-3d-layout';
import { home3dPieceMesh } from './home-3d-piece-mesh';

useFurnitureShapes();

/**
 * One placed piece as its picture. A box's faces are `home-3d-box.spec.ts`,
 * a floor piece's ground `home-3d-decal.spec.ts`, a strip
 * `home-3d-strip.spec.ts`, and how the camp stands and shades them
 * `camp-3d-props.spec.ts`.
 */

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const ART = { kind: 'image', image: 'objects/fixture.png', region: null } as const;
const picture = () => new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);

function pieceOf(furnitureId: string) {
    const item: PlacedItem = { instanceId: 'piece-1', furnitureId, x: 2, y: 3, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
    return home3dPiece({ id: 'main', w: 8, h: 6, placed: [item] }, item)!;
}

describe('home3dPieceMesh', () => {
    it('keeps a piece hidden until its picture arrives, and shows its tint if it never does', async () => {
        const piece = pieceOf('lamp');
        const drawn = home3dPieceMesh(piece, ART, { load: () => Promise.resolve(picture()) }, () => true);
        const failed = home3dPieceMesh(piece, ART, { load: () => Promise.reject(new Error('404')) }, () => true);
        expect([drawn.visible, failed.visible]).toEqual([false, false]);
        await settle();
        expect([drawn.visible, failed.visible]).toEqual([true, true]);
        expect((drawn.material as THREE.MeshLambertMaterial).map).not.toBeNull();
        const tint = failed.material as THREE.MeshLambertMaterial;
        expect(tint.map).toBeNull();
        expect(tint.color.getHex()).toBe(piece.tint);
    });

    it('stands a card on its feet, lit by the scene, and never as a THREE.Sprite', () => {
        const piece = pieceOf('lamp');
        expect(piece.kind).toBe('card');
        const mesh = home3dPieceMesh(piece, null, { load: () => Promise.reject(new Error('unused')) }, () => true);
        expect(mesh).toBeInstanceOf(THREE.Mesh);
        expect(mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        mesh.geometry.computeBoundingBox();
        expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 12);
        expect(mesh.position.toArray()).toEqual([piece.x, piece.y, piece.z]);
    });

    it('drops a picture that lands after its view is gone', async () => {
        const mesh = home3dPieceMesh(pieceOf('lamp'), ART, { load: () => Promise.resolve(picture()) }, () => false);
        await settle();
        expect(mesh.visible).toBe(false);
    });
});
