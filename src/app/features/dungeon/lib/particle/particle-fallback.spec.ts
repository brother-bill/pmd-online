import { vi } from 'vitest';

// EventBus/Phaser can't boot under jsdom — the loader imports Phaser for
// its types and its Loader events, so the package comes from the ONE shared
// factory. See `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type { Scene } from 'phaser';
import { TestBed } from '@angular/core/testing';
import { ParticleLoaderService } from './particle-loader.service';
import type { ParticleManifest, ParticleSheet } from './particle-loader.service';
import {
    TYPE_PARTICLE_FALLBACK,
    fallbackParticleKeyForType,
    DEFAULT_PARTICLE_FALLBACK,
} from '../../../../shared/config/type-particle-fallback';
import { getPMDMove } from '../../../../shared/lib/pokemon-data/pmd-move-adapter';
import { vfxHitsFromResults } from '../turn-system/combat-vfx';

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

/**
 * A loader primed with a hand-made manifest — the real one is 665 sheets on
 * the CDN, and what is under test is the RESOLUTION, not the catalogue.
 */
function loaderWith(keys: string[]): ParticleLoaderService {
    const service = TestBed.inject(ParticleLoaderService);
    const manifest: ParticleManifest = {
        version: 'spec',
        count: keys.length,
        particles: keys.map(sheet),
    };
    // initFromCache() is the only way in, and it reads a Phaser scene cache
    (service as unknown as { manifest: ParticleManifest }).manifest = manifest;
    return service;
}

/**
 * Pretend this key's atlas already landed, so a play call skips the loader
 * entirely and hands back a REAL controller (a missing one returns the inert
 * `noopInstance`, which is not what these tests are about).
 */
function primeLoaded(service: ParticleLoaderService, key: string): void {
    (service as unknown as { loaded: Set<string> }).loaded.add(key);
}

interface FakeParticleSprite {
    anims?: { play(config: unknown): void; stop(): void };
    scene?: object;
    destroyCount: number;
    setOrigin(): FakeParticleSprite;
    setDepth(): FakeParticleSprite;
    setFlipX(): FakeParticleSprite;
    setRotation(): FakeParticleSprite;
    setVisible(): FakeParticleSprite;
    on(): FakeParticleSprite;
    off(): FakeParticleSprite;
    destroy(): void;
}

/**
 * A Phaser scene double for the play calls, with ONE property that matters:
 * `destroy()` behaves the way real Phaser's does. `Sprite.preDestroy()` runs
 * `this.anims.destroy(); this.anims = undefined`, and `GameObject.destroy()`
 * bails on an already-destroyed object (`if (!this.scene) return`).
 *
 * `phaser-scene.fake.ts` deliberately models neither — its sprites keep their
 * `anims` forever — so these tests cannot borrow it: a fake that never takes
 * `anims` away cannot fail for the bug they are about.
 */
function fakeParticleScene(): { scene: Scene; sprites: FakeParticleSprite[] } {
    const sprites: FakeParticleSprite[] = [];
    const makeSprite = (): FakeParticleSprite => {
        const sprite: FakeParticleSprite = {
            anims: { play: () => undefined, stop: () => undefined },
            scene: {},
            destroyCount: 0,
            setOrigin: () => sprite,
            setDepth: () => sprite,
            setFlipX: () => sprite,
            setRotation: () => sprite,
            setVisible: () => sprite,
            on: () => sprite,
            off: () => sprite,
            destroy() {
                if (!sprite.scene) return; // already destroyed — real Phaser bails
                sprite.destroyCount++;
                sprite.anims = undefined; // preDestroy()
                sprite.scene = undefined;
            },
        };
        sprites.push(sprite);
        return sprite;
    };
    const scene = {
        anims: { exists: () => true },
        add: { sprite: () => makeSprite() },
        time: { addEvent: () => ({ remove: () => undefined }) },
        tweens: { add: () => ({ remove: () => undefined }) },
    };
    return { scene: scene as unknown as Scene, sprites };
}

