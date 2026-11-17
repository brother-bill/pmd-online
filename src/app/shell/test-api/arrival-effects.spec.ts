import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import Phaser from 'phaser';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import { AssetService } from '../../core/services/asset.service';
import { BeamRenderer } from '../../features/dungeon/lib/sheets/beam-renderer.service';
import { SheetLoaderService } from '../../features/dungeon/lib/sheets/sheet-loader.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../testing/phaser-scene.fake';
import { beamManifestFixture } from '../../../testing/sheet-manifest.fixture';

const testWindow = window as unknown as {
    __pmdTestApi?: { arrivalEffectsIdle(): boolean };
};

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function setup() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
        ],
    });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    fake.seedJson('sheet_beam_manifest', beamManifestFixture());
    TestBed.inject(SheetLoaderService).initFromCache(fake.scene, ['beam']);
    const renderer = TestBed.inject(BeamRenderer);
    // DungeonScene and DistrictScene already own this renderer. The hook
    // reads it through the current scene without importing Phaser at runtime.
    Object.assign(fake.scene, { beamRenderer: renderer });
    const scenes = { getCurrentScene: vi.fn<() => Phaser.Scene | undefined>(() => fake.scene) };
    // Exercise the installed API, with only its scene source and unrelated
    // event-log boot replaced; no save/database boot is needed for this read.
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        scenes,
        installEventLogs: vi.fn().mockResolvedValue(undefined),
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return { fake, renderer, scenes, api };
}

describe('__pmdTestApi.arrivalEffectsIdle', () => {
    it('is a synchronous boolean covering pending columns and still flashes', async () => {
        const { fake, renderer, api } = setup();
        const tile = { x: 2, y: 3 };
        expect(api.arrivalEffectsIdle()).toBe(true);
        fake.deferLoads(true);
        const pending = renderer.play(fake.scene, tile, tile, 'Column_Blue', {
            flashFrame: 6,
            holdMs: 180,
        });
        expect(api.arrivalEffectsIdle()).toBe(false);
        fake.flush();
        const beam = await pending;
        expect(api.arrivalEffectsIdle()).toBe(false);
        fake.fireTimers();
        await beam.whenComplete;
        expect(api.arrivalEffectsIdle()).toBe(true);
    });

    it('reads the current scene on every call and handles scenes without columns', async () => {
        const { fake, renderer, scenes, api } = setup();
        const tile = { x: 2, y: 3 };
        const beam = await renderer.play(fake.scene, tile, tile, 'Column_Blue');
        expect(api.arrivalEffectsIdle()).toBe(false);

        scenes.getCurrentScene.mockReturnValue(undefined);
        expect(api.arrivalEffectsIdle()).toBe(true);
        const other = fakePhaserScene(makeSpriteManifest(['Idle']));
        scenes.getCurrentScene.mockReturnValue(other.scene);
        expect(api.arrivalEffectsIdle()).toBe(true);
        Object.assign(other.scene, { beamRenderer: renderer });
        expect(api.arrivalEffectsIdle()).toBe(true);

        scenes.getCurrentScene.mockReturnValue(fake.scene);
        expect(api.arrivalEffectsIdle()).toBe(false);
        fake.fireSceneEvent(Phaser.Scenes.Events.SHUTDOWN);
        await beam.whenComplete;
        expect(api.arrivalEffectsIdle()).toBe(true);
    });
});
