import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GRAPHICS } from '../../../../shared/config/graphics.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset, type GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { MODEL_FILE, PmdModelLibrary } from '../../../../shared/lib/three/pmd-model-library';
import { home3dModelSpots } from './home-3d-models';
import { home3dPieces, home3dShell } from './home-3d-layout';
import { Home3dRoom, type Home3dModelSource } from './home-3d-room';
import { home3dWindowLight } from './home-3d-diorama';
import type * as StagePostChunk from '../../../../shared/lib/three/stage-post';
import type { StagePost, StagePostOptions } from '../../../../shared/lib/three/stage-post';
import { Home3dScene, home3dKeyFrom, home3dKeyShadowFrame, home3dPostWanted, home3dQualityOf, type Home3dSceneOptions } from './home-3d-scene';

/**
 * The home room on Settings → Video's presets (the camp's,
 * `GraphicsSettingsService`): the pixel ratio and its cap, the key light's
 * shadow map and the models' tier, each applied live by `setGraphics` /
 * `setLimits` with no rebuild of the room.
 */

const bed: PlacedItem = { instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [bed] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** A model as the library hands one out: a clone carrying its file's URL. */
function modelOf(file: string): THREE.Object3D {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial());
    mesh.userData[MODEL_FILE] = file;
    return mesh;
}

function buildRoom(): Home3dRoom {
    return new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: () => null,
    }, { load: () => Promise.reject(new Error('no art in this spec')) });
}

describe('Home3dRoom — models swapped in place, and the shadow map', () => {
    it('keeps a model standing until its reload lands, then stands the new file in its place', async () => {
        const room = buildRoom();
        try {
            room.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(modelOf('bed@desktop')) });
            await settle();
            const before = room.group.getObjectByName('home-3d-model:bed-1')!;
            expect(room.modelObjects().map(model => model.userData[MODEL_FILE])).toEqual(['bed@desktop']);

            let land!: (model: THREE.Object3D) => void;
            const reload = room.reloadModels({ load: () => new Promise(resolve => { land = resolve; }) });
            await settle();
            // The old tier stands while the new one is on its way.
            expect(before.parent).toBe(room.group);
            expect(room.modelled()).toEqual(['bed-1']);
            land(modelOf('bed@phone'));
            await reload;
            const after = room.group.getObjectByName('home-3d-model:bed-1')!;
            expect(after).not.toBe(before);
            expect(before.parent).toBeNull();
            expect(room.group.children.filter(child => child.name === 'home-3d-model:bed-1')).toHaveLength(1);
            expect(room.modelObjects().map(model => model.userData[MODEL_FILE])).toEqual(['bed@phone']);
            expect(room.modelled()).toEqual(['bed-1']);
        } finally {
            room.dispose();
        }
    });

    it('keeps what stands when a reload hands back nothing or the same file, and lets only the latest ask stand', async () => {
        const room = buildRoom();
        try {
            room.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(modelOf('bed.glb')) });
            await settle();
            const standing = room.group.getObjectByName('home-3d-model:bed-1')!;
            await room.reloadModels({ load: () => Promise.resolve(null) });
            await room.reloadModels({ load: () => Promise.resolve(modelOf('bed.glb')) });
            expect(room.group.getObjectByName('home-3d-model:bed-1')).toBe(standing);

            // Two reloads in flight (Low, then Ultra): the second's answer stands, whatever lands last.
            const pending: ((model: THREE.Object3D) => void)[] = [];
            const slow: Home3dModelSource = { load: () => new Promise(resolve => pending.push(resolve)) };
            const first = room.reloadModels(slow);
            const second = room.reloadModels(slow);
            pending[1](modelOf('bed@high'));
            await second;
            pending[0](modelOf('bed@phone'));
            await first;
            expect(room.modelObjects().map(model => model.userData[MODEL_FILE])).toEqual(['bed@high']);
        } finally {
            room.dispose();
        }
    });

    it('casts and takes the shadow on the models, takes it on the floor and walls, and casts none from the walls', async () => {
        const room = buildRoom();
        try {
            room.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(modelOf('bed.glb')) });
            await settle();
            const meshes: THREE.Mesh[] = [];
            room.group.getObjectByName('home-3d-model:bed-1')!.traverse(node => {
                if ((node as THREE.Mesh).isMesh) meshes.push(node as THREE.Mesh);
            });
            expect(meshes.length).toBeGreaterThan(0);
            for (const mesh of meshes) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
            for (const name of ['home-3d-floor', 'home-3d-back-wall', 'home-3d-left-wall']) {
                const surface = room.group.getObjectByName(name)!;
                expect([name, surface.receiveShadow, surface.castShadow]).toEqual([name, true, false]);
            }
            // The blobs stay under a shadow map, fainter, and come back whole without one.
            expect(room.shadowOpacity).toBe(HOME_3D.shadowAlpha);
            room.setShadowMapped(true);
            expect(room.shadowOpacity).toBeCloseTo(HOME_3D.shadowAlpha * HOME_3D.contactShadow.underShadowMap, 6);
            room.setShadowMapped(false);
            expect(room.shadowOpacity).toBe(HOME_3D.shadowAlpha);
        } finally {
            room.dispose();
        }
    });
});

