import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { ambientAtHour, homeStyleAmbient } from '../../../../shared/config/home/home-style.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import * as ObjectOutlineChunk from '../../../../shared/lib/three/object-outline-rings';
import type { PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
import type { Home3dRoomFrame } from '../../services/home-3d-frame';
import { Home3dScene, type Home3dDressing, type Home3dSceneOptions } from './home-3d-scene';

/**
 * The furnished rooms' renderer, headless: a fake GPU and a hand-turned frame
 * loop, everything else real. What a set looks like in it is
 * `pack-room-stage.spec.ts`; the video settings, `home-3d-graphics.spec.ts`.
 */

class HeadlessScene extends Home3dScene {
    /** Field initialisers run after `super()`, so the GPU spies live on the class, for a constructor that throws. */
    static readonly gpu = { dispose: vi.fn(), forceContextLoss: vi.fn() };

    protected override createRenderer(): THREE.WebGLRenderer {
        return {
            render: () => undefined,
            dispose: () => HeadlessScene.gpu.dispose(),
            forceContextLoss: () => HeadlessScene.gpu.forceContextLoss(),
            renderLists: { dispose: () => undefined },
            setPixelRatio: () => undefined,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            info: { render: { calls: 1 } },
        } as unknown as THREE.WebGLRenderer;
    }
}

interface Internals {
    stage: { scene: THREE.Scene; renderer: THREE.WebGLRenderer; viewport: THREE.Vector2 };
    camera: THREE.PerspectiveCamera;
    fill: THREE.HemisphereLight;
    sprites: { load(): Promise<unknown> };
    actors: { billboards(): { id: string; billboard: PmdBillboard }[] };
    sunShadowsLoading: Promise<void> | null;
    light(nowMs: number): void;
}
const inside = (scene: Home3dScene) => scene as unknown as Internals;

const ROOM: RoomLayout = { id: 'preview-room', w: 8, h: 6, placed: [] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const POSE = { az: 0, polar: 1, dist: 5 };
const camera = { step: () => POSE, targetX: () => 0, targetZ: () => 0 };

/** The page's next frame, and the scenes to free. */
let callbacks: FrameRequestCallback[] = [];
const scenes: Home3dScene[] = [];
beforeEach(() => {
    callbacks = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => callbacks.push(next));
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const scene of scenes.splice(0)) scene.dispose();
    vi.restoreAllMocks();
});
const tick = (ms: number) => callbacks.at(-1)!(ms);

function make(extra: Partial<Home3dSceneOptions> = {}, layout = ROOM): HeadlessScene {
    const scene = new HeadlessScene(document.createElement('canvas'), layout, {
        camera,
        resolveAssetUrl: path => path,
        onContextLost: vi.fn(),
        onFrameError: vi.fn(),
        ...extra,
    });
    scenes.push(scene);
    vi.spyOn(inside(scene).sprites, 'load').mockImplementation(async () => walkSheet());
    return scene;
}

/** A sheet with Idle and Walk, four frames of 6 ticks (100 ms) each, so a speed shows in the frame drawn. */
function walkSheet() {
    const anim = (name: string) => ({
        name, texture: new THREE.Texture(), imageSize: { w: 64, h: 128 }, frameSize: { w: 16, h: 16 },
        durations: [6, 6, 6, 6], feetTexels: 0,
        frames: new Map(Array.from({ length: 32 }, (_, n) => [`${n >> 2}_${n & 3}`, { x: (n & 3) * 16, y: (n >> 2) * 16, w: 16, h: 16 }])),
    });
    return { dexId: '0025', variantId: '0000', animations: new Map([['Idle', anim('Idle')], ['Walk', anim('Walk')]]) };
}

const BODY = { species: 'Pikachu', variant: {}, x: 3.5 * CELL_PX, y: 3.5 * CELL_PX, dir: 'right' as const, moving: true };
function frameOf(extra: Partial<Home3dRoomFrame> = {}, running = false): Home3dRoomFrame {
    return { roomId: ROOM.id, leader: { ...BODY, running, sitting: false }, ghosts: [{ ...BODY, id: 'mate' }], residents: [{ ...BODY, id: 'pal' }], ...extra };
}

