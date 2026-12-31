import idleOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakeSprite } from '../../../../testing/phaser-scene.fake';
import { selectAccessories } from '../../config/accessories.config';
import { accessoryReach } from '../sprites/accessory-pose';
import { HUB_NPC_ANIMATIONS } from '../../config/sprite-animation-sets';
import { snapshotFigure, snapshotFigurePicture } from './figure-snapshot';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import type { PokemonLoaderService } from './pokemon-loader.service';

/**
 * The real driver, rig and sprite manager over the suite's scene double.
 * What the double leaves out is added here: a frame each `play` actually
 * shows (the driver's `hasIntendedFrame` and the rig both read it), bounds,
 * accessory images, and a DynamicTexture that records what it was asked to
 * draw. Phaser itself is the suite's `phaserModuleMock()`, unextended.
 */

const FRAME_PX = 24;

interface FakeImage {
    name: string;
    x: number;
    y: number;
    depth: number;
    visible: boolean;
    destroyed: boolean;
    cameraFilter: number;
    clearTint: ReturnType<typeof vi.fn>;
    getBounds(): { x: number; y: number; width: number; height: number };
    [method: string]: unknown;
}

function fakeImage(x: number, y: number): FakeImage {
    const image: FakeImage = {
        name: '', x, y, depth: 0, visible: true, destroyed: false, cameraFilter: 0,
        clearTint: vi.fn(() => image),
        getBounds: () => ({ x: image.x - 4, y: image.y - 6, width: 8, height: 8 }),
    };
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => { fn(...args); return image; };
    Object.assign(image, {
        setName: chain((name: string) => { image.name = name; }),
        setOrigin: chain(() => undefined),
        setVisible: chain((visible: boolean) => { image.visible = visible; }),
        setPosition: chain((nx: number, ny: number) => { image.x = nx; image.y = ny; }),
        setScale: chain(() => undefined),
        setFlip: chain(() => undefined),
        setRotation: chain(() => undefined),
        setDepth: chain((depth: number) => { image.depth = depth; }),
        setAlpha: chain(() => undefined),
        setScrollFactor: chain(() => undefined),
        destroy: () => { image.destroyed = true; },
    });
    return image;
}

interface FakeDynamicTexture {
    key: string;
    width: number;
    height: number;
    drawn: { parts: unknown[]; x: number; y: number }[];
    rendered: number;
}