describe('home3dKeyShadowFrame', () => {
    it('keeps the key on its direction and holds the whole room inside the shadow camera', () => {
        for (const layout of [ROOM, { id: 'main', w: 14, h: 10, placed: [] }, { id: 'yard', w: 20, h: 12, placed: [] }]) {
            const shell = home3dShell(layout);
            const frame = home3dKeyShadowFrame(shell);
            const { keyPosition } = HOME_3D.lighting;
            const toKey = new THREE.Vector3(frame.position.x - frame.target.x, frame.position.y - frame.target.y, frame.position.z - frame.target.z);
            // A room's key comes the window's way; the yard, with no window, keeps the sun's.
            const along = shell.outdoors ? new THREE.Vector3(keyPosition.x, keyPosition.y, keyPosition.z).normalize() : home3dWindowLight(shell).toward;
            expect(home3dKeyFrom(shell).dot(along)).toBeCloseTo(1, 9);
            expect(toKey.normalize().dot(along)).toBeCloseTo(1, 9);
            expect(frame.near).toBeGreaterThan(0);
            // Every corner of the floor, at the floor and at the wall's top, lands inside the shadow camera.
            const camera = new THREE.OrthographicCamera(-frame.halfExtent, frame.halfExtent, frame.halfExtent, -frame.halfExtent, frame.near, frame.far);
            camera.position.set(frame.position.x, frame.position.y, frame.position.z);
            camera.lookAt(frame.target.x, frame.target.y, frame.target.z);
            camera.updateMatrixWorld();
            camera.updateProjectionMatrix();
            const { floor } = shell;
            for (const x of [floor.x - floor.w / 2, floor.x + floor.w / 2])
                for (const z of [floor.z - floor.d / 2, floor.z + floor.d / 2])
                    for (const y of [0, shell.faceHeight]) {
                        const at = new THREE.Vector3(x, y, z).project(camera);
                        expect(Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z))).toBeLessThan(1);
                    }
        }
    });
});

/** The renderer the stage asks of, recorded: the pixel ratio, the shadow map and the GPU string its context tells. */
function fakeRenderer(gpu: string) {
    return {
        pixelRatio: 1,
        render: vi.fn(),
        getPixelRatio() { return this.pixelRatio; },
        dispose: () => undefined,
        forceContextLoss: () => undefined,
        renderLists: { dispose: () => undefined },
        setPixelRatio(ratio: number) { this.pixelRatio = ratio; },
        setSize: () => undefined,
        getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
        info: { render: { calls: 0 } },
        shadowMap: { enabled: false, type: THREE.BasicShadowMap as THREE.ShadowMapType },
        getContext: () => ({
            getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
            getParameter: () => gpu,
        }),
    };
}

type FakeRenderer = ReturnType<typeof fakeRenderer>;

