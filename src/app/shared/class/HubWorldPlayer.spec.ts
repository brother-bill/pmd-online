import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AssetService } from '../../core/services/asset.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import type { SpriteVariant } from '../lib/dungeon/dungeon-player/sprite-variant';
import { PMDAnimationDriver } from '../lib/dungeon/dungeon-player/pmd-animation-driver';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../config/input-bindings.config';
import { BALANCE } from '../config/balance.config';
import { HubWorldPlayer } from './HubWorldPlayer';

function mount(deferManifest = false, variant?: SpriteVariant, readinessPolicy?: 'intended-only') {
    TestBed.configureTestingModule({ providers: [
        { provide: AssetService, useValue: { getAssetUrl: (url: string) => url } },
    ] });
    const fake = fakePhaserScene(
        makeSpriteManifest(['Idle', 'Walk', 'Attack'], { variants: ['0000', '0000/0001'] }),
    );
    const events = new EventEmitter();
    const key = Object.assign(new EventEmitter(), { isDown: false });
    const addSprite = fake.scene.add.sprite;
    fake.scene.add.sprite = ((...args: Parameters<typeof addSprite>) => {
        const sprite = addSprite(...args);
        // Model Sprite.preDestroy ordering: anims disappears before destroy
        // emits, but scene/body are cleared only after the event returns.
        Object.assign(sprite, { frame: { source: {}, data: {} }, destroy: () => {
            if (!sprite.scene) return;
            if (!sprite.anims) throw new Error('recursive Sprite.destroy');
            Object.assign(sprite, { anims: undefined });
            sprite.emit('destroy');
            Object.assign(sprite, { scene: undefined, body: undefined });
        } });
        return sprite;
    }) as typeof addSprite;
    Object.assign(fake.scene, {
        events,
        input: { keyboard: {
            createCursorKeys: () => ({ up: key, down: key, left: key, right: key }),
            addKey: () => key,
        } },
        physics: { add: { existing: (sprite: object) => Object.assign(sprite, { body: {
            setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn(),
        } }) } },
    });
    fake.deferLoads(deferManifest);
    const init = vi.spyOn(PokemonSpriteManager.prototype, 'initialize');
    const player = TestBed.runInInjectionContext(() => new HubWorldPlayer(fake.scene as Scene, 0, 0, '0025', ['Idle', 'Walk', 'Attack'], variant, readinessPolicy));
    return { fake, events, key, player, init };
}

/** Await the actual manager promise, not a timer or a wall-clock poll. */
async function initialized(f: ReturnType<typeof mount>) {
    await Promise.resolve(); // manifest await → manager.initialize()
    await f.init.mock.results.at(-1)!.value;
    expect(f.player.isReady()).toBe(true);
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

/**
 * `ready` is what a scene waits on (`DistrictScene.waitForPlayerInitialization`).
 *
 * It replaced a five-second poll of `player.sprite`: on a connection where
 * the leader's sheet took longer than that, the square's `onCreate` threw
 * with the camera still hidden and the map stayed black. So these pin the
 * three ways the promise settles, and that elapsed time is not one of them.
 */
describe('HubWorldPlayer.ready', () => {
    async function settledState(promise: Promise<void>): Promise<'pending' | 'resolved' | 'rejected'> {
        let state: 'pending' | 'resolved' | 'rejected' = 'pending';
        promise.then(() => { state = 'resolved'; }, () => { state = 'rejected'; });
        // Several turns: the manifest await, the manager's, the caller's own.
        for (let turn = 0; turn < 10; turn++) await Promise.resolve();
        return state;
    }

    it('stays pending for as long as the sheet is in flight, then resolves with the sprites built', async () => {
        vi.useFakeTimers();
        try {
            const f = mount(true);
            f.fake.flush(); // the manifest lands; the atlas is now in flight
            await vi.advanceTimersByTimeAsync(60_000);
            expect(await settledState(f.player.ready)).toBe('pending');
            expect(f.player.isReady()).toBe(false);

            f.fake.flush();
            await f.player.ready;
            expect(f.player.isReady()).toBe(true);
            expect(f.player.sprite).toBeDefined();
            f.player.destroy();
        } finally {
            vi.useRealTimers();
        }
    });

    it('resolves when the scene shuts down before the manifest lands, with no walker built', async () => {
        const f = mount(true);
        f.events.emit('shutdown');
        // No flush: an aborted loader pass never emits `complete`.
        expect(await settledState(f.player.ready)).toBe('resolved');
        expect(f.player.isReady()).toBe(false);
        expect(f.fake.sprites).toHaveLength(0);
    });

    it('resolves when the scene shuts down with the atlas still in flight', async () => {
        const f = mount();
        f.fake.deferLoads(true);
        await Promise.resolve(); // manifest done, atlas load now in flight
        f.events.emit('shutdown');
        expect(await settledState(f.player.ready)).toBe('resolved');
        expect(f.player.isReady()).toBe(false);
    });

    it('rejects with the load\'s own error when the manifest never arrives', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const f = mount(true);
        f.fake.seedJson('pokemon_0025_manifest', null);
        f.fake.flush();
        await expect(f.player.ready).rejects.toThrow('Manifest not found for Pokemon 0025');
        expect(f.player.isReady()).toBe(false);
        expect(logged).toHaveBeenCalledWith('Failed to initialize HubWorldPlayer:', expect.any(Error));
    });
});

