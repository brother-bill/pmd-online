import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SOUTH from '../../../../../../public/maps/south.json';
import type { AssetService } from '../../../../core/services/asset.service';
import type { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { LightingSpriteFixture, canvasFixture, sceneFixture } from '../../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../../shared/lib/lighting/lighting-textures';
import { lightingAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { SOUTH_DESCRIPTOR, LANDING_LIGHTING, LANDING_OPENINGS, PIER_DECK, pierPlankFrame } from './landing-stations';
import { createLandingPierDeck, mountLandingSea } from './landing-lighting';
import { DistrictLighting } from '../../../../core/scenes/district-kit/district-lighting';
import { animLayerTextureKey } from '../../../../core/scenes/district-kit/district-anim-layer';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { newYorkTime } from '../../../../../testing/civil-time';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

const map = readDistrictMap(SOUTH as TiledMapJson);
const layer = map.animLayers[0];
const mapKey = belowTextureKey(SOUTH_DESCRIPTOR);
const seaKey = animLayerTextureKey(SOUTH_DESCRIPTOR.key, layer);
const assets = { getAssetUrl: (path: string) => path } as AssetService;

function setup(reducedMotion = false, warmSea = true) {
    const fixture = sceneFixture();
    const { scene, draws, events } = fixture;
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) => tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const painting = scene.textures.create(mapKey, [canvas.make(504, 576)])!;
    if (warmSea) {
        const sheet = scene.textures.create(seaKey, [canvas.make(504, 1440)])!;
        for (let frame = 0; frame < 10; frame++) sheet.add(String(frame), 0, 0, frame * 144, 504, 144);
    }
    const sources: LightingSpriteFixture[] = [];
    const play = vi.fn();
    const image = (x: number, y: number, key: string, frame: string | number = '__BASE') => {
        const sprite = new LightingSpriteFixture(scene.textures.get(key)).setPosition(x, y).setFrame(String(frame));
        const cut = sprite.texture.get(String(frame));
        sprite.width = cut.width; sprite.height = cut.height;
        return sprite;
    };
    Object.assign(scene.add, {
        image: (x: number, y: number, key: string, frame?: string | number) => {
            const sprite = image(x, y, key, frame);
            if (key === mapKey) sources.push(sprite); else draws.push(sprite);
            return sprite;
        },
        sprite: (x: number, y: number, key: string, frame: string | number) => {
            const sprite = Object.assign(image(x, y, key, frame), { play });
            sources.push(sprite); return sprite;
        },
    });
    const load = Object.assign(new TestEventEmitter(), { spritesheet: vi.fn(), start: vi.fn() });
    const anims = { exists: vi.fn(() => false), create: vi.fn(), generateFrameNumbers: vi.fn(() => []) };
    Object.assign(scene, { scene: { isActive: () => true }, anims, load });
    let date = newYorkTime(2026, 9, 3, 12);
    const clock = {
        now: () => date,
        profile: () => ({ ...LANDING_LIGHTING, reducedMotion }),
        subscribe: () => () => {},
    } as unknown as TownLightingService;
    const start = () => {
        const lighting = DistrictLighting.create(scene, SOUTH_DESCRIPTOR, clock)!;
        const base = scene.add.image(0, 0, mapKey, '__BASE').setOrigin(0);
        lighting.mount({ below: base, tileLayers: [] });
        createLandingPierDeck(scene, mapKey);
        return { lighting, base };
    };
    const tick = (hour: number, minute = 0, second = 0) => {
        date = newYorkTime(2026, 9, 3, hour, minute, second);
        events.emit('postupdate');
        return lightingAtTime(date, { ...LANDING_LIGHTING, reducedMotion });
    };
    const mountSea = () => mountLandingSea(scene, assets, SOUTH_DESCRIPTOR.key, layer, reducedMotion);
    const cleanup = () => { events.emit('shutdown'); lightingCache(scene.textures).destroy(); };
    return { ...fixture, canvas, painting, sources, play, load, anims, start, tick, mountSea, cleanup };
}


describe('Landing lighting', () => {
    it('leaves the night to the light map, and keeps the shadows of four palms, without treating the deck hole as an opening', () => {
        expect(SOUTH_DESCRIPTOR.lighting).toBe(LANDING_LIGHTING);
        expect(SOUTH.width * SOUTH.tilewidth).toBe(504);
        expect(SOUTH.height * SOUTH.tileheight).toBe(576);
        expect(LANDING_OPENINGS).toEqual([]);
        // The night is `LandingNight`'s: nothing is darkened or lit a second time here.
        expect(LANDING_LIGHTING.lightMap).toBe(true);
        expect(LANDING_LIGHTING.pools).toBeUndefined();
        expect(LANDING_LIGHTING.buildingShadows).toHaveLength(4);
        for (const shadow of LANDING_LIGHTING.buildingShadows ?? []) {
            for (const point of shadow.points) {
                expect(point.x).toBeGreaterThanOrEqual(0);
                expect(point.x + 32 * shadow.height).toBeLessThanOrEqual(504);
                expect(point.y).toBeGreaterThanOrEqual(0);
                expect(point.y + 12 * shadow.height).toBeLessThan(432);
            }
        }
    });

    it('draws the painting, the boards and every sea frame as they are by day, at every hour: the light map darkens them', async () => {
        const h = setup();
        const { lighting, base } = h.start();
        const sea = (await h.mountSea())!;
        await lighting.ready();
        for (const hour of [12, 18, 21]) {
            h.tick(hour);
            for (const sprite of [base, ...h.sources]) expect(sprite.tintTopLeft, `${hour}`).toBe(0xffffff);
        }
        // Nothing is baked or drawn over them.
        expect(h.draws).toEqual([]);
        expect(h.canvas.read).not.toHaveBeenCalled();
        expect(sea.sprite).toMatchObject({ x: 0, y: 432, depth: DISTRICT_DEPTHS.animLayer });
        expect(h.play).toHaveBeenCalledTimes(1);
        sea.destroy(); h.cleanup();
    });

    it('holds the sea on its first frame under reduced motion', async () => {
        const h = setup(true);
        h.start();
        const sea = (await h.mountSea())!;
        h.tick(21);
        expect(h.play).not.toHaveBeenCalled();
        expect(sea.sprite.frame.name).toBe('0');
        sea.destroy(); h.cleanup();
    });

    it('aligns every pier slice and keeps __BASE whole over repeated warm-cache visits', async () => {
        const h = setup();
        for (let visit = 0; visit < 3; visit++) {
            const { base } = h.start();
            const decks = h.sources.filter(sprite => sprite.depth === DISTRICT_DEPTHS.patch && !sprite.destroy.mock.calls.length);
            expect(decks).toHaveLength(4);
            expect(base.frame.name).toBe('__BASE');
            for (const [index, deck] of decks.entries()) {
                expect(deck).toMatchObject({ x: 224, y: 440 + 8 * index, width: 56, height: 8, originX: 0, originY: 0 });
                expect(deck.texture.get(pierPlankFrame(mapKey)))
                    .toMatchObject({ cutX: PIER_DECK.slice.x, cutY: PIER_DECK.slice.y, width: 56, height: 8 });
            }
            expect(h.painting.firstFrame).toBe('__BASE');
            h.events.emit('shutdown');
            for (const sprite of h.sources) sprite.destroy();
        }
        h.cleanup();
    });

    it('leaves the painting and the deck intact when the sea animation is missing', async () => {
        const h = setup(false, false);
        h.start();
        const pending = h.mountSea();
        h.load.emit('loaderror', { key: seaKey });
        expect(await pending).toBeNull();
        expect(h.sources.filter(sprite => sprite.depth === DISTRICT_DEPTHS.patch)).toHaveLength(4);
        expect(h.play).not.toHaveBeenCalled();
        h.cleanup();
    });

    it('destroys an old sea continuation even when the same scene has already restarted', async () => {
        const h = setup();
        h.start();
        const pending = h.mountSea();
        h.events.emit('shutdown');
        h.start();
        expect(await pending).toBeNull();
        const oldSea = h.sources.find(sprite => sprite.texture.key === seaKey)!;
        expect(oldSea.destroy).toHaveBeenCalledOnce();
        h.cleanup();
    });

});
