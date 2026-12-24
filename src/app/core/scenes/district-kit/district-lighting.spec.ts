import { mountMapDecorations } from '../../../features/town/scenes/district/district-props';
import type { SheetLoaderService } from '../../services/sheet-loader/sheet-loader.service';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DistrictLighting, DistrictLightingVisit, cloneLightingTileLayer, rasterTileWindows, registerDistrictArt } from './district-lighting';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from './district-plumbing';
import { LightingSpriteFixture, canvasFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import type { TownLightingService } from '../../services/scene-lighting/town-lighting.service';
import { PMDAnimationDriver, setPokemonBaseTint } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { newYorkTime } from '../../../../testing/civil-time';

// Use the startup mock unchanged: the renderer may be imported by the shared
// Pokémon driver before this spec loads. A local extension hid missing defaults
// and made these assertions depend on which spec loaded the shared chunk first.
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());
function clock() {
    let date = newYorkTime(2026, 9, 3, 21);
    let motion = false;
    let daytime = false;
    const listeners = new Set<() => void>();
    return {
        now: () => date,
        profile: (profile: object) => ({ ...profile, get reducedMotion() { return motion; },
            get alwaysDaytime() { return daytime; } }),
        subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
        set: (hour: number) => { date = newYorkTime(2026, 9, 4, hour); },
        motion: () => { motion = true; for (const listener of listeners) listener(); },
        daytime: (value: boolean) => { daytime = value; for (const listener of listeners) listener(); },
        listeners,
    };
}
function canvases() {
    const fixture = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) => tag === 'canvas' ? fixture.make(8, 8) : create(tag, options));
    return fixture;
}
function tileLayer() {
    const tile = { index: 1, x: 0, y: 0, pixelX: 0, pixelY: 0, width: 8, height: 8, tint: 0xaabbcc, tintMode: 0,
        alpha: 0.7, visible: true, flipX: true, flipY: false, rotation: Math.PI / 2, properties: { marker: 'kept' } };
    const set = { name: 'town', firstgid: 1, tileWidth: 8, tileHeight: 8, tileMargin: 1, tileSpacing: 2,
        tileOffset: { x: 2, y: 3 }, tileData: {}, tileProperties: {}, image: textureFixture(),
        getTileTextureCoordinates: () => ({ x: 4, y: 5 }) };
    const layer = Object.assign(new LightingSpriteFixture(), {
        layer: { width: 1, height: 1, tileWidth: 8, tileHeight: 8, data: [[tile]] },
        tilemap: { renderOrder: 'left-up' }, tileset: [set], gidMap: { 1: set }, timeElapsed: 12,
        getWorldTransformMatrix: () => ({ a: 2, b: 0, c: 0, d: 2, tx: 100, ty: 200 }),
    });
    return { layer: layer as unknown as Phaser.Tilemaps.TilemapLayer, tile, set };
}
function cloneFactory(scene: Phaser.Scene) {
    const clones: (LightingSpriteFixture & { tile: Record<string, unknown>; timeElapsed: number })[] = [];
    const destroy = vi.fn();
    const create = vi.fn(() => {
        const tile: Record<string, unknown> = { copy: (source: object) => Object.assign(tile, source) };
        const layer = Object.assign(new LightingSpriteFixture(), { tile, timeElapsed: 0,
            putTileAt: () => tile, getTileAt: () => tile, setRenderOrder: vi.fn() });
        clones.push(layer);
        return layer;
    });
    Object.assign(scene, { make: { tilemap: () => ({
        addTilesetImage: () => ({ tileOffset: { copy: vi.fn() } }), createBlankLayer: create, destroy,
    }) } });
    return { clones, create, destroy };
}