class GraphicsScene extends Home3dScene {
    static gpu = 'NVIDIA GeForce RTX 4070';
    protected override createRenderer(): THREE.WebGLRenderer {
        return fakeRenderer(GraphicsScene.gpu) as unknown as THREE.WebGLRenderer;
    }

    get gl(): FakeRenderer {
        return (this as unknown as { stage: { renderer: FakeRenderer } }).stage.renderer;
    }

    get keyLight(): THREE.DirectionalLight {
        return (this as unknown as { key: THREE.DirectionalLight }).key;
    }

    get roomNow(): Home3dRoom {
        return (this as unknown as { room: Home3dRoom }).room;
    }
}

describe('Home3dScene — Settings → Video, live', () => {
    const scenes: Home3dScene[] = [];
    afterEach(() => {
        for (const scene of scenes.splice(0)) scene.dispose();
        vi.restoreAllMocks();
        GraphicsScene.gpu = 'NVIDIA GeForce RTX 4070';
    });

    /** The library's `load`, answered with a clone tagged by the tier it was asked at. */
    function tieredLoads() {
        return vi.spyOn(PmdModelLibrary.prototype, 'load').mockImplementation(function (this: PmdModelLibrary, id: string) {
            return Promise.resolve(modelOf(`${id}@${this.currentTier}`));
        });
    }

    function make(extra: Partial<Home3dSceneOptions> = {}): GraphicsScene {
        const scene = new GraphicsScene(document.createElement('canvas'), ROOM, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
            models: { registry: {} },
            ...extra,
        });
        scenes.push(scene);
        return scene;
    }

    it("opens at the row the context's GPU is read for: its tier, its shadow map and its pixel ratio", async () => {
        tieredLoads();
        GraphicsScene.gpu = 'Google SwiftShader';
        const told = vi.fn((_gpu: string): GraphicsSettings => graphicsPreset('software'));
        const scene = make({ graphics: told });
        expect(told).toHaveBeenCalledExactlyOnceWith('Google SwiftShader');
        expect(scene.graphicsState()).toEqual({
            quality: 'light', modelTier: 'phone', shadowMapSize: 0, devicePixelRatioCap: DEFAULT_GRAPHICS_LIMITS.devicePixelRatioCap,
        });
        expect(scene.gl.shadowMap).toMatchObject({ enabled: false, type: THREE.PCFShadowMap, autoUpdate: false });
        scene.resize(960, 540, 2);
        // The software row's render scale, 0.75, over the device's 2, in a window small enough for its `maxPixels`.
        expect(scene.gl.pixelRatio).toBeCloseTo(1.5, 6);
        // A desktop's window is past it: no more pixels are drawn, whatever its size.
        scene.resize(1920, 919, 1);
        expect(1920 * 919 * scene.gl.pixelRatio ** 2).toBeCloseTo(GRAPHICS.presets.software.maxPixels, 3);
        await settle();
        expect(scene.roomNow.modelObjects().map(model => model.userData[MODEL_FILE])).toEqual(['bed@phone']);
    });

    it('moves the pixel ratio with the preset and the cap, with no new size', () => {
        const scene = make({ graphics: graphicsPreset('high') });
        scene.resize(1920, 1080, 3);
        expect(scene.gl.pixelRatio).toBe(2);
        scene.setGraphics(graphicsPreset('ultra'));
        expect(scene.gl.pixelRatio).toBe(3);
        scene.setLimits({ ...DEFAULT_GRAPHICS_LIMITS, devicePixelRatioCap: 1 });
        expect(scene.gl.pixelRatio).toBe(1.5);
        scene.setGraphics(graphicsPreset('low'));
        expect(scene.gl.pixelRatio).toBeCloseTo(0.75, 6);
        expect(scene.currentLimits.devicePixelRatioCap).toBe(1);
    });

    it("turns the key light's shadow map on, resizes it and turns it off, recompiling once each time", () => {
        const scene = make({ graphics: graphicsPreset('low') });
        const floor = scene.roomNow.group.getObjectByName('home-3d-floor') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        const version = () => floor.material.version;
        expect(scene.keyLight.castShadow).toBe(false);
        expect(scene.roomNow.shadowOpacity).toBe(HOME_3D.shadowAlpha);

        let seen = version();
        scene.setGraphics(graphicsPreset('medium'));
        expect(scene.gl.shadowMap.enabled).toBe(true);
        expect(scene.keyLight.castShadow).toBe(true);
        expect(scene.graphicsState().shadowMapSize).toBe(graphicsPreset('medium').shadowMapSize);
        expect(scene.roomNow.shadowOpacity).toBeCloseTo(HOME_3D.shadowAlpha * HOME_3D.contactShadow.underShadowMap, 6);
        expect(version()).toBeGreaterThan(seen);

        seen = version();
        scene.setGraphics(graphicsPreset('ultra'));
        expect(scene.keyLight.shadow.mapSize.toArray()).toEqual([4096, 4096]);
        expect(version()).toBeGreaterThan(seen);

        // The same row again recompiles nothing.
        seen = version();
        scene.setGraphics(graphicsPreset('ultra'));
        expect(version()).toBe(seen);

        scene.setGraphics(graphicsPreset('low'));
        expect(scene.gl.shadowMap.enabled).toBe(false);
        expect(scene.keyLight.castShadow).toBe(false);
        expect(scene.graphicsState().shadowMapSize).toBe(0);
        expect(scene.roomNow.shadowOpacity).toBe(HOME_3D.shadowAlpha);
    });

    it('aims the key at the room it draws, keeping its direction', () => {
        const scene = make();
        const frame = home3dKeyShadowFrame(home3dShell(ROOM));
        expect(scene.keyLight.target.position.toArray()).toEqual([frame.target.x, frame.target.y, frame.target.z]);
        expect(scene.keyLight.shadow.camera.right).toBe(frame.halfExtent);
        const bigger: RoomLayout = { id: 'main', w: 14, h: 10, placed: [] };
        scene.showRoom(bigger, { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null }, 'bigger');
        expect(scene.keyLight.shadow.camera.right).toBe(home3dKeyShadowFrame(home3dShell(bigger)).halfExtent);
    });

    it('swaps the models to a new tier in place, then frees the files nothing stands as', async () => {
        tieredLoads();
        const release = vi.spyOn(PmdModelLibrary.prototype, 'releaseUnused');
        const scene = make({ graphics: graphicsPreset('high') });
        await settle();
        const files = () => scene.roomNow.modelObjects().map(model => model.userData[MODEL_FILE]);
        expect(files()).toEqual(['bed@desktop']);
        const room = scene.roomNow;

        scene.setGraphics(graphicsPreset('medium'));
        expect(scene.graphicsState()).toMatchObject({ quality: 'light', modelTier: 'phone' });
        await settle();
        // The same room, its model asked for again and standing at the new tier.
        expect(scene.roomNow).toBe(room);
        expect(files()).toEqual(['bed@phone']);
        expect(release).toHaveBeenCalledOnce();
        expect([...release.mock.calls[0][0]].map(model => model.userData[MODEL_FILE])).toEqual(['bed@phone']);

        // A row with the same tier asks for nothing.
        scene.setGraphics(graphicsPreset('low'));
        await settle();
        expect(release).toHaveBeenCalledOnce();
        expect(home3dQualityOf(graphicsPreset('low'))).toBe('light');
    });

    it('does nothing once disposed', () => {
        const scene = make();
        scene.dispose();
        scene.setGraphics(graphicsPreset('ultra'));
        scene.setLimits({ ...DEFAULT_GRAPHICS_LIMITS, devicePixelRatioCap: 1 });
        expect(scene.currentGraphics).toEqual(graphicsPreset('high'));
        expect(scene.currentLimits).toEqual(DEFAULT_GRAPHICS_LIMITS);
    });
});

