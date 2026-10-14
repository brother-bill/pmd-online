import { EventEmitter } from 'node:events';
import { prefersReducedMotion, setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { AssetService } from '../../services/asset.service';
import ROW from '../../../../testing/fixtures/zone-test-row.json';
import type { ZoneRegistryEntry } from '../../../shared/config/zone-registry';
import { mountZoneFrames } from './zone-frames';

const row = ROW as ZoneRegistryEntry;

/** Already-loaded sheet: exercise actual district animation creation and playback. */
function harness(cached = true) {
    const sprite = { setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(), play: vi.fn(), stop: vi.fn().mockReturnThis(), setFrame: vi.fn().mockReturnThis(), destroy: vi.fn() };
    const scene = {
        scene: { isActive: () => true },
        events: new EventEmitter(),
        load: Object.assign(new EventEmitter(), { spritesheet: vi.fn(), start: vi.fn() }),
        textures: { exists: () => cached, get: () => ({ has: (frame: string) => ['0', '1', '2'].includes(frame) }) },
        add: { sprite: vi.fn(() => sprite) },
        anims: { exists: () => false, create: vi.fn(), generateFrameNumbers: vi.fn(() => [0, 1, 2]) },
    };
    return { scene, sprite, finish: () => { cached = true; scene.load.emit('complete'); }, mount: (reduced: boolean | (() => boolean)) => mountZoneFrames(
        scene as unknown as Phaser.Scene, { getAssetUrl: (path: string) => path } as AssetService, row, reduced,
    ) };
}

describe('zone painting frames', () => {
    it('detaches pending native-sheet loading when motion is disabled without shutting down the scene', async () => {
        setReducedMotionOverride(false);
        const h = harness(false);
        const pending = h.mount(prefersReducedMotion);
        expect(h.scene.load.listenerCount('complete')).toBe(1);
        setReducedMotionOverride(true);
        const owner = await pending;
        try {
            expect(h.scene.scene.isActive()).toBe(true);
            expect(h.scene.load.listenerCount('complete')).toBe(0);
            expect(h.scene.load.listenerCount('loaderror')).toBe(0);
            h.finish();
            await Promise.resolve();
            expect(h.scene.add.sprite).not.toHaveBeenCalled();
        } finally {
            owner?.destroy();
            h.scene.events.emit('shutdown');
            setReducedMotionOverride(false);
        }
    });
    it('plays all sheet frames at the registry fps', async () => {
        const h = harness();
        const layer = await h.mount(false);
        expect(h.scene.add.sprite).toHaveBeenCalledWith(0, 0, 'district:zone-fixture-zone:painting', 0);
        expect(h.scene.anims.generateFrameNumbers).toHaveBeenCalledWith('district:zone-fixture-zone:painting', { start: 0, end: 2 });
        expect(h.scene.anims.create).toHaveBeenCalledWith(expect.objectContaining({ frameRate: 6, repeat: -1 }));
        expect(h.sprite.play).toHaveBeenCalledOnce();
        layer?.destroy();
        expect(h.sprite.destroy).toHaveBeenCalledOnce();
    });

    it('holds frame 0 under Reduce motion', async () => {
        const h = harness();
        const owner = await h.mount(true);
        expect(owner).not.toBeNull();
        expect(h.scene.add.sprite).not.toHaveBeenCalled();
        expect(h.sprite.play).not.toHaveBeenCalled();
        expect(h.scene.anims.create).not.toHaveBeenCalled();
        owner?.destroy();
    });

    it('changes a mounted Rescue Team sheet through the actual in-game preference', async () => {
        setReducedMotionOverride(false);
        const h = harness(), owner = await h.mount(prefersReducedMotion);
        setReducedMotionOverride(true);
        expect(h.sprite.stop).toHaveBeenCalledOnce(); expect(h.sprite.setFrame).toHaveBeenLastCalledWith(0);
        setReducedMotionOverride(false);
        expect(h.sprite.play).toHaveBeenCalledTimes(2);
        owner?.destroy();
        setReducedMotionOverride(true); setReducedMotionOverride(false);
        expect(h.sprite.play).toHaveBeenCalledTimes(2);
    });

    it('leaves the still painting alone without a sheet or with unavailable frames', async () => {
        const h = harness();
        expect(await mountZoneFrames(h.scene as unknown as Phaser.Scene, {} as AssetService, { ...row, frames: undefined }, false)).toBeNull();
        h.scene.textures.get = () => ({ has: () => false });
        const owner = await h.mount(false);
        expect(owner).not.toBeNull();
        owner?.destroy();
        expect(h.scene.add.sprite).not.toHaveBeenCalled();
    });
});
