import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { SQUARE_V2_SCALE } from '../../../shared/config/square-painting.config';
import { PHASER_BLEND_MODES, TestEventEmitter } from '../../../../testing/phaser.mock';
import { SQUARE_DECOR_DEPTHS, decorDepth, decorPhaseFrame, parseSquareDecorManifest, sessionCloudDrift } from './square-decor';
import type { SquareDecorManifest } from './square-decor';
import { SQUARE_CLOUD_SHADOW_KEY, SquareDecorLayer, decorTextureKey } from './square-decor-layer';
import type { SquareDecorMountOptions } from './square-decor-layer';
import type { BakedTexture } from '../../../shared/lib/lighting/lighting-textures';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

const glowRelease = vi.fn();
const acquireGlow = () => ({
    ready: Promise.resolve({ texture: { key: 'lighting:glow' }, x: 0, y: 0, bytes: 0, destroy: () => undefined } as unknown as BakedTexture),
    release: glowRelease,
});

afterEach(() => {
    vi.restoreAllMocks();
    glowRelease.mockReset();
});

/**
 * The decor pass on a scene (owner 2026-10-20): what the manifest stands up,
 * where, at which phase, and what the lamps and the cloud do with the clock.
 * The rules themselves are `square-decor.spec.ts`; this holds the mount to
 * them, against a scene double that records every game object.
 */

class FakeObject {
    x: number;
    y: number;
    depth = 0;
    alpha = 1;
    visible = true;
    blendMode = 0;
    scale = 1;
    originX = 0.5;
    originY = 0.5;
    tilePositionX = 0;
    tilePositionY = 0;
    tileScale = 1;
    displayWidth = 0;
    destroyed = false;
    frame: { name: number | string };
    playing?: { key: string; startFrame?: number };

    constructor(readonly kind: string, x: number, y: number, readonly texture: string, frame: number | string = 0) {
        this.x = x;
        this.y = y;
        this.frame = { name: frame };
    }

    get anims(): { isPlaying: boolean } { return { isPlaying: !!this.playing }; }

    setOrigin(x: number, y = x): this { this.originX = x; this.originY = y; return this; }
    setScale(scale: number): this { this.scale = scale; return this; }
    setDepth(depth: number): this { this.depth = depth; return this; }
    setAlpha(alpha: number): this { this.alpha = alpha; return this; }
    setVisible(visible: boolean): this { this.visible = visible; return this; }
    setBlendMode(mode: number): this { this.blendMode = mode; return this; }
    setDisplaySize(width: number): this { this.displayWidth = width; return this; }
    setTileScale(scale: number): this { this.tileScale = scale; return this; }
    play(config: { key: string; startFrame?: number }): this { this.playing = config; return this; }
    destroy(): void { this.destroyed = true; }
}

function fakeScene(opts: { missing?: readonly string[] } = {}) {
    const textures = new Set<string>();
    const queued: { key: string; url: string; kind: string; config?: object }[] = [];
    const objects: FakeObject[] = [];
    const anims = new Map<string, object>();
    const events = new TestEventEmitter();
    const loadEvents = new TestEventEmitter();
    const load = {
        state: 0,
        list: { get size() { return queued.length; } },
        spritesheet: vi.fn((key: string, url: string, config: object) => { queued.push({ key, url, kind: 'sheet', config }); }),
        image: vi.fn((key: string, url: string) => { queued.push({ key, url, kind: 'image' }); }),
        once: (event: string, fn: () => void) => loadEvents.once(event, fn),
        off: (event: string, fn: () => void) => loadEvents.off(event, fn),
        start: () => {
            for (const file of queued.splice(0)) if (!opts.missing?.includes(file.key)) textures.add(file.key);
            queueMicrotask(() => loadEvents.emit('complete'));
        },
    };
    const add = (kind: string) => (x: number, y: number, ...rest: unknown[]) => {
        const texture = (kind === 'tileSprite' ? rest[2] : rest[0]) as string;
        const object = new FakeObject(kind, x, y, texture, kind === 'sprite' ? rest[1] as number : 0);
        objects.push(object);
        return object;
    };
    const scene = {
        textures: { exists: (key: string) => textures.has(key) },
        load,
        anims: {
            exists: (key: string) => anims.has(key),
            create: (config: { key: string }) => { anims.set(config.key, config); return config; },
            generateFrameNumbers: (key: string, range: { start: number; end: number }) =>
                Array.from({ length: range.end - range.start + 1 }, (_, index) => ({ key, frame: range.start + index })),
        },
        add: { sprite: add('sprite'), image: add('image'), tileSprite: add('tileSprite') },
        events,
        time: { now: 0 },
    };
    return { scene: scene as unknown as Phaser.Scene, queued, objects, anims, events, load, textures };
}