describe('Home3dScene — the post chain (GTAO and bloom) where the setting wants AO', () => {
    const scenes: Home3dScene[] = [];
    afterEach(() => {
        for (const scene of scenes.splice(0)) scene.dispose();
        vi.restoreAllMocks();
    });

    /** A chain that records what it is asked: built with, set to, sized at, drawn and freed. */
    function fakeChain() {
        const post = { setSize: vi.fn(), setEffects: vi.fn(), render: vi.fn(), dispose: vi.fn() } satisfies StagePost;
        const built: StagePostOptions[] = [];
        const createStagePost = vi.fn((_renderer: unknown, _scene: unknown, _camera: unknown, options: StagePostOptions) => {
            built.push(options);
            return Promise.resolve(post);
        });
        const loadPost = vi.fn(() => Promise.resolve({ createStagePost } as unknown as typeof StagePostChunk));
        return { post, built, createStagePost, loadPost };
    }

    function make(graphics: GraphicsSettings, extra: Partial<Home3dSceneOptions> = {}): GraphicsScene {
        const scene = new GraphicsScene(document.createElement('canvas'), ROOM, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
            graphics,
            ...extra,
        });
        scenes.push(scene);
        return scene;
    }

    /** One frame's render, as the stage hands it over after the draw. */
    const renderFrame = (scene: Home3dScene) => (scene as unknown as { render(dt: number): void }).render(0.016);

    it('wants the chain where the setting wants AO: High and Ultra, never Low, Medium or the software row', () => {
        expect((['software', 'low', 'medium', 'high', 'ultra'] as const).map(preset => home3dPostWanted(graphicsPreset(preset)))).toEqual([false, false, false, true, true]);
        // A Custom row with AO alone wants it; bloom alone does not.
        expect(home3dPostWanted({ ambientOcclusion: true, bloom: false })).toBe(true);
        expect(home3dPostWanted({ ambientOcclusion: false, bloom: true })).toBe(false);
    });

    it('asks for the chain at the first draw at High, builds it at the room\'s numbers, and draws through it once it lands', async () => {
        const chain = fakeChain();
        const scene = make(graphicsPreset('high'), { loadPost: chain.loadPost });
        // Nothing fetched before a frame is drawn.
        expect(chain.loadPost).not.toHaveBeenCalled();
        scene.resize(1280, 720, 1);
        renderFrame(scene);
        expect(chain.loadPost).toHaveBeenCalledOnce();
        // Until it lands the room draws straight.
        expect(scene.gl.render).toHaveBeenCalledOnce();
        await settle();
        expect(chain.built).toHaveLength(1);
        expect(chain.built[0].numbers).toBe(HOME_3D.post);
        expect(chain.post.setEffects).toHaveBeenLastCalledWith(graphicsPreset('high'));
        expect(chain.post.setSize).toHaveBeenLastCalledWith(1280, 720, 1);
        renderFrame(scene);
        renderFrame(scene);
        expect(chain.post.render).toHaveBeenCalledTimes(2);
        expect(scene.gl.render).toHaveBeenCalledOnce();
        expect(chain.loadPost).toHaveBeenCalledOnce();
    });

    it('draws straight at High and Ultra, asking once, when the chain answers that the GPU has no half-float targets (iOS audit A4)', async () => {
        const chain = fakeChain();
        chain.createStagePost.mockResolvedValue(null as unknown as typeof chain.post);
        const scene = make(graphicsPreset('high'), { loadPost: chain.loadPost });
        renderFrame(scene);
        await settle();
        scene.setGraphics(graphicsPreset('ultra'));
        renderFrame(scene);
        await settle();
        expect(chain.createStagePost).toHaveBeenCalledOnce();
        expect(scene.gl.render).toHaveBeenCalledTimes(2);
        expect(chain.post.render).not.toHaveBeenCalled();
    });

    it('never fetches it at Low or Medium, and draws straight there', () => {
        for (const preset of ['low', 'medium'] as const) {
            const chain = fakeChain();
            const scene = make(graphicsPreset(preset), { loadPost: chain.loadPost });
            renderFrame(scene);
            renderFrame(scene);
            expect(chain.loadPost).not.toHaveBeenCalled();
            expect(scene.gl.render).toHaveBeenCalledTimes(2);
        }
    });

    it('follows the setting live: straight at Low, back through the chain at Ultra, sized at each new pixel ratio', async () => {
        const chain = fakeChain();
        const scene = make(graphicsPreset('low'), { loadPost: chain.loadPost });
        scene.resize(1280, 720, 2);
        renderFrame(scene);
        expect(chain.loadPost).not.toHaveBeenCalled();
        scene.setGraphics(graphicsPreset('high'));
        expect(chain.loadPost).toHaveBeenCalledOnce();
        await settle();
        expect(chain.post.setSize).toHaveBeenLastCalledWith(640, 360, 2);
        scene.setGraphics(graphicsPreset('low'));
        scene.gl.render.mockClear();
        renderFrame(scene);
        expect(scene.gl.render).toHaveBeenCalledOnce();
        expect(chain.post.render).not.toHaveBeenCalled();
        scene.setGraphics(graphicsPreset('ultra'));
        // Ultra's render scale, 1.5, over the device's 2 under the default cap.
        expect(chain.post.setSize).toHaveBeenLastCalledWith(640, 360, scene.gl.pixelRatio);
        expect(chain.post.setEffects).toHaveBeenLastCalledWith(graphicsPreset('ultra'));
        renderFrame(scene);
        expect(chain.post.render).toHaveBeenCalledOnce();
        expect(chain.loadPost).toHaveBeenCalledOnce();
    });

    it('draws straight at every preset with no loader, and frees the chain with the room, even one that lands after', async () => {
        const plain = make(graphicsPreset('ultra'));
        renderFrame(plain);
        expect(plain.gl.render).toHaveBeenCalledOnce();

        const chain = fakeChain();
        const scene = make(graphicsPreset('high'), { loadPost: chain.loadPost });
        renderFrame(scene);
        await settle();
        scene.dispose();
        expect(chain.post.dispose).toHaveBeenCalledOnce();

        const late = fakeChain();
        const leaving = make(graphicsPreset('high'), { loadPost: late.loadPost });
        renderFrame(leaving);
        leaving.dispose();
        await settle();
        expect(late.post.dispose).toHaveBeenCalledOnce();
    });

    it('hides the cards, decals and billboards from the AO pass, and draws the blended layers and UI marks after the output', async () => {
        const card: PlacedItem = { instanceId: 'crate-1', furnitureId: 'crate', x: 4, y: 3, rot: 0, layer: 'object' };
        const chain = fakeChain();
        const scene = new GraphicsScene(document.createElement('canvas'), { ...ROOM, placed: [bed, card] }, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
            graphics: graphicsPreset('high'),
            loadPost: chain.loadPost,
        });
        scenes.push(scene);
        renderFrame(scene);
        await settle();
        const [{ hiddenFromAo, afterOutput }] = chain.built;
        const names = (objects: readonly THREE.Object3D[]) => objects.map(object => object.name);
        const room = scene.roomNow.group;
        const hidden = hiddenFromAo();
        // Every piece drawn as its picture (no box here), and the window's glass and caster.
        for (const mesh of scene.roomNow.cardMeshes()) expect(hidden).toContain(mesh);
        expect(names(hidden)).toEqual(expect.arrayContaining(['home-3d-window-glass', 'home-3d-window-caster']));
        const after = afterOutput!();
        expect(names(after)).toEqual(expect.arrayContaining(['home-3d-shaft', 'home-3d-sun-patch', 'home-3d-door-spill']));
        // The room's contact shadows and the cursor sit the chain out; none of them is also hidden from AO.
        const blobs = room.getObjectByName('home-3d-shadows')!;
        expect(after).toContain(blobs);
        expect(after).toContain((scene as unknown as { cursor: { group: THREE.Object3D } }).cursor.group);
        expect(hidden.filter(object => after.includes(object))).toEqual([]);
        // The floor and the walls take AO.
        for (const name of ['home-3d-floor', 'home-3d-back-wall', 'home-3d-left-wall']) {
            expect(hidden).not.toContain(room.getObjectByName(name));
            expect(after).not.toContain(room.getObjectByName(name));
        }
    });
});