describe('HubWorldPlayer teardown', () => {
    it('cannot initialize or reattach when a manifest completes after shutdown', async () => {
        const f = mount(true);
        f.events.emit('shutdown');
        f.fake.flush();
        await Promise.resolve();
        expect(f.init).not.toHaveBeenCalled();
        expect(f.fake.sprites).toHaveLength(0);
        expect(f.events.eventNames()).toEqual([]);
        expect(f.player.isReady()).toBe(false);
    });

    it('cannot resurrect when atlas loading completes after shutdown', async () => {
        const f = mount();
        f.fake.deferLoads(true);
        await Promise.resolve(); // manifest done, atlas load now in flight
        f.events.emit('shutdown');
        f.fake.flush();
        await f.init.mock.results[0].value;
        expect(f.fake.sprites).toHaveLength(0);
        expect(f.events.eventNames()).toEqual([]);
        expect(f.fake.liveAnimKeys()).toEqual([]);
        expect(f.player.isReady()).toBe(false);
    });

    it('stops update and SPACE callbacks when Phaser destroys a sprite before scene shutdown', async () => {
        const f = mount();
        await initialized(f);
        expect(f.events.listenerCount('update')).toBe(1);
        expect(() => f.player.sprite.destroy()).not.toThrow();
        expect(f.player.isReady()).toBe(false);
        expect(f.events.eventNames()).toEqual([]);
        expect(f.key.listenerCount('down')).toBe(0);
        expect(() => {
            f.events.emit('update');
            f.events.emit('postupdate');
            f.key.emit('down');
            f.events.emit('shutdown');
            f.player.destroy();
        }).not.toThrow();
    });

    it('retires the whole walker if texture teardown precedes sprite destruction', async () => {
        const f = mount();
        await initialized(f);
        Object.assign(f.player.sprite.frame, { source: null, data: null });
        expect(() => f.events.emit('update')).not.toThrow();
        expect(f.player.isReady()).toBe(false);
        expect(f.events.eventNames()).toEqual([]);
        expect(f.key.listenerCount('down')).toBe(0);
    });

    it('keeps one update listener after a live species replacement', async () => {
        const f = mount();
        await initialized(f);
        await f.player.switchPokemon('0001');
        expect(f.player.isReady()).toBe(true);
        expect(f.events.listenerCount('update')).toBe(1);
        expect(f.key.listenerCount('down')).toBe(1);
        expect(() => f.events.emit('update')).not.toThrow();
        f.player.destroy();
    });

    it('re-fits the feet box when the species swap brings a new frame', async () => {
        // The bug this guards (`walker-body.ts`): both physics setups typed
        // `setOffset(8,16)`, which is only the feet of a 32×32 frame. The
        // fake's frames are 24px, so a body that still assumed 32 would write
        // (8,16) here instead of the (4,12) that centres the box on the
        // sprite — and on Articuno's 88px Walk it was out by 28px.
        const f = mount();
        await initialized(f);
        const body = (): { setOffset: Mock; setSize: Mock } =>
            f.player.sprite.body as unknown as { setOffset: Mock; setSize: Mock };
        expect(body().setSize).toHaveBeenCalledWith(16, 16, false);
        expect(body().setOffset).toHaveBeenCalledWith(4, 12);

        // A tick on the same frame is a no-op; a wider frame re-fits — and
        // it happens on 'preupdate', BEFORE Arcade steps on 'update'.
        body().setOffset.mockClear();
        f.events.emit('preupdate');
        expect(body().setOffset).not.toHaveBeenCalled();
        Object.assign(f.player.sprite, { displayOriginX: 44, displayOriginY: 44 });
        f.events.emit('update');
        expect(body().setOffset, 'the physics step must not be the fitter')
            .not.toHaveBeenCalled();
        f.events.emit('preupdate');
        expect(body().setOffset).toHaveBeenCalledWith(36, 44);

        // …and the new walker gets its own fit rather than the old one's.
        await f.player.switchPokemon('0001');
        expect(body().setOffset).toHaveBeenLastCalledWith(4, 12);
    });

    it('does not mount a replacement if shutdown wins the species-swap load', async () => {
        const f = mount();
        await initialized(f);
        f.fake.deferLoads(true);
        const swap = f.player.switchPokemon('0001');
        f.events.emit('shutdown');
        f.fake.flush();
        await swap;
        expect(f.fake.sprites).toHaveLength(2);
        expect(f.player.isReady()).toBe(false);
        expect(f.events.eventNames()).toEqual([]);
        expect(f.key.listenerCount('down')).toBe(0);
    });

    it('keeps the newest species when an older replacement atlas arrives late', async () => {
        const f = mount();
        await initialized(f);
        f.fake.deferLoads(true);

        const oldEvolution = f.player.switchPokemon('0008', ['Idle', 'Walk']);
        const newestEvolution = f.player.switchPokemon('0009', ['Idle', 'Walk', 'Attack']);

        // Manifests, then both scoped atlas batches. Phaser's scene loader is
        // shared, so both requests hear the same completion edges.
        f.fake.flush();
        await Promise.resolve();
        f.fake.flush();
        await Promise.all([oldEvolution, newestEvolution]);

        expect(f.player.currentPokemonId).toBe('0009');
        expect(f.fake.sprites.filter(sprite => sprite.scene)).toHaveLength(2);
        expect(f.fake.liveTextureKeys().length).toBeGreaterThan(0);
        expect(f.fake.liveTextureKeys().every(key => key.includes('0009'))).toBe(true);
        expect(f.fake.liveAnimKeys().length).toBeGreaterThan(0);
        expect(f.fake.liveAnimKeys().every(key => key.startsWith('0009_'))).toBe(true);
    });
});

