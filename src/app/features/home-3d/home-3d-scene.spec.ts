import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, getFurnitureDef } from '../../shared/config/furniture-registry';
import type { PlacedItem, RoomLayout } from '../../shared/lib/home/placement';
import type { Home3dArt, Home3dImageArt } from './home-3d-art';
import { home3dPieces, home3dShell, type Home3dPiece } from './home-3d-layout';
import { Home3dRoom, type Home3dTextureSource } from './home-3d-room';

/**
 * What the home's 3D room is made of (ticket #1583, step 2), built in jsdom
 * with no renderer: `Home3dRoom` is everything `Home3dScene` draws, so this
 * is the scene spec. The renderer's lifecycle (park, dispose, context loss,
 * wake) is the e2e's, on a real context.
 */

const wallDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'wall' && !def.placeholder)!;
const rugDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'rug')!;

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

const ROOM: RoomLayout = {
    id: 'main',
    w: 8,
    h: 6,
    placed: [item('chair_wood', 1, 2), item('table', 4, 2), item(wallDef.id, 2, 0), item(rugDef.id, 1, 3)],
};

/** Every load resolves to a fresh texture, or fails for the arts listed. */
function textures(failing: (art: Home3dArt) => boolean = () => false): Home3dTextureSource & { loads: Home3dArt[] } {
    const loads: Home3dArt[] = [];
    return {
        loads,
        load: art => {
            loads.push(art);
            return failing(art) ? Promise.reject(new Error('404')) : Promise.resolve(new THREE.Texture());
        },
    };
}

const SURFACE: Home3dArt = { kind: 'atlas', base: 'tilesets/TemporalTower/dungeon-atlas', frame: 'tileset_0_floor_0' };
const WALL: Home3dArt = { kind: 'atlas', base: 'tilesets/DarknightRelic/dungeon-atlas', frame: 'tileset_0_wall_0' };

function build(source = textures(), furniture?: (piece: Home3dPiece) => Home3dImageArt | null): Home3dRoom {
    return new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM), {
        floor: { art: SURFACE, repeatY: 1 },
        wall: { art: WALL, repeatY: 2 },
        trim: 0x8a6a3e,
        furniture: furniture ?? (piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null)),
    }, source);
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function named(room: Home3dRoom, prefix: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    room.group.traverse(child => {
        if (child.name.startsWith(prefix)) out.push(child as THREE.Mesh);
    });
    return out;
}

describe('Home3dRoom — the room the 3D view draws', () => {
    it('draws every placed piece, by kind: cards for standing pieces, decals for rugs and wall art', () => {
        const room = build();
        expect(room.counts()).toEqual({ furniture: 4, cards: 2, floorDecals: 1, wallDecals: 1 });
        expect(named(room, 'home-3d-card:')).toHaveLength(2);
        expect(named(room, 'home-3d-floor:')).toHaveLength(1);
        expect(named(room, 'home-3d-wall:')).toHaveLength(1);
    });

    it('makes furniture cards meshes that turn about the vertical axis only — never a THREE.Sprite', () => {
        const room = build();
        let sprites = 0;
        room.group.traverse(child => {
            if (child instanceof THREE.Sprite) sprites++;
        });
        expect(sprites).toBe(0);
        room.faceCamera(6, 9);
        for (const mesh of room.cardMeshes()) {
            expect(mesh).toBeInstanceOf(THREE.Mesh);
            expect(mesh.rotation.x).toBe(0);
            expect(mesh.rotation.z).toBe(0);
            expect(mesh.rotation.y).toBeGreaterThan(0);
            // Anchored at the bottom-centre: the geometry starts at the feet.
            mesh.geometry.computeBoundingBox();
            expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 12);
        }
    });

    it('lays one floor plane with its picture repeated once per cell, and a wall face repeated per column', async () => {
        const room = build();
        await settle();
        const floors = named(room, 'home-3d-floor');
        const floor = floors.find(mesh => mesh.name === 'home-3d-floor')!;
        const floorMap = (floor.material as THREE.MeshLambertMaterial).map!;
        expect(floorMap.wrapS).toBe(THREE.RepeatWrapping);
        expect(floorMap.repeat.toArray()).toEqual([8, 5]);

        const back = named(room, 'home-3d-back-wall')[0];
        const materials = back.material as THREE.MeshLambertMaterial[];
        // BoxGeometry's +z group is the face.
        expect(materials[4].map!.repeat.toArray()).toEqual([8, 2]);
        expect(back.geometry).toBeInstanceOf(THREE.BoxGeometry);
        expect(named(room, 'home-3d-side-wall')).toHaveLength(2);
    });

    it('keeps a piece hidden until its picture arrives, and shows its tint if it never does', async () => {
        const source = textures(art => art.kind === 'image' && art.image.includes('Chair_Wood'));
        const room = build(source);
        const chair = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === 'chair_wood')!;
        expect(chair.visible).toBe(false);
        await settle();
        expect(chair.visible).toBe(true);
        const material = chair.material as THREE.MeshBasicMaterial;
        expect(material.map).toBeNull();
        expect(material.color.getHex()).toBe(getFurnitureDef('chair_wood')!.tint);
        const table = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === 'table')!;
        expect((table.material as THREE.MeshBasicMaterial).map).not.toBeNull();
    });

    it('drops the contact shadows in Light and keeps the room', () => {
        const room = build();
        const shadows = room.group.getObjectByName('home-3d-shadows')!;
        expect(shadows.children.length).toBeGreaterThan(0);
        room.setShadowsVisible(false);
        expect(shadows.visible).toBe(false);
        expect(room.counts().furniture).toBe(4);
    });

    it('frees every geometry and material, and its own repeated textures, on dispose', async () => {
        const room = build();
        await settle();
        const geometries: THREE.BufferGeometry[] = [];
        const repeats: THREE.Texture[] = [];
        room.group.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (mesh.geometry) geometries.push(mesh.geometry);
        });
        const floor = named(room, 'home-3d-floor').find(mesh => mesh.name === 'home-3d-floor')!;
        repeats.push((floor.material as THREE.MeshLambertMaterial).map!);
        const disposed = vi.fn();
        for (const geometry of geometries) geometry.addEventListener('dispose', disposed);
        const repeatDisposed = vi.fn();
        repeats[0].addEventListener('dispose', repeatDisposed);

        room.dispose();
        expect(disposed).toHaveBeenCalledTimes(geometries.length);
        expect(repeatDisposed).toHaveBeenCalledOnce();
        expect(room.group.parent).toBeNull();
    });
});
