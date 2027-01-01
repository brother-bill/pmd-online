import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { isCrispDecal } from '../../../../shared/lib/three/crisp-surface';
import { campTestField } from '../../../../../testing/camp-3d-field';
import type { Home3dSheetLookup } from '../shared/home-3d-art';
import type { Home3dTextureSource } from '../shared/home-3d-piece-mesh';
import { campGroundMeshHeight } from './camp-3d-blade-grass';
import { campDecalRelief } from './camp-3d-decal-relief';
import { buildCampGround } from './camp-3d-ground';
import { Camp3dProps, camp3dYardPieces } from './camp-3d-props';
import { campWorld } from './camp-world';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * A floor or rug picture in the camp's yard drawn as a piece of the ground
 * it lies on (#4720 fault 1): laid over the drawn heightfield, with the
 * ground's own normals (so the sun and the moon meet it at the ground's
 * angle), taking the sun's shadow and casting none, sampled as the room's
 * floor is. The room's half is `home-3d-decal.spec.ts`; every preset is in
 * `camp-3d-scene.spec.ts` ("floor pieces at every preset").
 */

const field = campTestField();
/** A yard on the test field's ramp, east of the flat square: the ground under it bends and climbs. */
const RAMP_ORIGIN = { x: 200, y: 96 } as const;

function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

/** A floor piece's lift over its ground, by its row's layer (`home3dPiece`'s). */
function liftOf(furnitureId: string): number {
    return HOME_3D.floorLift[getFurnitureDef(furnitureId)!.layer as keyof typeof HOME_3D.floorLift];
}

// A truly flat 2x2 floor piece: the picnic blanket stands as its model now, its picture never drawn (#4720).
const TILES = item('floor_tiles', 1, 2);
const MAT = { ...item('fiber_mat', 4, 4), flipX: true } as PlacedItem;
const TABLE = item('table', 4, 1);
const YARD: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [TILES, MAT, TABLE] };
const world = campWorld(field, { yard: YARD, yardOrigin: RAMP_ORIGIN });
const ground = buildCampGround(world, { size: 40, coarseStep: 2.5 });
const relief = campDecalRelief(field);
const fine = field.texelPx * field.worldPerPx;
const meshHeight = campGroundMeshHeight(world, { x0: world.camp.x0, z0: world.camp.z0, x1: world.camp.x1, z1: world.camp.z1 }, { size: 40, coarseStep: 2.5 });

/** The drawn ground's normal at (x, z), from its own mesh: its three vertices' normals, weighted as the fragment gets them. */
function groundNormal(x: number, z: number): THREE.Vector3 {
    const position = ground.mesh.geometry.getAttribute('position');
    const normal = ground.mesh.geometry.getAttribute('normal');
    const index = ground.mesh.geometry.getIndex()!;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const p = new THREE.Vector3(x, 0, z);
    const bary = new THREE.Vector3();
    const flat = (v: THREE.Vector3) => v.setY(0);
    for (let t = 0; t < index.count; t += 3) {
        const [ia, ib, ic] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        flat(a.fromBufferAttribute(position, ia));
        flat(b.fromBufferAttribute(position, ib));
        flat(c.fromBufferAttribute(position, ic));
        if (Math.min(a.x, b.x, c.x) > x || Math.max(a.x, b.x, c.x) < x || Math.min(a.z, b.z, c.z) > z || Math.max(a.z, b.z, c.z) < z) continue;
        THREE.Triangle.getBarycoord(p, a, b, c, bary);
        if (bary.x < -1e-9 || bary.y < -1e-9 || bary.z < -1e-9) continue;
        return new THREE.Vector3()
            .addScaledVector(new THREE.Vector3().fromBufferAttribute(normal, ia), bary.x)
            .addScaledVector(new THREE.Vector3().fromBufferAttribute(normal, ib), bary.y)
            .addScaledVector(new THREE.Vector3().fromBufferAttribute(normal, ic), bary.z)
            .normalize();
    }
    throw new Error(`no ground triangle under ${x}, ${z}`);
}

function textures(): Home3dTextureSource {
    return {
        load: () => {
            const texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.generateMipmaps = false;
            return Promise.resolve(texture);
        },
    };
}

const sheets: Home3dSheetLookup = () => undefined;

function facts(over: Partial<PlotFacts> = {}): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: null, w: 320, h: 320 },
        yardOrigin: RAMP_ORIGIN,
        yard: YARD,
        house: null,
        sign: null,
        ...over,
    } as PlotFacts;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('campDecalRelief: the drawn ground, from the field alone', () => {
    it('is the ground mesh\'s own heights and normals at its vertices across the camp', () => {
        const position = ground.mesh.geometry.getAttribute('position');
        const normal = ground.mesh.geometry.getAttribute('normal');
        const out = new THREE.Vector3();
        let checked = 0;
        for (let k = 0; k < position.count; k++) {
            const x = position.getX(k);
            const z = position.getZ(k);
            // Strictly inside: the camp's edge vertices share faces with the coarse ring outside it.
            if (x <= world.camp.x0 + fine * 1.5 || x >= world.camp.x1 - fine * 1.5) continue;
            if (z <= world.camp.z0 + fine * 1.5 || z >= world.camp.z1 - fine * 1.5) continue;
            // The mesh holds float32s; the relief, doubles.
            expect(relief.heightAt(x, z)).toBeCloseTo(position.getY(k), 6);
            relief.normalAt(x, z, out);
            expect(out.distanceTo(new THREE.Vector3().fromBufferAttribute(normal, k))).toBeLessThan(1e-5);
            checked++;
        }
        expect(checked).toBeGreaterThan(1000);
    });

    it('is the drawn triangles between them, not a smoother field, and lists the ground\'s own lines', () => {
        // Fractions of the camp, off every line: inside cells, both triangles, the flat square's edge and the ramp.
        const { x0, z0, x1, z1 } = world.camp;
        const at = (u: number, v: number) => [x0 + (x1 - x0) * u, z0 + (z1 - z0) * v] as const;
        const points = [at(0.651, 0.334), at(0.687, 0.3006), at(0.757, 0.397), at(0.4563, 0.4688), at(0.8333, 0.2778), at(0.2, 0.9)];
        for (const [x, z] of points) {
            expect(relief.heightAt(x, z), `${x},${z}`).toBeCloseTo(meshHeight(x, z), 6);
            expect(relief.normalAt(x, z, new THREE.Vector3()).distanceTo(groundNormal(x, z)), `${x},${z}`).toBeLessThan(1e-5);
        }
        const xs = Array.from(new Set(Array.from({ length: ground.mesh.geometry.getAttribute('position').count }, (_, k) => ground.mesh.geometry.getAttribute('position').getX(k))));
        const [lo, hi] = [x0 + (x1 - x0) * 0.613, x0 + (x1 - x0) * 0.722];
        const inside = xs.filter(x => x > lo && x < hi).sort((a, b) => a - b);
        expect(inside.length).toBeGreaterThan(2);
        expect(relief.linesX(lo, hi).length).toBe(inside.length);
        relief.linesX(lo, hi).forEach((line, n) => expect(line).toBeCloseTo(inside[n], 6));
    });
});