function setOf(extra: Partial<Home3dDressing> = {}): Home3dDressing {
    return { group: new THREE.Group(), actorScale: 1, bodyClearance: 0.3, raised: new Map(), tintAt: (_x, _y, _z, out) => out.set(0xffffff), outlined: () => [], hiddenFromAo: () => [], ...extra };
}

const billboard = (scene: Home3dScene, id: string) => inside(scene).actors.billboards().find(entry => entry.id === id)!.billboard;

describe('Home3dScene — who is in the room', () => {
    it('reads the frame once a tick, and adds each billboard mesh once', async () => {
        const frame = vi.fn(() => frameOf());
        const scene = make({ frame });
        const add = vi.spyOn(inside(scene).stage.scene, 'add');
        scene.start();
        tick(16);
        await settle();
        for (let n = 2; n <= 12; n++) tick(16 * n);
        expect(frame).toHaveBeenCalledTimes(12);
        // Leader, ghost and resident: one load and one add each, however many frames.
        expect(inside(scene).sprites.load).toHaveBeenCalledTimes(3);
        const meshes = add.mock.calls.flat();
        expect(new Set(meshes).size).toBe(3);
        expect(meshes).toHaveLength(3);
        expect(scene.residentsShown()).toBe(1);
    });

    it('plays a running leader\'s Walk at the run\'s speed, and a walking leader\'s and a ghost\'s at 1', async () => {
        let running = true;
        const scene = make({ frame: () => frameOf({}, running) });
        scene.start();
        tick(16);
        await settle();
        tick(1000);
        const leader = billboard(scene, 'leader');
        const ghost = billboard(scene, 'peer:mate');
        expect(leader.role).toBe('Walk');
        expect(leader.playbackSpeed).toBe(BALANCE.walkerRunLegsTimeScale);
        expect(ghost.playbackSpeed).toBe(1);
        // The run's clock: 100 ms on the page is 100 × the time scale on the animation's.
        const from = leader.animationMs(1000);
        tick(1100);
        expect(leader.animationMs(1100) - from).toBeCloseTo(100 * BALANCE.walkerRunLegsTimeScale, 9);
        running = false;
        const at = leader.animationMs(1100);
        tick(1100);
        expect(leader.playbackSpeed).toBe(1);
        expect(leader.animationMs(1100)).toBeCloseTo(at, 9);
    });

    it('draws the walker as big as the floor under it says, all the way across the room\'s depth (owner 2026-12-21), at the set\'s scale', async () => {
        for (const actorScale of [1, 1.5]) {
            let row = 0.5;
            const scene = make({ frame: () => frameOf({ leader: { ...BODY, y: row * CELL_PX, running: false, sitting: false }, ghosts: [], residents: [] }) });
            scene.dress(setOf({ actorScale }));
            scene.resize(1280, 720, 1);
            scene.start();
            tick(16);
            await settle();
            const { camera: lens, stage } = inside(scene);
            const sizes: number[] = [];
            for (; row <= ROOM.h - 0.5; row += 0.25) {
                tick(1000 + row * 400);
                const forward = lens.getWorldDirection(new THREE.Vector3());
                const depth = new THREE.Vector3(0, 0, (row - ROOM.h / 2) * HOME_3D.cellWorld).sub(lens.position).dot(forward);
                const worldPerPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2)) / stage.viewport.y;
                sizes.push(billboard(scene, 'leader').pxPerTexel);
                expect(sizes.at(-1)! * worldPerPx).toBeCloseTo(HOME_3D.worldPerTexel * actorScale, 3);
            }
            // Bigger with every step nearer, never in a jump.
            for (let i = 1; i < sizes.length; i++) {
                expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
                expect(sizes[i] / sizes[i - 1]).toBeLessThan(1.08);
            }
        }
    });

    it('stands a body as high as the set says it sits', async () => {
        const scene = make({ frame: () => frameOf() });
        scene.dress(setOf({ raised: new Map([['leader', 0.5]]) }));
        scene.start();
        tick(16);
        await settle();
        tick(32);
        const y = (id: string) => (billboard(scene, id).mesh.material as THREE.ShaderMaterial).uniforms['uAnchor'].value.y as number;
        expect(y('leader') - y('peer:mate')).toBeCloseTo(0.5, 6);
    });
});

