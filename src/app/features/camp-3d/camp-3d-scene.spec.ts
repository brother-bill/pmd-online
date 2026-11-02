import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlotFacts, PlotFrame, PlotSceneSource } from '../../core/services/home/camp-3d-walk.service';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { getFurnitureDef, type FurnitureDef } from '../../shared/config/furniture-registry';
import { STAGE_SET_CAMERA } from '../../shared/config/stage-set-camera.config';
import { plantedFlower } from '../../shared/lib/home/garden';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../shared/lib/home/placement';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import { ObjectFrameType } from '../../shared/types/dungeon-object-types';
import { campTestField, FLAT_VALUE, FLAT_YARD_ORIGIN } from '../../../testing/camp-3d-field';
import type { Home3dSheetLookup } from '../home-3d/home-3d-art';
import type { Home3dDefLookup } from '../home-3d/home-3d-layout';
import { Camp3dScene, type Camp3dSceneOptions } from './camp-3d-scene';

/** A renderer with no GPU, scoped to this scene: the camp, its loop and its camera stay real. */
class HeadlessCamp3dScene extends Camp3dScene {
    readonly rendered = vi.fn<(scene: THREE.Scene, camera: THREE.Camera) => void>();
    /** Field initialisers run after `super()`, so the GPU fake lives on the class, for a constructor that throws. */
    static gpu = HeadlessCamp3dScene.fakeGpu();

    static fakeGpu() {
        return {
            dispose: vi.fn(),
            forceContextLoss: vi.fn(),
            setPixelRatio: vi.fn(),
            shadowMap: { enabled: true },
        };
    }

    protected override createRenderer(): THREE.WebGLRenderer {
        const gpu = HeadlessCamp3dScene.gpu;
        return {
            render: (scene: THREE.Scene, camera: THREE.Camera) => this.rendered(scene, camera),
            dispose: gpu.dispose,
            forceContextLoss: gpu.forceContextLoss,
            renderLists: { dispose: () => undefined },
            setPixelRatio: gpu.setPixelRatio,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            shadowMap: gpu.shadowMap,
            outputColorSpace: '',
        } as unknown as THREE.WebGLRenderer;
    }
}

/**
 * The camp scene (ticket #3303): terrain, house, yard pieces, sign and
 * actors composed on a headless renderer, driven through its own RAF loop.
 */

const CARD: FurnitureDef = {
    id: 'fixture_card',
    name: 'Fixture card',
    label: 'Fixture card',
    nameKey: 'fixture.card',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Card.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 24 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
};
const defs: Home3dDefLookup = id => (id === CARD.id ? CARD : getFurnitureDef(id));
const DAY = '2026-11-02';

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: defs(furnitureId)!.layer };
}

/** A full yard: a card on most cells of the first rows, two boxes and a bed of flowers. */
function busyYard(): RoomLayout {
    const cards = Array.from({ length: 12 }, (_, n) => item(CARD.id, n % 6, Math.floor(n / 6)));
    return {
        id: EXTERIOR_ID, w: 6, h: 6, placed: [
            ...cards,
            item('table', 0, 2), item('table', 3, 2),
            plantedFlower(item('flowers_town_1', 0, 4), DAY),
            plantedFlower(item('flowers_town_1', 2, 4), DAY),
        ],
    };
}

const sheets: Home3dSheetLookup = key => (key === 'House_Plain' ? { image: 'House_Plain.png', frame_width: 96, frame_height: 112, rows: 1 } : undefined);

function facts(yard: RoomLayout | null = busyYard()): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: 'feature/district/forest.png', w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard,
        house: { sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
        sign: { x: 260, y: 150 },
    };
}

