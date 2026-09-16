import { describe, expect, it } from 'vitest';
import { keepCollidersSolid } from './district-plumbing';

/**
 * A long frame must not walk the player through a wall.
 *
 * Arcade separates bodies by the box a step LANDS on, never by the ground it
 * swept, so one step longer than the body plus a collider's thickness passes
 * straight through it. That was unreachable while the clock clamped every
 * delta to one 60fps frame; `game-clock.ts` deliberately stopped doing that
 * (#120), and the first thing to notice was the square's Kecleon alcove on a
 * software-rendered CI shard: 24px per step, 8px of brickwork, and a walker
 * that leaned west out of the map.
 *
 * `keepCollidersSolid` is the answer — Phaser's fixed 1/60 sub-stepping, which
 * still advances real time, for exactly the frames that need it. What is
 * asserted here is the switch, on a scene double: which frames get which step,
 * that the flag is set BEFORE the world is stepped, and that the listener goes
 * when the scene does.
 */

/** The slice of `Scene` the helper touches, with a hand-driven emitter. */
function fakeScene(): {
    scene: Parameters<typeof keepCollidersSolid>[0];
    frame: (delta: number) => void;
    shutdown: () => void;
    fixedStep: () => boolean;
    listeners: () => number;
} {
    const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
    const world = { fixedStep: false };
    const events = {
        on(name: string, fn: (...args: unknown[]) => void) {
            handlers.set(name, [...(handlers.get(name) ?? []), fn]);
        },
        once(name: string, fn: (...args: unknown[]) => void) {
            events.on(name, fn);
        },
        off(name: string, fn: (...args: unknown[]) => void) {
            handlers.set(name, (handlers.get(name) ?? []).filter(other => other !== fn));
        },
    };
    const emit = (name: string, ...args: unknown[]): void => {
        for (const fn of [...(handlers.get(name) ?? [])]) fn(...args);
    };
    return {
        scene: { events, physics: { world } } as unknown as Parameters<
            typeof keepCollidersSolid
        >[0],
        frame: (delta: number) => emit('preupdate', 0, delta),
        shutdown: () => emit('shutdown'),
        fixedStep: () => world.fixedStep,
        listeners: () => (handlers.get('preupdate') ?? []).length,
    };
}

describe('outdoor physics stays solid at any frame rate', () => {
    it('leaves the smooth variable step alone on a healthy frame', () => {
        // The reason the variable step is there at all is camera jitter at any
        // refresh rate that is not 60Hz (`followWithFixedZoom`), so 144Hz and
        // 60Hz frames have to keep it.
        const box = fakeScene();
        keepCollidersSolid(box.scene);
        for (const delta of [7, 16.7, 30]) {
            box.frame(delta);
            expect(box.fixedStep(), `${delta}ms frame`).toBe(false);
        }
    });

    it('sub-steps a frame long enough to cross a collider', () => {
        // 148ms is what a SwiftShader runner measured while the alcove spec
        // was red: 160px/s × 0.148s = 24px, against 8px walls.
        const box = fakeScene();
        keepCollidersSolid(box.scene);
        for (const delta of [33, 100, 148, 400]) {
            box.frame(delta);
            expect(box.fixedStep(), `${delta}ms frame`).toBe(true);
        }
    });

    it('goes back to the fast path when the frames recover', () => {
        // Not a latch: the spike guard it works alongside was a bug precisely
        // because it could never learn a sane delta again (`game-clock.ts`).
        const box = fakeScene();
        keepCollidersSolid(box.scene);
        box.frame(400);
        expect(box.fixedStep()).toBe(true);
        box.frame(16);
        expect(box.fixedStep()).toBe(false);
    });

    it('stops looking at frames once the scene is gone', () => {
        const box = fakeScene();
        keepCollidersSolid(box.scene);
        expect(box.listeners()).toBe(1);
        box.shutdown();
        expect(box.listeners()).toBe(0);
        // …and a scene entered twice does not stack a second one per entry.
        box.frame(400);
        expect(box.fixedStep()).toBe(false);
    });
});