async function setup(opts: {
    load?: 'ok' | 'empty' | 'throws';
    framed?: boolean;
    texture?: 'ok' | 'none' | 'throws';
    image?: 'ok' | 'error';
} = {}) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    const scene = fake.scene as unknown as Record<string, Record<string, unknown>>;
    fake.seedJson('Idle_Offsets_0025_0000', idleOffsets);

    // Every frame the manager's animations name, as Phaser would hold it:
    // its name, its atlas, live data.
    const create = fake.scene.anims.create.bind(fake.scene.anims);
    vi.spyOn(fake.scene.anims, 'create').mockImplementation(config => {
        const result = create(config);
        const entries = config.frames as { key: string; frame: string }[];
        const animation = fake.scene.anims.get(config.key!) as unknown as { frames: { frame: unknown }[] };
        animation.frames = entries.map(entry => ({
            frame: { name: entry.frame, texture: { key: entry.key }, data: {}, source: {} },
        }));
        return result;
    });

    const sprites: FakeSprite[] = [];
    const add = scene['add'] as { sprite: (...args: unknown[]) => FakeSprite; image?: unknown };
    const addSprite = add.sprite.bind(add);
    add.sprite = (...args: unknown[]) => {
        const sprite = addSprite(...args);
        const play = sprite.play.bind(sprite);
        const destroy = sprite.destroy.bind(sprite);
        Object.assign(sprite, {
            width: FRAME_PX, height: FRAME_PX, flipX: false, flipY: false, active: true,
            parentContainer: null, scrollFactorX: 1, scrollFactorY: 1, cameraFilter: 0,
            getBounds: () => ({
                x: sprite.x - sprite.displayOriginX, y: sprite.y - sprite.displayOriginY,
                width: FRAME_PX, height: FRAME_PX,
            }),
            play: (config: Parameters<FakeSprite['play']>[0]) => {
                play(config);
                if (opts.framed === false) return sprite;
                const key = typeof config === 'string' ? config : config.key;
                const frame = (fake.scene.anims.get(key) as unknown as { frames: { frame: { texture: unknown } }[] })
                    .frames[0].frame;
                Object.assign(sprite, { frame, texture: frame.texture });
                return sprite;
            },
            // Phaser's destroy announces itself; the rig and the driver listen.
            destroy: () => { sprite.emit('destroy'); destroy(); },
        });
        vi.spyOn(sprite, 'clearTint');
        sprites.push(sprite);
        return sprite;
    };
    const images: FakeImage[] = [];
    add.image = (x: number, y: number) => {
        const image = fakeImage(x, y);
        images.push(image);
        return image;
    };

    const textures = scene['textures'];
    const context = { fillStyle: '', fillRect: vi.fn() };
    textures['createCanvas'] = vi.fn(() => ({ add: vi.fn(), refresh: vi.fn(), getContext: () => context }));
    const made: FakeDynamicTexture[] = [];
    textures['addDynamicTexture'] = vi.fn((key: string, width: number, height: number) => {
        if (opts.texture === 'throws') throw new Error('no renderer');
        if (opts.texture === 'none') return null;
        const texture: FakeDynamicTexture & Record<string, unknown> = {
            key, width, height, drawn: [], rendered: 0,
        };
        Object.assign(texture, {
            draw: (parts: unknown[], x: number, y: number) => { texture.drawn.push({ parts: [...parts], x, y }); return texture; },
            render: () => { texture.rendered++; return texture; },
            snapshot: (callback: (image?: { src: string }) => void) => {
                // Phaser hands the Image back once it has loaded, never inline.
                queueMicrotask(() => callback(opts.image === 'error' ? undefined : { src: `data:image/png;base64,${key}` }));
            },
        });
        made.push(texture);
        return texture;
    });
    const removed: unknown[] = [];
    const removeKey = textures['remove'] as (key: string) => boolean;
    textures['remove'] = vi.fn((target: string | FakeDynamicTexture) => {
        if (typeof target === 'string') return removeKey(target);
        removed.push(target);
        return true;
    });

    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: HUB_NPC_ANIMATIONS });
    await manager.loadStandalone();
    const managerDestroy = vi.spyOn(manager, 'destroy');
    const loadPokemon = vi.fn(async () => {
        if (opts.load === 'throws') throw new Error('offline');
        return opts.load === 'empty' ? undefined : manager;
    });
    const loader = { loadPokemon } as unknown as PokemonLoaderService;
    const snap = (request: Parameters<typeof snapshotFigure>[2]) =>
        snapshotFigure(fake.scene as unknown as Phaser.Scene, loader, request);
    const picture = (request: Parameters<typeof snapshotFigure>[2]) =>
        snapshotFigurePicture(fake.scene as unknown as Phaser.Scene, loader, request);
    return { fake, sprites, images, made, removed, loadPokemon, managerDestroy, snap, picture };
}

afterEach(() => vi.restoreAllMocks());