const body = { species: 'Pikachu', variant: { shiny: false }, dir: 'down' as const, moving: false };
/** The leader and a ghost on the ramp west of the yard, and a resident in it. */
function plotFrame(): PlotFrame {
    return {
        terrainId: 'forest',
        leader: { ...body, x: 28, y: 300, running: false, sitting: false },
        ghosts: [{ ...body, id: 'peer', x: 52, y: 300 }],
        residents: [{ ...body, id: 'resident', x: 150, y: 150 }],
        prompt: null,
        chat: [],
        camera: { x: 0, y: 0, following: true },
    };
}

function sheet() {
    return {
        dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
            name: 'Idle', texture: new THREE.Texture(), imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 },
            durations: [1], feetTexels: 0,
            frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
        }]]),
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Draw calls the way WebGL submits them: one per visible mesh, one per visible material group. */
function drawCalls(scene: THREE.Scene): number {
    let calls = 0;
    scene.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        calls += Array.isArray(object.material)
            ? object.geometry.groups.filter((group: { materialIndex?: number }) => (object.material as THREE.Material[])[group.materialIndex ?? 0].visible).length
            : Number(object.material.visible);
    });
    return calls;
}

let tick: FrameRequestCallback | undefined;
let raf: ReturnType<typeof vi.spyOn>;
let cancel: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    HeadlessCamp3dScene.gpu = HeadlessCamp3dScene.fakeGpu();
    tick = undefined;
    raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
        tick = next;
        return 1;
    });
    cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const texture = () => Promise.resolve(new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32));
    vi.spyOn(PmdAssetTextures.prototype, 'image').mockImplementation(texture);
    vi.spyOn(PmdAssetTextures.prototype, 'imageRegion').mockImplementation(texture);
});

afterEach(() => {
    vi.restoreAllMocks();
});

function build(over: Partial<Camp3dSceneOptions> & { yard?: RoomLayout | null; frame?: () => PlotFrame | null } = {}) {
    const { yard, frame, ...rest } = over;
    const source: PlotSceneSource = { facts: () => facts(yard === undefined ? busyYard() : yard), frame: frame ?? plotFrame };
    const options: Camp3dSceneOptions = {
        source,
        field: campTestField(),
        resolveAssetUrl: path => path,
        sheets,
        defs,
        gardenDay: DAY,
        onContextLost: vi.fn(),
        onFrameError: vi.fn(),
        reducedMotion: true,
        ...rest,
    };
    const scene = new HeadlessCamp3dScene(document.createElement('canvas'), options);
    const internals = scene as unknown as { scene: THREE.Scene; sprites: { load(): Promise<unknown> } };
    vi.spyOn(internals.sprites, 'load').mockImplementation(async () => sheet());
    return { scene, options, three: internals.scene };
}

/** Start the loop and run `frames` frames, letting the sprite loads land after the first. */
async function run(scene: Camp3dScene, frames = 3): Promise<void> {
    scene.start();
    tick!(16);
    await settle();
    for (let n = 2; n <= frames; n++) tick!(16 * n);
}