/** Canvas seams only: the real raster, mask, cache and tile adapter still run. */
function windowArt(scene: Phaser.Scene) {
    const fixture = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
        if (tag !== 'canvas') return create(tag, options);
        const canvas = fixture.make(8, 8);
        Object.assign(canvas.getContext('2d')!, { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
            translate: vi.fn(), rotate: vi.fn(), scale: vi.fn() });
        return canvas;
    });
    const addCanvas = vi.fn((key: string, canvas: HTMLCanvasElement) => scene.textures.create(key, [canvas]));
    Object.assign(scene.textures, { addCanvas });
    const art = tileLayer();
    art.set.image.getSourceImage = () => ({} as HTMLImageElement);
    const seeds = [{ x: 102, y: 202, opening: { x: 101, y: 201, width: 3, height: 3 } }];
    return { ...art, seeds, addCanvas };
}

describe('district lighting integration', () => {
    it('opts out completely without a profile and owns each opted-in visit independently', () => {
        const { scene, events } = sceneFixture(), time = clock();
        expect(DistrictLighting.create(scene, {}, time as unknown as TownLightingService)).toBeUndefined();
        const sprite = new LightingSpriteFixture();
        expect(registerDistrictArt(scene, { sprite: sprite.asSprite(), kind: 'actor' })).toBeUndefined();
        const first = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        first.register({ sprite: sprite.asSprite(), kind: 'actor' });
        expect(sprite.tintTopLeft).not.toBe(0xffffff);
        events.emit('shutdown'); first.destroy();
        expect(sprite.tintTopLeft).toBe(0xffffff);
        expect(time.listeners.size).toBe(0);
        const second = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        first.destroy();
        expect(registerDistrictArt(scene, { sprite: sprite.asSprite(), kind: 'actor' })).toBeDefined();
        second.destroy();
    });

    it('invalidates asynchronous continuations on departure and reuse, including a failed staging pass', async () => {
        const visits = new DistrictLightingVisit();
        const first = visits.begin();
        visits.cancel();
        const second = visits.begin();
        await Promise.resolve();
        expect(first()).toBe(false); expect(second()).toBe(true);
        visits.cancel(); expect(second()).toBe(false);
        const { scene } = sceneFixture(), time = clock();
        const art = tileLayer();
        const factory = cloneFactory(scene);
        canvases();
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: [art.layer] });
        lighting.destroy();
        await lighting.ready();
        await Promise.resolve();
        expect(factory.create).not.toHaveBeenCalled();
        expect(art.tile.tint).toBe(0xaabbcc);
        expect(time.listeners.size).toBe(0);
        lightingCache(scene.textures).destroy();
    });

    it('preserves each tile layer, transform, tile data and depth and pairs dusk immediately above its owner', async () => {
        const { scene, events } = sceneFixture(), time = clock();
        canvases();
        const factory = cloneFactory(scene);
        const a = tileLayer(), b = tileLayer();
        a.layer.setPosition(30, 40).setScale(2).setRotation(0.2).setDepth(0);
        b.layer.setDepth(30);
        a.layer.vertexRoundMode = 'full';
        const base = { ...a.tile };
        const copy = cloneLightingTileLayer(scene, a.layer, ['graded']);
        expect(factory.clones[0].tile).toMatchObject(base);
        expect(factory.clones[0].tile).not.toBe(a.tile);
        // The dusk copy draws over its source: it snaps where the source snaps (#1887).
        expect(copy.vertexRoundMode).toBe('full');
        copy.destroy();
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: [a.layer, b.layer] });
        await lighting.ready();
        const [dayDusk, roofDusk] = factory.clones.slice(1);
        expect([dayDusk.x, dayDusk.y, dayDusk.scaleX, dayDusk.rotation, dayDusk.depth]).toEqual([30, 40, 2, 0.2, 0]);
        expect(roofDusk.depth).toBe(30);
        expect(scene.children.moveAbove).toHaveBeenCalledWith(dayDusk, a.layer);
        expect(scene.children.moveAbove).toHaveBeenCalledWith(roofDusk, b.layer);
        expect(a.tile.tint).not.toBe(base.tint);
        events.emit('sleep'); expect(a.tile.tint).toBe(base.tint); expect(dayDusk.visible).toBe(false);
        time.set(10); events.emit('wake'); expect(a.tile.tint).toBe(base.tint);
        time.set(21); scene.game.events.emit('focus'); expect(a.tile.tint).not.toBe(base.tint);
        lighting.destroy(); lighting.destroy();
        expect(a.tile.tint).toBe(base.tint);
        expect(dayDusk.destroy).toHaveBeenCalledOnce();
        lightingCache(scene.textures).destroy();
    });

    it('lays the profile windows on the below painting, else on the tile layers under the player', () => {
        // #1887: the square's openings moved off `registerTileWindows` onto
        // the profile, and `mount` is the one place that reads them.
        const { scene } = sceneFixture(), time = clock();
        time.daytime(true); // Routing only: nothing is baked by day.
        const windows = [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 3, height: 3 } }];
        const painted = DistrictLighting.create(scene, { lighting: { windows } }, time as unknown as TownLightingService)!;
        const register = vi.spyOn(painted, 'register'), paintedTiles = vi.spyOn(painted, 'tileWindows');
        const below = new LightingSpriteFixture(), above = new LightingSpriteFixture();
        painted.mount({ below: below.asSprite(), above: above.asSprite(), tileLayers: [] });
        expect(register).toHaveBeenNthCalledWith(1, { sprite: below, kind: 'surface', windows,
            emissionDepth: DISTRICT_LIGHTING_DEPTHS.windows });
        expect(register).toHaveBeenNthCalledWith(2, { sprite: above, kind: 'surface' });
        expect(paintedTiles).not.toHaveBeenCalled();
        painted.destroy();

        const tiled = DistrictLighting.create(scene, { lighting: { windows } }, time as unknown as TownLightingService)!;
        const tileWindows = vi.spyOn(tiled, 'tileWindows');
        const ground = tileLayer().layer, roof = tileLayer().layer;
        ground.setDepth(DISTRICT_DEPTHS.below); roof.setDepth(DISTRICT_DEPTHS.above);
        tiled.mount({ tileLayers: [ground, roof] });
        expect(tileWindows).toHaveBeenCalledExactlyOnceWith([ground], windows);
        tiled.destroy();

        const dark = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        const plain = vi.spyOn(dark, 'register');
        dark.mount({ below: below.asSprite(), tileLayers: [] });
        expect(plain).toHaveBeenCalledExactlyOnceWith({ sprite: below, kind: 'surface' });
        dark.destroy();
        lightingCache(scene.textures).destroy();
    });

    it('registers decorative art but excludes readable signs, and cancels props pending across scene reuse', async () => {
        const { scene } = sceneFixture(), time = clock();
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        const sprites: LightingSpriteFixture[] = [];
        Object.assign(scene.add, { sprite: () => {
            const sprite = new LightingSpriteFixture(); sprites.push(sprite); return sprite;
        } });
        vi.spyOn(scene.textures, 'exists').mockReturnValue(true);
        const loader = { exists: () => true, ensureLoaded: () => Promise.resolve(true), textureKey: () => 'prop' };
        const props = await mountMapDecorations(scene, loader as unknown as SheetLoaderService, [
            { name: 'Stump_Chair', x: 0, y: 0, props: {} },
            { name: 'Sign', x: 8, y: 0, props: { readableText: true } },
        ]);
        expect(sprites[0].tintTopLeft).not.toBe(0xffffff);
        expect(sprites[1].tintTopLeft).toBe(0xffffff);
        props.destroy(); props.destroy();
        expect(sprites[0].tintTopLeft).toBe(0xffffff);
        expect(sprites[0].destroy).toHaveBeenCalledOnce();
        let loaded!: (value: boolean) => void;
        loader.ensureLoaded = () => new Promise(resolve => { loaded = resolve; });
        const pending = mountMapDecorations(scene, loader as unknown as SheetLoaderService,
            [{ name: 'Stump_Chair', x: 0, y: 0, props: {} }]);
        lighting.destroy();
        const next = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        loaded(true);
        expect((await pending).count()).toBe(0);
        next.destroy();
    });

    it('rasterizes owning tiles in world space, including placement, flips and rotation', () => {
        const { layer, set } = tileLayer();
        const ctx = { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), translate: vi.fn(),
            rotate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: true, globalAlpha: 1 };
        const sourceImage = {};
        set.image.getSourceImage = () => sourceImage as HTMLImageElement;
        rasterTileWindows([layer], { getContext: () => ctx } as unknown as HTMLCanvasElement, 90, 190);
        expect(ctx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 10, 10);
        expect(ctx.translate).toHaveBeenCalledWith(6, 7);
        expect(ctx.rotate).toHaveBeenCalledWith(Math.PI / 2);
        expect(ctx.scale).toHaveBeenCalledWith(-1, 1);
        expect(ctx.drawImage).toHaveBeenCalledWith(sourceImage, 4, 5, 8, 8, -4, -4, 8, 8);
        expect(DISTRICT_LIGHTING_DEPTHS.windows).toBeLessThan(DISTRICT_DEPTHS.actor);
        expect(DISTRICT_LIGHTING_DEPTHS.groundLight).toBeLessThan(DISTRICT_DEPTHS.above);
    });

    it('registers and replaces Pokémon pairs, composes forgotten tint refreshes, and leaves overheads untouched', () => {
        const { scene, events } = sceneFixture(), time = clock();
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        const label = new LightingSpriteFixture().setDepth(DISTRICT_DEPTHS.ghostLabel);
        Object.assign(scene.add, { sprite: () => new LightingSpriteFixture() });
        const driver = new PMDAnimationDriver(scene, {} as PokemonSpriteManager);
        const first = driver.initSprites(0, 0);
        setPokemonBaseTint(first.sprite, 0x888888);
        const forgotten = first.sprite.tintTopLeft;
        events.emit('postupdate'); expect(first.sprite.tintTopLeft).toBe(forgotten);
        time.set(10); scene.game.events.emit('focus'); expect(first.sprite.tintTopLeft).toBe(0x888888);
        setPokemonBaseTint(first.sprite, 0xffffff);
        expect(first.sprite.tintTopLeft).toBe(0xffffff);
        const next = driver.initSprites(0, 0);
        first.sprite.destroy();
        time.set(21); events.emit('postupdate');
        expect(first.sprite.tintTopLeft).toBe(0xffffff);
        expect(next.sprite.tintTopLeft).not.toBe(0xffffff);
        // The shadow's art is black itself, so the grade it takes with the body leaves it black.
        expect(next.shadow.tintTopLeft).toBe(next.sprite.tintTopLeft);
        expect(label.tintTopLeft).toBe(0xffffff); expect(label.depth).toBe(DISTRICT_DEPTHS.ghostLabel);
        next.sprite.destroy(); lighting.destroy();
        expect(next.sprite.tintTopLeft).toBe(0xffffff);
        expect(time.listeners.size).toBe(0);
    });
    it('restores tile dusk and windows after entering in daytime, without reallocating on toggles', async () => {
        const { scene, draws, events } = sceneFixture(), time = clock();
        const art = windowArt(scene), factory = cloneFactory(scene), cache = lightingCache(scene.textures);
        const acquire = vi.spyOn(cache, 'acquire');
        time.daytime(true);
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: [art.layer] });
        lighting.tileWindows([art.layer], art.seeds);
        await lighting.ready();
        expect(acquire).not.toHaveBeenCalled(); expect(factory.clones).toHaveLength(0);
        expect(art.tile.tint).toBe(0xaabbcc);
        time.daytime(false);
        time.daytime(true); // Toggle while bakes are pending; completion reads the current frame.
        await lighting.ready();
        expect(factory.clones).toHaveLength(1); expect(draws).toHaveLength(1);
        expect(factory.clones[0].alpha).toBe(0); expect(draws[0].alpha).toBe(0);
        expect(art.tile.tint).toBe(0xaabbcc);
        const bytes = cache.bytes;
        expect(bytes).toBeGreaterThan(0); expect(bytes).toBeLessThanOrEqual(cache.budget);
        time.motion();
        for (let i = 0; i < 5; i++) {
            time.daytime(false);
            expect(factory.clones[0].alpha).toBe(1);
            expect(draws[0].alpha).toBe(1); // Reduced motion suppresses modulation, not windows.
            time.daytime(true);
            expect(factory.clones[0].alpha).toBe(0); expect(draws[0].alpha).toBe(0);
        }
        expect(acquire).toHaveBeenCalledTimes(3); // Tileset, bounded raster, window mask.
        expect(art.addCanvas).toHaveBeenCalledOnce(); expect(cache.bytes).toBe(bytes);
        time.set(10); time.daytime(false);
        expect(art.tile.tint).toBe(0xaabbcc); expect(draws[0].alpha).toBe(0);
        time.set(21); events.emit('postupdate');
        expect(draws[0].alpha).toBe(1);
        const blocked = cache.acquire({}, cache.budget, () => { throw new Error('live resources cannot be evicted'); });
        expect(await blocked.ready).toBeNull(); blocked.release();
        lighting.destroy(); lighting.destroy();
        expect(art.tile.tint).toBe(0xaabbcc);
        expect(factory.clones[0].destroy).toHaveBeenCalledOnce(); expect(draws[0].destroy).toHaveBeenCalledOnce();
        const all = cache.acquire({}, cache.budget, () => ({ bytes: cache.budget, destroy: vi.fn() }));
        expect(await all.ready).not.toBeNull();
        expect(scene.textures.remove).toHaveBeenCalledTimes(3);
        all.release(); cache.destroy();
    });

    it.each(['before bake', 'after raster'] as const)('cancels lazy tile work %s and isolates re-entry', async stage => {
        const { scene, draws, events } = sceneFixture(), time = clock();
        const art = windowArt(scene), factory = cloneFactory(scene), cache = lightingCache(scene.textures);
        time.daytime(true);
        const old = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        old.mount({ tileLayers: [art.layer] }); old.tileWindows([art.layer], art.seeds);
        time.daytime(false);
        if (stage === 'after raster') {
            await Promise.resolve();
            expect(art.addCanvas).toHaveBeenCalledOnce();
        }
        events.emit('shutdown');
        expect(time.listeners.size).toBe(0);
        const next = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        next.mount({ tileLayers: [art.layer] }); next.tileWindows([art.layer], art.seeds);
        await next.ready(); await old.ready();
        expect(factory.clones).toHaveLength(1); expect(draws).toHaveLength(1);
        expect(draws[0].alpha).toBeGreaterThan(0);
        old.destroy();
        expect(draws[0].destroy).not.toHaveBeenCalled();
        expect(time.listeners.size).toBe(1);
        next.destroy();
        const all = cache.acquire({}, cache.budget, () => ({ bytes: cache.budget, destroy: vi.fn() }));
        expect(await all.ready).not.toBeNull(); all.release(); cache.destroy();
        expect(cache.bytes).toBe(0);
    });

    it('keeps pending tile preparations invisible during sleep and resumes the current frame', async () => {
        const { scene, draws, events } = sceneFixture(), time = clock();
        const art = windowArt(scene), factory = cloneFactory(scene);
        time.daytime(true);
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: [art.layer] }); lighting.tileWindows([art.layer], art.seeds);
        time.daytime(false); events.emit('sleep');
        await lighting.ready();
        expect(factory.clones).toHaveLength(1); expect(factory.clones[0].alpha).toBe(0);
        expect(draws).toHaveLength(1); expect(draws[0].alpha).toBe(0);
        expect(art.tile.tint).toBe(0xaabbcc);
        time.set(10); events.emit('wake');
        expect(factory.clones[0].alpha).toBe(0); expect(draws[0].alpha).toBe(0);
        time.set(21); time.motion();
        expect(factory.clones[0].alpha).toBe(1); expect(draws[0].alpha).toBe(1);
        lighting.destroy(); lightingCache(scene.textures).destroy();
    });

});

