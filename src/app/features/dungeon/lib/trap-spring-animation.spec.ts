import { vi } from 'vitest';
// EventBus wraps a Phaser EventEmitter; keep Phaser stubbed (the shared factory).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AppEvents, EventBus } from '../../../shared/events';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { TRAP_TABLE, TrapType } from '../../../shared/config/trap-table';
import {
    TRAP_SPRING_FALLBACK_KEY,
    TRAP_SPRING_VFX,
    trapSpringVfxKey,
} from '../config/trap-spring-vfx.config';
import { TRAP_SPRING_MS, animateTrapSpring, trapSpringParticle, type TrapSpringScene } from './trap-spring-animation';

/**
 * The trap spring's beat (doc 30 §1.2, `trap-spring-animation.ts`): the
 * pop, the burst on the move-VFX channel, the timer the turn waits on, and
 * what reduced motion takes away. The engine half (the effect waits for
 * this) is `turn-system/trap-spring-timing.spec.ts`.
 */

function fakeScene() {
    const timers: { delay: number; callback: () => void; remove: ReturnType<typeof vi.fn> }[] = [];
    let shutdown: (() => void) | undefined;
    const scene = {
        time: {
            delayedCall: vi.fn((delay: number, callback: () => void) => {
                const timer = { delay, callback, remove: vi.fn() };
                timers.push(timer);
                return timer;
            }),
        },
        tweens: { add: vi.fn() },
        events: {
            once: vi.fn((_event: string, callback: () => void) => { shutdown = callback; }),
            off: vi.fn(),
        },
    };
    return {
        scene: scene as typeof scene & TrapSpringScene,
        timers,
        shutdown: () => shutdown?.(),
        endBeat: () => timers.at(-1)!.callback(),
    };
}

function fakeSprite(scale = 1) {
    return { scale, setScale: vi.fn(), active: true };
}

const at = { x: 5, y: 8 };

