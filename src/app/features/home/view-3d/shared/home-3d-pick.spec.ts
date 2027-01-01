import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { FurnitureDef } from '../../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../../shared/lib/home-layout/placement';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { home3dPiece } from './home-3d-layout';
import { home3dOpaqueAt } from './home-3d-pick';
import { home3dPieceMesh } from './home-3d-piece-mesh';

/**
 * A ray hits a piece's PICTURE, not its rectangle: a tall card, four cells
 * high on a one-cell footprint, whose picture has a see-through GAP, the
 * middle columns of its bottom quarter, as between a chair's legs. Row 0 of
 * the data is the picture's top (`flipY`, as an image texture reads).
 */
const TALL: FurnitureDef = {
    id: 'fixture_tall',
    name: 'Fixture tall',
    label: 'Fixture tall',
    nameKey: 'fixture.tall',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Tall.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 64 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
};
const ART = { w: 16, h: 64 };
/** The gap: picture columns [GAP_X0, GAP_X1) of its bottom `GAP_ROWS` rows. */
const GAP_X0 = 4;
const GAP_X1 = 12;
const GAP_ROWS = 16;

function tallTexture(flipY = true): THREE.DataTexture {
    const data = new Uint8Array(ART.w * ART.h * 4).fill(255);
    for (let row = ART.h - GAP_ROWS; row < ART.h; row++) {
        for (let col = GAP_X0; col < GAP_X1; col++) data[(row * ART.w + col) * 4 + 3] = 0;
    }
    if (flipY) {
        const texture = new THREE.DataTexture(data, ART.w, ART.h);
        texture.flipY = true;
        return texture;
    }
    // The same picture stored bottom row first, as a DataTexture is by default.
    const flipped = new Uint8Array(data.length);
    const stride = ART.w * 4;
    for (let row = 0; row < ART.h; row++) flipped.set(data.subarray(row * stride, (row + 1) * stride), (ART.h - 1 - row) * stride);
    return new THREE.DataTexture(flipped, ART.w, ART.h);
}

const ITEM: PlacedItem = { instanceId: 'fixture_tall-1', furnitureId: TALL.id, x: 3, y: 4, rot: 0, layer: 'object' };

async function card(flipY = true): Promise<THREE.Mesh> {
    const piece = home3dPiece({ id: 'main', w: 8, h: 6, placed: [ITEM] }, ITEM, () => TALL)!;
    const mesh = home3dPieceMesh(piece, { kind: 'image', image: 'objects/tall.png', region: null }, { load: () => Promise.resolve(tallTexture(flipY)) }, () => true);
    await new Promise(resolve => setTimeout(resolve, 0));
    mesh.updateMatrixWorld(true);
    return mesh;
}

/** The hits of a ray straight at a point of the picture (u across, v up, 0..1) that land on something drawn. */
function drawnAt(mesh: THREE.Mesh, u: number, v: number): THREE.Intersection[] {
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    const from = new THREE.Vector3(box.min.x + u * size.x, box.min.y + v * size.y, box.max.z + 5);
    return new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1)).intersectObject(mesh, false).filter(home3dOpaqueAt);
}

describe('home3dOpaqueAt — a ray on a piece\'s picture', () => {
    it.each([['an image, top row first', true], ['a DataTexture\'s own order, bottom row first', false]])('hits the picture and misses its see-through gap: %s', async (_order, flipY) => {
        const mesh = await card(flipY);
        expect(drawnAt(mesh, 0.5, 0.9)).toHaveLength(1);
        expect(drawnAt(mesh, 0.5, 0.12)).toEqual([]);
        // A leg beside the gap is the picture again.
        expect(drawnAt(mesh, 1 / 16, 0.12)).toHaveLength(1);
    });

    it('hits a piece with no picture (its tint, while the art failed) on its bounds', () => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ alphaTest: 0.5 }));
        const hit = { object: mesh, uv: new THREE.Vector2(0.5, 0.1), distance: 1, point: new THREE.Vector3() } as THREE.Intersection;
        expect(home3dOpaqueAt(hit)).toBe(true);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
    });
});
