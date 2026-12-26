import { vi } from 'vitest';

// The loader reads Phaser's Loader event names — the ONE shared factory
// supplies them. See `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Scene } from 'phaser';
import { TestBed } from '@angular/core/testing';
import Phaser from 'phaser';
import { ParticleLoaderService } from './particle-loader.service';
import type { ParticleManifest, ParticleSheet } from './particle-loader.service';

/**
 * Doc 51 §2: a teammate's moves are fetched as their ghost arrives, so their
 * first cast on our screen does not stall on the CDN while its damage number
 * is already up. The preload loads several sheets in ONE loader batch, which
 * is what made the error handling matter: one 404 used to reject every key
 * waiting on that batch, and each of those was then remembered as missing.
 */

function sheet(key: string): ParticleSheet {
    const [name] = key.split('.');
    return {
        key, name, image: `${key}.png`, json: `${key}.json`,
        rows: 1, frames_per_row: 4, frame_width: 32, frame_height: 32,
        row_directions: ['down'], flip_hint: false,
    };
}

function loaderWith(keys: string[]): ParticleLoaderService {
    const service = TestBed.inject(ParticleLoaderService);
    const manifest: ParticleManifest = { version: 'spec', count: keys.length, particles: keys.map(sheet) };
    (service as unknown as { manifest: ParticleManifest }).manifest = manifest;
    // Animation registration is not what is under test
    vi.spyOn(service as unknown as { createAnimations(): void }, 'createAnimations')
        .mockImplementation(() => undefined);
    return service;
}

/** A scene whose loader queues atlases and settles only when told to. */
function fakeLoaderScene() {
    const events = new Phaser.Events.EventEmitter();
    const emitter = new Phaser.Events.EventEmitter();
    const queued: string[] = [];
    const textures = new Set<string>();
    const load = Object.assign(emitter, {
        state: 0,
        atlas: (key: string) => void queued.push(key),
        start: () => undefined,
    });
    const scene = { load, events, textures: { exists: (key: string) => textures.has(key) } } as unknown as Scene;
    return {
        scene,
        queued,
        emitter,
        failFile: (key: string) => { textures.delete(key); emitter.emit('loaderror', { key }); },
        complete: (available = true) => {
            if (available) for (const key of queued) textures.add(key);
            emitter.emit('complete');
        },
        shutdown: (event = 'shutdown') => {
            load.state = 4;
            queued.length = 0;
            events.emit(event);
            emitter.removeAllListeners();
        },
        restart: () => { load.state = 0; },
        listenerCount: () => emitter.listenerCount('loaderror') + emitter.listenerCount('complete') +
            events.listenerCount('shutdown') + events.listenerCount('destroy'),
    };
}

describe('particle preload for a teammate’s moveset (doc 51 §2)', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('fetches what a play of each move would ask for — its own sheet, else its type burst', async () => {
        const loader = loaderWith(['Ember.None', 'Hit_Neutral.None', 'Petal_Dance_Back.None', 'Petal_Dance_Pink.None']);
        const { scene, queued, complete } = fakeLoaderScene();
        const done = loader.preloadMoves(scene, [
            { particleKey: 'Ember' },
            { particleKey: 'Gone_From_The_CDN', particleFallbackKey: 'Hit_Neutral.None' },
            { particleKey: 'Petal_Dance' },
            // A status move with no particle of its own costs nothing
            {},
        ]);
        expect(queued.sort()).toEqual(
            ['Ember.None', 'Hit_Neutral.None', 'Petal_Dance_Back.None', 'Petal_Dance_Pink.None'].sort(),
        );
        complete();
        await done;
        // Loaded now: a play of the same key goes straight to the sprite
        for (const key of queued) expect(loader.isMissing(key)).toBe(false);
        const before = queued.length;
        await loader.ensureLoaded(scene, 'Ember.None');
        expect(queued).toHaveLength(before);
    });

    it('one missing sheet in the batch does not mark the others missing', async () => {
        const loader = loaderWith(['Ember.None', 'Water_Gun.None']);
        const { scene, failFile, complete, listenerCount } = fakeLoaderScene();
        const done = loader.preloadMoves(scene, [{ particleKey: 'Ember' }, { particleKey: 'Water_Gun' }]);
        failFile('Water_Gun.None');
        complete();
        await expect(done).resolves.toBeUndefined();
        expect(loader.isMissing('Water_Gun.None')).toBe(true);
        expect(loader.isMissing('Ember.None')).toBe(false);
        // Every per-key listener is gone once its key settled
        expect(listenerCount()).toBe(0);
    });
});


