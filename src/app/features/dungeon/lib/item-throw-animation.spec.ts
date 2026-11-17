import { vi } from 'vitest';
// Angular bundles dungeon specs into shared chunks; keep Phaser stubbed
// whichever of those entry points a worker evaluates first.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Scene } from 'phaser';
import { animateItemThrow } from './item-throw-animation';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { BALANCE } from '../../../shared/config/balance.config';

function setup(textureExists = true) {
    const sprite = {
        y: 0, setDepth: vi.fn().mockReturnThis(), setScale: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(), destroy: vi.fn(),
    };
    let tween!: { onUpdate(t: { progress: number }): void; onComplete(): void; onStop(): void };
    let shutdown!: () => void;
    const timers: { delay: number; callback(): void; remove: ReturnType<typeof vi.fn> }[] = [];
    const scene = {
        textures: { exists: () => textureExists },
        add: { image: vi.fn(() => sprite), circle: vi.fn(() => sprite) },
        tweens: { add: vi.fn(config => { tween = config; }) },
        events: { once: vi.fn((_event, callback) => { shutdown = callback; }), off: vi.fn() },
        time: { delayedCall: (delay: number, callback: () => void) => {
            const timer = { delay, callback, remove: vi.fn() };
            timers.push(timer);
            return timer;
        } },
    };
    return { scene, sprite, timers, tween: () => tween, shutdown: () => shutdown() };
}
const data = { itemKey: 'gravelerock', from: { x: 1, y: 1 }, to: { x: 6, y: 1 }, pierce: false };

describe('throw animation without a target', () => {
    it('finishes the flourish before launching, arcs, and resolves only on landing', async () => {
        const fake = setup();
        const face = vi.fn();
        let finished = false;
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face })
            .then(() => { finished = true; });
        expect(fake.scene.tweens.add).not.toHaveBeenCalled();
        for (const timer of fake.timers) timer.callback();
        expect(face.mock.calls.map(call => call[0])).toEqual(['left', 'up', 'right', 'down', 'right']);
        expect(fake.timers.at(-1)!.delay).toBe(4 * BALANCE.throwWhirlStepMs);
        fake.tween().onUpdate({ progress: 0.5 });
        expect(fake.sprite.y).toBeLessThan(tileToWorld(1));
        await Promise.resolve();
        expect(finished).toBe(false);
        fake.tween().onUpdate({ progress: 1 });
        expect(fake.sprite.y).toBe(tileToWorld(1));
        fake.tween().onComplete();
        await animation;
        expect(fake.sprite.destroy).toHaveBeenCalledOnce();
    });

    it('uses a visible projectile when the item texture is unavailable', async () => {
        const fake = setup(false);
        const animation = animateItemThrow(fake.scene as unknown as Scene, data);
        expect(fake.scene.add.circle).toHaveBeenCalled();
        expect(fake.sprite.setVisible).toHaveBeenCalledWith(true);
        fake.tween().onComplete();
        await animation;
    });

    it('still lobs a rock when it lands at the thrower’s feet', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, to: data.from });
        fake.tween().onUpdate({ progress: 0.5 });
        expect(fake.sprite.y).toBeLessThan(tileToWorld(data.from.y));
        fake.tween().onComplete();
        await animation;
    });

    it('settles and cancels pending flourish timers when the scene shuts down', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face: vi.fn() });
        fake.shutdown();
        await animation;
        expect(fake.timers.every(timer => timer.remove.mock.calls.length === 1)).toBe(true);
        expect(fake.sprite.destroy).toHaveBeenCalledOnce();
    });
});