/**
 * The walker wears the leader's coat (owner report 2026-09-30: a shiny made
 * leader walked the town normal). It builds its own manager, so it is the
 * one render path that picks a coat outside the loader.
 */
describe('HubWorldPlayer coat', () => {
    /** Variant folders every atlas since `from` came out of. */
    const folders = (f: ReturnType<typeof mount>, from = 0) =>
        new Set(
            f.fake.loads
                .slice(from)
                .filter(load => load.kind === 'atlas')
                .map(load => load.urls[0].replace(/^sprites\/\d+\/(.+)\/[^/]+$/, '$1')),
        );

    it('walks a shiny leader in the shiny coat, and never loads the normal one', async () => {
        const f = mount(false, { shiny: true });
        await initialized(f);
        expect(folders(f)).toEqual(new Set(['0000/0001']));
        expect(f.player.currentCoat).toBe(':shiny');
    });

    it('walks a normal leader in the base coat', async () => {
        const f = mount();
        await initialized(f);
        expect(folders(f)).toEqual(new Set(['0000']));
        expect(f.player.currentCoat).toBe('');
    });

    it('a swap re-states the coat: normal to shiny, shiny back to normal', async () => {
        const f = mount();
        await initialized(f);
        let from = f.fake.loads.length;
        await f.player.switchPokemon('0025', undefined, { shiny: true });
        expect(folders(f, from)).toEqual(new Set(['0000/0001']));
        expect(f.player.currentCoat).toBe(':shiny');

        from = f.fake.loads.length;
        await f.player.switchPokemon('0025');
        expect(f.player.currentCoat).toBe('');
        // The base atlases are already in Phaser's cache from the first
        // body, so nothing is queued from the shiny folder.
        expect(folders(f, from).has('0000/0001')).toBe(false);
    });
});