describe('Camp3dScene — build and dispose', () => {
    it('builds the terrain, the props and the camera, and turns the shadow map off', async () => {
        const { scene, three } = build();
        await run(scene);
        expect(three.getObjectByName('camp-3d-terrain')).toBeDefined();
        expect(three.getObjectByName('camp-3d-props')).toBeDefined();
        expect(scene.counts()).toMatchObject({ pieces: 16, house: true, sign: true, actors: 3, actorsShown: 3 });
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(false);
        // The painting is draped once it lands.
        const terrain = three.getObjectByName('camp-3d-terrain') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
        expect(terrain.material.map).not.toBeNull();
        expect(PmdAssetTextures.prototype.image).toHaveBeenCalledWith('feature/district/forest.png');
        scene.dispose();
    });

    it('frees every geometry, material and texture on dispose, then forces the context lost', async () => {
        const { scene, three } = build();
        await run(scene);
        const freed: ReturnType<typeof vi.spyOn>[] = [];
        three.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            freed.push(vi.spyOn(mesh.geometry, 'dispose'));
            for (const material of [mesh.material].flat()) freed.push(vi.spyOn(material, 'dispose'));
        });
        const textures = vi.spyOn(PmdAssetTextures.prototype, 'dispose');
        const billboards = vi.spyOn(PmdBillboard.prototype, 'dispose');
        // Terrain, house, sign, 16 pieces, the shadows and 3 actors.
        expect(freed.length).toBe(2 * (1 + 1 + 1 + 16 + 1 + 3));
        scene.dispose();
        for (const spy of freed) expect(spy).toHaveBeenCalled();
        expect(textures).toHaveBeenCalledTimes(1);
        expect(billboards).toHaveBeenCalledTimes(3);
        expect(HeadlessCamp3dScene.gpu.dispose).toHaveBeenCalledTimes(1);
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(cancel).toHaveBeenCalled();
        expect(three.children).toHaveLength(0);
        // Twice is once.
        scene.dispose();
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
    });

    it('frees the context when the camp throws while it is built, and rethrows', () => {
        const broken: Home3dSheetLookup = () => { throw new Error('manifest'); };
        expect(() => build({ sheets: broken })).toThrow('manifest');
        expect(HeadlessCamp3dScene.gpu.dispose).toHaveBeenCalledTimes(1);
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
    });

    it('hands a throwing frame to onFrameError once and asks for no further frame', async () => {
        // The constructor reads one frame for the camera's first pivot; every draw after throws.
        let calls = 0;
        const { scene, options } = build({
            frame: () => {
                if (++calls > 1) throw new Error('frame');
                return plotFrame();
            },
        });
        scene.start();
        const asked = raf.mock.calls.length;
        tick!(16);
        expect(options.onFrameError).toHaveBeenCalledTimes(1);
        expect(options.onFrameError).toHaveBeenCalledWith(new Error('frame'));
        expect(raf.mock.calls.length).toBe(asked);
        scene.dispose();
    });

    it('reports a lost context to its owner and keeps the browser from restoring it', () => {
        const canvas = document.createElement('canvas');
        const onContextLost = vi.fn();
        const scene = new HeadlessCamp3dScene(canvas, {
            source: { facts: () => facts(), frame: plotFrame }, field: campTestField(), resolveAssetUrl: path => path,
            sheets, defs, onContextLost, onFrameError: vi.fn(),
        });
        const event = new Event('webglcontextlost', { cancelable: true });
        canvas.dispatchEvent(event);
        expect(onContextLost).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
        scene.dispose();
        canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        expect(onContextLost).toHaveBeenCalledTimes(1);
    });
});

describe('Camp3dScene — on the heightfield', () => {
    it('stands every actor\'s feet at the heightfield\'s height, uphill higher on the slope', async () => {
        // The scene hands every billboard one scratch vector, so read it as it is set.
        const last = new Map<PmdBillboard, number>();
        const setAnchor = PmdBillboard.prototype.setAnchor;
        vi.spyOn(PmdBillboard.prototype, 'setAnchor').mockImplementation(function (this: PmdBillboard, point: THREE.Vector3) {
            last.set(this, point.y);
            setAnchor.call(this, point);
        });
        const { scene, options } = build();
        await run(scene);
        const field = options.field;
        const ys = [...last.values()].sort((a, b) => a - b);
        const expected = [field.heightAt(28, 300), field.heightAt(52, 300), field.heightAt(150, 150)].sort((a, b) => a - b);
        expect(ys).toHaveLength(3);
        ys.forEach((y, index) => expect(y).toBeCloseTo(expected[index], 6));
        // The two on the ramp stand at different heights.
        expect(field.heightAt(52, 300)).toBeGreaterThan(field.heightAt(28, 300));
        scene.dispose();
    });

    it('lays the yard pieces on the flat square and the house on its door', async () => {
        const { scene, options, three } = build();
        await run(scene);
        const flat = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;
        const props = three.getObjectByName('camp-3d-props')!;
        const boxes = props.children.filter(child => child.name.startsWith('home-3d-box:'));
        expect(boxes).toHaveLength(2);
        for (const box of boxes) expect(box.position.y).toBeCloseTo(flat, 9);
        const house = three.getObjectByName('camp-3d-house')!;
        expect(house.position.y).toBeCloseTo(options.field.heightAt(144, 136), 9);
        scene.dispose();
    });

    it('orbits a pivot at the ground\'s height under the leader', async () => {
        const { scene, options } = build();
        await run(scene, 1);
        const field = options.field;
        const pivotY = field.heightAt(28, 300) + CAMP_3D.view.pivotRise;
        expect(scene.cameraState().y).toBeCloseTo(pivotY + STAGE_SET_CAMERA.startDistance * Math.cos(STAGE_SET_CAMERA.pitch), 6);
        scene.dispose();
    });
});

