import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import type { Scene, Physics } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AssetService } from '../../services/asset.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakeSprite } from '../../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { SUBSTITUTE_SPRITE_ID, provideSpriteFallback } from '../../../shared/lib/pokemon-sprite/sprite-fallback';
import type { SpriteFault } from '../../../shared/lib/pokemon-sprite/sprite-fallback';
import { InputBindingsService } from '../../services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { HubWorldPlayer } from './HubWorldPlayer';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { setVirtualButton, setVirtualPadEnabled, setVirtualStick } from '../../../shared/lib/input/virtual-pad';
import { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { observeResetLifecycle } from '../../../shell/test-api/reset-lifecycle-diagnostics';
import type { ResetLifecycleOwner } from '../../../shell/test-api/reset-lifecycle-diagnostics';
import { ResetDiagnostics } from '../../../../../e2e/helpers/reset-diagnostics';

/**
 * LoaderPlugin.js start/isReady, addFile/keyExists, loadComplete and shutdown:
 * running starts are ignored, additions join, COMPLETE precedes shared emission,
 * shutdown removes listeners without complete. The existing fake still owns the
 * caches/rendering; its eager cache writes are only read after our barriers.
 * No transport/progress timing or real-file processing is simulated here.
 */
function loaderBarrier(fake: ReturnType<typeof fakePhaserScene>, events: EventEmitter) {
    fake.coldManifest();
    const load = fake.scene.load;
    const emitter = new EventEmitter().setMaxListeners(0);
    const originalOnce = load.once.bind(load);
    const originalOn = load.on.bind(load);
    const originalOff = load.off.bind(load);
    let state = 0;
    let starts = 0;
    fake.deferLoads(true);
    Object.assign(load, {
        get state() { return state; },
        isLoading: () => state === 1 || state === 2,
        on: (event: string, callback: (...args: any[]) => void) => {
            if (event === 'start' || event === 'complete') return emitter.on(event, callback);
            return originalOn(event, callback);
        },
        once: (event: string, callback: (...args: any[]) => void) => {
            if (event === 'start' || event === 'complete') return emitter.once(event, callback);
            return originalOnce(event, callback);
        },
        off: (event: string, callback: (...args: any[]) => void) => { originalOff(event, callback); return emitter.off(event, callback); },
        start: () => {
            if (state !== 0 && state !== 3) return load;
            starts++;
            emitter.emit('start');
            state = 1;
            originalOnce('complete', () => {
                if (state !== 1) return;
                state = 3;
                emitter.emit('complete');
            });
            return load;
        },
    });
    // Object.assign copies a getter's value; expose the live scalar explicitly.
    Object.defineProperty(load, 'state', { get: () => state, configurable: true });
    const stop = (terminal: number) => { state = terminal; emitter.removeAllListeners(); };
    // Phaser registers LoaderPlugin shutdown before the player's lifetime.
    events.on('shutdown', () => stop(4));
    events.on('destroy', () => stop(5));
    return { emitter, starts: () => starts, reenter: () => { state = 0; } };
}


interface MountOptions {
    /** The walker's species (default Pikachu, `0025`). */
    id?: string;
    /** The fake manifest's variants (default the base coat and its shiny). */
    variants?: readonly string[];
    /** Runs on the fake before the walker starts loading (`failLoads`, `seedJson`). */
    prepare?: (fake: ReturnType<typeof fakePhaserScene>) => void;
}

function mount(deferManifest = false, variant?: SpriteVariant, readinessPolicy?: 'intended-only', barrier = false, world?: object, opts: MountOptions = {}) {
    TestBed.configureTestingModule({ providers: [
        { provide: AssetService, useValue: { getAssetUrl: (url: string) => url } },
    ] });
    const fake = fakePhaserScene(
        makeSpriteManifest(['Idle', 'Walk', 'Attack'], { variants: opts.variants ?? ['0000', '0000/0001'] }),
    );
    const events = new EventEmitter().setMaxListeners(0);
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
        debugLifecycleVisit: 1,
        input: { keyboard: {
            createCursorKeys: () => ({ up: key, down: key, left: key, right: key }),
            addKey: () => key,
        } },
        physics: { world, add: { existing: (sprite: object) => Object.assign(sprite, { body: {
            setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn(),
        } }) } },
    });
    fake.coldManifest();
    fake.deferLoads(deferManifest);
    const loader = barrier ? loaderBarrier(fake, events) : undefined;
    opts.prepare?.(fake);
    const init = vi.spyOn(PokemonSpriteManager.prototype, 'initialize');
    const player = TestBed.runInInjectionContext(() => new HubWorldPlayer(fake.scene as Scene, 0, 0, opts.id ?? '0025', ['Idle', 'Walk', 'Attack'], variant, readinessPolicy));
    return { fake, events, key, player, init, loader };
}

