import { fakeDatabaseService } from '../app/core/services/database/database.testing';
import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('./phaser.mock')).phaserModuleMock());
import { BaseScene } from '../app/core/scenes/base/base.scene';
import { DistrictScene } from '../app/features/town/scenes/district/district.scene';
import { Scenes } from '../app/shared/enums/scenes';
import { SceneLoadCancelled } from '../app/core/scenes/base/scene-load-visit';
import { SOUTH_DESCRIPTOR } from '../app/features/town/scenes/district/landing-stations';
import { InteractableRegistry } from '../app/core/scenes/district-kit/district-interactables';

/** Control the real registration timer and loader delivery, rather than timeouts. */
function transitionOwner(registered = false) {
    const callbacks: (() => void)[] = [];
    const remove = vi.fn();
    // The handoff stops this scene and then starts the target
    // (`ScenePlugin.start`, BaseScene.transitionToKey); the target is
    // registered and idle, so a handoff that gets that far is made.
    const transition = vi.fn();
    const idle = { sys: { isActive: () => false, isTransitioning: () => false, settings: {} } };
    const scene = Object.assign(Object.create(BaseScene.prototype), {
        events: new Phaser.Events.EventEmitter(),
        load: { state: 0 },
        scene: {
            get: () => registered ? {} : undefined,
            add: vi.fn(),
            start: transition,
            manager: { getScene: () => idle, moveAbove: () => {} },
        },
        injectableService: { createInjectableClass: () => ({}) },
        sceneCatalog: { resolve: () => BaseScene },
        time: { delayedCall: (_delay: number, run: () => void) => {
            callbacks.push(run);
            return { remove };
        } },
    }) as BaseScene;
    return { scene, callbacks, remove, transition };
}

describe('scene transition visit ownership', () => {
    it.each(['shutdown', 'destroy'])('settles a removed registration timer on %s without a stale transition', async event => {
        const owner = transitionOwner();
        const work = owner.scene.transitionTo(Scenes.DistrictSouth, { from: 'square' });
        expect(owner.scene.debugLifecycleTasks).toEqual(['transition']);
        const settled = owner.scene.settleDebugLifecycle();
        owner.scene.events.emit(event);
        await work;
        await settled;
        expect(owner.remove).toHaveBeenCalledWith(false);
        expect(owner.scene.debugLifecycleTasks).toEqual([]);
        // Even a previously queued callback delivered on a later visit cannot depart it.
        owner.callbacks[0]();
        await Promise.resolve();
        expect(owner.transition).not.toHaveBeenCalled();
        const later = owner.scene.transitionTo(Scenes.DistrictSouth, { from: 'square' });
        owner.callbacks[1]();
        await later;
        expect(owner.transition).toHaveBeenCalledExactlyOnceWith(Scenes.DistrictSouth, { from: 'square' });
    });

    it('settles creation awaiting registration when its timer is removed', async () => {
        const owner = transitionOwner();
        let ready!: () => void;
        const arrival = new Promise<void>(resolve => { ready = resolve; });
        Object.assign(owner.scene, {
            logger: { info: () => {} },
            debugVisitReady: { resolve: ready, reject: vi.fn() },
            onCreate: () => (owner.scene as unknown as {
                addInjectableSceneIfNotExists(key: Scenes, ctor: typeof BaseScene): Promise<string>;
            }).addInjectableSceneIfNotExists(Scenes.DistrictSouth, BaseScene),
        });
        owner.scene.create();
        expect(owner.scene.debugLifecycleTasks).toEqual(['create']);
        owner.scene.events.emit('shutdown');
        await owner.scene.settleDebugLifecycle();
        await arrival;
        expect(owner.scene.debugLifecycleTasks).toEqual([]);
        expect(owner.remove).toHaveBeenCalledWith(false);
    });

    it('cancels the microtask continuation even when the target already exists', async () => {
        const owner = transitionOwner(true);
        const work = owner.scene.transitionTo(Scenes.DistrictSouth, BaseScene);
        owner.scene.events.emit('shutdown');
        await work;
        expect(owner.transition).not.toHaveBeenCalled();
    });

    it('preserves registration failures for both the caller and reset settlement', async () => {
        const owner = transitionOwner();
        const error = new Error('registration failed');
        Object.assign(owner.scene.scene, { add: () => { throw error; } });
        await expect(owner.scene.transitionTo(Scenes.DistrictSouth, BaseScene)).rejects.toBe(error);
        await expect(owner.scene.settleDebugLifecycle()).rejects.toBe(error);
    });
});

