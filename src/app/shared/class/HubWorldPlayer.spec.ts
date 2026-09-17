import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../core/services/asset.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { HubWorldPlayer } from './HubWorldPlayer';

function mount(deferManifest = false) {
    TestBed.configureTestingModule({ providers: [
        { provide: AssetService, useValue: { getAssetUrl: (url: string) => url } },
    ] });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk', 'Attack']));
    const events = new EventEmitter();
    const key = Object.assign(new EventEmitter(), { isDown: false });
    vi.stubGlobal('Phaser', { Input: { Keyboard: { KeyCodes: { SHIFT: 16, SPACE: 32 } } } });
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
    const player = TestBed.runInInjectionContext(() => new HubWorldPlayer(fake.scene as Scene, 0, 0, '0025', ['Idle', 'Walk', 'Attack']));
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
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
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
});