const MANIFEST: SquareDecorManifest = parseSquareDecorManifest({
    cell: 24,
    sprites: [
        { id: 'lamp-post', sheet: 'feature/hub-world/decor/lamp-post.png', frame: [24, 60], frames: 4, fps: 6, layer: 'below', anchor: [0.5, 1] },
        { id: 'flower-red', sheet: 'feature/hub-world/decor/flower-red.png', frame: [24, 24], frames: 6, fps: 4, layer: 'below', anchor: [0.5, 1] },
        { id: 'eave-lantern', sheet: 'feature/hub-world/decor/eave-lantern.png', frame: [12, 18], frames: 1, fps: 0, layer: 'above', anchor: [0.5, 0] },
        { id: 'unused', sheet: 'feature/hub-world/decor/unused.png', frame: [8, 8], frames: 1, fps: 0, layer: 'below' },
    ],
    placements: [
        { id: 'lamp-post', x: 600, y: 480 },
        { id: 'flower-red', x: 612, y: 500 },
        { id: 'flower-red', x: 636, y: 500 },
        { id: 'eave-lantern', x: 300, y: 200 },
    ],
}).manifest!;

function options(overrides: Partial<SquareDecorMountOptions> = {}) {
    let frame = { emissiveStrength: 0, nightStrength: 0 };
    const registerLighting = vi.fn();
    const onCloudMissing = vi.fn();
    const opts: SquareDecorMountOptions = {
        manifest: MANIFEST,
        layoutScale: SQUARE_V2_SCALE,
        worldWidth: 1416,
        worldHeight: 1056,
        url: path => `https://cdn.test/${path}`,
        cloudShadow: { key: SQUARE_CLOUD_SHADOW_KEY, url: 'https://cdn.test/feature/hub-world/square-v2-cloud-shadow.png' },
        reducedMotion: false,
        lightingFrame: () => frame,
        registerLighting,
        current: () => true,
        onCloudMissing,
        acquireGlow,
        ...overrides,
    };
    return { opts, registerLighting, onCloudMissing, light: (next: typeof frame) => { frame = next; } };
}

const ofKind = (objects: FakeObject[], kind: string) => objects.filter(object => object.kind === kind && !object.destroyed);