/** Await the actual manager promise, not a timer or a wall-clock poll. */
async function initialized(f: ReturnType<typeof mount>) {
    await f.player.ready;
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

    it('waits for its owned atlas publication, then resolves with sprites built', async () => {
        const f = mount(true);
        f.fake.flush();
        await vi.waitFor(() => expect(f.init).toHaveBeenCalled());
        expect(await settledState(f.player.ready)).toBe('pending');
        expect(f.player.isReady()).toBe(false);
        f.fake.flush();
        await f.player.ready;
        expect(f.player.isReady()).toBe(true);
        expect(f.player.sprite).toBeDefined();
        f.player.destroy();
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
        await vi.waitFor(() => expect(f.init).toHaveBeenCalled());
        f.events.emit('shutdown');
        expect(await settledState(f.player.ready)).toBe('resolved');
        expect(f.player.isReady()).toBe(false);
    });

    it('resolves with a body when the manifest 404s, and the body falls back to the Substitute doll (#5083)', async () => {
        // A shiny Trumbeak leader: sprite 0732 has no manifest on the CDN
        // (`src/testing/fixtures/sprite-sets.json`, `missing`). The square
        // stayed black because this promise rejected.
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const f = mount(true, { shiny: true }, undefined, false, undefined, {
            id: '0732',
            prepare: fake => {
                fake.failLoads('pokemon_0732_manifest');
                fake.seedJson(`pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`,
                    makeSpriteManifest(['Idle', 'Walk'], { id: SUBSTITUTE_SPRITE_ID, name: 'Missingno_', variants: ['0000', '0001'] }));
            },
        });
        const faults = reportedFaults(f.fake);
        f.fake.flush();
        f.fake.deferLoads(false);

        await f.player.ready;
        expect(f.player.isReady()).toBe(true);
        expect(f.player.currentPokemonId).toBe('0732');
        const body = f.player.sprite as unknown as FakeSprite;
        expect(body.scene).toBe(f.fake.scene);

        // The first idle finds the fault and loads the doll behind it.
        f.events.emit('update', 0, 16);
        await vi.waitFor(() => expect(body.played).toContain(`${SUBSTITUTE_SPRITE_ID}_0001_Idle_down`));
        expect(faults).toEqual([{ species: '0732', variant: '0000', reason: 'manifest-missing' }]);
        expect(logged).not.toHaveBeenCalled();
        f.player.destroy();
    });

    it('walks the base coat when the shiny it was asked for is not on the CDN', async () => {
        const f = mount(false, { shiny: true }, undefined, false, undefined, { variants: ['0000'] });
        const faults = reportedFaults(f.fake);
        await initialized(f);
        f.events.emit('update', 0, 16);
        const body = f.player.sprite as unknown as FakeSprite;
        expect(body.played).toContain('0025_0000_Idle_down');
        expect(f.fake.loads.filter(load => load.kind === 'atlas').every(load => load.urls[0].includes('/0000/'))).toBe(true);
        expect(faults).toEqual([]);
        f.player.destroy();
    });

    it('still rejects for the intended-only policy, whose room goes without an avatar', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const f = mount(true, undefined, 'intended-only');
        f.fake.seedJson('pokemon_0025_manifest', null);
        f.fake.flush();
        await expect(f.player.ready).rejects.toThrow('Sprite resource failed json:pokemon_0025_manifest');
        expect(f.player.isReady()).toBe(false);
        expect(f.fake.sprites).toHaveLength(0);
        expect(logged).toHaveBeenCalledWith('Failed to initialize HubWorldPlayer:', expect.any(Error));
    });
});

