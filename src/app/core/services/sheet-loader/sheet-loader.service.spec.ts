import { describe, beforeEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import Phaser from 'phaser';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`), and the
// loader reaches for `Phaser.Loader.Events` — mock the module, event names
// included.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../asset.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { SheetLoaderService, TRANSIENT_RETRY_MS, sheetLoadFailure } from './sheet-loader.service';
import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
} from '../../../../testing/phaser-scene.fake';
import {
    beamManifestFixture,
    iconManifestFixture,
} from '../../../../testing/sheet-manifest.fixture';
import BG_MANIFEST from '../../../../testing/fixtures/bg-manifest.json';

/**
 * `SheetLoaderService` — the one loader for `icon/`, `objects/`, `bg/` and
 * `beam/` (design doc 30 §3, tickets A1 and A7).
 *
 * Two properties carry the ticket. **404-tolerance**: the categories are
 * uploaded one at a time (the beams landed after the icons, `bg/` after
 * both), so a scene that preloads all four has to come up with the ones that
 * exist and no exception from the ones that do not. **Namespaced texture
 * keys**: `objects/` sheet keys like `Stairs_Down.None` are already in the
 * texture registry as plain `load.image` textures the dungeon queues, so an
 * atlas loaded under the bare key would replace a working texture with a
 * frame-addressed one and the stairs would render as the whole sheet.
 *
 * The `bg/` block is A7's: the weather overlays used to fetch backdrops by
 * filename and slice the strip themselves, and the loader is what replaced
 * that. `bg-manifest.json` is the real CDN manifest, so the keys asserted
 * here are the ones `WEATHER_OVERLAYS` names.
 */

function setup(): { fake: FakePhaserScene; loader: SheetLoaderService } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    return {
        fake: fakePhaserScene(makeSpriteManifest(['Idle'])),
        loader: TestBed.inject(SheetLoaderService),
    };
}

/** Preload + init with the fixture manifests in the JSON cache. */
function loaded(): { fake: FakePhaserScene; loader: SheetLoaderService } {
    const { fake, loader } = setup();
    fake.seedJson('sheet_icon_manifest', iconManifestFixture());
    fake.seedJson('sheet_beam_manifest', beamManifestFixture());
    fake.seedJson('sheet_bg_manifest', BG_MANIFEST);
    loader.initFromCache(fake.scene);
    return { fake, loader };
}

describe('SheetLoaderService manifests', () => {
    it('queues one manifest per category, under a per-category cache key', () => {
        const { fake, loader } = setup();
        loader.preloadManifests(fake.scene);

        expect(fake.loads.map(call => [call.key, call.urls[0]])).toEqual([
            ['sheet_icon_manifest', 'https://cdn.test/icon/manifest.json'],
            ['sheet_objects_manifest', 'https://cdn.test/objects/manifest.json'],
            ['sheet_bg_manifest', 'https://cdn.test/bg/manifest.json'],
            ['sheet_beam_manifest', 'https://cdn.test/beam/manifest.json'],
        ]);
    });

    it('asks for each manifest under the build\'s stamp once version.json has one', () => {
        const { fake, loader } = setup();
        vi.spyOn(TestBed.inject(BuildVersionService), 'version').mockReturnValue('2026.11.18+abc1234');
        loader.preloadManifests(fake.scene, ['objects']);

        expect(fake.loads.map(call => call.urls[0])).toEqual(['https://cdn.test/objects/manifest.json?v=2026.11.18%2Babc1234']);
    });

    it('does not re-queue a manifest already in the cache', () => {
        const { fake, loader } = setup();
        fake.seedJson('sheet_icon_manifest', iconManifestFixture());
        loader.preloadManifests(fake.scene, ['icon', 'bg']);

        expect(fake.loads.map(call => call.key)).toEqual(['sheet_bg_manifest']);
    });

    it('comes up with the categories that exist and stays empty for the rest', () => {
        const { loader } = loaded();

        expect(loader.isReady('icon')).toBe(true);
        expect(loader.list('icon').map(sheet => sheet.key)).toEqual([
            'Arrow_Down_Blue.None',
            'Sleep.Dir2',
        ]);
        // `objects/manifest.json` was never seeded: a category whose manifest
        // did not land is empty, not an exception and not a ready flag.
        expect(loader.isReady('objects')).toBe(false);
        expect(loader.list('objects')).toEqual([]);
        expect(loader.exists('objects', 'Stairs_Down.None')).toBe(false);
    });

    it('flattens beam layers into sheets, dropping the 1×1 placeholders', () => {
        const { loader } = loaded();

        expect(loader.beams().map(beam => beam.key)).toEqual(['Beam', 'Lightning', 'Column_Blue']);
        // Lightning and Column_Blue declare a 1×1 tail: that is the dump's
        // way of saying "no tail", not a one-pixel sprite to draw.
        expect(loader.beamLayers('Lightning').map(layer => layer.name)).toEqual(['Body', 'Head']);
        expect(loader.beamLayers('Beam').map(layer => layer.name)).toEqual([
            'Tail',
            'Body',
            'Head',
        ]);
        // A 32×1 stretch body is NOT a placeholder — only 1×1 is.
        expect(loader.beamLayers('Column_Blue').map(layer => layer.name)).toEqual(['Body', 'Head']);
        expect(loader.list('beam').map(sheet => sheet.key)).toContain('Lightning.Body.None');
        expect(loader.list('beam').map(sheet => sheet.key)).not.toContain('Lightning.Tail.None');
    });

    it('reports an unknown beam as having no layers', () => {
        const { loader } = loaded();
        expect(loader.beamLayers('Not_A_Beam')).toEqual([]);
        expect(loader.beam('Not_A_Beam')).toBeUndefined();
    });
});

describe('SheetLoaderService.ensureLoaded', () => {
    it('loads the atlas under a namespaced key, from the category prefix', async () => {
        const { fake, loader } = loaded();

        await expect(
            loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8),
        ).resolves.toBe(true);

        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: 'sheet:icon:Arrow_Down_Blue.None',
                urls: [
                    'https://cdn.test/icon/Arrow_Down_Blue.None.png',
                    'https://cdn.test/icon/Arrow_Down_Blue.None.json',
                ],
            },
        ]);
    });

    it('loads each atlas once, however many times it is asked for', async () => {
        const { fake, loader } = loaded();

        await loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);
        await loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);

        expect(fake.loads).toHaveLength(1);
    });

    it('resolves false for a sheet the manifest does not list', async () => {
        const { fake, loader } = loaded();

        await expect(loader.ensureLoaded(fake.scene, 'icon', 'Nope.None')).resolves.toBe(false);
        expect(fake.loads).toEqual([]);
    });

    it('resolves false on a 404 and never asks for it again', async () => {
        const { fake, loader } = loaded();
        fake.failLoads('sheet:icon:Sleep.Dir2');

        await expect(loader.ensureLoaded(fake.scene, 'icon', 'Sleep.Dir2')).resolves.toBe(false);
        expect(fake.loads).toHaveLength(1);

        // Remembered: a missing sheet costs one request for the whole session.
        await expect(loader.ensureLoaded(fake.scene, 'icon', 'Sleep.Dir2')).resolves.toBe(false);
        expect(fake.loads).toHaveLength(1);
    });

    it('ignores another key failing on the shared loader', async () => {
        const { fake, loader } = loaded();
        fake.failLoads('some-other-scene-asset');
        fake.scene.load.atlas('some-other-scene-asset', 'a.png', 'a.json');

        await expect(loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None')).resolves.toBe(
            true,
        );
    });
});

describe('SheetLoaderService.createAnimations', () => {
    let fake: FakePhaserScene;
    let loader: SheetLoaderService;

    beforeEach(() => {
        ({ fake, loader } = loaded());
    });

    it('builds <key>_<row>_<col>.png frames from the sheet geometry', () => {
        const create = vi.spyOn(fake.scene.anims, 'create');

        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);

        const config = create.mock.calls[0][0] as unknown as {
            key: string;
            frameRate: number;
            frames: { key: string; frame: string }[];
        };
        expect(config.key).toBe('sheet:icon:Arrow_Down_Blue.None:down@8');
        expect(config.frameRate).toBe(8);
        expect(config.frames).toHaveLength(11);
        expect(config.frames[0]).toEqual({
            key: 'sheet:icon:Arrow_Down_Blue.None',
            frame: 'Arrow_Down_Blue.None_000_000.png',
        });
        expect(config.frames[10].frame).toBe('Arrow_Down_Blue.None_000_010.png');
    });

    it('splits a multi-row sheet one animation per row direction', () => {
        const create = vi.spyOn(fake.scene.anims, 'create');

        expect(loader.createAnimations(fake.scene, 'icon', 'Sleep.Dir2', 12)).toEqual([
            'sheet:icon:Sleep.Dir2:down@12',
            'sheet:icon:Sleep.Dir2:up@12',
        ]);
        const rows = create.mock.calls.map(
            call => (call[0] as unknown as { frames: { frame: string }[] }).frames[0].frame,
        );
        expect(rows).toEqual(['Sleep.Dir2_000_000.png', 'Sleep.Dir2_001_000.png']);
    });

    it('keys animations by fps — the same strip plays at different rates', () => {
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 24);
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);

        expect(fake.createdAnims).toEqual([
            'sheet:icon:Arrow_Down_Blue.None:down@8',
            'sheet:icon:Arrow_Down_Blue.None:down@24',
        ]);
    });

    it('keys a looping registration apart from a one-shot at the same rate', () => {
        const create = vi.spyOn(fake.scene.anims, 'create');

        // An ambient prop loops the strip forever (doc 30 §3.2, A6); a badge
        // plays the same sheet once. Two animations, not one — and the
        // one-shot key keeps the shape every existing caller already reads.
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8, -1);

        expect(fake.createdAnims).toEqual([
            'sheet:icon:Arrow_Down_Blue.None:down@8',
            'sheet:icon:Arrow_Down_Blue.None:down@8r-1',
        ]);
        const repeats = create.mock.calls.map(
            call => (call[0] as unknown as { repeat: number }).repeat,
        );
        expect(repeats).toEqual([0, -1]);
        expect(loader.resolveAnim(fake.scene, 'icon', 'Arrow_Down_Blue.None', 'down', 8, -1)).toBe(
            'sheet:icon:Arrow_Down_Blue.None:down@8r-1',
        );
    });

    it('falls back to the row the sheet actually has when asked for another', () => {
        loader.createAnimations(fake.scene, 'icon', 'Arrow_Down_Blue.None', 8);

        expect(loader.resolveAnim(fake.scene, 'icon', 'Arrow_Down_Blue.None', 'up', 8)).toBe(
            'sheet:icon:Arrow_Down_Blue.None:down@8',
        );
        // Nothing registered at this rate — better null than a Phaser warning.
        expect(
            loader.resolveAnim(fake.scene, 'icon', 'Arrow_Down_Blue.None', 'down', 30),
        ).toBeNull();
    });

    it('does nothing for an unknown key', () => {
        expect(loader.createAnimations(fake.scene, 'icon', 'Nope.None')).toEqual([]);
        expect(fake.createdAnims).toEqual([]);
    });
});

/**
 * `bg/` — the backdrops (design doc 17, ticket A7). Nothing here is special
 * to the category: that IS the ticket. A bg key's suffix is its frame count
 * (`Snow.16`), so the two numbers the old weather slicer typed and measured
 * are both read off the manifest now.
 */
describe('SheetLoaderService — bg backdrops', () => {
    it('stages every sky WEATHER_OVERLAYS names', () => {
        const { loader } = loaded();

        expect(loader.isReady('bg')).toBe(true);
        for (const key of [
            'Heat_Wave.1',
            'Sandstorm.1',
            'Blizzard.1',
            'Snow.16',
            'Clouds_Overhead.1',
            'Fog.1',
        ]) {
            expect(loader.exists('bg', key), key).toBe(true);
        }
    });

    it('loads a K-frame strip as one row of K frames, under the bg namespace', async () => {
        const { fake, loader } = loaded();

        await expect(loader.ensureLoaded(fake.scene, 'bg', 'Snow.16', 12)).resolves.toBe(true);

        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: 'sheet:bg:Snow.16',
                urls: ['https://cdn.test/bg/Snow.16.png', 'https://cdn.test/bg/Snow.16.json'],
            },
        ]);
        // 16 frames, 0…15 — the count comes off the manifest, never the name.
        const frames = loader.frameNames('bg', 'Snow.16');
        expect(frames).toHaveLength(16);
        expect(frames[0]).toBe('Snow.16_000_000.png');
        expect(frames[15]).toBe('Snow.16_000_015.png');
        expect(fake.createdAnims).toEqual(['sheet:bg:Snow.16:down@12']);
    });

    it('a single-frame backdrop is one frame, not a whole-strip guess', () => {
        const { loader } = loaded();

        expect(loader.frameNames('bg', 'Fog.1')).toEqual(['Fog.1_000_000.png']);
        // The other K-frame skies in the dump, for the same reason.
        expect(loader.frameNames('bg', 'Distortion.11')).toHaveLength(11);
        expect(loader.frameNames('bg', 'Pre_Battle.4')).toHaveLength(4);
    });

    it('has no frames for a key the manifest never listed', () => {
        const { loader } = loaded();
        expect(loader.frameNames('bg', 'Weather_Fog.None')).toEqual([]);
    });
});


/** Control the loader clock explicitly; shutdown drops the queue before restart. */
function atlasVisit() {
    const { fake, loader } = loaded();
    const emitter = new Phaser.Events.EventEmitter();
    const events = new Phaser.Events.EventEmitter();
    const queued: string[] = [];
    const textures = new Set<string>();
    const load = Object.assign(emitter, {
        state: 0,
        atlas: (key: string) => void queued.push(key),
        start: () => undefined,
    });
    const scene = Object.assign(fake.scene, { load, events, textures: { exists: (key: string) => textures.has(key) } });
    const key = 'sheet:icon:Arrow_Down_Blue.None';
    return {
        scene, loader, queued, emitter, key,
        shutdown: (event: string) => {
            load.state = 4;
            queued.length = 0;
            events.emit(event);
            emitter.removeAllListeners();
        },
        restart: () => { load.state = 0; },
        complete: (available = true) => {
            if (available) for (const key of queued) textures.add(key);
            emitter.emit('complete');
        },
        listenerCount: () => emitter.listenerCount('complete') + emitter.listenerCount('loaderror') +
            events.listenerCount('shutdown') + events.listenerCount('destroy'),
    };
}

describe('sheet atlas visit cancellation', () => {
    for (const event of ['shutdown', 'destroy']) {
        it(`settles ${event}, ignores late completion and retries on restart`, async () => {
            const fake = atlasVisit();
            const once = vi.spyOn(fake.emitter, 'once');
            const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            const lateComplete = once.mock.calls[0][1] as () => void;
            fake.shutdown(event);
            fake.restart();
            fake.complete();
            await expect(pending).resolves.toBe(false);
            expect(fake.loader.isLoaded('icon', 'Arrow_Down_Blue.None')).toBe(false);
            expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(false);
            expect(fake.listenerCount()).toBe(0);
            const retry = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            lateComplete(); // A callback dispatched before shutdown cannot poison the retry.
            expect(fake.queued).toEqual([fake.key]);
            fake.complete();
            await expect(retry).resolves.toBe(true);
            expect(fake.listenerCount()).toBe(0);
        });
    }

    it('does not queue requests against stopped loaders or cache cancellation as missing', async () => {
        const fake = atlasVisit();
        fake.shutdown('shutdown');
        await expect(fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None')).resolves.toBe(false);
        expect(fake.queued).toEqual([]);
        expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(false);
        expect(fake.listenerCount()).toBe(0);
    });

    it('retains the error handler through unrelated failures and cleans up its own failure', async () => {
        const fake = atlasVisit();
        const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
        fake.emitter.emit('loaderror', { key: 'unrelated' });
        expect(fake.emitter.listenerCount('loaderror')).toBe(1);
        fake.emitter.emit('loaderror', { key: fake.key });
        await expect(pending).resolves.toBe(false);
        expect(fake.listenerCount()).toBe(0);
        fake.complete();
        expect(fake.loader.isLoaded('icon', 'Arrow_Down_Blue.None')).toBe(false);
    });

    it('requires the requested texture at batch completion', async () => {
        const fake = atlasVisit();
        const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
        fake.complete(false);
        await expect(pending).resolves.toBe(false);
        expect(fake.loader.isLoaded('icon', 'Arrow_Down_Blue.None')).toBe(false);
        expect(fake.listenerCount()).toBe(0);
    });
});

/*
 * CI run 39694484234: one Cloudflare "Internal Error" (HTTP 500) on
 * `objects/House_Normal_V2.None.json` during one plot visit was remembered as
 * a missing sheet, and every later visit to the base drew no house — without
 * so much as a request — for the rest of the session.
 */
describe('sheet atlas transient failures', () => {
    it('tells a sheet that is not there from a request that failed', () => {
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 404 } })).toBe('missing');
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 403 } })).toBe('missing');
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 500 } })).toBe('transient');
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 503 } })).toBe('transient');
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 429 } })).toBe('transient');
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 408 } })).toBe('transient');
        // Connection dropped or timed out (after Phaser's own maxRetries).
        expect(sheetLoadFailure({ key: 'k', xhrLoader: { status: 0 } })).toBe('transient');
        // No XHR to read: as before, the sheet is treated as missing.
        expect(sheetLoadFailure({ key: 'k' })).toBe('missing');
    });

    it('asks again after a 500 within the same call, and draws when it lands', async () => {
        vi.useFakeTimers();
        try {
            const fake = atlasVisit();
            const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            expect(fake.queued).toEqual([fake.key]);
            fake.emitter.emit('loaderror', { key: fake.key, xhrLoader: { status: 500 } });
            fake.queued.length = 0;
            fake.emitter.emit('complete');
            expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(false);

            await vi.advanceTimersByTimeAsync(TRANSIENT_RETRY_MS[0]);
            expect(fake.queued).toEqual([fake.key]);
            fake.complete();
            await expect(pending).resolves.toBe(true);
            expect(fake.loader.isLoaded('icon', 'Arrow_Down_Blue.None')).toBe(true);
            expect(fake.listenerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('gives up after its retries without remembering the sheet as missing', async () => {
        vi.useFakeTimers();
        try {
            const fake = atlasVisit();
            const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            for (let attempt = 0; attempt <= TRANSIENT_RETRY_MS.length; attempt++) {
                expect(fake.queued).toEqual([fake.key]);
                fake.queued.length = 0;
                fake.emitter.emit('loaderror', { key: fake.key, xhrLoader: { status: 0 } });
                await vi.advanceTimersByTimeAsync(TRANSIENT_RETRY_MS[attempt] ?? 0);
            }
            await expect(pending).resolves.toBe(false);
            expect(fake.queued).toEqual([]);
            expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(false);
            expect(fake.listenerCount()).toBe(0);

            // The next visit asks again, and gets it.
            const next = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            expect(fake.queued).toEqual([fake.key]);
            fake.complete();
            await expect(next).resolves.toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops waiting to retry when the scene shuts down', async () => {
        vi.useFakeTimers();
        try {
            const fake = atlasVisit();
            const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
            fake.emitter.emit('loaderror', { key: fake.key, xhrLoader: { status: 502 } });
            await vi.advanceTimersByTimeAsync(0);
            fake.shutdown('shutdown');
            await expect(pending).resolves.toBe(false);
            await vi.advanceTimersByTimeAsync(TRANSIENT_RETRY_MS[0]);
            expect(fake.queued).toEqual([]);
            expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(false);
            expect(fake.listenerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('still remembers a 404 and never asks for it again', async () => {
        const fake = atlasVisit();
        const pending = fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None');
        fake.emitter.emit('loaderror', { key: fake.key, xhrLoader: { status: 404 } });
        await expect(pending).resolves.toBe(false);
        expect(fake.loader.isMissing('icon', 'Arrow_Down_Blue.None')).toBe(true);
        fake.queued.length = 0;
        await expect(fake.loader.ensureLoaded(fake.scene, 'icon', 'Arrow_Down_Blue.None')).resolves.toBe(false);
        expect(fake.queued).toEqual([]);
    });
});