describe('Home3dScene — the camera', () => {
    it('looks where the owner says this frame, from the pose it gives', () => {
        const at = { x: 0, z: 0 };
        const order: string[] = [];
        const scene = make({
            camera: {
                step: () => { order.push('step'); at.x = 1.25; at.z = -0.5; return POSE; },
                targetX: () => { order.push('x'); return at.x; },
                targetZ: () => { order.push('z'); return at.z; },
            },
        });
        scene.start();
        tick(16);
        expect(order).toEqual(['step', 'x', 'z']);
        const { x, y, z } = scene.cameraState();
        expect([x, y, z]).toEqual([1.25, expect.closeTo(HOME_3D.pivotRise + POSE.dist * Math.cos(1), 9), expect.closeTo(-0.5 + POSE.dist * Math.sin(1), 9)]);
        const forward = inside(scene).camera.getWorldDirection(new THREE.Vector3());
        const toPivot = new THREE.Vector3(1.25, HOME_3D.pivotRise, -0.5).sub(inside(scene).camera.position).normalize();
        expect(forward.distanceTo(toPivot)).toBeLessThan(1e-9);
    });
});

describe('Home3dScene — the set', () => {
    it('stands the set, lights it after each reading of the hour, and takes it out again', async () => {
        const scene = make();
        const { stage } = inside(scene);
        const set = setOf({ backdrop: new THREE.Color(0x66adb8), light: vi.fn(), tone: vi.fn() });
        scene.dress(set);
        scene.showRoom({ ...ROOM, w: 12 });
        expect(set.group.parent).toBe(stage.scene);
        expect(stage.scene.background).toBe(set.backdrop);
        inside(scene).light(0);
        expect(set.light).toHaveBeenCalledOnce();
        // Not again until the clock is due, or the hour was moved.
        inside(scene).light(1);
        expect(set.light).toHaveBeenCalledOnce();
        scene.relight();
        inside(scene).light(2);
        expect(set.light).toHaveBeenCalledTimes(2);
        await inside(scene).sunShadowsLoading;
        expect(stage.scene.getObjectByName('home-3d-actor-sun-shadows')).toBeDefined();
        const next = setOf();
        scene.dress(next);
        expect([set.group.parent, next.group.parent]).toEqual([null, stage.scene]);
        scene.dress(null);
        expect(next.group.parent).toBeNull();
        expect(stage.scene.background).not.toBe(set.backdrop);
    });

    it('rings what the set says is rung, its chunk asked for at the first draw', async () => {
        const chair = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial());
        let rung: THREE.Object3D[] = [];
        const loadOutline = vi.fn(async () => ObjectOutlineChunk);
        const scene = make({ loadOutline });
        const set = setOf({ outlined: () => rung });
        set.group.add(chair);
        scene.dress(set);
        scene.start();
        expect(loadOutline).not.toHaveBeenCalled();
        tick(16);
        await scene.outlineSettled();
        tick(32);
        expect(scene.outlined().objects).toEqual([]);
        rung = [chair];
        tick(48);
        expect(scene.outlined().objects).toEqual([chair]);
        expect(scene.outlined().meshes.length).toBeGreaterThan(0);
        rung = [];
        tick(64);
        expect(scene.outlined().objects).toEqual([]);
        expect(loadOutline).toHaveBeenCalledOnce();
    });
});

