import { vi } from 'vitest';

// The loader reads Phaser's Loader event names — the ONE shared factory
// supplies them. See `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Scene } from 'phaser';
import { TestBed } from '@angular/core/testing';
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
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const queued: string[] = [];
    const load = {
        atlas: (key: string) => void queued.push(key),
        start: () => undefined,
        on(event: string, fn: (...args: unknown[]) => void) {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(fn);
            return load;
        },
        once(event: string, fn: (...args: unknown[]) => void) {
            const wrapped = (...args: unknown[]) => {
                listeners.get(event)?.delete(wrapped);
                fn(...args);
            };
            (wrapped as { original?: unknown }).original = fn;
            return load.on(event, wrapped);
        },
        off(event: string, fn: (...args: unknown[]) => void) {
            for (const listener of [...(listeners.get(event) ?? [])]) {
                if (listener === fn || (listener as { original?: unknown }).original === fn) {
                    listeners.get(event)!.delete(listener);
                }
            }
            return load;
        },
    };
    const fire = (event: string, ...args: unknown[]) => {
        for (const listener of [...(listeners.get(event) ?? [])]) listener(...args);
    };
    const scene = { load } as unknown as Scene;
    return {
        scene,
        queued,
        failFile: (key: string) => fire('loaderror', { key }),
        complete: () => fire('complete'),
        listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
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
