import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GRAPHICS } from '../../../../shared/config/graphics.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset, type GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { home3dShell } from '../shared/home-3d-layout';
import type * as StagePostChunk from '../../../../shared/lib/three/stage-post';
import type { StagePost, StagePostOptions } from '../../../../shared/lib/three/stage-post';
import { Home3dScene, home3dKeyShadowFrame, home3dPostWanted, type Home3dDressing, type Home3dSceneOptions } from './home-3d-scene';

/**
 * The home room on Settings → Video's presets (the camp's,
 * `GraphicsSettingsService`): the pixel ratio, the key light's shadow map
 * and the post chain, each applied live by `setGraphics`.
 */

const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('home3dKeyShadowFrame', () => {
    it.each([[0.62, 1, 0.5], [-1, 0.85, 0.3], [0, 1, 0.01]])('holds the whole room inside the shadow camera, whichever way the set lights it from (%f, %f, %f)', (...from) => {
        for (const layout of [ROOM, { id: 'main', w: 14, h: 10, placed: [] }]) {
            const shell = home3dShell(layout);
            const frame = home3dKeyShadowFrame(shell);
            expect(frame.near).toBeGreaterThan(0);
            // Every corner of the floor, at the floor and at the wall's top, lands inside the shadow camera.
            const camera = new THREE.OrthographicCamera(-frame.halfExtent, frame.halfExtent, frame.halfExtent, -frame.halfExtent, frame.near, frame.far);
            camera.position.set(...from).normalize().multiplyScalar(frame.distance).add(new THREE.Vector3(frame.target.x, frame.target.y, frame.target.z));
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
}

/** A set of one object. */
function setOf(object: THREE.Object3D, extra: Partial<Home3dDressing> = {}): Home3dDressing {
    const group = new THREE.Group();
    group.add(object);
    return { group, actorScale: 1, bodyClearance: 0.3, raised: new Map(), tintAt: (_x, _y, _z, out) => out.set(0xffffff), outlined: () => [], hiddenFromAo: () => [], ...extra };
}

describe('Home3dScene — Settings → Video, live', () => {
    const scenes: Home3dScene[] = [];
    afterEach(() => {
        for (const scene of scenes.splice(0)) scene.dispose();
        vi.restoreAllMocks();
        GraphicsScene.gpu = 'NVIDIA GeForce RTX 4070';
    });

    function make(extra: Partial<Home3dSceneOptions> = {}): GraphicsScene {
        const scene = new GraphicsScene(document.createElement('canvas'), ROOM, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }), targetX: () => 0, targetZ: () => 0 },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            ...extra,
        });
        scenes.push(scene);
        return scene;
    }

    it("opens at the row the context's GPU is read for: its shadow map and its pixel ratio", () => {
        GraphicsScene.gpu = 'Google SwiftShader';
        const told = vi.fn((_gpu: string): GraphicsSettings => graphicsPreset('software'));
        const scene = make({ graphics: told });
        expect(told).toHaveBeenCalledExactlyOnceWith('Google SwiftShader');
        expect(scene.graphicsState()).toEqual({ shadowMapSize: 0 });
        expect(scene.gl.shadowMap).toMatchObject({ enabled: false, type: THREE.PCFShadowMap, autoUpdate: false });
        scene.resize(960, 540, 2);
        // The software row's render scale, 0.75, over the device's 2, in a window small enough for its `maxPixels`.
        expect(scene.gl.pixelRatio).toBeCloseTo(1.5, 6);
        // A desktop's window is past it: no more pixels are drawn, whatever its size.
        scene.resize(1920, 919, 1);
        expect(1920 * 919 * scene.gl.pixelRatio ** 2).toBeCloseTo(GRAPHICS.presets.software.maxPixels, 3);
    });

    it('moves the pixel ratio with the preset and the cap, with no new size', () => {
        const scene = make({ graphics: graphicsPreset('high') });
        scene.resize(1920, 1080, 3);
        expect(scene.gl.pixelRatio).toBe(2);
        scene.setGraphics(graphicsPreset('ultra'));
        expect(scene.gl.pixelRatio).toBe(3);
        const capped = make({ graphics: graphicsPreset('ultra'), limits: { ...DEFAULT_GRAPHICS_LIMITS, devicePixelRatioCap: 1 } });
        capped.resize(1920, 1080, 3);
        expect(capped.gl.pixelRatio).toBe(1.5);
        capped.setGraphics(graphicsPreset('low'));
        expect(capped.gl.pixelRatio).toBeCloseTo(0.75, 6);
    });

    it("turns the key light's shadow map on, resizes it and turns it off, recompiling once each time", () => {
        const scene = make({ graphics: graphicsPreset('low') });
        const floor = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
        scene.dress(setOf(floor));
        const version = () => floor.material.version;
        expect(scene.keyLight.castShadow).toBe(false);

        let seen = version();
        scene.setGraphics(graphicsPreset('medium'));
        expect(scene.gl.shadowMap.enabled).toBe(true);
        expect(scene.keyLight.castShadow).toBe(true);
        expect(scene.graphicsState().shadowMapSize).toBe(graphicsPreset('medium').shadowMapSize);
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
    });

    it('aims the key at the room it draws', () => {
        const scene = make();
        const frame = home3dKeyShadowFrame(home3dShell(ROOM));
        expect(scene.keyLight.target.position.toArray()).toEqual([frame.target.x, frame.target.y, frame.target.z]);
        expect(scene.keyLight.shadow.camera.right).toBe(frame.halfExtent);
        const bigger: RoomLayout = { id: 'main', w: 14, h: 10, placed: [] };
        scene.showRoom(bigger);
        expect(scene.keyLight.shadow.camera.right).toBe(home3dKeyShadowFrame(home3dShell(bigger)).halfExtent);
    });

    it('does nothing once disposed', () => {
        const scene = make();
        scene.dispose();
        scene.setGraphics(graphicsPreset('ultra'));
        expect(scene.currentGraphics).toEqual(graphicsPreset('high'));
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
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }), targetX: () => 0, targetZ: () => 0 },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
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


    it('hides what the set names from the AO pass, and draws what it names over the output', async () => {
        const chain = fakeChain();
        const scene = make(graphicsPreset('high'), { loadPost: chain.loadPost });
        const glass = new THREE.Object3D();
        const marks = new THREE.Object3D();
        scene.dress(setOf(new THREE.Object3D(), { hiddenFromAo: () => [glass], afterOutput: () => [marks] }));
        await scene.postReady();
        const [{ hiddenFromAo, afterOutput }] = chain.built;
        expect(hiddenFromAo()).toContain(glass);
        const after = afterOutput!();
        // The residents' contact shadows sit the chain out with them.
        expect(after.map(object => object.name)).toContain('home-3d-actor-shadows-group');
        expect(after).toContain(marks);
        expect(hiddenFromAo().filter(object => after.includes(object))).toEqual([]);
    });
});
