import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { DungeonLoaderService } from './dungeon-loader.service';

/**
 * Tileset loading, and specifically WHOSE failure counts.
 *
 * Phaser's loader is one shared queue per scene, and `loaderror` fires for
 * every file in it. This service used to reject on the first one it saw,
 * whatever it was — so the 404 on `bg/manifest.json` (a sheet category the
 * CDN has not been given yet, queued by every scene through
 * `SheetLoaderService.preloadManifests`) landed in the middle of the tileset
 * fetch and took it down: `Tileset not found: TinyWoods`, thrown with the
 * TinyWoods atlas sitting on the CDN, 200, intact. Every dungeon e2e spec
 * timed out at "the floor never staged", and the badge work this spec was
 * written alongside could not be verified in a real scene at all.
 *
 * The two cases below are the whole fix: somebody else's 404 is not ours,
 * and ours still is.
 */

const MAP = 'TinyWoods';
const ATLAS = `dungeon:atlas:${MAP}`;
const IMAGE = `dungeon:tiles:${MAP}`;

function setup() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    return { fake, loader: TestBed.inject(DungeonLoaderService) };
}

describe('DungeonLoaderService', () => {
    beforeEach(() => {
        // `exists()` HEADs both files before anything is queued — that, not
        // the loaderror listener, is what answers "is this tileset real?".
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: true })),
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the atlas and the plain image under their own keys', async () => {
        const { fake, loader } = setup();

        const result = await loader.load(fake.scene, MAP);

        expect(result?.state).toBe('loaded');
        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: ATLAS,
                urls: [
                    `https://cdn.test/tilesets/${MAP}/dungeon-atlas.png`,
                    `https://cdn.test/tilesets/${MAP}/dungeon-atlas.json`,
                ],
            },
            {
                kind: 'image',
                key: IMAGE,
                urls: [`https://cdn.test/tilesets/${MAP}/dungeon-atlas.png`],
            },
        ]);
    });

    it('survives another file 404ing in the same batch', async () => {
        const { fake, loader } = setup();
        // What actually happens today: `bg/` has no manifest on the CDN.
        fake.failLoads('sheet_bg_manifest');
        fake.scene.load.atlas('sheet_bg_manifest', 'https://cdn.test/bg/manifest.json', '');

        const result = await loader.load(fake.scene, MAP);

        expect(result?.state).toBe('loaded');
        expect(loader.get(MAP)?.error).toBeUndefined();
    });

    it('still fails when the tileset itself 404s', async () => {
        const { fake, loader } = setup();
        fake.failLoads(ATLAS);

        const result = await loader.load(fake.scene, MAP);

        expect(result).toBeUndefined();
        expect(loader.get(MAP)?.state).toBe('error');
    });

    it('reports the miss before queuing anything when the files are absent', async () => {
        const { fake, loader } = setup();
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: false })),
        );

        const result = await loader.load(fake.scene, 'NoSuchDungeon');

        expect(result).toBeUndefined();
        expect(fake.loads).toEqual([]);
        expect(loader.get('NoSuchDungeon')?.error).toBe('Missing atlas files');
    });

    it.each(['shutdown', 'destroy'])('settles an interrupted swatch batch on %s and permits a later visit', async event => {
        const { fake, loader } = setup();
        fake.deferLoads(true);
        const started = new Promise<void>(resolve => { vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { resolve(); return fake.scene.load; }); });
        const outgoing = loader.load(fake.scene, MAP);
        await started;
        fake.fireSceneEvent(event);
        expect(await outgoing).toBeUndefined();
        expect(loader.get(MAP)).toBeUndefined();
        const incoming = setup().fake;
        expect((await loader.load(incoming.scene, MAP))?.state).toBe('loaded');
        // An old COMPLETE must not overwrite the incoming entry.
        fake.flush();
        expect(loader.get(MAP)?.state).toBe('loaded');
    });

    it('settles shutdown during HEAD without queueing into a restarted loader', async () => {
        const { fake, loader } = setup();
        let release!: (value: { ok: boolean }) => void;
        const head = new Promise<{ ok: boolean }>(resolve => { release = resolve; });
        vi.stubGlobal('fetch', vi.fn(() => head));
        const outgoing = loader.load(fake.scene, MAP);
        fake.fireSceneEvent('shutdown');
        expect(await outgoing).toBeUndefined();
        expect(fake.loads).toEqual([]);
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const incoming = await loader.load(fake.scene, MAP);
        expect(incoming?.state).toBe('loaded');
        const loads = [...fake.loads];
        release({ ok: true });
        await head;
        await Promise.resolve();
        expect(fake.loads).toEqual(loads);
        expect(loader.get(MAP)).toBe(incoming);
    });

    it('keeps a replacement request owned when an older visit cancels', async () => {
        const { fake: outgoingScene, loader } = setup();
        outgoingScene.deferLoads(true);
        const started = new Promise<void>(resolve => { vi.spyOn(outgoingScene.scene.load, 'start').mockImplementation(() => { resolve(); return outgoingScene.scene.load; }); });
        const outgoing = loader.load(outgoingScene.scene, MAP);
        await started;
        const incomingScene = setup().fake;
        const incoming = await loader.load(incomingScene.scene, MAP);
        outgoingScene.fireSceneEvent('shutdown');
        expect(await outgoing).toBeUndefined();
        expect(loader.get(MAP)).toBe(incoming);
    });

});
