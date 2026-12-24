import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

const preload = (PlotScene.prototype as unknown as { onDistrictPreload(): void }).onDistrictPreload;

function setup() {
    const fake = fakePhaserScene(makeSpriteManifest([]));
    const subject = {
        load: fake.scene.load,
        textures: fake.scene.textures,
        assetService: { getAssetUrl: (path: string) => `https://assets.example/${path}` },
        sheetLoader: { preloadManifests: vi.fn() },
        particles: { preloadManifest: vi.fn() },
        roomScene: false,
        camp3dWalk: { announce: vi.fn() },
    };
    return { fake, subject };
}

describe('plot furniture preload', () => {
    it('queues no piece\'s picture before the save says what stands here: `PlacedArtLoader` fetches those', () => {
        const { fake, subject } = setup();
        preload.call(subject);
        // The 3D view's code is on its way meanwhile.
        expect(subject.camp3dWalk.announce).toHaveBeenCalledOnce();
        expect(fake.loads.length).toBeGreaterThan(0);
        expect(fake.loads.filter(load => load.key.startsWith('furniture-'))).toEqual([]);
    });
});
