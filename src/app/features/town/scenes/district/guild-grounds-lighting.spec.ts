import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUILD_GROUNDS_LIGHTING, GUILD_GROUNDS_OPENINGS, GuildOpeningLight } from './guild-grounds-lighting';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import { RESTAURANT_FACADE_LIGHTING, RESTAURANT_FACADE_TEXTURE } from './restaurant-facade';
import { CLUB_MARQUEE_LIGHTING } from './club-marquee';
import { LightingSpriteFixture, canvasFixture, sceneFixture, textureFixture } from '../../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../../shared/lib/lighting/lighting-textures';
import type { WindowSeed } from '../../../../shared/lib/lighting/lighting.types';
import MAP from '../../../../../../public/maps/north.json';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

function bounds(seeds: readonly WindowSeed[], width: number, height: number): void {
    for (const { x, y, opening: r, maxPixels } of seeds) {
        expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(width); expect(r.y + r.height).toBeLessThanOrEqual(height);
        expect(x).toBeGreaterThanOrEqual(r.x); expect(x).toBeLessThan(r.x + r.width);
        expect(y).toBeGreaterThanOrEqual(r.y); expect(y).toBeLessThan(r.y + r.height);
        expect(maxPixels).toBeLessThanOrEqual(r.width * r.height);
    }
}

describe('Guild Grounds authored lighting', () => {
    it('opts the north painting in with bounded openings, pools and static footprints', () => {
        const width = MAP.width * MAP.tilewidth, height = MAP.height * MAP.tileheight;
        expect([width, height]).toEqual([912, 696]);
        expect(NORTH_DESCRIPTOR.lighting).toBe(GUILD_GROUNDS_LIGHTING);
        expect(NORTH_DESCRIPTOR.image).toBe('feature/district/north-v3.png');
        bounds(GUILD_GROUNDS_OPENINGS, width, height);
        for (const pool of GUILD_GROUNDS_LIGHTING.pools ?? []) {
            expect(pool.x - pool.width! / 2).toBeGreaterThanOrEqual(0);
            expect(pool.x + pool.width! / 2).toBeLessThanOrEqual(width);
            expect(pool.y - pool.height! / 2).toBeGreaterThanOrEqual(0);
            expect(pool.y + pool.height! / 2).toBeLessThanOrEqual(height);
        }
        for (const shadow of GUILD_GROUNDS_LIGHTING.buildingShadows ?? []) {
            expect(shadow.points.length).toBeGreaterThanOrEqual(3);
            for (const point of shadow.points) {
                expect(point.x).toBeGreaterThanOrEqual(0); expect(point.x).toBeLessThanOrEqual(width);
                expect(point.y).toBeGreaterThanOrEqual(0); expect(point.y).toBeLessThanOrEqual(height);
            }
        }
    });

    it('keeps the café and marquee profiles local, with no duplicate static pool', () => {
        bounds(RESTAURANT_FACADE_LIGHTING.windows, RESTAURANT_FACADE_TEXTURE.width, RESTAURANT_FACADE_TEXTURE.height);
        expect(RESTAURANT_FACADE_LIGHTING.pool.x).toBe(0);
        expect(CLUB_MARQUEE_LIGHTING.baseY).toBe(0);
        expect(CLUB_MARQUEE_LIGHTING.heads.map(p => p.x)).toEqual([-9, 0, 9]);
        // The static pools are the painting's own doors (tree house, Voltorb's
        // dome, Kecleon's stall); the club and the café light themselves.
        expect(GUILD_GROUNDS_LIGHTING.pools).toHaveLength(3);
        const stations = (MAP.layers.find(layer => layer.name === 'Stations') as unknown as
            { objects: { name: string; x: number; y: number }[] }).objects;
        for (const anchor of ['stadium', 'stadium-door', 'restaurant', 'restaurant-door']) {
            const marker = stations.find(object => object.name === anchor)!;
            for (const pool of GUILD_GROUNDS_LIGHTING.pools!) {
                expect(Math.hypot(pool.x - marker.x, pool.y - marker.y), anchor).toBeGreaterThan(64);
            }
        }
    });

    it("lights Voltorb's dome, which shipped dark, and casts every shadow beside its building", () => {
        const dome = { left: 537, right: 639, top: 420, bottom: 492 };
        const lit = GUILD_GROUNDS_OPENINGS.filter(seed =>
            seed.x > dome.left && seed.x < dome.right && seed.y > dome.top && seed.y < dome.bottom);
        expect(lit.length).toBeGreaterThanOrEqual(1);
        expect(GUILD_GROUNDS_LIGHTING.pools!.some(pool =>
            pool.x > dome.left && pool.x < dome.right && pool.y >= dome.bottom - 4 && pool.y <= dome.bottom + 12)).toBe(true);
        for (const shadow of GUILD_GROUNDS_LIGHTING.buildingShadows!) expect(shadow.points.length).toBeGreaterThanOrEqual(8);
    });

    it('keeps business alpha, source occlusion and depth, and releases pending work on re-entry', async () => {
        const canvas = canvasFixture();
        const create = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tag, options) => tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
        const { scene, draws } = sceneFixture();
        const source = new LightingSpriteFixture(textureFixture()).setPosition(50, 80).setOrigin(0.5, 1).setAlpha(0.5);
        const seeds = [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 4, height: 4 } }];
        const first = new GuildOpeningLight(scene, source.asSprite(), seeds, 12);
        first.destroy();
        const next = new GuildOpeningLight(scene, source.asSprite(), seeds, 12);
        next.update(1);
        await Promise.all([first.ready, next.ready]);
        expect(draws).toHaveLength(1);
        expect(draws[0].depth).toBe(12);
        expect(draws[0].alpha).toBe(0.5);
        next.update(0); expect(draws[0].alpha).toBe(0);
        source.setVisible(false); next.update(1); expect(draws[0].visible).toBe(false);
        next.destroy(); next.destroy();
        expect(draws[0].destroy).toHaveBeenCalledOnce();
        lightingCache(scene.textures).destroy();
    });

    it('tolerates unavailable canvas readback without losing the source artwork', async () => {
        vi.spyOn(document, 'createElement').mockImplementation(() => { throw new Error('allocation unavailable'); });
        const { scene, draws } = sceneFixture();
        const source = new LightingSpriteFixture();
        const light = new GuildOpeningLight(scene, source.asSprite(), [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 4, height: 4 } }], 12);
        await light.ready;
        light.update(1);
        expect(draws).toHaveLength(0);
        expect(source.destroy).not.toHaveBeenCalled();
        light.destroy(); lightingCache(scene.textures).destroy();
    });
});
