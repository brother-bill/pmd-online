import { vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakePhaserScene } from '../../../../testing/phaser-scene.fake';
import { spriteVariantFor } from '../sprites/sprite-variant';
import type { OffsetData } from '../sprites/accessory-pose';
import { FRAME_PX, FRAMES_PER_ROW, installCanvasTextures } from './canvas-textures.fixture';
import type { CanvasTextures } from './canvas-textures.fixture';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { spindaCoatOfVariant, spottedAtlasKey, stockAtlasKey } from './spotted-atlas';

/**
 * A spotted Spinda in Phaser (doc 94 §6.1, approach A): a manager whose coat
 * carries `spots` loads each Anim atlas under its plain key, then paints a
 * copy of it, `<anim key>:spots:<seed>`, which the body plays from. Shadows
 * and offsets stay the stock atlas's.
 */

const SPINDA = '0327';
/** Spinda's light fur (`SPINDA_SPRITE_RAMPS.normal.fur[0]`): every pixel the fake reads back is paintable fur. */
const FUR = 0xffe79f;

interface SpotsScene {
    fake: FakePhaserScene;
    canvas: CanvasTextures;
    create: ReturnType<typeof vi.fn>;
}

function spindaScene(opts: { variants?: readonly string[]; offsets?: boolean } = {}): SpotsScene {
    const manifest = makeSpriteManifest(['Walk', 'Idle'], { id: SPINDA, name: 'Spinda', variants: opts.variants });
    const fake = fakePhaserScene(manifest);
    const canvas = installCanvasTextures(fake.scene, { fill: FUR });
    const create = vi.spyOn(fake.scene.anims, 'create') as unknown as ReturnType<typeof vi.fn>;
    if (opts.offsets !== false) {
        for (const variant of opts.variants ?? ['0000']) {
            for (const anim of ['Walk', 'Idle']) fake.seedJson(`${anim}_Offsets_${SPINDA}_${variant}`, headDots());
        }
    }
    return { fake, canvas, create };
}

/** `offset_data` with a head dot on every frame of every row. */
function headDots(): OffsetData {
    return Array.from({ length: 8 }, (_, direction) => ({
        direction,
        frames: Array.from({ length: FRAMES_PER_ROW }, () => ({ black: [{ x: 12, y: 16 }] })),
    }));
}

async function spinda(scene: SpotsScene, spots?: number, animations?: readonly string[]): Promise<PokemonSpriteManager> {
    const manager = new PokemonSpriteManager(scene.fake.scene, SPINDA, animations ? { animations } : undefined);
    await manager.initialize(spots === undefined ? undefined : { spots });
    return manager;
}

const painted = (anim: string, seed: number, variant = '0000') => spottedAtlasKey(`${anim}_Anim_${SPINDA}_${variant}`, seed);

