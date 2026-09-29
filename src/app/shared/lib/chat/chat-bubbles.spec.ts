import { describe, expect, it, vi } from 'vitest';
import { ChatBubbleManager } from './chat-bubbles';
import type { BubbleLike, BubbleTimerScene } from './chat-bubbles';

/** Minimal Phaser scene stub (graypatch-room.spec pattern): timers are
 *  captured so the test controls expiry instead of the clock. */
function stubScene(): { scene: BubbleTimerScene; timers: (() => void)[] } {
    const timers: (() => void)[] = [];
    return {
        scene: { time: { delayedCall: (_ms: number, cb: () => void) => timers.push(cb) } },
        timers,
    };
}

function makeManager() {
    const { scene, timers } = stubScene();
    const created: { text: string; bubble: BubbleLike & { destroy: ReturnType<typeof vi.fn> } }[] =
        [];
    const manager = new ChatBubbleManager(scene, text => {
        const bubble = { setPosition: vi.fn(), destroy: vi.fn() };
        created.push({ text, bubble });
        return bubble;
    });
    return { manager, timers, created };
}

describe('ChatBubbleManager (doc 23 §2)', () => {
    it('one bubble per speaker — a second message replaces the first', () => {
        const { manager, created } = makeManager();
        manager.show('self', 'first');
        manager.show('self', 'second');
        expect(manager.count()).toBe(1);
        expect(created[0].bubble.destroy).toHaveBeenCalledTimes(1);
        expect(created[1].bubble.destroy).not.toHaveBeenCalled();
    });

    it('expires bubbles on their timer', () => {
        const { manager, timers, created } = makeManager();
        manager.show('peer-1', 'hello');
        expect(manager.count()).toBe(1);
        timers[0]();
        expect(manager.count()).toBe(0);
        expect(created[0].bubble.destroy).toHaveBeenCalledTimes(1);
    });

    it('a replacement is not killed by the replaced bubble expiry timer', () => {
        const { manager, timers, created } = makeManager();
        manager.show('peer-1', 'first');
        manager.show('peer-1', 'second');
        timers[0](); // the FIRST bubble's timer fires after replacement
        expect(manager.count()).toBe(1);
        expect(created[1].bubble.destroy).not.toHaveBeenCalled();
        timers[1]();
        expect(manager.count()).toBe(0);
    });

    it('glues bubbles to anchors and drops speakers with no sprite', () => {
        const { manager, created } = makeManager();
        manager.show('self', 'here');
        manager.show('gone-peer', 'bye');
        manager.updatePositions(key => (key === 'self' ? { x: 10, y: 20 } : null));
        expect(created[0].bubble.setPosition).toHaveBeenCalledWith(10, 20);
        expect(manager.count()).toBe(1);
        expect(created[1].bubble.destroy).toHaveBeenCalledTimes(1);
    });

    it('bubble count returns to zero on shutdown across repeated scene visits', () => {
        // Two hub↔dungeon round trips: every visit shows bubbles, every
        // shutdown must leave none behind (the acceptance-criteria spec)
        for (let visit = 0; visit < 3; visit++) {
            const { manager, created } = makeManager();
            manager.show('self', 'a message');
            manager.show('peer-1', 'another');
            manager.show('peer-2', 'a third');
            expect(manager.count()).toBe(3);
            manager.destroyAll(); // BaseScene.onShutdown / cleanupTurnSystem
            expect(manager.count()).toBe(0);
            for (const { bubble } of created) {
                expect(bubble.destroy).toHaveBeenCalledTimes(1);
            }
            // Late timers after shutdown must not throw or resurrect
            manager.destroyAll();
            expect(manager.count()).toBe(0);
        }
    });

    it('counts every bubble a speaker gets, so a late glyph can tell it was overtaken', () => {
        const { manager, timers } = makeManager();
        expect(manager.revision('self')).toBe(0);
        manager.show('self', 'one');
        manager.show('self', 'two');
        expect(manager.revision('self')).toBe(2);
        // Expiry is not a new line: nothing was said.
        timers.forEach(cb => cb());
        expect(manager.revision('self')).toBe(2);
        expect(manager.revision('peer-1')).toBe(0);
    });

    it("reads a live bubble's top edge, and nothing once it is gone", () => {
        const { scene, timers } = stubScene();
        const manager = new ChatBubbleManager(scene, () => ({
            setPosition: vi.fn(),
            destroy: vi.fn(),
            topY: () => 42,
        }));
        expect(manager.topOf('self')).toBeNull();
        manager.show('self', 'hello');
        expect(manager.topOf('self')).toBe(42);
        timers[0]();
        expect(manager.topOf('self')).toBeNull();
    });

    it('holds a line long enough to read (owner 2026-09-29: "shouldn\'t disappear so quick")', () => {
        const lifetimes: number[] = [];
        const manager = new ChatBubbleManager(
            { time: { delayedCall: (ms: number) => void lifetimes.push(ms) } },
            () => ({ setPosition: vi.fn(), destroy: vi.fn() }),
        );
        manager.show('self', 'hi');
        manager.show('peer-1', 'x'.repeat(140));
        // Was 2580 ms for "hi" — gone before anyone walking past looked up.
        expect(lifetimes[0]).toBeGreaterThanOrEqual(4500);
        expect(lifetimes[1]).toBeGreaterThan(lifetimes[0]);
    });
});