describe('trap spring: the beat', () => {
    afterEach(() => EventBus.removeAllListeners(AppEvents.PLAY_PARTICLE));

    it('pops the trap, bursts on its tile, and resolves on its own timer', async () => {
        const fake = fakeScene();
        const sprite = fakeSprite();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        let done = false;
        const beat = animateTrapSpring(fake.scene, { at, trapType: TrapType.Mud }, { sprite, reducedMotion: false })
            .then(() => { done = true; });

        expect(fake.scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
            targets: sprite,
            scale: BALANCE.trapSpringPopScale,
            duration: BALANCE.trapSpringPopMs,
            yoyo: true,
        }));
        expect(particles).toHaveBeenCalledWith({
            key: 'Mud.None',
            fallbackKey: TRAP_SPRING_FALLBACK_KEY,
            mode: 'once',
            worldX: tileToWorld(at.x),
            worldY: tileToWorld(at.y),
        });
        expect(fake.timers.at(-1)!.delay).toBe(TRAP_SPRING_MS);
        await Promise.resolve();
        expect(done).toBe(false);

        fake.endBeat();
        await beat;
        expect(done).toBe(true);
        expect(sprite.setScale).toHaveBeenLastCalledWith(1);
    });

    it('pops from the sprite’s own scale, and leaves it there', async () => {
        const fake = fakeScene();
        const sprite = fakeSprite(0.5);
        const beat = animateTrapSpring(fake.scene, { at, trapType: TrapType.Warp }, { sprite, reducedMotion: false });
        expect(fake.scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({
            scale: 0.5 * BALANCE.trapSpringPopScale,
        }));
        fake.endBeat();
        await beat;
        expect(sprite.setScale).toHaveBeenLastCalledWith(0.5);
    });

    it('a second spring over a first one mid-pop still comes to rest at the true scale', async () => {
        const fake = fakeScene();
        const sprite = fakeSprite();
        const first = animateTrapSpring(fake.scene, { at, trapType: TrapType.Mud }, { sprite, reducedMotion: false });
        const endFirst = fake.timers.at(-1)!.callback;
        sprite.scale = 1.2; // the first pop, under way
        const second = animateTrapSpring(fake.scene, { at, trapType: TrapType.Mud }, { sprite, reducedMotion: false });
        expect(fake.scene.tweens.add).toHaveBeenLastCalledWith(expect.objectContaining({
            scale: BALANCE.trapSpringPopScale,
        }));
        endFirst();
        fake.endBeat();
        await Promise.all([first, second]);
        expect(sprite.setScale.mock.calls.map(call => call[0])).toEqual([1, 1]);
    });

    it('reduced motion keeps the beat and drops the pop and the burst', async () => {
        const fake = fakeScene();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        const beat = animateTrapSpring(
            fake.scene,
            { at, trapType: TrapType.Explosion },
            { sprite: fakeSprite(), reducedMotion: true },
        );
        expect(fake.scene.tweens.add).not.toHaveBeenCalled();
        expect(particles).not.toHaveBeenCalled();
        // The same length either way: a turn takes as long with the setting on.
        expect(fake.timers.at(-1)!.delay).toBe(TRAP_SPRING_MS);
        fake.endBeat();
        await beat;
    });

    it('still bursts when the scene has no sprite on the tile', async () => {
        const fake = fakeScene();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        const beat = animateTrapSpring(fake.scene, { at, trapType: TrapType.Gust }, { sprite: null, reducedMotion: false });
        expect(fake.scene.tweens.add).not.toHaveBeenCalled();
        expect(particles).toHaveBeenCalledOnce();
        fake.endBeat();
        await beat;
    });

    it('settles at once when the scene shuts down mid-beat, cancelling its timer', async () => {
        const fake = fakeScene();
        const sprite = fakeSprite();
        const beat = animateTrapSpring(fake.scene, { at, trapType: TrapType.Slow }, { sprite, reducedMotion: false });
        fake.shutdown();
        await beat;
        expect(fake.timers.at(-1)!.remove).toHaveBeenCalledOnce();
        expect(sprite.setScale).toHaveBeenLastCalledWith(1);
        // The timer firing late is harmless.
        fake.endBeat();
        expect(fake.scene.events.off).toHaveBeenCalledOnce();
    });

    it('leaves a sprite that went with the floor alone', async () => {
        const fake = fakeScene();
        const sprite = { ...fakeSprite(), active: false };
        const beat = animateTrapSpring(fake.scene, { at, trapType: TrapType.Summon }, { sprite, reducedMotion: false });
        fake.endBeat();
        await beat;
        expect(sprite.setScale).not.toHaveBeenCalled();
    });
});

describe('trap spring: the numbers', () => {
    it('the pop fits inside the beat it is part of', () => {
        expect(2 * BALANCE.trapSpringPopMs).toBeLessThanOrEqual(TRAP_SPRING_MS);
    });

    it('stays a short beat: well under the turn loop’s 2s animation bound', () => {
        expect(TRAP_SPRING_MS).toBeGreaterThan(0);
        expect(TRAP_SPRING_MS).toBeLessThanOrEqual(500);
    });
});

describe('trap spring: the burst table', () => {
    it('has a burst for every trap and tile the floor can lay', () => {
        for (const type of Object.keys(TRAP_TABLE)) {
            expect(trapSpringVfxKey(type), type).toBeTruthy();
        }
    });

    it('names full manifest keys, so no row prefix-matches a family of sheets', () => {
        for (const [type, key] of Object.entries(TRAP_SPRING_VFX)) {
            expect(key, type).toMatch(/^[A-Za-z_]+\.(None|Dir[0-9]|Flip|[0-9]+)$/);
        }
        expect(TRAP_SPRING_FALLBACK_KEY).toMatch(/\.None$/);
    });

    it('plays nothing for a trap type it does not know', () => {
        expect(trapSpringParticle({ at, trapType: 'Not a trap' }, false)).toBeNull();
    });
});