/**
 * Sprint (owner 2026-10-05: "should be able to sprint with Shift"). The
 * walker reads the player's binding through `HeldInputService`, so these
 * press real keys on window — the same events a browser delivers.
 */
describe('HubWorldPlayer sprint', () => {
    const shift = (type: 'keydown' | 'keyup') =>
        window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', code: 'ShiftLeft' }));

    /** The speed the walker last asked Arcade for, world px a second. */
    function lastSpeed(f: ReturnType<typeof mount>): number {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        const [vx, vy] = setVelocity.mock.lastCall as [number, number];
        return Math.hypot(vx, vy);
    }

    afterEach(() => shift('keyup'));

    it('walks at the walk pace, and at the sprint pace while Shift is held', async () => {
        const f = mount();
        await initialized(f);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        f.key.isDown = true; // every direction key in the fake: up-left

        f.events.emit('update');
        expect(lastSpeed(f)).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);
        expect(playWalk).toHaveBeenLastCalledWith('up-left', false);

        shift('keydown');
        f.events.emit('update');
        expect(lastSpeed(f)).toBeCloseTo(BALANCE.walkerRunPxPerSecond, 6);
        // The legs keep pace with the ground.
        expect(playWalk).toHaveBeenLastCalledWith('up-left', BALANCE.walkerRunLegsTimeScale);

        shift('keyup');
        f.events.emit('update');
        expect(lastSpeed(f)).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);
    });

    it('is a real sprint, and its legs are derived from the two paces', () => {
        expect(BALANCE.walkerRunPxPerSecond).toBeGreaterThan(BALANCE.walkerWalkPxPerSecond);
        expect(BALANCE.walkerRunLegsTimeScale).toBe(
            BALANCE.walkerRunPxPerSecond / BALANCE.walkerWalkPxPerSecond,
        );
    });

    it('follows a remap, and does not move at all while UI owns input', async () => {
        const f = mount();
        await initialized(f);
        f.key.isDown = true;
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.SPRINT, { keys: ['v'] });

        shift('keydown');
        f.events.emit('update');
        expect(lastSpeed(f)).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);

        // A dialog or the chat field owns input: no walk, so no sprint either.
        f.player.isUiCaptured = () => true;
        f.events.emit('update');
        expect(lastSpeed(f)).toBe(0);
    });
});


it('forwards intended-only readiness through initialization and replacement without reviving after shutdown', async () => {
    const f = mount(false, undefined, 'intended-only');
    await f.player.ready;
    expect(f.player.sprite.visible).toBe(false);
    expect(f.player.driver!.hasIntendedFrame()).toBe(false);
    const old = f.player.sprite;
    await f.player.switchPokemon('0001');
    expect(old.scene).toBeUndefined();
    expect(f.player.sprite.visible).toBe(false);
    expect(f.player.driver!.hasIntendedFrame()).toBe(false);
    f.events.emit('shutdown');
    f.events.emit('update');
    expect(f.player.isReady()).toBe(false);
    expect(f.player.sprite.scene).toBeUndefined();
    const next = TestBed.runInInjectionContext(() => new HubWorldPlayer(
        f.fake.scene, 0, 0, '0025', ['Idle'], undefined, 'intended-only',
    ));
    await next.ready;
    expect(next.isReady()).toBe(true);
    expect(next.sprite.visible).toBe(false);
    next.destroy();
});