/** Give the fake a game, so the walker's fallback breadcrumbs can be read. */
function reportedFaults(fake: ReturnType<typeof fakePhaserScene>): SpriteFault[] {
    const faults: SpriteFault[] = [];
    const game = {};
    Object.assign(fake.scene, { game });
    provideSpriteFallback(game, { resolveUrl: rel => rel, report: fault => void faults.push(fault) });
    return faults;
}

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
        await vi.waitFor(() => expect(f.init).toHaveBeenCalled());
        f.events.emit('shutdown');
        f.fake.flush();
        await f.player.ready;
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

    it('dresses the new body in the old one\'s pieces and nudges after a species replacement', async () => {
        const f = mount();
        await initialized(f);
        const fit = { hat: { x: 2, y: -1, rotation: 5, layer: 'front' as const } };
        const old = f.player.driver!;
        vi.spyOn(old, 'getAccessories').mockReturnValue(['straw-hat']);
        vi.spyOn(old, 'getAccessoryFit').mockReturnValue(fit);
        const dress = vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation(ids => [...ids]);
        await f.player.switchPokemon('0001');
        expect(f.player.driver).not.toBe(old);
        expect(dress).toHaveBeenCalledExactlyOnceWith(['straw-hat'], fit);
        expect(dress.mock.contexts[0]).toBe(f.player.driver);
        dress.mockRestore();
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
        await vi.waitFor(() => expect(f.player.debugLoadSnapshot().replacements.some(row => row.manager.outstanding.some(pass => pass.phase === 'variant'))).toBe(true));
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

    it('scales both paces by paceScale, keeping the ratio and the legs (the Stadium draws it ×3)', async () => {
        const f = mount();
        await initialized(f);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        f.player.paceScale = 3;
        f.key.isDown = true;

        f.events.emit('update');
        const walk = lastSpeed(f);
        expect(walk).toBeCloseTo(BALANCE.walkerWalkPxPerSecond * 3, 6);
        expect(f.player.pacePxPerSecond).toBeCloseTo(walk, 6);

        shift('keydown');
        f.events.emit('update');
        const sprint = lastSpeed(f);
        expect(sprint).toBeCloseTo(BALANCE.walkerRunPxPerSecond * 3, 6);
        expect(f.player.pacePxPerSecond).toBeCloseTo(sprint, 6);
        // The same sprint: the same ratio, and the same leg speed.
        expect(sprint / walk).toBeCloseTo(BALANCE.walkerRunPxPerSecond / BALANCE.walkerWalkPxPerSecond, 6);
        expect(playWalk).toHaveBeenLastCalledWith('up-left', BALANCE.walkerRunLegsTimeScale);

        f.key.isDown = false;
        f.events.emit('update');
        expect(f.player.pacePxPerSecond).toBe(0);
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

/**
 * The spin's stop (`idle-emotes.ts`, owner 2026-12-19): a run in circles turns
 * into a spin, and the keys still held from the circling must not walk on the
 * next frame, or the walk would end the spin at once.
 */
describe('HubWorldPlayer holdUntilReleased', () => {
    function lastSpeed(f: ReturnType<typeof mount>): number {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        const [vx, vy] = setVelocity.mock.lastCall as [number, number];
        return Math.hypot(vx, vy);
    }

    it('stands still with the keys held, until every direction is let go; the next press walks', async () => {
        const f = mount();
        await initialized(f);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        f.key.isDown = true;
        f.events.emit('update');
        expect(f.player.isMoving).toBe(true);

        f.player.holdUntilReleased();
        playWalk.mockClear();
        f.events.emit('update');
        f.events.emit('update');
        expect(lastSpeed(f)).toBe(0);
        expect(f.player.isMoving).toBe(false);
        expect(playWalk).not.toHaveBeenCalled();

        f.key.isDown = false;
        f.events.emit('update');
        expect(f.player.isMoving).toBe(false);

        f.key.isDown = true;
        f.events.emit('update');
        expect(f.player.isMoving).toBe(true);
        expect(lastSpeed(f)).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);
        expect(playWalk).toHaveBeenCalled();
    });

    it('rests the body through setIdle, which a held emote survives', async () => {
        const f = mount();
        await initialized(f);
        const setIdle = vi.spyOn(PMDAnimationDriver.prototype, 'setIdle');
        f.key.isDown = true;
        f.player.holdUntilReleased();
        f.events.emit('update');
        expect(setIdle).toHaveBeenCalled();
    });
});

/**
 * Camera-relative walking on the 3D camp (doc 77 §6, W1): the walker turns
 * its key and stick vector by `inputYaw`, its own field, before the unit
 * clamp and the facing. `walk-input-yaw.spec.ts` has the rotation's
 * geometry; these pin that the walker applies it, and where.
 */
describe('HubWorldPlayer input yaw', () => {
    /** One key per arrow: the shared fake key presses all four at once. */
    function arrowKeys(f: ReturnType<typeof mount>) {
        const keys = {
            up: Object.assign(new EventEmitter(), { isDown: false }),
            down: Object.assign(new EventEmitter(), { isDown: false }),
            left: Object.assign(new EventEmitter(), { isDown: false }),
            right: Object.assign(new EventEmitter(), { isDown: false }),
        };
        // Swapped before `initialize` reaches `setupControls` (it awaits the manifest first).
        Object.assign(f.fake.scene, { input: { keyboard: {
            createCursorKeys: () => keys,
            addKey: () => f.key,
        } } });
        return keys;
    }

    function lastVelocity(f: ReturnType<typeof mount>): [number, number] {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        return setVelocity.mock.lastCall as [number, number];
    }

    it('starts at 0, and a yaw of 0 leaves the velocity bit-identical', async () => {
        const f = mount();
        const keys = arrowKeys(f);
        await initialized(f);
        expect(f.player.inputYaw).toBe(0);
        keys.up.isDown = true;
        keys.left.isDown = true;
        f.events.emit('update');
        const [vx, vy] = lastVelocity(f);
        const speed = BALANCE.walkerWalkPxPerSecond;
        expect(Object.is(vx, (-1 / Math.SQRT2) * speed)).toBe(true);
        expect(Object.is(vy, (-1 / Math.SQRT2) * speed)).toBe(true);
    });

    it('a yaw of 0.4 turns a held up press by 0.4 rad, and faces the turned way', async () => {
        const f = mount();
        const keys = arrowKeys(f);
        await initialized(f);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        keys.up.isDown = true;
        f.player.inputYaw = 0.4;
        f.events.emit('update');
        const [vx, vy] = lastVelocity(f);
        const speed = BALANCE.walkerWalkPxPerSecond;
        expect(Math.hypot(vx, vy)).toBeCloseTo(speed, 9);
        // Up is (0, -1) on the map; turned 0.4 rad it is (-sin, -cos).
        expect(vx).toBeCloseTo(-Math.sin(0.4) * speed, 9);
        expect(vy).toBeCloseTo(-Math.cos(0.4) * speed, 9);
        expect(Math.atan2(-vx, -vy)).toBeCloseTo(0.4, 12);
        // The facing is chosen from the TURNED vector: 0.4 rad (22.9°) is just
        // past up's ±22.5° arc on the map, so the walker faces up-left there,
        // which the 3D billboard then shows from the camera (`pmdDirectionForView`).
        expect(playWalk).toHaveBeenLastCalledWith('up-left', false);
        // The heading the presence sends is the turned one (up is 180°), not the key's.
        expect(f.player.heading).toBeCloseTo(180 - (0.4 * 180) / Math.PI, 9);
    });

    it('a keyboard diagonal keeps its unit length when turned', async () => {
        const f = mount();
        const keys = arrowKeys(f);
        await initialized(f);
        keys.up.isDown = true;
        keys.right.isDown = true;
        f.player.inputYaw = -0.4;
        f.events.emit('update');
        const [vx, vy] = lastVelocity(f);
        expect(Math.hypot(vx, vy)).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 9);
    });
});

/**
 * The controller the player last touched (#7314): an idle device at a
 * lower index (a virtual pad driver, a wheel, a headset) used to be the
 * one gameplay read, so the walker stood still while the menus answered.
 */
describe('HubWorldPlayer on the second controller', () => {
    function pad(index: number, axes: readonly number[]): Gamepad {
        return {
            id: `pad-${index}`,
            index,
            connected: true,
            mapping: 'standard',
            timestamp: 0,
            axes,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        } as unknown as Gamepad;
    }

    function lastVelocity(f: ReturnType<typeof mount>): [number, number] {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        return setVelocity.mock.lastCall as [number, number];
    }

    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    let pads: Gamepad[] = [];

    afterEach(() => {
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else Reflect.deleteProperty(navigator, 'getGamepads');
    });

    it('walks on the second pad\'s stick while pad 0 sits idle', async () => {
        // ONE function over a list that changes: the touch state hangs off it.
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
        const f = mount();
        await initialized(f);

        pads = [pad(0, [0, 0, 0, 0]), pad(1, [0, 0, 0, 0])];
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);

        pads = [pad(0, [0, 0, 0, 0]), pad(1, [1, 0, 0, 0])];
        f.events.emit('update');
        expect(lastVelocity(f)[0]).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);
        expect(lastVelocity(f)[1]).toBe(0);

        // Held there, frame after frame: still walking on pad 1.
        f.events.emit('update');
        expect(lastVelocity(f)[0]).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);

        pads = [pad(0, [0, 0, 0, 0]), pad(1, [0, 0, 0, 0])];
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);
    });
});

/**
 * Turn in place (wiki comments, owner reply 2026-12-09): while the hold is
 * down, a direction turns the walker and no step is taken. The routes are
 * the map's to give (`enableFaceInPlace`, `faceInPlaceRoutes`).
 */
