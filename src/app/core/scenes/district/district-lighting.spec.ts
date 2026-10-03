import { mountMapDecorations } from './district-props';
import type { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DistrictLighting, DistrictLightingVisit, cloneLightingTileLayer, rasterTileWindows, registerDistrictArt } from './district-lighting';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from './district-plumbing';
import { LightingSpriteFixture, canvasFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import type { TownLightingService } from '../../services/town-lighting/town-lighting.service';
import { PMDAnimationDriver, setPokemonBaseTint } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock({
    Scenes: { Events: { POST_UPDATE: 'postupdate', SLEEP: 'sleep', PAUSE: 'pause', WAKE: 'wake', RESUME: 'resume', SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
    Core: { Events: { FOCUS: 'focus', VISIBLE: 'visible', DESTROY: 'destroy' } },
    GameObjects: { Events: { DESTROY: 'destroy' } }, BlendModes: { NORMAL: 0, ADD: 1 },
}));
afterEach(() => vi.restoreAllMocks());
function clock() {
    let date = new Date(2026, 9, 3, 21);
    let motion = false;
    const listeners = new Set<() => void>();
    return {
        now: () => date,
        profile: (profile: object) => ({ ...profile, get reducedMotion() { return motion; } }),
        subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
        set: (hour: number) => { date = new Date(2026, 9, 4, hour); },
        motion: () => { motion = true; for (const listener of listeners) listener(); },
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
        const base = { ...a.tile };
        const copy = cloneLightingTileLayer(scene, a.layer, ['graded']);
        expect(factory.clones[0].tile).toMatchObject(base);
        expect(factory.clones[0].tile).not.toBe(a.tile);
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
        expect(next.shadow.tintTopLeft).toBe(0x000000);
        expect(label.tintTopLeft).toBe(0xffffff); expect(label.depth).toBe(DISTRICT_DEPTHS.ghostLabel);
        next.sprite.destroy(); lighting.destroy();
        expect(next.sprite.tintTopLeft).toBe(0xffffff);
        expect(time.listeners.size).toBe(0);
    });
});
