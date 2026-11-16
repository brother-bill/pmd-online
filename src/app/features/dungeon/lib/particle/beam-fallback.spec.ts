import { vi } from 'vitest';

// EventBus/Phaser can't boot under jsdom — the loader imports Phaser for its
// types and its Loader events, so the package comes from the ONE shared
// factory. See `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { playParticleEvent } from './play-particle-event';
import { ParticleLoaderService } from './particle-loader.service';
import type { ParticleManifest, ParticleSheet } from './particle-loader.service';
import { AppEvents, EventBus } from '../../../../shared/events';
import { BEAM_HOLD_MS } from '../../config/beam-vfx.config';

/**
 * Electric's beam fallback (design doc 30 §3.3, ticket A5).
 *
 * The decision "this move has no sheet, so draw a `Lightning` bolt instead
 * of a `Spark` puff" is made HERE, at render time, and not once on the
 * attacker's client — a peer replaying our move resolves the key against
 * ITS OWN manifest, exactly like G7's burst fallback does. These specs hold
 * that seam: a resolvable key must never reach the beam branch, and an
 * unresolvable one must produce a beam and no burst.
 */

function sheet(key: string): ParticleSheet {
    const [name] = key.split('.');
    return {
        key,
        name,
        image: `${key}.png`,
        json: `${key}.json`,
        rows: 1,
        frames_per_row: 4,
        frame_width: 32,
        frame_height: 32,
        row_directions: ['down'],
        flip_hint: false,
    };
}

function loaderWith(keys: string[]): ParticleLoaderService {
    const service = TestBed.inject(ParticleLoaderService);
    const manifest: ParticleManifest = {
        version: 'spec',
        count: keys.length,
        particles: keys.map(sheet),
    };
    (service as unknown as { manifest: ParticleManifest }).manifest = manifest;
    // Nothing in these specs should reach the CDN: a resolved key would
    // otherwise try to load an atlas through a mock scene.
    vi.spyOn(service, 'playOnceAt').mockResolvedValue(undefined as never);
    vi.spyOn(service, 'playTo').mockResolvedValue(undefined as never);
    vi.spyOn(service, 'playAt').mockResolvedValue(undefined as never);
    return service;
}

interface Beam {
    key: string;
    from?: { x: number; y: number };
    to?: { x: number; y: number };
    column?: boolean;
    holdMs?: number;
}

async function beamsDuring(fn: () => Promise<void>): Promise<Beam[]> {
    const seen: Beam[] = [];
    const listener = (data: Beam) => void seen.push(data);
    EventBus.on(AppEvents.PLAY_BEAM, listener);
    try {
        await fn();
    } finally {
        EventBus.off(AppEvents.PLAY_BEAM, listener);
    }
    return seen;
}

const BEAM_FALLBACK = {
    key: 'Lightning',
    from: { x: 2, y: 2 },
    to: { x: 5, y: 2 },
    column: false,
};

describe('A5 — the beam fallback replaces the type burst', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('draws the bolt when the move has no sheet of its own', async () => {
        // `Thunderbolt` is genuinely absent from the 665-sheet dump.
        const loader = loaderWith(['Spark.None']);
        const resolved: { keys: string[]; usedFallback: boolean }[] = [];
        const beams = await beamsDuring(() =>
            playParticleEvent(
                {} as never,
                loader,
                {
                    key: 'Thunderbolt',
                    fallbackKey: 'Spark.None',
                    beamFallback: BEAM_FALLBACK,
                    mode: 'once',
                },
                { x: 0, y: 0 },
                { onResolved: (_k, keys, usedFallback) => resolved.push({ keys, usedFallback }) },
            ),
        );
        expect(beams).toEqual([{ ...BEAM_FALLBACK, holdMs: BEAM_HOLD_MS }]);
        // The burst is NOT also played — Electric's fallback is the beam.
        expect(loader.playOnceAt).not.toHaveBeenCalled();
        // …and a probe still learns what rendered, under the beam's key.
        expect(resolved).toEqual([{ keys: ['Lightning'], usedFallback: true }]);
    });

    it('never fires while the move still has a sheet', async () => {
        const loader = loaderWith(['Thunderbolt.None', 'Spark.None']);
        const beams = await beamsDuring(() =>
            playParticleEvent(
                {} as never,
                loader,
                {
                    key: 'Thunderbolt',
                    fallbackKey: 'Spark.None',
                    beamFallback: BEAM_FALLBACK,
                    mode: 'once',
                },
                { x: 0, y: 0 },
            ),
        );
        expect(beams).toEqual([]);
        expect(loader.playOnceAt).toHaveBeenCalled();
    });

    it('leaves non-Electric moves on their burst', async () => {
        const loader = loaderWith(['Ember.None']);
        const beams = await beamsDuring(() =>
            playParticleEvent(
                {} as never,
                loader,
                { key: 'Searing_Shot', fallbackKey: 'Ember.None', mode: 'once' },
                { x: 0, y: 0 },
            ),
        );
        expect(beams).toEqual([]);
        expect(loader.playOnceAt).toHaveBeenCalled();
    });

    it('still draws the bolt when even the type burst is missing', async () => {
        // A manifest with neither key: without the beam this swing would be
        // invisible, which is the whole thing doc 30 §1.7 forbids.
        const loader = loaderWith(['Ember.None']);
        const beams = await beamsDuring(() =>
            playParticleEvent(
                {} as never,
                loader,
                {
                    key: 'Zap_Cannon',
                    fallbackKey: 'Spark.None',
                    beamFallback: BEAM_FALLBACK,
                    mode: 'once',
                },
                { x: 0, y: 0 },
            ),
        );
        expect(beams).toHaveLength(1);
        expect(beams[0].key).toBe('Lightning');
    });
});