describe('district asset visit ownership', () => {
    function district() {
        const load = Object.assign(new Phaser.Events.EventEmitter(), {
            state: 0, list: { size: 1 }, start: vi.fn(),
        });
        const scene = Object.assign(Object.create(DistrictScene.prototype), {
            events: new Phaser.Events.EventEmitter(), load, queueDistrictAssets: vi.fn(),
            interactionDb: fakeDatabaseService().service,
            interactionAuth: { accountVersion: 0, isSignedIn: () => false },
            skipRecovery: { recoverPending: vi.fn(async () => true) },
            save: { finishBagReturns: async () => false, settleParkedHands: async () => undefined, endFalseFusions: async () => 0 },
            rosterRows: { whole: () => true },
            // This loader-only fixture queues no map JSON. Inspect the actual
            // empty cache after completion rather than fabricating support readiness.
            cache: { tilemap: { get: vi.fn(() => undefined) } },
        }) as DistrictScene;
        const ensure = () => (scene as unknown as {
            ensureDistrictAssets(descriptor: typeof SOUTH_DESCRIPTOR): Promise<void>;
        }).ensureDistrictAssets(SOUTH_DESCRIPTOR);
        return { scene, load, ensure };
    }

    it('rejects the outgoing wait before a later visit completes its own assets', async () => {
        const owner = district();
        const outgoing = owner.ensure();
        const cancelled = expect(outgoing).rejects.toBeInstanceOf(SceneLoadCancelled);
        owner.scene.events.emit('shutdown');
        await cancelled;
        expect(owner.load.listenerCount('complete')).toBe(0);
        const later = owner.ensure();
        expect(owner.load.listenerCount('complete')).toBe(1);
        owner.load.emit('complete');
        await later;
        expect(owner.load.listenerCount('complete')).toBe(0);
    });

    it('settles real district creation on cancellation before its later staging phase', async () => {
        const owner = district();
        let active = true;
        const music = vi.fn();
        Object.assign(owner.scene, {
            lightingVisit: { begin: () => () => true },
            scene: { isActive: () => active },
            stationPoints: new Map(), stationNpcs: new Map(), stationSitters: new Map(),
            swappableKeepers: new Map(), interactables: new InteractableRegistry(),
            hubMenu: { setSceneGate: () => () => {} },
            cameras: { main: { setAlpha: vi.fn(), setZoom: vi.fn() } },
            resolvesDescriptorLate: true,
            resolveDescriptor: () => Promise.resolve(SOUTH_DESCRIPTOR),
            musicService: { play: music },
        });
        let started!: () => void;
        const loading = new Promise<void>(resolve => { started = resolve; });
        owner.load.start.mockImplementation(started);
        const creation = (owner.scene as unknown as { onCreate(): Promise<void> }).onCreate();
        await loading;
        active = false;
        owner.scene.events.emit('shutdown');
        await creation;
        expect(music).not.toHaveBeenCalled();
        expect(owner.load.listenerCount('complete')).toBe(0);
    });

    it("loads a late map's files under that map's own quiet limit", async () => {
        const owner = district();
        const ensure = vi.fn(async () => { throw new SceneLoadCancelled(); });
        Object.assign(owner.scene, {
            lightingVisit: { begin: () => () => true },
            scene: { isActive: () => true },
            stationPoints: new Map(), stationNpcs: new Map(), stationSitters: new Map(),
            swappableKeepers: new Map(), interactables: new InteractableRegistry(),
            hubMenu: { setSceneGate: () => () => {} },
            cameras: { main: { setAlpha: vi.fn(), setZoom: vi.fn() } },
            resolvesDescriptorLate: true, mapQuietLimitMs: 1234,
            resolveDescriptor: () => Promise.resolve(SOUTH_DESCRIPTOR),
            ensureDistrictAssets: ensure,
        });
        await (owner.scene as unknown as { onCreate(): Promise<void> }).onCreate().catch(() => undefined);
        expect(ensure).toHaveBeenCalledWith(SOUTH_DESCRIPTOR, 1234);
    });

    it('preserves a loader start error and removes its completion listener', async () => {
        const owner = district();
        const error = new Error('loader failed');
        owner.load.start.mockImplementation(() => { throw error; });
        await expect(owner.ensure()).rejects.toBe(error);
        expect(owner.load.listenerCount('complete')).toBe(0);
    });
});