describe('PokemonSpriteManager: a spotted Spinda paints atlases of its own', () => {
    it('loads each Anim atlas under its plain key and registers a painted copy the body plays from', async () => {
        const scene = spindaScene();
        const manager = await spinda(scene, 12345);

        const atlasLoads = scene.fake.loads.filter(call => call.kind === 'atlas').map(call => call.key);
        expect(atlasLoads).toContain('Walk_Anim_0327_0000');
        expect(atlasLoads.some(key => key.includes(':spots:'))).toBe(false);

        for (const anim of ['Walk', 'Idle']) {
            expect(scene.fake.scene.textures.exists(painted(anim, 12345))).toBe(true);
            expect(manager.getAnimTextureKey(anim)).toBe(painted(anim, 12345));
            expect(manager._getAnimAtlasKey(anim)).toBe(painted(anim, 12345));
            expect(manager.hasAnimationLoaded(anim)).toBe(true);
            // Every frame copied, under its own name.
            const copy = scene.canvas.canvases.get(painted(anim, 12345))!;
            expect(copy.frames.size).toBe(8 * FRAMES_PER_ROW);
            expect(copy.frames.has(`${anim}-Anim_002_003.png`)).toBe(true);
            expect(copy.painted).not.toBeNull();
        }
        expect(manager.getAnimationNames().sort()).toEqual(['Idle', 'Walk']);
        expect(manager.getAvailableDirections('Walk')).toHaveLength(8);

        // The body's animation plays the painted frames; its shadow is the stock one, shared.
        const walk = scene.create.mock.calls.map(call => call[0] as { key: string; frames: { key: string }[] })
            .find(config => config.key === manager.getAnimationKey('Walk', 'down'))!;
        expect(walk.key).toBe('0327_0000:spots:12345_Walk_down');
        expect(walk.frames.every(frame => frame.key === painted('Walk', 12345))).toBe(true);
        expect(manager.getShadowAnimationKey('Walk', 'down')).toBe('0327_0000_Walk_shadow_down');
        expect(scene.fake.scene.anims.exists('0327_0000_Walk_shadow_down')).toBe(true);
    });

    it('resolves the stock offsets for a painted key, which the accessory rig reads', async () => {
        const scene = spindaScene();
        const manager = await spinda(scene, 7);
        const offsets = manager.getFrameOffsetData('Walk', painted('Walk', 7));
        expect(offsets).toEqual(headDots());
        expect(offsets).toBe(manager.getFrameOffsetData('Walk', 'Walk_Anim_0327_0000'));
    });

    it('gives two seeds two painted keys, each its own pattern', async () => {
        const scene = spindaScene();
        const first = await spinda(scene, 1);
        const second = await spinda(scene, 0xdeadbeef);

        expect(first.getAnimTextureKey('Walk')).toBe(painted('Walk', 1));
        expect(second.getAnimTextureKey('Walk')).toBe(painted('Walk', 0xdeadbeef));
        expect(first.getAnimationKey('Walk', 'down')).not.toBe(second.getAnimationKey('Walk', 'down'));
        const a = scene.canvas.canvases.get(painted('Walk', 1))!.painted!;
        const b = scene.canvas.canvases.get(painted('Walk', 0xdeadbeef))!.painted!;
        expect(a).not.toEqual(b);
        // One stock download serves both.
        expect(scene.fake.loads.filter(call => call.key === 'Walk_Anim_0327_0000')).toHaveLength(1);
    });

    it('paints a shiny in the shiny ramps, from the shiny sheet', async () => {
        const scene = spindaScene({ variants: ['0000', '0000/0001'] });
        const manager = new PokemonSpriteManager(scene.fake.scene, SPINDA);
        await manager.initialize({ shiny: true, spots: 99 });
        expect(manager.getCurrentVariantId()).toBe('0000/0001');
        expect(manager.getAnimTextureKey('Walk')).toBe(painted('Walk', 99, '0000/0001'));
        expect(spindaCoatOfVariant('0000/0001')).toBe('shiny');
        expect(spindaCoatOfVariant('0002')).toBe('altcolor');
        expect(spindaCoatOfVariant('0002/0001')).toBe('altcolor-shiny');
        expect(spindaCoatOfVariant('0000')).toBe('normal');
    });

    it('leaves the plain coat and other species on the stock atlases', async () => {
        const scene = spindaScene();
        const plain = await spinda(scene);
        expect(plain.getAnimTextureKey('Walk')).toBe('Walk_Anim_0327_0000');
        expect(plain.getAnimationKey('Walk', 'down')).toBe('0327_0000_Walk_down');
        expect(scene.canvas.canvases.size).toBe(0);

        // A spotted Spinda beside it does not repaint the plain one.
        await spinda(scene, 5);
        expect(plain.getAnimTextureKey('Walk')).toBe('Walk_Anim_0327_0000');
        expect(scene.fake.scene.textures.exists('Walk_Anim_0327_0000')).toBe(true);

        // Another species never carries a seed into its coat.
        expect(spriteVariantFor({ species: 'Pikachu', spotSeed: 5, id: 'p1' }).spots).toBeUndefined();
        const pikachu = fakePhaserScene(makeSpriteManifest(['Walk']));
        const canvas = installCanvasTextures(pikachu.scene);
        const manager = new PokemonSpriteManager(pikachu.scene, '0025');
        await manager.initialize(spriteVariantFor({ species: 'Pikachu', spotSeed: 5, id: 'p1' }));
        expect(manager.getAnimTextureKey('Walk')).toBe('Walk_Anim_0025_0000');
        expect(canvas.canvases.size).toBe(0);
    });

    it('frees the painted textures with their last holder', async () => {
        const scene = spindaScene();
        const walker = await spinda(scene, 42, ['Walk']);
        const full = await spinda(scene, 42, ['Walk', 'Idle']);
        expect(scene.canvas.canvases.size).toBe(2); // Walk painted once, shared

        full.destroy();
        expect(scene.fake.scene.textures.exists(painted('Idle', 42))).toBe(false);
        expect(scene.fake.scene.textures.exists(painted('Walk', 42))).toBe(true);
        expect(walker.hasAnimationLoaded('Walk')).toBe(true);

        walker.destroy();
        expect(scene.fake.scene.textures.exists(painted('Walk', 42))).toBe(false);
        expect(scene.fake.scene.textures.exists('Walk_Anim_0327_0000')).toBe(false);
        expect(scene.fake.liveAnimKeys().some(key => key.includes(':spots:'))).toBe(false);
    });

    it('repaints a copy evicted under a live manager when the driver asks again', async () => {
        const scene = spindaScene();
        const manager = await spinda(scene, 3, ['Walk']);
        scene.fake.scene.textures.remove(painted('Walk', 3));
        expect(manager.hasAnimationLoaded('Walk')).toBe(false);

        await manager.loadAnimations(['Walk']);
        expect(scene.fake.scene.textures.exists(painted('Walk', 3))).toBe(true);
        expect(manager.hasAnimationLoaded('Walk')).toBe(true);
    });

    it('draws stock art, never a blank, when the offsets are missing', async () => {
        const scene = spindaScene({ offsets: false });
        scene.fake.failLoads('Walk_Offsets_0327_0000', 'Idle_Offsets_0327_0000');
        const manager = await spinda(scene, 11);

        expect(manager.hasAnimationLoaded('Walk')).toBe(true);
        const copy = scene.canvas.canvases.get(painted('Walk', 11))!;
        expect(copy.drawn).toBe(1);
        expect(copy.frames.size).toBe(8 * FRAMES_PER_ROW);
        // Repacked, but every pixel is the stock fur: nothing painted, nothing blank.
        expect(copy.frames.get('Walk-Anim_000_000.png')!.cutWidth).toBe(FRAME_PX);
        const colors = new Set<number>();
        for (let i = 0; i < copy.pixels.length; i += 4) {
            if (copy.pixels[i + 3]) colors.add((copy.pixels[i] << 16) | (copy.pixels[i + 1] << 8) | copy.pixels[i + 2]);
        }
        expect([...colors]).toEqual([FUR]);
    });

    it('paints one atlas a task, and makes the animations only after the last', async () => {
        const scene = spindaScene();
        let release!: () => void;
        const yieldTask = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
        vi.stubGlobal('scheduler', { yield: yieldTask });
        try {
            scene.fake.deferLoads(true);
            const manager = new PokemonSpriteManager(scene.fake.scene, SPINDA);
            let done = false;
            const ready = manager.initialize({ spots: 21 }).then(() => { done = true; });
            scene.fake.flush();
            await vi.waitFor(() => expect(yieldTask).toHaveBeenCalledTimes(1));

            // Walk painted in the loader's task; Idle waits for the next one.
            expect(scene.fake.scene.textures.exists(painted('Walk', 21))).toBe(true);
            expect(scene.fake.scene.textures.exists(painted('Idle', 21))).toBe(false);
            // No animation yet, so no body can show a frame before its spots.
            expect(scene.fake.liveAnimKeys().some(key => key.includes(':spots:'))).toBe(false);
            expect(manager.hasAnimationLoaded('Walk')).toBe(true);
            expect(done).toBe(false);

            release();
            await ready;
            expect(scene.fake.scene.textures.exists(painted('Idle', 21))).toBe(true);
            expect(scene.fake.scene.anims.exists(manager.getAnimationKey('Idle', 'down'))).toBe(true);
            expect(scene.fake.scene.anims.exists(manager.getAnimationKey('Walk', 'down'))).toBe(true);
            expect(yieldTask).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('stops painting when destroyed between two atlases, and frees what it painted', async () => {
        const scene = spindaScene();
        let release!: () => void;
        vi.stubGlobal('scheduler', { yield: () => new Promise<void>(resolve => { release = resolve; }) });
        try {
            scene.fake.deferLoads(true);
            const manager = new PokemonSpriteManager(scene.fake.scene, SPINDA);
            const ready = manager.initialize({ spots: 22 });
            scene.fake.flush();
            await vi.waitFor(() => expect(release).toBeTypeOf('function'));
            expect(scene.fake.scene.textures.exists(painted('Walk', 22))).toBe(true);

            manager.destroy();
            release();
            await ready;
            expect(scene.fake.scene.textures.exists(painted('Walk', 22))).toBe(false);
            expect(scene.fake.scene.textures.exists(painted('Idle', 22))).toBe(false);
            expect(scene.canvas.canvases.has(painted('Idle', 22))).toBe(false);
            expect(scene.fake.liveAnimKeys().some(key => key.includes(':spots:'))).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('paints a single atlas in the loader\'s own task, with no wait', async () => {
        const scene = spindaScene();
        const yieldTask = vi.fn(() => Promise.resolve());
        vi.stubGlobal('scheduler', { yield: yieldTask });
        try {
            const manager = await spinda(scene, 23, ['Walk']);
            expect(manager.hasAnimationLoaded('Walk')).toBe(true);
            expect(yieldTask).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('waits for the offsets before painting, so the stock spots never show first', async () => {
        const manifest = makeSpriteManifest(['Walk'], { id: SPINDA, name: 'Spinda' });
        const fake = fakePhaserScene(manifest);
        const canvas = installCanvasTextures(fake.scene, { fill: FUR });
        fake.deferLoads(true);
        // Hold the offsets back: they arrive a flush after the atlas.
        const json = fake.scene.load.json.bind(fake.scene.load);
        const held: (() => void)[] = [];
        fake.scene.load.json = ((key: string, url: string) => {
            if (key.includes('_Offsets_')) held.push(() => json(key, url));
            else json(key, url);
            return fake.scene.load;
        }) as typeof fake.scene.load.json;
        const manager = new PokemonSpriteManager(fake.scene, SPINDA);
        let done = false;
        const ready = manager.initialize({ spots: 8 }).then(() => { done = true; });

        fake.flush();
        await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(fake.scene.textures.exists('Walk_Anim_0327_0000')).toBe(true);
        expect(done).toBe(false);
        expect(canvas.canvases.size).toBe(0);

        fake.seedJson('Walk_Offsets_0327_0000', headDots());
        for (const queue of held) queue();
        fake.flush();
        await ready;
        expect(canvas.canvases.get(painted('Walk', 8))!.painted).not.toBeNull();
    });

    it('reads a painted key back to its stock atlas', () => {
        expect(stockAtlasKey('Walk_Anim_0327_0000/0001:spots:4294967295')).toBe('Walk_Anim_0327_0000/0001');
        expect(stockAtlasKey('Walk_Anim_0327_0000')).toBe('Walk_Anim_0327_0000');
    });
});