describe('camp3dYardPieces: a floor piece on the ramp', () => {
    it('stands its centre on the drawn ground at its lift', () => {
        const pieces = camp3dYardPieces(YARD, RAMP_ORIGIN, field, { defs: getFurnitureDef });
        const floors = pieces.filter(entry => entry.piece.kind === 'floor');
        expect(floors.map(entry => entry.piece.instanceId).sort()).toEqual([TILES.instanceId, MAT.instanceId].sort());
        for (const { piece, ground: under } of floors) {
            expect(under).toBeCloseTo(meshHeight(piece.x, piece.z), 6);
            expect(piece.y).toBeCloseTo(under + liftOf(piece.furnitureId), 12);
        }
    });
});

describe('Camp3dProps: a floor piece is a piece of its ground (#4720 fault 1)', () => {
    it('lies over the drawn ground at its lift everywhere, bending on the ground\'s lines, with the ground\'s normals', async () => {
        const props = new Camp3dProps(facts(), field, textures(), { sheets, defs: getFurnitureDef });
        try {
            await settle();
            const floors = props.pieceMeshes().filter(mesh => mesh.userData['pieceKind'] === 'floor');
            expect(floors.map(mesh => mesh.userData['instanceId']).sort()).toEqual([TILES.instanceId, MAT.instanceId].sort());
            for (const mesh of floors) {
                mesh.updateWorldMatrix(true, false);
                const lift = liftOf(mesh.userData['furnitureId'] as string);
                const position = mesh.geometry.getAttribute('position');
                const normal = mesh.geometry.getAttribute('normal');
                const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
                // More than one quad: the ramp's lines cross it.
                expect(position.count).toBeGreaterThan(4);
                let lowest = Infinity;
                let highest = -Infinity;
                for (let k = 0; k < position.count; k++) {
                    const at = new THREE.Vector3().fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
                    expect(at.y - meshHeight(at.x, at.z)).toBeCloseTo(lift, 6);
                    const n = new THREE.Vector3().fromBufferAttribute(normal, k).applyMatrix3(normalMatrix).normalize();
                    expect(n.distanceTo(groundNormal(at.x, at.z))).toBeLessThan(1e-5);
                    lowest = Math.min(lowest, at.y);
                    highest = Math.max(highest, at.y);
                }
                // …and the ground really climbs under it: a flat plane would have floated or sunk.
                expect(highest - lowest).toBeGreaterThan(0.02);
            }
        } finally {
            props.dispose();
        }
    });

    it('takes the sun\'s shadow and casts none, lit as the ground is and sampled as the room\'s floor is, at the tier\'s anisotropy', async () => {
        const props = new Camp3dProps(facts(), field, textures(), { sheets, defs: getFurnitureDef });
        try {
            await settle();
            const floors = props.pieceMeshes().filter(mesh => mesh.userData['pieceKind'] === 'floor');
            for (const mesh of floors) {
                const material = mesh.material as THREE.MeshLambertMaterial;
                expect(mesh.receiveShadow).toBe(true);
                expect(mesh.castShadow).toBe(false);
                expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
                expect(material.constructor).toBe(ground.mesh.material.constructor);
                expect(isCrispDecal(material)).toBe(true);
                expect(material.map!.minFilter).toBe(THREE.LinearMipmapLinearFilter);
                expect(material.map!.magFilter).toBe(THREE.LinearFilter);
                expect(material.map!.premultiplyAlpha).toBe(true);
            }
            expect(props.decalSamplingState()).toEqual({ anisotropy: 1, pictures: 2 });
            props.setSurfaceAnisotropy(HOME_3D.surfaces.anisotropy.full);
            expect(props.decalSamplingState()).toEqual({ anisotropy: HOME_3D.surfaces.anisotropy.full, pictures: 2 });
            for (const mesh of floors) expect((mesh.material as THREE.MeshLambertMaterial).map!.anisotropy).toBe(HOME_3D.surfaces.anisotropy.full);
            // A standing piece is drawn as it was: its own picture, unsampled.
            const table = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === TABLE.instanceId)!;
            expect(isCrispDecal(table.material as THREE.Material)).toBe(false);
        } finally {
            props.dispose();
        }
        expect(props.decalSamplingState().pictures).toBe(0);
    });
});