describe('Home3dScene — the light before the set leans it', () => {
    const { indoor, moodMix } = HOME_3D.lighting;

    it('leans the row toward the house\'s ambient, the ground at its own share, so the sky over ground split holds', () => {
        const scene = make();
        const tint = ambientAtHour(homeStyleAmbient('house'), { tint: 0xffffff, nightStrength: 0, duskMix: 0 });
        const leaned = new THREE.Color(indoor.fillSky).lerp(new THREE.Color(tint.colour), Math.min(1, tint.alpha * moodMix));
        expect(scene.lighting().fillSky).toBe(leaned.getHex());
        const { fill } = inside(scene);
        const [sky, ground] = [new THREE.Color(indoor.fillSky), new THREE.Color(indoor.fillGround)];
        // Channel by channel, in linear light: the leaned ground over the leaned sky is the row's own share.
        for (const c of ['r', 'g', 'b'] as const) expect(fill.groundColor[c] / fill.color[c]).toBeCloseTo(ground[c] / sky[c], 9);
    });

    it('cools the key toward moonlight at night, and starts from the row again at each reading', () => {
        let night = 0;
        const scene = make({ outdoorLight: () => ({ tint: 0xffffff, nightStrength: night, duskMix: night }) });
        const day = scene.lighting();
        night = 1;
        inside(scene).light(10_000);
        const dayKey = new THREE.Color(day.key);
        const nightKey = new THREE.Color(scene.lighting().key);
        expect(nightKey.b - nightKey.r).toBeGreaterThan(dayKey.b - dayKey.r);
        expect(scene.lighting().grade.saturationOffset).not.toBe(0);
        night = 0;
        inside(scene).light(20_000);
        expect(scene.lighting()).toMatchObject({ key: day.key, fillSky: day.fillSky, fillGround: day.fillGround });
    });

    it('lights by the rig: one hemisphere fill and the key, no flat ambient, the graded curve at the row\'s exposure', () => {
        const scene = make();
        const { stage } = inside(scene);
        const lights = stage.scene.children.filter(node => (node as THREE.Light).isLight) as THREE.Light[];
        expect(lights.map(light => light.type).sort()).toEqual(['DirectionalLight', 'HemisphereLight']);
        expect(stage.renderer.toneMapping).toBe(THREE.CustomToneMapping);
        expect(scene.lighting().exposure).toBe(indoor.exposure);
    });
});

describe('Home3dScene — a failure never strands the renderer', () => {
    it('a frame that throws calls the failure hook once and asks for no further frame', () => {
        const failure = new Error('frame threw');
        let fail = false;
        const onFrameError = vi.fn();
        const scene = make({ camera: { ...camera, step: () => { if (fail) throw failure; return POSE; } }, onFrameError });
        scene.start();
        tick(16);
        expect(callbacks).toHaveLength(2);
        fail = true;
        expect(() => tick(32)).not.toThrow();
        expect(onFrameError).toHaveBeenCalledExactlyOnceWith(failure);
        expect(callbacks).toHaveLength(2);
        // The owner disposes, as the view's interrupt does; nothing is left running.
        HeadlessScene.gpu.dispose.mockClear();
        scene.dispose();
        expect(HeadlessScene.gpu.dispose).toHaveBeenCalledOnce();
    });

    it('a constructor that fails after the renderer exists disposes it and loses its context', () => {
        const failure = new Error('settings failed');
        HeadlessScene.gpu.dispose.mockClear();
        HeadlessScene.gpu.forceContextLoss.mockClear();
        const canvas = document.createElement('canvas');
        const listen = vi.spyOn(canvas, 'addEventListener');
        const unlisten = vi.spyOn(canvas, 'removeEventListener');
        expect(() => new HeadlessScene(canvas, ROOM, {
            camera,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            graphics: () => { throw failure; },
        })).toThrow(failure);
        expect(HeadlessScene.gpu.dispose).toHaveBeenCalledOnce();
        expect(HeadlessScene.gpu.forceContextLoss).toHaveBeenCalledOnce();
        // The stage listened for a lost context; the failure took it off again.
        expect(listen.mock.calls.map(([type, handler]) => [type, handler])).toEqual(unlisten.mock.calls.map(([type, handler]) => [type, handler]));
    });
});