describe('snapshotFigure', () => {
    it('draws the body facing down in what it wears, back piece first, and frees all of it', async () => {
        const f = await setup();
        const url = await f.snap({ species: 'Pikachu', variant: { shiny: true }, accessories: ['straw-hat', 'cape'] });

        expect(f.loadPokemon).toHaveBeenCalledOnce();
        expect(f.loadPokemon).toHaveBeenCalledWith(f.fake.scene, '0025', 'Pikachu', {
            shiny: true, animations: HUB_NPC_ANIMATIONS,
        });
        expect(f.made).toHaveLength(1);
        const [texture] = f.made;
        expect(url).toBe(`data:image/png;base64,${texture.key}`);

        // The driver's body, on Idle facing down (direction 000).
        const [shadow, body] = f.sprites;
        expect(body.playConfig?.key).toMatch(/Idle/);
        expect((body.frame as unknown as { name: string }).name).toBe('Idle-Anim_000_000.png');

        const hat = f.images.find(image => image.name === 'accessory:straw-hat')!;
        const cape = f.images.find(image => image.name === 'accessory:cape')!;
        expect(texture.drawn).toHaveLength(1);
        const [draw] = texture.drawn;
        // A cape is worn behind a body that faces the camera; a hat in front.
        expect(draw.parts).toEqual([cape, body, hat]);
        expect(texture.rendered).toBe(1);

        // Whole pixels, one clear pixel all round, nothing cut off.
        expect(Number.isInteger(draw.x) && Number.isInteger(draw.y)).toBe(true);
        for (const part of draw.parts as { getBounds(): { x: number; y: number; width: number; height: number } }[]) {
            const box = part.getBounds();
            expect(box.x + draw.x).toBeGreaterThanOrEqual(1);
            expect(box.y + draw.y).toBeGreaterThanOrEqual(1);
            expect(box.x + box.width + draw.x).toBeLessThanOrEqual(texture.width - 1);
            expect(box.y + box.height + draw.y).toBeLessThanOrEqual(texture.height - 1);
        }
        // The body sits on whole pixels too: sampled 1:1, never half a texel off.
        expect(body.x - body.displayOriginX).toBe(0);
        expect(body.y - body.displayOriginY).toBe(0);

        // Daylight, whatever hour the town is at.
        expect(body.clearTint).toHaveBeenCalled();
        expect(hat.clearTint).toHaveBeenCalled();
        expect(cape.clearTint).toHaveBeenCalled();

        // Everything it made is gone; the shared sheet is not.
        expect(body.destroyed).toBe(true);
        expect(shadow.destroyed).toBe(true);
        expect(hat.destroyed && cape.destroyed).toBe(true);
        expect(f.removed).toEqual([texture]);
        expect(f.managerDestroy).not.toHaveBeenCalled();
    });

    it('frees every object before the exported image comes back', async () => {
        const f = await setup();
        const pending = f.snap({ species: 'Pikachu', accessories: ['straw-hat'] });
        await vi.waitFor(() => expect(f.made).toHaveLength(1));
        expect(f.sprites.every(sprite => sprite.destroyed)).toBe(true);
        expect(f.images.every(image => image.destroyed)).toBe(true);
        expect(f.removed).toHaveLength(1);
        await expect(pending).resolves.toMatch(/^data:image\/png/);
    });

    it('draws a bare body when it wears nothing, and leaves out a piece that is not shown', async () => {
        const f = await setup();
        // No anchor for the hat on this frame: the rig hides it.
        f.fake.seedJson('Idle_Offsets_0025_0000', [{ direction: 0, frames: [{}] }]);
        await expect(f.snap({ species: 'Pikachu', accessories: ['straw-hat'] })).resolves.toMatch(/^data:/);
        expect(f.made[0].drawn[0].parts).toEqual([f.sprites[1]]);

        const bare = await setup();
        await expect(bare.snap({ species: 'Pikachu' })).resolves.toMatch(/^data:/);
        expect(bare.made[0].drawn[0].parts).toEqual([bare.sprites[1]]);
        expect(bare.images).toEqual([]);
    });

    it('draws the facing it is asked for, wearing the look\'s nudges (the wardrobe preview, parent #7316)', async () => {
        const f = await setup();
        await f.snap({
            species: 'Pikachu',
            accessories: ['straw-hat'],
            facing: 'right',
            fit: { hat: { x: 0, y: 0, rotation: 0, layer: 'behind' } },
        });
        const [, body] = f.sprites;
        expect((body.frame as unknown as { name: string }).name).toBe('Idle-Anim_002_000.png');
        const hat = f.images.find(image => image.name === 'accessory:straw-hat')!;
        // Worn in front with no nudge; the nudge puts it behind the body.
        expect(f.made[0].drawn[0].parts).toEqual([hat, body]);

        const plain = await setup();
        await plain.snap({ species: 'Pikachu', accessories: ['straw-hat'], facing: 'right' });
        const plainHat = plain.images.find(image => image.name === 'accessory:straw-hat')!;
        expect(plain.made[0].drawn[0].parts).toEqual([plain.sprites[1], plainHat]);
    });

    it('draws every one of the 8 facings, asked for at once, and one the sheet lacks from a row it has', async () => {
        const f = await setup();
        const facings = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'] as const;
        const pictures = await Promise.all(facings.map(facing => f.picture({ species: 'Pikachu', accessories: ['straw-hat'], facing })));
        expect(pictures.every(picture => picture?.url.startsWith('data:image/png'))).toBe(true);
        const shown = () => f.sprites.filter((_, i) => i % 2 === 1).map(body => (body.frame as unknown as { name: string }).name);
        expect(shown()).toEqual(facings.map((_, row) => `Idle-Anim_00${row}_000.png`));

        // Farigiraf's Idle has no `left`: the row turned toward the camera stands in.
        const lacks = await setup();
        for (const key of ['Idle', 'Walk']) {
            const left = lacks.fake.scene.anims.exists(`0025_0000_${key}_left`);
            expect(left).toBe(true);
            lacks.fake.scene.anims.remove(`0025_0000_${key}_left`);
        }
        await expect(lacks.picture({ species: 'Pikachu', facing: 'left' })).resolves.not.toBeNull();
        expect((lacks.sprites[1].frame as unknown as { name: string }).name).toBe('Idle-Anim_007_000.png');
    });

    it('says how far each piece may be moved in the facing it drew, and nothing before the sheet can tell', async () => {
        const f = await setup();
        const pictureOf = (facing: 'right' | 'left') => f.picture({ species: 'Pikachu', accessories: ['straw-hat'], facing });
        const hat = selectAccessories(['straw-hat'])[0];
        const cell = { width: FRAME_PX, height: FRAME_PX, offsets: idleOffsets };
        for (const facing of ['right', 'left'] as const) {
            expect((await pictureOf(facing))?.reaches).toEqual({ hat: accessoryReach(hat, facing, cell, undefined) });
        }

        const unread = await setup();
        unread.fake.seedJson('Idle_Offsets_0025_0000', undefined);
        expect((await unread.picture({ species: 'Pikachu', accessories: ['straw-hat'] }))?.reaches).toEqual({});
    });

    it('says where the picture lies from the body\'s origin, so a nudge moves nothing but the piece', async () => {
        const at = async (y: number) => {
            const f = await setup();
            const picture = await f.picture({
                species: 'Pikachu',
                accessories: ['straw-hat'],
                fit: { hat: { x: 0, y, rotation: 0, layer: 'auto' } },
            });
            const [, body] = f.sprites;
            return { picture: picture!, body, texture: f.made[0] };
        };
        const { picture, body, texture } = await at(0);
        expect(picture).toMatchObject({ width: texture.width, height: texture.height });
        // The body's cell, inside the picture, starts where the origin says.
        expect(texture.drawn[0].x + body.x - body.displayOriginX).toBe(-body.displayOriginX - picture.x);
        // Far enough up to leave the cell: the picture grows upward, and says so.
        const up = await at(-8);
        const down = await at(8);
        expect(up.picture.y).toBeLessThan(down.picture.y);
        expect(up.picture.x).toBe(picture.x);
        // No 2D canvas here to read the drawn pixels with: the whole picture is the ink.
        expect(picture.ink).toEqual({ x: picture.x, y: picture.y, width: picture.width, height: picture.height });
    });

    it('is null when the sheet does not load, without building anything', async () => {
        for (const load of ['empty', 'throws'] as const) {
            const f = await setup({ load });
            await expect(f.snap({ species: 'Pikachu', accessories: ['straw-hat'] })).resolves.toBeNull();
            expect(f.sprites).toEqual([]);
            expect(f.made).toEqual([]);
        }
    });

    it('is null when the body shows no frame of its own species, and frees what it built', async () => {
        const f = await setup({ framed: false });
        await expect(f.snap({ species: 'Pikachu', accessories: ['straw-hat'] })).resolves.toBeNull();
        expect(f.made).toEqual([]);
        expect(f.sprites.length).toBeGreaterThan(0);
        expect(f.sprites.every(sprite => sprite.destroyed)).toBe(true);
    });

    it('is null when the renderer cannot draw into a texture, and frees what it built', async () => {
        for (const texture of ['none', 'throws'] as const) {
            const f = await setup({ texture });
            await expect(f.snap({ species: 'Pikachu', accessories: ['straw-hat'] })).resolves.toBeNull();
            expect(f.sprites.every(sprite => sprite.destroyed)).toBe(true);
            expect(f.images.every(image => image.destroyed)).toBe(true);
            expect(f.removed).toEqual([]);
        }
    });

    it('is null when the exported image fails to load', async () => {
        const f = await setup({ image: 'error' });
        await expect(f.snap({ species: 'Pikachu' })).resolves.toBeNull();
        expect(f.removed).toHaveLength(1);
    });
});
