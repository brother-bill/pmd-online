import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SPRING from '../../../../../public/maps/spring.json';
import type { AssetService } from '../../../core/services/asset.service';
import { mountAnimLayer } from '../../../core/scenes/district-kit/district-anim-layer';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import { PAINTED_SEA_STRIP } from '../../../../testing/fixtures/painted-sea-strip';
import { campScenery } from './camp-scenery';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

const spring = readDistrictMap(SPRING);
const sea = PAINTED_SEA_STRIP;
const assets = { getAssetUrl: (path: string) => path } as AssetService;

function fixture(missingFrame = -1) {
    const sprite = { setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(), play: vi.fn(), destroy: vi.fn() };
    const add = { sprite: vi.fn(() => sprite) };
    const load = { spritesheet: vi.fn() };
    const anims = { exists: vi.fn(() => false), create: vi.fn(), generateFrameNumbers: vi.fn(() => []) };
    const scene = {
        textures: { exists: () => true, get: () => ({ has: (frame: string) => frame !== String(missingFrame) }) },
        scene: { isActive: () => true }, add, load, anims,
    } as unknown as Phaser.Scene;
    return { scene, sprite, add, load, anims };
}

describe('camp scenery and animation safety', () => {
    it('drops the broken spring strip without mutating the map and dresses the two banks', () => {
        const before = structuredClone(spring);
        const scenery = campScenery('spring', spring);
        expect(scenery.animLayers).toEqual([]);
        expect(scenery.decorations).toHaveLength(spring.decorations.length + 2);
        expect(spring).toEqual(before);
        expect(campScenery('forest', spring)).toBe(spring);
    });

    it('rejects the real unnamed spring layer once, before loading or drawing anything', async () => {
        const f = fixture();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(await mountAnimLayer(f.scene, assets, 'spring', spring.animLayers[0], { fps: 6 })).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(f.load.spritesheet).not.toHaveBeenCalled();
        expect(f.add.sprite).not.toHaveBeenCalled();
        expect(f.anims.create).not.toHaveBeenCalled();
    });

    it.each([
        { ...sea, sheetSize: [sea.region.w - 1, sea.region.h * sea.frames] as [number, number] },
        { ...sea, sheetSize: [sea.region.w, sea.region.h * sea.frames - 1] as [number, number] },
        { ...sea, frames: 0 },
        { ...sea, frames: 1.5 },
        { ...sea, texOffset: { ...sea.texOffset, dy: 1 } },
    ])('refuses invalid dimensions or an overhanging placement', async layer => {
        const f = fixture();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(await mountAnimLayer(f.scene, assets, 'test', layer, { fps: 6 })).toBeNull();
        expect(f.add.sprite).not.toHaveBeenCalled();
    });

    it.each([false, true])('rejects an incomplete cached sheet even with reducedMotion=%s', async reducedMotion => {
        const f = fixture(sea.frames - 1);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(await mountAnimLayer(f.scene, assets, 'south', sea, { fps: 6, reducedMotion })).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(f.add.sprite).not.toHaveBeenCalled();
        expect(f.anims.generateFrameNumbers).not.toHaveBeenCalled();
    });

    it.each([false, true])('keeps valid sea animation and reduced motion (%s)', async reducedMotion => {
        const f = fixture();
        const mounted = await mountAnimLayer(f.scene, assets, 'south', sea, { fps: 6, reducedMotion });
        expect(mounted).not.toBeNull();
        expect(f.sprite.play).toHaveBeenCalledTimes(reducedMotion ? 0 : 1);
        mounted?.destroy();
        expect(f.sprite.destroy).toHaveBeenCalledOnce();
    });
});