describe('HubWorldPlayer turn in place', () => {
    type FakeKey = EventEmitter & { isDown: boolean };
    const fakeKey = (): FakeKey => Object.assign(new EventEmitter(), { isDown: false });

    /** One key per arrow and per named key, so Z can be held on its own. */
    function separateKeys(f: ReturnType<typeof mount>) {
        const arrows = { up: fakeKey(), down: fakeKey(), left: fakeKey(), right: fakeKey() };
        const named = new Map<string, FakeKey>();
        Object.assign(f.fake.scene, { input: { keyboard: {
            createCursorKeys: () => arrows,
            addKey: (name: string | number) => {
                const id = String(name);
                if (!named.has(id)) named.set(id, fakeKey());
                return named.get(id)!;
            },
        } } });
        return { arrows, named: (id: string) => named.get(id) };
    }

    function lastVelocity(f: ReturnType<typeof mount>): [number, number] {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        return setVelocity.mock.lastCall as [number, number];
    }

    afterEach(() => setVirtualPadEnabled(false));

    it('turns toward a held direction and takes no step while Z is held, and walks again once let go', async () => {
        const f = mount();
        const keys = separateKeys(f);
        await initialized(f);
        f.player.enableFaceInPlace(['Z', 'C', 'R'], LibGamepadButton.Y);
        const setIdle = vi.spyOn(PMDAnimationDriver.prototype, 'setIdle');
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');

        keys.named('Z')!.isDown = true;
        keys.arrows.right.isDown = true;
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);
        expect(f.player.direction).toBe('right');
        expect(f.player.isMoving).toBe(false);
        expect(f.player.facingInPlace).toBe(true);
        expect(f.player.pacePxPerSecond).toBe(0);
        expect(setIdle).toHaveBeenLastCalledWith('right');
        expect(playWalk).not.toHaveBeenCalled();

        // Another direction turns again; the heading presence sends follows.
        keys.arrows.right.isDown = false;
        keys.arrows.up.isDown = true;
        f.events.emit('update');
        expect(f.player.direction).toBe('up');
        expect(f.player.heading).toBe(180);

        keys.named('Z')!.isDown = false;
        f.events.emit('update');
        expect(f.player.facingInPlace).toBe(false);
        expect(lastVelocity(f)[1]).toBeLessThan(0);
        expect(playWalk).toHaveBeenLastCalledWith('up', false);
    });

    it('holding with no direction stands still and keeps the facing', async () => {
        const f = mount();
        const keys = separateKeys(f);
        await initialized(f);
        f.player.enableFaceInPlace(['Z', 'C', 'R'], LibGamepadButton.Y);
        f.player.face('left');
        keys.named('R')!.isDown = true;
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);
        expect(f.player.direction).toBe('left');
    });

    it('does nothing until the map arms it, and only on the keys it was given', async () => {
        const f = mount();
        const keys = separateKeys(f);
        await initialized(f);
        keys.arrows.right.isDown = true;

        // Not armed: no key is taken, and the walker walks.
        f.player.enableFaceInPlace([], null);
        f.events.emit('update');
        expect(lastVelocity(f)[0]).toBeGreaterThan(0);
        expect(keys.named('Z')).toBeUndefined();

        // Armed on Z and R only (the camp keeps C): C is never even captured.
        f.player.enableFaceInPlace(['Z', 'R'], null);
        expect(keys.named('C')).toBeUndefined();
        keys.named('Z')!.isDown = true;
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);
    });

    it('turns on the pad button held with the stick (the touch deck sends the same Y), never when the map kept the button', async () => {
        const f = mount();
        separateKeys(f);
        await initialized(f);
        setVirtualPadEnabled(true);
        setVirtualStick(-1, 0);
        setVirtualButton(LibGamepadButton.Y, true);

        f.player.enableFaceInPlace(['Z'], LibGamepadButton.Y);
        f.events.emit('update');
        expect(lastVelocity(f)).toEqual([0, 0]);
        expect(f.player.direction).toBe('left');

        // The camp keeps Y for its editor: the stick walks, Y held or not.
        f.player.enableFaceInPlace(['Z'], null);
        f.events.emit('update');
        expect(lastVelocity(f)[0]).toBeLessThan(0);
    });

    it('stops a click walk under way, and does nothing while UI owns input', async () => {
        const f = mount();
        const keys = separateKeys(f);
        await initialized(f);
        f.player.enableFaceInPlace(['Z'], null);
        const walk = { active: true, steer: vi.fn(() => ({ x: 1, y: 0 })), cancel: vi.fn() };
        f.player.autoWalk = walk;
        keys.named('Z')!.isDown = true;
        f.events.emit('update', 0, 16);
        expect(walk.cancel).toHaveBeenCalled();
        expect(walk.steer).not.toHaveBeenCalled();
        expect(lastVelocity(f)).toEqual([0, 0]);

        f.player.face('down');
        f.player.isUiCaptured = () => true;
        keys.arrows.left.isDown = true;
        f.events.emit('update', 16, 16);
        expect(f.player.direction).toBe('down');
        expect(f.player.facingInPlace).toBe(false);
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


describe('cold boot ownership barriers (real player/service/manager methods)', () => {
    it('withholds manifest through create, observes preload complete then async variant start, and builds actual sprites', async () => {
        const f = mount(true, undefined, undefined, true);
        const retained = new ResetDiagnostics();
        const owner = Object.assign(f.fake.scene, { player: f.player, debugLifecycleVisit: 1 });
        const observer = observeResetLifecycle(() => [owner as unknown as ResetLifecycleOwner], message => retained.receive(message));
        let created = false;
        const create = f.player.ready.then(() => { created = true; });
        await Promise.resolve();
        expect(created).toBe(false);
        expect(f.player.debugLoadSnapshot()).toMatchObject({ consumer: 'direct player', phase: 'manifest wait', manager: { outstanding: [{ id: 1, phase: 'manifest wait' }] } });
        expect(f.init).not.toHaveBeenCalled();
        f.fake.flush();
        await vi.waitFor(() => expect(f.init).toHaveBeenCalled()); // owned manifest publication starts the variant
        expect(created).toBe(false);
        expect(f.player.debugLoadSnapshot()).toMatchObject({ phase: 'variant wait', manager: { outstanding: [{ id: 2, phase: 'variant' }] } });
        expect(f.loader!.starts()).toBe(2);
        const transitions = retained.snapshot().map(row => JSON.parse(row.message));
        const complete = transitions.findIndex(row => row.event === 'loader complete');
        expect(complete).toBeGreaterThan(0);
        expect(transitions.slice(complete + 1).some(row => row.event === 'loader start')).toBe(true);
        expect(transitions[complete].owners[0].loader.state).toBe(3);
        f.fake.flush();
        await create;
        expect(created).toBe(true);
        expect(f.player.isReady()).toBe(true);
        expect(f.player.sprite.scene).toBe(f.fake.scene);
        expect(f.player.debugLoadSnapshot().manager?.outstanding).toEqual([]);
        observer.close();
        f.player.destroy();
    });

    for (const event of ['shutdown', 'destroy'] as const) {
        for (const phase of ['manifest', 'variant'] as const) {
            it(`retires direct ownership on ${event} during ${phase}, tolerates late completion and re-entry`, async () => {
                const f = mount(true, undefined, undefined, true);
                if (phase === 'variant') { f.fake.flush(); await vi.waitFor(() => expect(f.init).toHaveBeenCalled()); }
                f.events.emit(event);
                let settled = false;
                f.player.ready.then(() => { settled = true; });
                await f.player.ready;
                expect(settled).toBe(true);
                f.fake.flush();
                expect(f.player.debugLoadSnapshot()).toMatchObject({ phase: 'retired', active: false, manager: { destroyed: true, outstanding: [] } });
                expect(f.fake.sprites).toHaveLength(0);
                // A shutdown scene can restart; a destroyed scene must be replaced.
                const incoming = event === 'shutdown' ? f.fake : fakePhaserScene(makeSpriteManifest(['Idle']));
                if (event === 'shutdown') f.loader!.reenter();
                else {
                    const events = new EventEmitter().setMaxListeners(0);
                    Object.assign(incoming.scene, { events, input: f.fake.scene.input, physics: f.fake.scene.physics });
                    loaderBarrier(incoming, events);
                }
                Object.assign(incoming.scene, { debugLifecycleVisit: 2 });
                const next = TestBed.runInInjectionContext(() => new HubWorldPlayer(incoming.scene, 1, 1, '0025', ['Idle']));
                incoming.flush();
                await vi.waitFor(() => expect(next.debugLoadSnapshot().phase).toMatch(/variant wait|ready/));
                incoming.flush();
                await next.ready;
                expect(next.isReady()).toBe(true);
                expect(next.debugLoadSnapshot().visit).toBe(2);
                expect(f.player.debugLoadSnapshot().visit).toBe(1);
                next.destroy();
            });
        }
    }

    it('shares completion edges across direct and cached managers, replaces cache ownership without stale publication', async () => {
        const f = mount(true, undefined, undefined, true);
        const service = TestBed.inject(PokemonLoaderService);
        const pending = service.loadPokemon(f.fake.scene, '0025', 'Pikachu', { animations: ['Idle'] });
        const old = service.debugLoadSnapshots(f.fake.scene)[0];
        expect(old).toMatchObject({ consumer: 'service cache entry', phase: 'manifest wait' });
        expect(old.manager?.manifestKey).toBe(f.player.debugLoadSnapshot().manager?.manifestKey);
        expect(old.manager?.manager).not.toBe(f.player.debugLoadSnapshot().manager?.manager);
        expect(f.loader!.starts()).toBe(1); // start ignored while player's pass runs
        service.unloadPokemon('0025');
        await expect(pending).resolves.toBeUndefined();
        const replacement = service.loadPokemon(f.fake.scene, '0025', 'Pikachu', { animations: ['Idle'] });
        expect(service.debugLoadSnapshots(f.fake.scene)[0].manager?.manager).not.toBe(old.manager?.manager);
        f.fake.flush();
        await vi.waitFor(() => expect(f.player.debugLoadSnapshot().phase).toBe('variant wait'));
        await vi.waitFor(() => expect(service.debugLoadSnapshots(f.fake.scene)[0].phase).toBe('variant wait'));
        f.fake.flush();
        const manager = await replacement;
        await f.player.ready;
        expect(manager?.isReady()).toBe(true);
        expect(f.player.isReady()).toBe(true);
        expect(service.debugLoadSnapshots(f.fake.scene)[0]).toMatchObject({ phase: 'settled', state: 'loaded' });
        service.unloadPokemon('0025');
        f.player.destroy();
    });
});


describe('owned player resource failures', () => {
    it('rejects initial required atlas failure without making the intended player ready', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const f = mount(true, undefined, 'intended-only');
        f.fake.failLoads('Idle_Anim_0025_0000');
        f.fake.flush();
        await vi.waitFor(() => expect(f.init).toHaveBeenCalled());
        f.fake.flush();
        await expect(f.player.ready).rejects.toThrow('image:Idle_Anim_0025_0000');
        expect(f.player.isReady()).toBe(false);
        expect(f.fake.sprites).toHaveLength(0);
        f.player.destroy();
    });

    it('swaps onto a species with no manifest, and the new body falls back (Pikipek into Trumbeak, #5083)', async () => {
        const f = mount();
        await initialized(f);
        const faults = reportedFaults(f.fake);
        const old = f.player.sprite;
        f.fake.coldManifest();
        f.fake.failLoads('pokemon_0732_manifest');
        f.fake.seedJson(`pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`,
            makeSpriteManifest(['Idle', 'Walk'], { id: SUBSTITUTE_SPRITE_ID, name: 'Missingno_', variants: ['0000', '0001'] }));

        await f.player.switchPokemon('0732', undefined, { shiny: true });

        expect(f.player.isReady()).toBe(true);
        expect(f.player.currentPokemonId).toBe('0732');
        expect(old.scene).toBeUndefined();
        const body = f.player.sprite as unknown as FakeSprite;
        expect(body.scene).toBe(f.fake.scene);
        expect(f.events.listenerCount('update')).toBe(1);
        f.events.emit('update', 0, 16);
        await vi.waitFor(() => expect(body.played).toContain(`${SUBSTITUTE_SPRITE_ID}_0001_Idle_down`));
        expect(faults).toEqual([{ species: '0732', variant: '0000', reason: 'manifest-missing' }]);
        f.player.destroy();
    });

    it('retains the old walker and controls when replacement art fails', async () => {
        const f = mount();
        await initialized(f);
        const sprite = f.player.sprite;
        f.fake.failLoads('Idle_Anim_0001_0000');
        await expect(f.player.switchPokemon('0001')).rejects.toThrow('image:Idle_Anim_0001_0000');
        expect(f.player.isReady()).toBe(true);
        expect(f.player.sprite).toBe(sprite);
        expect(f.player.currentPokemonId).toBe('0025');
        expect(sprite.scene).toBe(f.fake.scene);
        const body = sprite.body as Physics.Arcade.Body;
        f.events.emit('update');
        expect(body.setVelocity).toHaveBeenCalled();
        f.player.destroy();
    });
});

/**
 * Click to walk (`click-walk.ts`): the walker follows `autoWalk` only while
 * no key or stick is held, at its own pace, and anything that takes input
 * away ends the walk. The path itself is `click-walk.spec.ts`.
 */
describe('HubWorldPlayer click walk', () => {
    function steerer(direction = { x: 1, y: 0 }) {
        return { active: true, steer: vi.fn(() => direction), cancel: vi.fn(function (this: { active: boolean }) { this.active = false; }) };
    }

    function lastVelocity(f: ReturnType<typeof mount>): [number, number] {
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        return setVelocity.mock.lastCall as [number, number];
    }

    it('walks where the click walk steers, at the walk pace, with a step sized by the frame', async () => {
        const f = mount();
        await initialized(f);
        const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
        const walk = steerer();
        f.player.autoWalk = walk;
        f.events.emit('update', 1000, 20);
        expect(lastVelocity(f)).toEqual([BALANCE.walkerWalkPxPerSecond, 0]);
        expect(walk.steer).toHaveBeenCalledWith({ x: f.player.sprite.x, y: f.player.sprite.y }, BALANCE.walkerWalkPxPerSecond * 0.02, 1000);
        expect(playWalk).toHaveBeenLastCalledWith('right', false);
        expect(f.player.isMoving).toBe(true);
    });

    it('a held key wins and cancels the walk', async () => {
        const f = mount();
        await initialized(f);
        const walk = steerer();
        f.player.autoWalk = walk;
        f.key.isDown = true; // every direction key in the fake: up-left
        f.events.emit('update', 0, 16);
        expect(walk.cancel).toHaveBeenCalled();
        expect(walk.steer).not.toHaveBeenCalled();
        const [vx, vy] = lastVelocity(f);
        expect(vx).toBeLessThan(0);
        expect(vy).toBeLessThan(0);
    });

    it('a dialog or a cutscene taking input cancels the walk and stops the walker', async () => {
        const f = mount();
        await initialized(f);
        const walk = steerer();
        f.player.autoWalk = walk;
        f.player.isUiCaptured = () => true;
        f.events.emit('update', 0, 16);
        expect(walk.cancel).toHaveBeenCalledTimes(1);
        expect(lastVelocity(f)).toEqual([0, 0]);

        const locked = steerer();
        f.player.isUiCaptured = () => false;
        f.player.autoWalk = locked;
        f.player.inputLocked = true;
        f.events.emit('update', 16, 16);
        expect(locked.cancel).toHaveBeenCalledTimes(1);
        expect(locked.steer).not.toHaveBeenCalled();
    });

    /** Arcade's world as the player sees it: fixed 60 Hz steps, and 'worldstep' after each. */
    function arcadeWorld() {
        return Object.assign(new EventEmitter(), { fixedStep: true, fps: 60 });
    }

    /** The body moved `dx, dy` by this frame's steps, which Arcade writes to the sprite only in 'postupdate'. */
    function bodyMoved(f: ReturnType<typeof mount>, dx: number, dy: number): void {
        Object.assign(f.player.sprite.body as object, { prevFrame: { x: 100, y: 100 }, position: { x: 100 + dx, y: 100 + dy } });
    }

    it('steers from where the body stands now, sized to one physics step, not the frame', async () => {
        const world = arcadeWorld();
        const f = mount(false, undefined, undefined, false, world);
        await initialized(f);
        const walk = steerer();
        f.player.autoWalk = walk;
        bodyMoved(f, 6, -2);
        // A slow frame (100ms) still spends the velocity one 1/60 s step at a time.
        f.events.emit('update', 1000, 100);
        expect(walk.steer).toHaveBeenCalledWith(
            { x: f.player.sprite.x + 6, y: f.player.sprite.y - 2 },
            BALANCE.walkerWalkPxPerSecond / 60,
            1000,
        );
    });

    it('shortens a physics step that would carry the walker past the point it walks at, and lands on it', async () => {
        const world = arcadeWorld();
        const f = mount(false, undefined, undefined, false, world);
        await initialized(f);
        const speed = BALANCE.walkerWalkPxPerSecond;
        const step = 1 / 60;
        const x0 = f.player.sprite.x;
        const y0 = f.player.sprite.y;
        // Aim half a step to the right of where the body will stand.
        const walk = { ...steerer(), aim: { x: x0 + 10 + (speed * step) / 2, y: y0 } };
        f.player.autoWalk = walk;
        bodyMoved(f, 0, 0);
        f.events.emit('update', 0, 16);
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        setVelocity.mockClear();

        // Next frame, a step lands the body 10px on: half a step short of the aim.
        bodyMoved(f, 10, 0);
        world.emit('worldstep', step);
        const [vx, vy] = setVelocity.mock.lastCall as [number, number];
        expect(vx * step).toBeCloseTo((speed * step) / 2, 6);
        expect(vy).toBeCloseTo(0, 6);

        // On it: the remaining steps of the frame stand still.
        bodyMoved(f, 10 + (speed * step) / 2, 0);
        world.emit('worldstep', step);
        expect(setVelocity.mock.lastCall).toEqual([0, 0]);
    });

    it('leaves a physics step alone when it falls short of the aim, or the velocity is not a click walk\'s', async () => {
        const world = arcadeWorld();
        const f = mount(false, undefined, undefined, false, world);
        await initialized(f);
        const walk = { ...steerer(), aim: { x: f.player.sprite.x + 200, y: f.player.sprite.y } };
        f.player.autoWalk = walk;
        bodyMoved(f, 0, 0);
        f.events.emit('update', 0, 16);
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        setVelocity.mockClear();
        world.emit('worldstep', 1 / 60);
        expect(setVelocity).not.toHaveBeenCalled();

        // A held key took over: its velocity is never shortened.
        walk.aim = { x: f.player.sprite.x + 0.5, y: f.player.sprite.y };
        f.key.isDown = true;
        f.events.emit('update', 16, 16);
        setVelocity.mockClear();
        world.emit('worldstep', 1 / 60);
        expect(setVelocity).not.toHaveBeenCalled();
    });

    /** What Arcade left on the body after a step: its velocity, and the sides it says it met. */
    function stepped(f: ReturnType<typeof mount>, velocity: { x: number; y: number }, blocked: Partial<Record<'up' | 'down' | 'left' | 'right', boolean>>): void {
        const none = !Object.values(blocked).some(Boolean);
        Object.assign(f.player.sprite.body as object, {
            velocity,
            blocked: { none, up: false, down: false, left: false, right: false, ...blocked },
            touching: { none: true, up: false, down: false, left: false, right: false },
        });
    }

    it('gives an axis a wall stopped mid-frame back for the next step, so a slow frame walks like a fast one', async () => {
        // At 4fps a frame is ~15 physics steps. Up-left along a fence: the
        // first step meets the fence, Arcade zeroes the upward velocity, and
        // without this the other steps slid along the fence past any opening
        // (the Kecleon stall's mouth, e2e nightly run 45897384232).
        const world = arcadeWorld();
        const f = mount(false, undefined, undefined, false, world);
        await initialized(f);
        f.key.isDown = true; // up-left
        f.events.emit('update', 0, 16);
        const [vx, vy] = lastVelocity(f);
        expect(vx).toBeLessThan(0);
        expect(vy).toBeLessThan(0);
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        setVelocity.mockClear();

        stepped(f, { x: vx, y: 0 }, { up: true });
        world.emit('worldstep', 1 / 60);
        expect(setVelocity.mock.lastCall).toEqual([vx, vy]);

        // A step that met nothing is left as it is.
        setVelocity.mockClear();
        stepped(f, { x: vx, y: vy }, {});
        world.emit('worldstep', 1 / 60);
        expect(setVelocity).not.toHaveBeenCalled();
    });

    it('never gives back a velocity something other than a wall stopped, nor one input no longer asks for', async () => {
        const world = arcadeWorld();
        const f = mount(false, undefined, undefined, false, world);
        await initialized(f);
        f.key.isDown = true;
        f.events.emit('update', 0, 16);
        const setVelocity = (f.player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        setVelocity.mockClear();

        // Stopped with no wall met (a `Body.reset`, a cutscene): stays stopped.
        stepped(f, { x: 0, y: 0 }, {});
        world.emit('worldstep', 1 / 60);
        expect(setVelocity).not.toHaveBeenCalled();

        // Input taken away: nothing to give back, wall or no wall.
        f.player.inputLocked = true;
        f.events.emit('update', 16, 16);
        setVelocity.mockClear();
        stepped(f, { x: 0, y: 0 }, { up: true, left: true });
        world.emit('worldstep', 1 / 60);
        expect(setVelocity).not.toHaveBeenCalled();
    });

    it('stands still once the walk has ended', async () => {
        const f = mount();
        await initialized(f);
        const walk = { active: true, steer: vi.fn(() => null), cancel: vi.fn() };
        f.player.autoWalk = walk;
        f.events.emit('update', 0, 16);
        expect(lastVelocity(f)).toEqual([0, 0]);
        expect(f.player.isMoving).toBe(false);
    });
});

/**
 * The walker on Phaser's OWN Arcade world: its fixed 60Hz steps, its bodies
 * and its separation, with the walker's real velocity, restore and body fit
 * between them. Every other spec here runs on a body mock, which cannot say
 * whether a wall holds. The suite's `phaser` is the shared mock
 * (`phaser.setup.ts`), and the real bundle cannot boot under jsdom, so the
 * Arcade sources are loaded by path, as `phaser-gamepad-upstream.spec.ts`
 * loads the gamepad plugin's.
 *
 * A frame is driven in Phaser's order: 'preupdate' (the body fit), the
 * world's update (all of the frame's steps, then 'worldstep' after each),
 * the walker's 'update', the world's postUpdate (the body written back to
 * the sprite), 'postupdate'.
 */
describe('HubWorldPlayer on a real Arcade world, at any frame time', () => {
    interface Box { x: number; y: number; w: number; h: number }
    interface ArcadeBody {
        x: number;
        y: number;
        width: number;
        height: number;
        position: { set(x: number, y: number): unknown };
        setSize(w: number, h: number, center?: boolean): unknown;
    }
    interface ArcadeWorld {
        on(event: string, fn: () => void): unknown;
        add(body: ArcadeBody): unknown;
        addCollider(a: object, b: object): unknown;
        addOverlap(a: object, b: object, onOverlap: () => void): unknown;
        update(time: number, delta: number): void;
        postUpdate(): void;
    }
    type BodyClass = new (world: ArcadeWorld, gameObject?: object) => ArcadeBody;

    function arcade(): { World: new (scene: object, config: object) => ArcadeWorld; Body: BodyClass; StaticBody: BodyClass } {
        const require = createRequire(join(process.cwd(), 'package.json'));
        const source = (file: string) => require(join(process.cwd(), 'node_modules/phaser/src/physics/arcade', file)) as never;
        return { World: source('World.js'), Body: source('Body.js'), StaticBody: source('StaticBody.js') };
    }

    /** A walker standing at sprite (x, y) on a real world with these walls, and the keys it reads. */
    async function standOn(walls: readonly Box[], x: number, y: number) {
        const { World, Body, StaticBody } = arcade();
        const world = new World({ sys: { scale: { width: 640, height: 480 }, events: { on() {}, once() {}, off() {} } } }, { gravity: { x: 0, y: 0 } });
        const f = mount(false, undefined, undefined, false, world);
        const keys = {
            up: Object.assign(new EventEmitter(), { isDown: false }),
            down: Object.assign(new EventEmitter(), { isDown: false }),
            left: Object.assign(new EventEmitter(), { isDown: false }),
            right: Object.assign(new EventEmitter(), { isDown: false }),
        };
        // Both swapped before `initialize` reaches them (it awaits the manifest first).
        Object.assign(f.fake.scene, { input: { keyboard: { createCursorKeys: () => keys, addKey: () => f.key } } });
        Object.assign((f.fake.scene as unknown as { physics: { add: object } }).physics.add, {
            existing: (sprite: Record<string, unknown>) => {
                Object.assign(sprite, { x, y, angle: 0 });
                const body = new Body(world, sprite);
                world.add(body);
                sprite['body'] = body;
            },
        });
        await initialized(f);
        const statics = walls.map(box => {
            const wall = new StaticBody(world);
            world.add(wall);
            wall.position.set(box.x, box.y);
            wall.setSize(box.w, box.h, false);
            world.addCollider(f.player.sprite, wall);
            return wall;
        });
        expect(statics).toHaveLength(walls.length);
        const body = f.player.sprite.body as unknown as ArcadeBody;
        // Where the body stood after every step, read after the colliders (and the walker's restore).
        const steps: Box[] = [];
        world.on('worldstep', () => steps.push({ x: body.x, y: body.y, w: body.width, h: body.height }));
        let time = 0;
        const frame = (deltaMs: number) => {
            time += deltaMs;
            f.events.emit('preupdate', time, deltaMs);
            world.update(time, deltaMs);
            f.events.emit('update', time, deltaMs);
            world.postUpdate();
            f.events.emit('postupdate', time, deltaMs);
        };
        return { f, keys, body, steps, frame, world, StaticBody };
    }

    /** How far two boxes overlap on their shallower axis, px: 0 when they only touch or stand apart. */
    const sides = (a: Box, b: Box) => Math.min(
        Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)),
        Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)),
    );

    // A house front like the forest camp's, and an 8px band like its tree rows.
    const HOUSE: Box = { x: 180, y: 120, w: 96, h: 84 };
    const BAND: Box = { x: 140, y: 196, w: 176, h: 8 };

    for (const frameMs of [1000 / 60, 100, 250, 1000]) {
        for (const [name, wall] of [['a house front', HOUSE], ['a thin band', BAND]] as const) {
            for (const held of [['up'], ['up', 'left'], ['up', 'right']] as const) {
                it(`${held.join('+')} into ${name} in ${Math.round(frameMs)}ms frames: never in it at any step`, async () => {
                    // The walker's 16px feet box, its top on the sprite's y, 32px below the wall's face.
                    const w = await standOn([wall], 228, wall.y + wall.h + 32);
                    for (const key of held) w.keys[key].isDown = true;
                    // Two seconds of holding: the walk reaches the wall in a fifth of that.
                    for (let ms = 0; ms < 2000; ms += frameMs) w.frame(frameMs);
                    expect(w.steps.length).toBeGreaterThan(100);
                    for (const at of w.steps) expect(sides(at, wall), `body at (${at.x},${at.y})`).toBe(0);
                    if (held.length === 1) {
                        // Stopped on the wall's face, body and sprite.
                        expect(w.body.y).toBe(wall.y + wall.h);
                        expect(w.f.player.sprite.y).toBe(wall.y + wall.h);
                    } else {
                        // Slid along the face and off its end: round it, never through it.
                        const off = held[1] === 'left' ? w.body.x + w.body.width <= wall.x : w.body.x >= wall.x + wall.w;
                        expect(off, `body at (${w.body.x},${w.body.y})`).toBe(true);
                    }
                });
            }
        }
    }

    // The forest camp in 3D: its road home is an 8px strip at x 383, and the
    // bank behind it is open to x 448 (e2e plot-round-trip, 2026-12-24: a
    // road that failed left the walker at x 440, walking on into the bank).
    const STRIP: Box = { x: 383, y: 384, w: 8, h: 16 };
    const BANK: Box = { x: 448, y: 344, w: 56, h: 100 };

    for (const frameMs of [1000 / 60, 100, 250, 1000]) {
        it(`halt() on a road's trigger in ${Math.round(frameMs)}ms frames stops there, and walking on meets it again`, async () => {
            const w = await standOn([BANK], 350, 384);
            const strip = new w.StaticBody(w.world);
            w.world.add(strip);
            strip.position.set(STRIP.x, STRIP.y);
            strip.setSize(STRIP.w, STRIP.h, false);
            const departures: number[] = [];
            // `DistrictScene.maybeDepart` and `depart`, as far as the walker sees them.
            w.world.addOverlap(w.f.player.sprite, strip, () => {
                if (w.f.player.inputLocked || !w.f.player.isMoving) return;
                departures.push(w.body.x);
                w.f.player.inputLocked = true;
                w.f.player.halt();
            });
            w.keys.right.isDown = true;
            for (let ms = 0; ms < 2000; ms += frameMs) w.frame(frameMs);
            expect(departures).toHaveLength(1);
            expect(w.body.x, 'not a step past where the road took it').toBe(departures[0]);
            expect(sides({ x: w.body.x, y: w.body.y, w: w.body.width, h: w.body.height }, STRIP)).toBeGreaterThan(0);
            // The road is given back with the key still held: the retry.
            w.f.player.inputLocked = false;
            for (let ms = 0; ms < 2000; ms += frameMs) w.frame(frameMs);
            expect(departures).toHaveLength(2);
        });
    }

    it('up-left along a fence in 250ms frames turns into a 24px mouth the step it opens, instead of sliding past it', async () => {
        // The Kecleon stall's shape (e2e nightly run 45897384232): a fence
        // the walker leans on, a 24px mouth at its left end, and more fence
        // past the mouth. At 4fps a frame is fifteen steps; when a wall
        // zeroed the upward velocity at the first of them and nothing gave
        // it back, the walker slid ~28px a frame along the fence and over
        // the 8px of it where a 16px body fits the mouth, and on to the
        // world's edge.
        const fenceRight: Box = { x: 100, y: 120, w: 300, h: 68 };
        const fenceLeft: Box = { x: 0, y: 120, w: 76, h: 68 };
        const alcoveBack: Box = { x: 76, y: 112, w: 24, h: 8 };
        // Leaning on the fence's foot, well right of the mouth.
        const w = await standOn([fenceRight, fenceLeft, alcoveBack], 208, 188);
        w.keys.up.isDown = true;
        w.keys.left.isDown = true;
        for (let ms = 0; ms < 3000; ms += 250) w.frame(250);
        for (const at of w.steps) {
            for (const wall of [fenceRight, fenceLeft, alcoveBack]) expect(sides(at, wall), `body at (${at.x},${at.y})`).toBe(0);
        }
        // Up the mouth to the alcove's back, in its corner: never out along the fence.
        expect(w.body.x).toBe(76);
        expect(w.body.y).toBe(120);
    });
});