describe('SquareDecorLayer.mount: the manifest stood up', () => {
    it('loads each used sheet once as a strip, never one no placement names', async () => {
        const { scene, load } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        expect(load.spritesheet.mock.calls.map(call => call[0])).toEqual(
            ['lamp-post', 'flower-red', 'eave-lantern'].map(id => decorTextureKey({ id })));
        expect(load.spritesheet).toHaveBeenCalledWith(decorTextureKey({ id: 'lamp-post' }),
            'https://cdn.test/feature/hub-world/decor/lamp-post.png', { frameWidth: 24, frameHeight: 60, endFrame: 3 });
        expect(load.image).toHaveBeenCalledWith(SQUARE_CLOUD_SHADOW_KEY, 'https://cdn.test/feature/hub-world/square-v2-cloud-shadow.png');
    });

    it('places every placement at its native px, on its declared band, lit as an actor', async () => {
        const { scene, objects } = fakeScene();
        const { opts, registerLighting } = options();
        await SquareDecorLayer.mount(scene, opts);
        const sprites = ofKind(objects, 'sprite');
        expect(sprites.map(sprite => [sprite.x, sprite.y])).toEqual([[600, 480], [612, 500], [636, 500], [300, 200]]);
        for (const [index, placement] of MANIFEST.placements.entries()) {
            const def = MANIFEST.sprites.find(row => row.id === placement.id)!;
            expect(sprites[index].depth).toBe(decorDepth(def, placement, SQUARE_V2_SCALE));
            expect([sprites[index].originX, sprites[index].originY]).toEqual([def.anchorX, def.anchorY]);
            expect(sprites[index].scale).toBe(1);
        }
        expect(sprites[3].depth).toBe(SQUARE_DECOR_DEPTHS.above);
        expect(registerLighting).toHaveBeenCalledTimes(4);
    });

    it('loops each animated placement from its own phase, so two beds do not sway in lockstep', async () => {
        const { scene, objects, anims } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        const [lamp, bedA, bedB, lantern] = ofKind(objects, 'sprite');
        expect(lamp.playing).toEqual({ key: decorTextureKey({ id: 'lamp-post' }), startFrame: decorPhaseFrame(0, 4) });
        expect(bedA.playing?.startFrame).toBe(decorPhaseFrame(1, 6));
        expect(bedB.playing?.startFrame).toBe(decorPhaseFrame(2, 6));
        expect(bedA.playing?.startFrame).not.toBe(bedB.playing?.startFrame);
        // A one-frame sprite is a still.
        expect(lantern.playing).toBeUndefined();
        expect(anims.get(decorTextureKey({ id: 'flower-red' }))).toMatchObject({ frameRate: 4, repeat: -1 });
    });

    it('under reduced motion every placement holds its phase frame and the cloud stands still', async () => {
        const { scene, objects, events } = fakeScene();
        await SquareDecorLayer.mount(scene, options({ reducedMotion: true }).opts);
        const sprites = ofKind(objects, 'sprite');
        expect(sprites.every(sprite => !sprite.playing)).toBe(true);
        expect(sprites[1].frame.name).toBe(decorPhaseFrame(1, 6));
        events.emit('update', 1000, 1000);
        const [cloud] = ofKind(objects, 'tileSprite');
        expect([cloud.tilePositionX, cloud.tilePositionY]).toEqual([0, 0]);
    });

    it('a sheet that did not arrive costs its placements and nothing else', async () => {
        const { scene, objects } = fakeScene({ missing: [decorTextureKey({ id: 'flower-red' })] });
        const layer = await SquareDecorLayer.mount(scene, options().opts);
        expect(layer?.report().placements.map(row => row.id)).toEqual(['lamp-post', 'eave-lantern']);
        expect(ofKind(objects, 'sprite')).toHaveLength(2);
    });

    it('a visit that moved on while the loader worked gets nothing', async () => {
        const { scene, objects } = fakeScene();
        const layer = await SquareDecorLayer.mount(scene, options({ current: () => false }).opts);
        expect(layer).toBeNull();
        expect(objects).toHaveLength(0);
        expect(glowRelease).toHaveBeenCalled();
    });

    it('a second mount in the session reuses the textures it already holds', async () => {
        const { scene, load } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        load.spritesheet.mockClear();
        load.image.mockClear();
        await SquareDecorLayer.mount(scene, options().opts);
        expect(load.spritesheet).not.toHaveBeenCalled();
        expect(load.image).not.toHaveBeenCalled();
    });
});

