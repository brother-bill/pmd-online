import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { SQUARE_WINDOW_SEEDS } from '../../../core/scenes/hub-world/square-lighting';
import { HUB_AMBIENT_PROPS } from '../../../core/scenes/hub-world/hub-ambient-props';
import { DistrictLighting } from '../../../core/scenes/district/district-lighting';
import type { TownLightingService } from '../../../core/services/town-lighting/town-lighting.service';
import { LightingSpriteFixture, sceneFixture, textureFixture } from './lighting-test-fixtures';
import { syncLightingDraw } from './town-lighting';
import { windowMask } from './window-mask';
import openings from './square-window-fixture.json';
import { newYorkTime } from '../../../../testing/civil-time';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/** Measured from 5327.png on 2026-10-04, using town-r3 BUILDINGS and its
 * bounded flood. Rows retain luminance classes: <.2, <.3, <.42, and bright.
 * No CDN or browser needed to check every pane, including Xatu's top-left. */
describe('square night regressions', () => {
    it('lights all title-film openings with two bounded dim rings', () => {
        expect(SQUARE_WINDOW_SEEDS).toHaveLength(openings.length);
        openings.forEach((fixture, index) => {
            const seed = SQUARE_WINDOW_SEEDS[index];
            const { width, height } = fixture.opening;
            expect(seed.opening).toEqual(fixture.opening);
            expect([seed.x, seed.y]).toEqual(fixture.resolved);
            const pixels = new Uint8ClampedArray(width * height * 4);
            fixture.rows.forEach((row, y) => [...row].forEach((value, x) => {
                const luma = [20, 65, 95, 200][Number(value)];
                pixels.set([luma, luma, luma, 255], (y * width + x) * 4);
            }));
            const mask = windowMask(pixels, width, height, [{ ...seed,
                x: seed.x - fixture.opening.x, y: seed.y - fixture.opening.y,
                opening: { x: 0, y: 0, width, height } }]);
            expect(mask, fixture.building).not.toBeNull();
            const alphas = mask!.pixels.filter((_, i) => i % 4 === 3);
            expect(alphas.filter(a => a === 255), `${fixture.building} ${fixture.x},${fixture.y}`).toHaveLength(fixture.fill);
            expect(alphas.filter(a => a === Math.round(255 * 0.78))).toHaveLength(fixture.rings[0]);
            expect(alphas.filter(a => a === Math.round(255 * 0.4))).toHaveLength(fixture.rings[1]);
            for (let y = 0; y < mask!.height; y++) for (let x = 0; x < mask!.width; x++) {
                if (mask!.pixels[(y * mask!.width + x) * 4 + 3]) {
                    expect(fixture.rows[y + mask!.y][x + mask!.x]).not.toBe('3');
                }
            }
        });
        expect(openings.some(seed => seed.x === 632 && seed.y === 388)).toBe(true);
    });

    it('resolves numeric shimmer frame zero as a slice, never the full atlas', () => {
        const source = new LightingSpriteFixture();
        const atlas = textureFixture('dusk-shimmer', 120, 8);
        for (let frame = 0; frame < 12; frame++) atlas.add(frame, 0, frame * 10, 0, 10, 8);
        const draw = new LightingSpriteFixture(atlas);
        // Phaser Texture.get treats numeric zero as firstFrame (__BASE on a bake).
        draw.setFrame = vi.fn((name: string) => {
            const resolved = atlas.get(name || atlas.firstFrame);
            draw.frame = resolved;
            return draw;
        });
        for (let cycle = 0; cycle < 2; cycle++) for (let frame = 0; frame < 12; frame++) {
            source.frame = { name: frame } as unknown as typeof source.frame;
            syncLightingDraw(source.asSprite(), draw.asSprite());
            expect(draw.setFrame).toHaveBeenLastCalledWith(String(frame));
            expect(draw.frame).toMatchObject({ cutX: frame * 10, cutWidth: 10, cutHeight: 8 });
            expect([draw.x, draw.y]).toEqual([source.x, source.y]);
        }
    });

    it('grades every world tile layer, including Kecleon’s painted counter and above-player art', async () => {
        const { scene } = sceneFixture();
        // Exercise the allocation-free tint fallback: the same explicit layer set
        // feeds the baked path, covered by district-lighting.spec.ts.
        Object.assign(scene.game, { renderer: {} });
        const layers = ['Below Player', 'World (Collide)', 'Above Player'].map(name => {
            const tile = { index: 1, tint: 0xffffff };
            const layer = { layer: { name, data: [[tile]] } } as unknown as Phaser.Tilemaps.TilemapLayer;
            return { tile, layer };
        });
        const clock = { now: () => newYorkTime(2026, 9, 4, 21), profile: (p: object) => p, subscribe: () => () => {} };
        const lighting = DistrictLighting.create(scene, { lighting: {} }, clock as unknown as TownLightingService)!;
        lighting.mount({ tileLayers: layers.map(({ layer }) => layer) });
        await lighting.ready();
        for (const { tile } of layers) expect(tile.tint).not.toBe(0xffffff);
        expect(new Set(layers.map(({ tile }) => tile.tint)).size).toBe(1);
        lighting.destroy();
        for (const { tile } of layers) expect(tile.tint).toBe(0xffffff);
    });

    it('removes only the two pale-fringed beds in front of Persian', () => {
        expect(HUB_AMBIENT_PROPS.some(p => p.x === 611 && p.y === 305)).toBe(false);
        expect(HUB_AMBIENT_PROPS.some(p => p.x === 683 && p.y === 289)).toBe(false);
        expect(HUB_AMBIENT_PROPS.some(p => p.x === 294 && p.y === 272)).toBe(true);
    });
});