/**
 * The Canvas renderer draws no tint, so a map's night there is the light
 * map's MULTIPLY ambient over the world, not a per-sprite grade
 * (`CANVAS_NIGHT_REACH_PX`'s doc).
 */
describe('district lighting on the Canvas renderer', () => {
    function canvasScene() {
        const fixture = sceneFixture();
        (fixture.scene.game.renderer as unknown as { type: number }).type = 1;
        const rects: Record<string, unknown>[] = [];
        Object.assign(fixture.scene.add, {
            rectangle: vi.fn((x: number, y: number, w: number, h: number, color: number) => {
                const rect: Record<string, unknown> = {
                    x, y, w, h, color, visible: true, destroyed: false,
                    setOrigin: () => rect,
                    setDepth: (depth: number) => Object.assign(rect, { depth }),
                    setName: (name: string) => Object.assign(rect, { name }),
                    setBlendMode: (blendMode: number) => Object.assign(rect, { blendMode }),
                    setVisible: (visible: boolean) => Object.assign(rect, { visible }),
                    setFillStyle: (fill: number) => Object.assign(rect, { color: fill }),
                    destroy: () => Object.assign(rect, { destroyed: true }),
                };
                rects.push(rect);
                return rect;
            }),
        });
        return { ...fixture, rects };
    }

    it('lays one MULTIPLY ambient over the world by night, and leaves every sprite untinted', () => {
        const { scene, rects } = canvasScene(), time = clock();
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        const sprite = new LightingSpriteFixture();
        lighting.register({ sprite: sprite.asSprite(), kind: 'actor' });
        lighting.mount({ tileLayers: [] });
        expect(rects).toHaveLength(1);
        const night = rects[0]!;
        expect(night).toMatchObject({ name: 'light-map:canvas', blendMode: 2, depth: DISTRICT_LIGHTING_DEPTHS.lightMap, visible: true });
        expect(night['color']).not.toBe(0xffffff);
        // It reaches past any map, so a letterbox's mirrored margin darkens with it.
        expect(night['x']).toBeLessThan(-8000);
        expect(night['w']).toBeGreaterThan(30_000);
        expect(sprite.tintTopLeft, 'no per-sprite grade on Canvas').toBe(0xffffff);
        lighting.destroy();
        expect(night['destroyed']).toBe(true);
    });

    it('follows the hour, and hides while asleep and when the profile is always daytime', () => {
        const { scene, rects, events } = canvasScene(), time = clock();
        const brightness = (color: unknown) => [16, 8, 0].reduce((sum, shift) => sum + (((color as number) >> shift) & 255), 0);
        time.set(12);
        const lighting = DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: [] });
        const night = rects[0]!;
        const noon = brightness(night['color']);
        time.set(22); scene.game.events.emit('focus');
        expect(night['visible']).toBe(true);
        expect(brightness(night['color']), 'night is darker than noon').toBeLessThan(noon);
        events.emit('sleep');
        expect(night['visible']).toBe(false);
        events.emit('wake');
        expect(night['visible']).toBe(true);
        time.daytime(true);
        expect(night['visible']).toBe(false);
        lighting.destroy();
    });

    it('a map with its own light map (the square, a zone) gets none, and WebGL never does', () => {
        const canvas = canvasScene(), time = clock();
        DistrictLighting.create(canvas.scene, { lighting: { lightMap: true } }, time as unknown as TownLightingService)!.destroy();
        expect(canvas.rects).toHaveLength(0);
        const { scene } = sceneFixture();
        const add = vi.fn();
        Object.assign(scene.add, { rectangle: add });
        DistrictLighting.create(scene, { lighting: {} }, time as unknown as TownLightingService)!.destroy();
        expect(add).not.toHaveBeenCalled();
    });
});
