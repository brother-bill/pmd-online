import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Home3dRoom, type Home3dYardArt } from './home-3d-room';
import type { Home3dArt } from './home-3d-art';
import { HOME_3D_WORLD_PER_PX, home3dPieces, home3dShell, home3dYardShell } from './home-3d-layout';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { CAMP_3D } from '../../config/camp-3d.config';
import { WATERING, wateredSparkleAt, wateredSparklePhaseMs } from '../../lib/watering';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import type { FlowerState } from '../../../../shared/lib/garden/garden';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { ParticleSheetPlayer } from '../../../../shared/lib/three/particle-sheet-player';
import { GROUND_TIMBER, yardGroundSupportTiles } from '../../../../shared/lib/home-draw/yard-ground';

const layout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };
const cut = { region: { x: 144, y: 184, w: 144, h: 144 }, at: { x: 0, y: 0 } };
function art(): Home3dYardArt {
    return { ground: { kind: 'image', image: 'native-painting.png', region: cut.region }, house: null,
        shell: home3dYardShell(layout, cut, null),
        supports: yardGroundSupportTiles([{ x: 152, y: 184, w: 128, h: 144, style: 'wood-deck', sheet: GROUND_TIMBER.sheet }], cut)
            .map(tile => ({ at: tile.at, art: { kind: 'image', image: GROUND_TIMBER.image, region: tile.source } })),
    };
}
function opaqueTexture(art: Home3dArt): THREE.Texture {
    const region = art.kind === 'image' ? art.region : null;
    const width = region?.w ?? 24, height = region?.h ?? 24;
    const texture = new THREE.DataTexture(new Uint8Array(width * height * 4).fill(255), width, height);
    texture.flipY = true;
    return texture;
}
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function build(yard: Home3dYardArt, load: (art: Home3dArt) => Promise<THREE.Texture> = vi.fn(async art => opaqueTexture(art))) {
    return new Home3dRoom(home3dShell(layout), [], { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0,
        furniture: () => null, yard }, { load });
}