describe('move VFX fallback (doc 30 §1.7) — no swing is invisible', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => TestBed.resetTestingModule());

    it('uses the move’s own sheet when the manifest has it', () => {
        const loader = loaderWith(['Ember.None', 'Hit_Neutral.None']);
        expect(loader.resolveKeysWithFallback('Ember', 'Hit_Neutral.None')).toEqual({
            keys: ['Ember.None'],
            usedFallback: false,
        });
    });

    it('falls back to the type key when the move’s own sheet is missing', () => {
        const loader = loaderWith(['Ember.None']);
        // "Searing Shot" ships no sheet — Fire's fallback stands in
        expect(loader.resolveKeysWithFallback('Searing_Shot', 'Ember.None')).toEqual({
            keys: ['Ember.None'],
            usedFallback: true,
        });
    });

    it('renders nothing — and does not throw — when BOTH are missing', () => {
        const loader = loaderWith(['Ember.None']);
        expect(() =>
            loader.resolveKeysWithFallback('Searing_Shot', 'Not_A_Sheet.None'),
        ).not.toThrow();
        expect(loader.resolveKeysWithFallback('Searing_Shot', 'Not_A_Sheet.None')).toEqual({
            keys: [],
            usedFallback: false,
        });
        // …and with no fallback offered at all (a hand-built PLAY_PARTICLE)
        expect(loader.resolveKeysWithFallback('Searing_Shot')).toEqual({
            keys: [],
            usedFallback: false,
        });
    });

    it('keeps every layer of a multi-part move rather than falling back', () => {
        const loader = loaderWith([
            'Petal_Dance_Back.None',
            'Petal_Dance_Flower_Pink.None',
            'Ember.None',
        ]);
        const resolved = loader.resolveKeysWithFallback('Petal_Dance', 'Ember.None');
        expect(resolved.usedFallback).toBe(false);
        expect(resolved.keys).toHaveLength(2);
    });

    it('plays the fallback as ONE sheet, never as a prefix sweep', () => {
        // A bare `Mud` would prefix-match four unrelated sheets; the table
        // holds full manifest keys precisely so this cannot happen.
        const loader = loaderWith([
            'Mud.None',
            'Mud_Bomb_Ball.None',
            'Mud_Shot_Ball.None',
            'Mud_Bomb_Hit.None',
        ]);
        expect(loader.resolveKeysWithFallback('Sand_Attack_XY', 'Mud.None')).toEqual({
            keys: ['Mud.None'],
            usedFallback: true,
        });
    });

    it('logs an unresolvable key at most once', () => {
        const loader = loaderWith(['Ember.None']);
        const reported = (loader as unknown as { reportedMissing: Set<string> }).reportedMissing;
        loader.resolveKeysWithFallback('Searing_Shot', 'Ember.None');
        loader.resolveKeysWithFallback('Searing_Shot', 'Ember.None');
        loader.resolveKeysWithFallback('Searing_Shot', 'Ember.None');
        expect([...reported]).toEqual(['Searing_Shot']);
    });
});

/**
 * The exit-the-house crash, 2026-09-20: leaving a decorated room threw
 * "Cannot read properties of undefined (reading 'stop')" out of
 * `clearAmbience` → `ParticleInstance.stop()`.
 *
 * A controller is allowed to outlive its sprite. `BaseScene.handleShutdown`
 * runs `cleanupScene()` — `children.removeAll(true)` — BEFORE the scene's own
 * `onShutdown`, so every looping ambience emitter is already destroyed by the
 * time the interior's teardown asks it to stop. The throw came out of the
 * middle of that teardown, which then never finished: the room's Angular
 * watcher survived the scene and crashed again on the next signal write.
 * So this is not cosmetic — `stop()` has to be safe on a dead sprite for the
 * teardown after it to run at all.
 */