describe('SquareDecorLayer: lamps with the day', () => {
    it('one additive glow per lamp, at its head, dark all day', async () => {
        const { scene, objects } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        const glows = ofKind(objects, 'image');
        // The lamp post and the eave lantern; the flowers do not glow.
        expect(glows).toHaveLength(2);
        expect(glows[0]).toMatchObject({ x: 600, y: 429, texture: 'lighting:glow', blendMode: PHASER_BLEND_MODES.ADD });
        expect(glows[0].displayWidth).toBe(48);
        expect(glows.every(glow => glow.alpha === 0 && !glow.visible)).toBe(true);
    });

    it('fades in with the evening and flickers inside ±5% at night', async () => {
        const { scene, objects, events } = fakeScene();
        const { opts, light } = options();
        await SquareDecorLayer.mount(scene, opts);
        const [glow] = ofKind(objects, 'image');
        light({ emissiveStrength: 0.5, nightStrength: 0 });
        events.emit('update', 0, 16);
        const half = glow.alpha;
        light({ emissiveStrength: 1, nightStrength: 1 });
        const seen: number[] = [];
        for (let ms = 0; ms < 2000; ms += 16) {
            events.emit('update', ms, 16);
            seen.push(glow.alpha);
        }
        const peak = BALANCE.squareDecor.lampGlowAlpha;
        expect(glow.visible).toBe(true);
        expect(half).toBeLessThan(Math.min(...seen));
        expect(Math.min(...seen)).toBeGreaterThanOrEqual(peak * 0.95 - 1e-9);
        expect(Math.max(...seen)).toBeLessThanOrEqual(peak * 1.05 + 1e-9);
        expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(peak * 0.05);
    });
});

describe('SquareDecorLayer: the cloud shadow', () => {
    it('covers the painting, multiplied, at 0.25 by day, between the standing things and the above layer', async () => {
        const { scene, objects } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        const [cloud] = ofKind(objects, 'tileSprite');
        expect(cloud).toMatchObject({
            x: 0, y: 0, originX: 0, originY: 0, texture: SQUARE_CLOUD_SHADOW_KEY,
            blendMode: PHASER_BLEND_MODES.MULTIPLY, depth: SQUARE_DECOR_DEPTHS.cloudShadow, alpha: 0.25,
        });
    });

    it('drifts with the session wind, at its pace', async () => {
        const { scene, objects, events } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        const [cloud] = ofKind(objects, 'tileSprite');
        events.emit('update', 1000, 1000);
        const drift = sessionCloudDrift();
        expect(cloud.tilePositionX).toBeCloseTo(-drift.vx);
        expect(cloud.tilePositionY).toBeCloseTo(-drift.vy);
    });

    it('is gone by night', async () => {
        const { scene, objects, events } = fakeScene();
        const { opts, light } = options();
        await SquareDecorLayer.mount(scene, opts);
        light({ emissiveStrength: 1, nightStrength: 1 });
        events.emit('update', 16, 16);
        const [cloud] = ofKind(objects, 'tileSprite');
        expect(cloud.alpha).toBe(0);
        expect(cloud.visible).toBe(false);
    });

    it('a cloud texture that 404ed says so, and the decor still mounts', async () => {
        const { scene, objects } = fakeScene({ missing: [SQUARE_CLOUD_SHADOW_KEY] });
        const { opts, onCloudMissing } = options();
        const layer = await SquareDecorLayer.mount(scene, opts);
        expect(onCloudMissing).toHaveBeenCalledOnce();
        expect(layer?.report().cloud).toBeNull();
        expect(ofKind(objects, 'sprite')).toHaveLength(4);
        expect(ofKind(objects, 'tileSprite')).toHaveLength(0);
    });

    it('no cloud asked for: none loaded, none drawn', async () => {
        const { scene, objects, load } = fakeScene();
        await SquareDecorLayer.mount(scene, options({ cloudShadow: null }).opts);
        expect(load.image).not.toHaveBeenCalled();
        expect(ofKind(objects, 'tileSprite')).toHaveLength(0);
    });
});

describe('SquareDecorLayer: teardown', () => {
    it('destroy takes every object down, stops ticking and returns the glow', async () => {
        const { scene, objects, events } = fakeScene();
        const layer = await SquareDecorLayer.mount(scene, options().opts);
        layer!.destroy();
        expect(objects.every(object => object.destroyed)).toBe(true);
        expect(glowRelease).toHaveBeenCalledOnce();
        expect(events.listenerCount('update')).toBe(0);
        layer!.destroy();
        expect(glowRelease).toHaveBeenCalledOnce();
    });

    it('the scene shutting down is a destroy', async () => {
        const { scene, objects, events } = fakeScene();
        await SquareDecorLayer.mount(scene, options().opts);
        events.emit('shutdown');
        expect(objects.every(object => object.destroyed)).toBe(true);
    });
});
