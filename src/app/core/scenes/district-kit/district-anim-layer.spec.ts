import { EventEmitter } from 'node:events';
import Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssetService } from '../../services/asset.service';
import { animLayerTextureKey, mountAnimLayer } from './district-anim-layer';
import type { DistrictAnimLayer } from './district-map';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

/** A painted strip as a map carries it: the first Landing's sea. */
const layer: DistrictAnimLayer = {
    name: 'Water',
    sheet: 'BeachWaves',
    sheetSize: [504, 1440],
    region: { x: 0, y: 432, w: 504, h: 144 },
    texOffset: { dx: 0, dy: -432 },
    frames: 10,
    frameLength: 10,
    image: 'feature/district/beach-waves.png',
};
const texture = animLayerTextureKey('south', layer);
const assets = { getAssetUrl: (path: string) => path } as AssetService;
const complete = Phaser.Loader.Events.COMPLETE;
const error = Phaser.Loader.Events.FILE_LOAD_ERROR;
const shutdown = Phaser.Scenes.Events.SHUTDOWN;
const destroy = Phaser.Scenes.Events.DESTROY;

function fixture(cached = false) {
    let active = true;
    const sprite = { setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(), play: vi.fn(), destroy: vi.fn() };
    const add = { sprite: vi.fn(() => sprite) };
    const load = Object.assign(new EventEmitter(), { spritesheet: vi.fn(), start: vi.fn(), stop: vi.fn() });
    const events = new EventEmitter();
    const textures = { exists: vi.fn(() => cached), get: () => ({ has: () => true }), remove: vi.fn() };
    const anims = { exists: vi.fn(() => false), create: vi.fn(), generateFrameNumbers: vi.fn(() => []) };
    const scene = { scene: { isActive: () => active }, events, add, load, textures, anims } as unknown as Phaser.Scene;
    const mount = (opts: { signal?: AbortSignal; isCurrent?: () => boolean; reducedMotion?: boolean } = {}) =>
        mountAnimLayer(scene, assets, 'south', layer, { fps: 6, ...opts });
    const finish = () => { cached = true; load.emit(complete); };
    const clean = () => {
        expect(load.listenerCount(complete)).toBe(0);
        expect(load.listenerCount(error)).toBe(0);
        expect(events.listenerCount(shutdown)).toBe(0);
        expect(events.listenerCount(destroy)).toBe(0);
        expect(load.stop).not.toHaveBeenCalled();
        expect(textures.remove).not.toHaveBeenCalled();
    };
    return { mount, finish, clean, load, events, add, sprite, textures, anims, setActive: (value: boolean) => { active = value; } };
}

describe('district animation loading ownership', () => {
    it('keeps its error subscription through unrelated and keyless failures, then cleans up on its own failure', async () => {
        const h = fixture();
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const pending = h.mount({ signal: controller.signal });
        h.load.emit(error, { key: 'other' });
        h.load.emit(error, {});
        h.load.emit(error);
        expect(h.load.listenerCount(error)).toBe(1);
        h.load.emit(error, { key: texture });
        expect(await pending).toBeNull();
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
        h.clean();
        h.finish();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it('starts synchronously and detaches all owned listeners on success without removing foreign listeners', async () => {
        const h = fixture();
        const foreign = vi.fn();
        h.load.on(complete, foreign);
        const pending = h.mount();
        expect(h.load.spritesheet).toHaveBeenCalledWith(texture, layer.image, { frameWidth: 504, frameHeight: 144 });
        expect(h.load.start).toHaveBeenCalledOnce();
        h.finish();
        const mounted = await pending;
        expect(mounted).not.toBeNull();
        expect(h.sprite.setOrigin).toHaveBeenCalledWith(0, 0);
        expect(h.add.sprite).toHaveBeenCalledWith(0, 432, texture, 0);
        expect(h.sprite.play).toHaveBeenCalledOnce();
        expect(foreign).toHaveBeenCalledOnce();
        expect(h.load.listenerCount(complete)).toBe(1);
        h.load.off(complete, foreign);
        h.clean();
        mounted?.destroy();
        expect(h.sprite.destroy).toHaveBeenCalledOnce();
    });

    it.each([shutdown, destroy])('settles promptly on %s even when the loader never completes', async event => {
        const h = fixture();
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const pending = h.mount({ signal: controller.signal });
        h.events.emit(event);
        expect(await pending).toBeNull();
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
        h.clean();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it('stays cancelled when the scene restarts before the old load completes', async () => {
        const h = fixture();
        const pending = h.mount();
        h.setActive(false);
        h.events.emit(shutdown);
        h.setActive(true);
        h.finish();
        expect(await pending).toBeNull();
        h.clean();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it.each(['aborted', 'stale', 'inactive'])('does not queue work with already %s ownership, including cached textures', async state => {
        for (const cached of [false, true]) {
            const h = fixture(cached);
            const controller = new AbortController();
            if (state === 'aborted') controller.abort();
            if (state === 'inactive') h.setActive(false);
            expect(await h.mount({ signal: controller.signal, isCurrent: () => state !== 'stale' })).toBeNull();
            expect(h.load.spritesheet).not.toHaveBeenCalled();
            expect(h.load.start).not.toHaveBeenCalled();
            expect(h.add.sprite).not.toHaveBeenCalled();
            h.clean();
        }
    });

    it('cancels a pending load and detaches the abort listener without deleting a subsequently loaded texture', async () => {
        const h = fixture();
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const pending = h.mount({ signal: controller.signal });
        controller.abort();
        expect(await pending).toBeNull();
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
        h.clean();
        h.finish();
        expect(h.textures.exists()).toBe(true);
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it('removes the abort listener on success and rejects ownership lost before the await resumes', async () => {
        const h = fixture();
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const pending = h.mount({ signal: controller.signal });
        h.finish();
        controller.abort();
        expect(await pending).toBeNull();
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
        h.clean();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it('checks stale ownership again after loading', async () => {
        const h = fixture();
        let current = true;
        const pending = h.mount({ isCurrent: () => current });
        current = false;
        h.finish();
        expect(await pending).toBeNull();
        h.clean();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });

    it.each([false, true])('mounts an active cached texture with reducedMotion=%s without loader subscriptions', async reducedMotion => {
        const h = fixture(true);
        expect(await h.mount({ reducedMotion })).not.toBeNull();
        expect(h.load.start).not.toHaveBeenCalled();
        expect(h.sprite.play).toHaveBeenCalledTimes(reducedMotion ? 0 : 1);
        h.clean();
    });

    it('observes completion emitted synchronously by loader start', async () => {
        const h = fixture();
        h.load.start.mockImplementation(h.finish);
        expect(await h.mount()).not.toBeNull();
        h.clean();
        expect(h.add.sprite).toHaveBeenCalledOnce();
    });

    it('cleans subscriptions when synchronous loader start fails', async () => {
        const h = fixture();
        h.load.start.mockImplementation(() => { throw new Error('loader unavailable'); });
        expect(await h.mount()).toBeNull();
        h.clean();
        expect(h.add.sprite).not.toHaveBeenCalled();
    });
});