describe('actual Home3dRoom native supports', () => {
    it('puts every clipped 24px source fragment on the same ground as the 2D pane', async () => {
        const yard = art(), load = vi.fn(async (art: Home3dArt) => opaqueTexture(art)), room = build(yard, load);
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


describe('required timber pixels and visit readiness', () => {
    it.each([0, 254])('rejects alpha %i on the full source before loading crops', async alpha => {
        const fail = vi.fn(), load = vi.fn(async (art: Home3dArt) => {
            const texture = opaqueTexture(art) as THREE.DataTexture;
            texture.image.data![3] = alpha;
            return texture;
        });
        const room = build({ ...art(), onSupportFailure: fail }, load);
        expect(await room.ready).toBe(false);
        expect(load.mock.calls.filter(([art]) => art.kind === 'image' && art.image === GROUND_TIMBER.image)
            .every(([art]) => art.kind === 'image' && art.region === null)).toBe(true);
        expect(room.group.visible).toBe(false); expect(fail).toHaveBeenCalledOnce(); room.dispose();
    });
    it('rejects opaque wrong native dimensions and a single failed crop', async () => {
        for (const wrongSize of [true, false]) {
            const room = build(art(), async art => {
                if (wrongSize) return new THREE.DataTexture(new Uint8Array(48 * 24 * 4).fill(255), 48, 24);
                if (art.kind === 'image' && art.region?.w === 8) throw new Error('partial crop failed');
                return opaqueTexture(art);
            });
            expect(await room.ready).toBe(false); expect(room.isReady).toBe(false); expect(room.group.visible).toBe(false); room.dispose();
        }
    });
    it('cancellation settles required readiness while IO remains pending', async () => {
        let resolve!: (texture: THREE.Texture) => void;
        const pending = new Promise<THREE.Texture>(done => { resolve = done; });
        const fail = vi.fn(), room = build({ ...art(), onSupportFailure: fail }, () => pending);
        const ready = vi.fn(); void room.ready.then(ready);
        await tick(); expect(ready).not.toHaveBeenCalled(); expect(room.isReady).toBe(false);
        room.dispose(); expect(await room.ready).toBe(false);
        resolve(opaqueTexture({ kind: 'image', image: GROUND_TIMBER.image, region: null }));
        await tick(); expect(fail).not.toHaveBeenCalled(); expect(room.group.visible).toBe(false);
        const next = build(art()); expect(await next.ready).toBe(true); expect(next.isReady).toBe(true); next.dispose();
    });
});


describe('required timber bounded loading and source phase', () => {
    it('validates actual crop pixels against the native source phase', async () => {
        const load = (wrongPhase: boolean) => async (art: Home3dArt) => {
            const region = art.kind === 'image' ? art.region : null;
            const texture = opaqueTexture(art) as THREE.DataTexture;
            const width = region?.w ?? 24, height = region?.h ?? 24;
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
                texture.image.data![(y * width + x) * 4] = x + (region?.x ?? 0) + (wrongPhase && region ? 1 : 0);
                texture.image.data![(y * width + x) * 4 + 1] = y + (region?.y ?? 0);
            }
            return texture;
        };
        const valid = build(art(), load(false)); expect(await valid.ready).toBe(true); valid.dispose();
        const invalid = build(art(), load(true)); expect(await invalid.ready).toBe(false); invalid.dispose();
    });
    it('falls back on the existing asset deadline and ignores late opaque completion', async () => {
        vi.useFakeTimers();
        try {
            let resolve!: (texture: THREE.Texture) => void;
            const pending = new Promise<THREE.Texture>(done => { resolve = done; });
            const fail = vi.fn(), room = build({ ...art(), onSupportFailure: fail }, () => pending);
            await vi.advanceTimersByTimeAsync(8000);
            expect(await room.ready).toBe(false); expect(fail).toHaveBeenCalledOnce();
            resolve(opaqueTexture({ kind: 'image', image: GROUND_TIMBER.image, region: null })); await tick();
            expect(room.group.visible).toBe(false); expect(room.isReady).toBe(false); room.dispose();
            expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); }
    });
});

describe('an indoor bed watered today (owner #4607)', () => {
    const DAY = '2026-11-22';
    const bedRow = Object.values(FURNITURE_REGISTRY).find(def => flowerSpeciesOf(def.id))!;
    const bed = (id: string, x: number, state: FlowerState): PlacedItem => ({ instanceId: id, furnitureId: bedRow.id, x, y: 1, rot: 0, layer: 'floor', state });
    const watered = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: DAY, birthDay: DAY });
    const dry = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: '2026-11-21', birthDay: DAY });
    const sheet: ParticleFlipbookSheet = {
        key: 'Screen_Sparkle_RSE.None', image: 'Screen_Sparkle_RSE.None.png',
        rows: 1, frames_per_row: 4, frame_width: 16, frame_height: 16, row_directions: ['down'],
    };
    function indoor(room: RoomLayout, sparkle = true): Home3dRoom {
        return new Home3dRoom(home3dShell(room), home3dPieces(room), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, { load: async art => opaqueTexture(art) }, sparkle ? {
            sheet: key => (key === WATERING.sparkleParticle ? sheet : null),
            texture: async () => new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1),
            player: async () => ParticleSheetPlayer,
        } : undefined);
    }
    const sparkles = (room: Home3dRoom) => ({ listed: room.garden.sparkleCount(), drawn: room.garden.sparklesDrawn() });
    const wetColour = (room: Home3dRoom, index: number): number => {
        const colour = new THREE.Color();
        (room.group.getObjectByName('camp-3d-soil') as THREE.InstancedMesh).getColorAt(index, colour);
        return colour.getHex();
    };

    it('wears the wet soil colour and one sparkle; a dry bed neither', async () => {
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed('wet', 0, watered('seed')), bed('dry', 4, dry('bloom'))] };
        const room = indoor(layout);
        room.syncGarden(layout, DAY);
        expect(room.gardenMarks()).toEqual({ soil: 2, damp: 1, radiant: 0 });
        expect(wetColour(room, 0)).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        expect(wetColour(room, 1)).toBe(new THREE.Color(CAMP_3D.bedSoil.flower).getHex());
        await room.garden.sparkleReady;
        await tick();
        room.garden.step(250);
        expect(sparkles(room)).toEqual({ listed: 1, drawn: 1 });
        // The camp's and the 2D bed's own twinkle (`wateredSparkleAt`), never brighter than its quiet peak.
        expect(room.garden.sparkleAlphas()).toEqual([Math.fround(wateredSparkleAt(250 + wateredSparklePhaseMs('wet')).alpha)]);
        for (let ms = 0; ms < 6000; ms += 1000 / 30) {
            room.garden.step(ms);
            expect(room.garden.sparkleAlphas()[0]).toBeLessThanOrEqual(WATERING.sparklePeakAlpha);
        }
        expect(room.group.getObjectByName('camp-3d-sparkle')?.visible).toBe(true);
        // The day rolls: dry soil and no sparkle.
        room.syncGarden(layout, '2026-11-23');
        room.garden.step(300);
        expect(room.gardenMarks().damp).toBe(0);
        expect(sparkles(room)).toEqual({ listed: 0, drawn: 0 });
        expect(wetColour(room, 0)).toBe(new THREE.Color(CAMP_3D.bedSoil.flower).getHex());
        room.dispose();
    });

    it('plays no sparkle under Reduce Motion, and keeps the wet soil', async () => {
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed('wet', 0, watered('sprout'))] };
        const room = indoor(layout);
        room.garden.setReducedMotion(true);
        room.syncGarden(layout, DAY);
        await room.garden.sparkleReady;
        await tick();
        room.garden.step(250);
        expect(sparkles(room)).toEqual({ listed: 0, drawn: 0 });
        expect(room.gardenMarks().damp).toBe(1);
        expect(wetColour(room, 0)).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        room.garden.setReducedMotion(false);
        room.garden.step(300);
        expect(sparkles(room)).toEqual({ listed: 1, drawn: 1 });
        room.dispose();
    });

    it('wears the wet soil alone with no sparkle source', () => {
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed('wet', 0, watered('bloom'))] };
        const room = indoor(layout, false);
        room.syncGarden(layout, DAY);
        room.garden.step(250);
        expect(room.gardenMarks().damp).toBe(1);
        expect(sparkles(room)).toEqual({ listed: 1, drawn: 0 });
        room.dispose();
    });
});