describe('Camp3dScene — draw-call budget and quality', () => {
    it('keeps the budget: terrain 1 + house ≤ houseCalls + one a yard piece + one an actor + sceneryCalls', async () => {
        const { scene, three } = build();
        await run(scene);
        const pieces = scene.counts().pieces;
        const actors = scene.counts().actorsShown;
        expect([pieces, actors]).toEqual([16, 3]);
        const budget = 1 + CAMP_3D.houseCalls + pieces + actors + CAMP_3D.sceneryCalls;
        const full = drawCalls(three);
        expect(full).toBeGreaterThanOrEqual(1 + pieces + actors);
        expect(full).toBeLessThanOrEqual(budget);
        // Light drops the contact shadows' one draw, and nothing else.
        scene.setQuality('light');
        expect(drawCalls(three)).toBe(full - 1);
        scene.dispose();
    });

    it('keeps the shadow-casting count off the budget: thirty-six shadowed pieces still cost one shadow draw', async () => {
        const many: RoomLayout = {
            id: EXTERIOR_ID, w: 6, h: 6,
            placed: Array.from({ length: 36 }, (_, n) => item(CARD.id, n % 6, Math.floor(n / 6))),
        };
        const { scene, three } = build({ yard: many });
        await run(scene);
        expect(scene.counts().shadows).toBe(36);
        expect(drawCalls(three)).toBeLessThanOrEqual(1 + CAMP_3D.houseCalls + 36 + 3 + CAMP_3D.sceneryCalls);
        scene.dispose();
    });

    it('Full caps the pixel ratio at 2 with contact shadows; Light at 1 without; the shadow map is off at both', async () => {
        const { scene, three } = build();
        await run(scene, 1);
        const shadows = three.getObjectByName('camp-3d-shadows')!;
        const gpu = HeadlessCamp3dScene.gpu;
        scene.resize(1920, 1080, 3);
        expect(scene.currentQuality).toBe('full');
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(CAMP_3D.quality.full.maxDevicePixelRatio);
        expect(CAMP_3D.quality.full.maxDevicePixelRatio).toBe(2);
        expect(shadows.visible).toBe(true);
        expect(gpu.shadowMap.enabled).toBe(false);

        scene.setQuality('light');
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(CAMP_3D.quality.light.maxDevicePixelRatio);
        expect(CAMP_3D.quality.light.maxDevicePixelRatio).toBe(1);
        expect(shadows.visible).toBe(false);
        expect(gpu.shadowMap.enabled).toBe(false);

        scene.setQuality('full');
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
        expect(shadows.visible).toBe(true);
        expect(gpu.shadowMap.enabled).toBe(false);
        scene.dispose();
    });

    it('starts at Light without contact shadows when told to', () => {
        const { scene, three } = build({ quality: 'light' });
        scene.resize(800, 600, 2);
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(1);
        expect(three.getObjectByName('camp-3d-shadows')!.visible).toBe(false);
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(false);
        scene.dispose();
    });
});