describe('a particle controller outliving its sprite', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => TestBed.resetTestingModule());

    const KEY = 'Petal_Dance_Back.None';

    function ready() {
        const loader = loaderWith([KEY]);
        primeLoaded(loader, KEY);
        return { loader, ...fakeParticleScene() };
    }

    it('stops a looping emitter Phaser already destroyed, and still resolves', async () => {
        const { loader, scene } = ready();
        const instance = await loader.playLoopAt(scene, KEY, 0, 0);
        const sprite = instance.sprite as unknown as FakeParticleSprite;

        sprite.destroy(); // what children.removeAll(true) did on shutdown
        expect(sprite.anims).toBeUndefined();

        expect(() => instance.stop(true)).not.toThrow();
        // The promise is the contract the callers await; a throw skipped it.
        await expect(instance.whenComplete).resolves.toBeUndefined();
        // …and the second destroy was a no-op, not a double free.
        expect(sprite.destroyCount).toBe(1);
    });

    it('does the same for the once, duration and tween controllers', async () => {
        const { loader, scene } = ready();
        const instances = [
            await loader.playOnceAt(scene, KEY, 0, 0),
            await loader.playForAt(scene, KEY, 0, 0, 500),
            await loader.playTo(scene, KEY, 0, 0, 10, 10),
        ];
        for (const instance of instances) {
            (instance.sprite as unknown as FakeParticleSprite).destroy();
            expect(() => instance.stop(true)).not.toThrow();
            await expect(instance.whenComplete).resolves.toBeUndefined();
        }
    });

    it('still stops a LIVE sprite — the guard must not swallow the real call', async () => {
        const { loader, scene } = ready();
        const instance = await loader.playLoopAt(scene, KEY, 0, 0);
        const sprite = instance.sprite as unknown as FakeParticleSprite;
        const stopped = vi.fn();
        sprite.anims!.stop = stopped;

        instance.stop(true);
        expect(stopped).toHaveBeenCalledOnce();
        expect(sprite.destroyCount).toBe(1);
    });
});

describe('the per-type fallback table', () => {
    it('covers all 18 types and answers for an unknown one', () => {
        expect(Object.keys(TYPE_PARTICLE_FALLBACK)).toHaveLength(18);
        expect(fallbackParticleKeyForType('Fire')).toBe('Ember.None');
        // `???`, Stellar, a mod type — the case the table exists for
        expect(fallbackParticleKeyForType('Stellar')).toBe(DEFAULT_PARTICLE_FALLBACK);
        expect(fallbackParticleKeyForType(undefined)).toBe(DEFAULT_PARTICLE_FALLBACK);
    });

    it('names full manifest keys, never bare prefixes', () => {
        for (const key of Object.values(TYPE_PARTICLE_FALLBACK)) {
            expect(key).toMatch(/^[A-Za-z0-9_]+\.[A-Za-z0-9]+$/);
        }
    });
});

describe('the fallback reaches the renderer', () => {
    it('is carried by every adapted move, from its resolved type', () => {
        expect(getPMDMove('Ember').particleFallbackKey).toBe('Ember.None');
        expect(getPMDMove('Thunderbolt').particleFallbackKey).toBe(
            TYPE_PARTICLE_FALLBACK['Electric'],
        );
        // Unknown move → the Tackle stand-in, which still carries one
        expect(getPMDMove('Not A Real Move').particleFallbackKey).toBe(
            DEFAULT_PARTICLE_FALLBACK,
        );
    });

    it('survives the trip through the replayable VFX shape (MP parity)', () => {
        const hits = vfxHitsFromResults([
            {
                hit: true,
                damage: 5,
                messages: [],
                targetDefeated: false,
                particleKey: 'Searing_Shot',
                particleFallbackKey: 'Ember.None',
                animationType: 'projectile',
                attackerPosition: { x: 1, y: 1 },
                targetPosition: { x: 3, y: 1 },
            },
        ]);
        expect(hits[0].fallbackKey).toBe('Ember.None');
    });
});

describe('ParticleLoaderService.sheet — the manifest row a 3D view plays', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => TestBed.resetTestingModule());

    it('resolves a short key as resolveParticleKey does, and hands back its row', () => {
        const service = loaderWith(['Light_Ball_Yellow.None', 'Petal_Dance_Flower_Pink.None']);
        expect(service.sheet('Light_Ball_Yellow')?.key).toBe('Light_Ball_Yellow.None');
        expect(service.sheet('Petal_Dance_Flower_Pink')?.image).toBe('Petal_Dance_Flower_Pink.None.png');
    });

    it('is null for a sheet the manifest lacks, and before the manifest is in', () => {
        expect(loaderWith(['Light_Ball_Yellow.None']).sheet('Snow')).toBeNull();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        expect(TestBed.inject(ParticleLoaderService).sheet('Light_Ball_Yellow')).toBeNull();
    });
});
