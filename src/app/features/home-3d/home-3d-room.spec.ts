import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Home3dRoom, type Home3dYardArt } from './home-3d-room';
import { HOME_3D_WORLD_PER_PX, home3dShell, home3dYardShell } from './home-3d-layout';
import { EXTERIOR_ID } from '../../shared/lib/home/placement';
import { GROUND_TIMBER, yardGroundSupportTiles } from '../../shared/lib/home/yard-ground';

const layout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };
const cut = { region: { x: 144, y: 184, w: 144, h: 144 }, at: { x: 0, y: 0 } };
function art(): Home3dYardArt {
    return { ground: { kind: 'image', image: 'native-painting.png', region: cut.region }, house: null,
        shell: home3dYardShell(layout, cut, null),
        supports: yardGroundSupportTiles([{ x: 152, y: 184, w: 128, h: 144, style: 'wood-deck', sheet: GROUND_TIMBER.sheet }], cut)
            .map(tile => ({ at: tile.at, art: { kind: 'image', image: GROUND_TIMBER.image, region: tile.source } })),
    };
}
const tick = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
function build(yard: Home3dYardArt, load = vi.fn(async () => new THREE.Texture())) {
    return new Home3dRoom(home3dShell(layout), [], { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0,
        furniture: () => null, yard }, { load });
}

describe('actual Home3dRoom native supports', () => {
    it('puts every clipped 24px source fragment on the same ground as the 2D pane', async () => {
        const yard = art(), load = vi.fn(async () => new THREE.Texture()), room = build(yard, load);
        expect(room.group.visible).toBe(false);
        await tick();
        expect(room.group.visible).toBe(true);
        const patches = room.group.children.filter(child => child.name === 'home-3d-yard-support') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>[];
        expect(patches).toHaveLength(yard.supports!.length);
        for (const [i, patch] of patches.entries()) {
            const tile = yard.supports![i];
            expect(load).toHaveBeenCalledWith(tile.art);
            expect(patch.geometry.parameters.width).toBe(tile.at.w * HOME_3D_WORLD_PER_PX);
            expect(patch.geometry.parameters.height).toBe(tile.at.h * HOME_3D_WORLD_PER_PX);
            expect(patch.position.x).toBe((tile.at.x + tile.at.w / 2 - layout.w * 8) * HOME_3D_WORLD_PER_PX);
            expect(patch.position.z).toBe((tile.at.y + tile.at.h / 2 - layout.h * 8) * HOME_3D_WORLD_PER_PX);
            expect(patch.rotation.x).toBe(-Math.PI / 2);
            expect(patch.visible).toBe(true);
            expect(patch.material.map!.repeat.toArray()).toEqual([1, 1]);
        }
        const ground = room.group.children.find(child => child.name === 'home-3d-yard-ground')!;
        expect(patches.every(patch => patch.position.y > ground.position.y)).toBe(true);
        const dispose = vi.spyOn(patches[0].geometry, 'dispose');
        room.dispose(); room.dispose(); expect(dispose).toHaveBeenCalledTimes(1);
    });
    it('does not show a usable yard on support art failure and reports through the existing interruption path', async () => {
        const fail = vi.fn(), yard = { ...art(), onSupportFailure: fail };
        const room = build(yard, vi.fn(() => Promise.reject(new Error('offline'))));
        await tick(); expect(room.group.visible).toBe(false); expect(fail).toHaveBeenCalledTimes(1); room.dispose();
    });
    it('late loads cannot revive a disposed room or interrupt a replacement visit', async () => {
        let resolve!: (texture: THREE.Texture) => void;
        const pending = new Promise<THREE.Texture>(done => { resolve = done; });
        const fail = vi.fn(), room = build({ ...art(), onSupportFailure: fail }, vi.fn(() => pending));
        room.dispose(); resolve(new THREE.Texture()); await tick();
        expect(room.group.visible).toBe(false); expect(fail).not.toHaveBeenCalled();
    });
});