describe('particle atlas visit cancellation', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

    for (const event of ['shutdown', 'destroy']) {
        it(`settles ${event} without caching a miss and retries after restart`, async () => {
            const loader = loaderWith(['Ember.None']);
            const fake = fakeLoaderScene();
            const once = vi.spyOn(fake.emitter, 'once');
            const pending = loader.ensureLoadedSafe(fake.scene, 'Ember.None');
            const lateComplete = once.mock.calls[0][1] as () => void;
            fake.shutdown(event);
            // Restart before the promise continuation runs, as Phaser can do.
            fake.restart();
            fake.complete();
            await expect(pending).resolves.toBe(false);
            expect(loader.isMissing('Ember.None')).toBe(false);
            expect(fake.listenerCount()).toBe(0);
            const retry = loader.ensureLoadedSafe(fake.scene, 'Ember.None');
            lateComplete(); // An already-dispatched callback from the old batch.
            expect(fake.queued).toEqual(['Ember.None']);
            fake.complete();
            await expect(retry).resolves.toBe(true);
            expect(fake.listenerCount()).toBe(0);
        });
    }

    it('rejects stopped loaders without queuing or permanently marking a miss', async () => {
        const loader = loaderWith(['Ember.None']);
        const fake = fakeLoaderScene();
        fake.shutdown();
        await expect(loader.ensureLoaded(fake.scene, 'Ember.None')).rejects.toThrow('cancelled');
        await expect(loader.ensureLoadedSafe(fake.scene, 'Ember.None')).resolves.toBe(false);
        expect(fake.queued).toEqual([]);
        expect(loader.isMissing('Ember.None')).toBe(false);
        expect(fake.listenerCount()).toBe(0);
    });

    it('does not accept a batch completion without this texture', async () => {
        const loader = loaderWith(['Ember.None']);
        const fake = fakeLoaderScene();
        const pending = loader.ensureLoadedSafe(fake.scene, 'Ember.None');
        fake.complete(false);
        await expect(pending).resolves.toBe(false);
        expect(loader.isMissing('Ember.None')).toBe(true);
        expect(fake.listenerCount()).toBe(0);
    });
});

describe('a sheet wider than the GPU takes', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

    /** `sheet()` is 128px wide, so a 100px limit makes it the wide one. */
    function narrowGpu() {
        const fake = fakeLoaderScene();
        const add = vi.fn(() => ({}));
        Object.assign(fake.scene, { renderer: { getMaxTextureSize: () => 100 } });
        Object.assign(fake.scene.textures, {
            get: () => ({ getSourceImage: () => ({ width: 128, height: 32 }) }), remove: vi.fn(), addAtlasJSONHash: add,
        });
        return { ...fake, add };
    }

    it('is folded before its animations are built', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
        const loader = loaderWith(['Gust.None']);
        const { scene, complete, add } = narrowGpu();
        const animations = vi.mocked((loader as unknown as { createAnimations(): void }).createAnimations);
        const done = loader.ensureLoadedSafe(scene, 'Gust.None');
        complete();
        await expect(done).resolves.toBe(true);
        expect(add.mock.invocationCallOrder[0]).toBeLessThan(animations.mock.invocationCallOrder[0]);
    });

    it('is skipped, never drawn as a black box, when it cannot be folded', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const loader = loaderWith(['Gust.None']);
        const { scene, complete } = narrowGpu();
        const done = loader.ensureLoadedSafe(scene, 'Gust.None');
        complete();
        await expect(done).resolves.toBe(false);
        expect(loader.isMissing('Gust.None')).toBe(true);
    });
});
