import { describe, expect, it, vi } from 'vitest';
import { chatBubbleAnchor, type BubbleAnchorSprite } from './bubble-anchor';
import { ChatBubbleManager, chatBubbleLifetimeMs, resolveBubbleAnchor } from './chat-bubbles';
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

    it('moves a bubble off its anchor by its own offset, asked every frame', () => {
        const { manager, created } = makeManager();
        let x = 2;
        manager.show('boss', 'loud', { offset: () => ({ x, y: 1 }) });
        manager.updatePositions(() => ({ x: 10, y: 20 }));
        expect(created[0].bubble.setPosition).toHaveBeenLastCalledWith(12, 21);
        x = -2;
        manager.updatePositions(() => ({ x: 10, y: 20 }));
        expect(created[0].bubble.setPosition).toHaveBeenLastCalledWith(8, 21);
    });

    it('drops a destroyed sprite through the hub/dungeon/district visibility guard', () => {
        const { manager, created } = makeManager();
        const sprite: BubbleAnchorSprite & { visible: boolean } = {
            x: 20, y: 80, height: 32, displayOriginY: 16, scaleY: 1,
            visible: true, texture: undefined,
        };
        const speakerAt = () => sprite.visible ? chatBubbleAnchor(sprite) : null;
        manager.show('self', 'hello');
        manager.updatePositions(speakerAt);
        expect(manager.count()).toBe(1);
        // Phaser GameObject.destroy clears visible; an evicted texture may also be absent.
        sprite.visible = false;
        sprite.texture = undefined;
        manager.updatePositions(speakerAt);
        manager.updatePositions(speakerAt);
        expect(manager.count()).toBe(0);
        expect(created[0].bubble.destroy).toHaveBeenCalledTimes(1);
    });

    it('drops a broken speaker lookup and still follows the remaining speakers', () => {
        const { manager, created } = makeManager();
        manager.show('gone', 'bye');
        manager.show('self', 'here');
        const lookup = vi.fn((key: string) => {
            if (key === 'gone') throw new TypeError('sprite destroyed');
            return { x: 10, y: 20 };
        });
        manager.updatePositions(lookup);
        manager.updatePositions(lookup);
        expect(manager.count()).toBe(1);
        expect(created[0].bubble.destroy).toHaveBeenCalledTimes(1);
        expect(created[1].bubble.setPosition).toHaveBeenCalledWith(10, 20);
        expect(lookup.mock.calls.filter(([key]) => key === 'gone')).toHaveLength(1);
    });

    it('treats throwing or invalid initial chatter anchors as absent', () => {
        expect(resolveBubbleAnchor(() => { throw new TypeError('sprite missing'); })).toBeNull();
        expect(resolveBubbleAnchor(() => ({ x: NaN, y: 20 }))).toBeNull();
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

    it("reads a live bubble's size above its anchor, and nothing once it is gone", () => {
        const { scene, timers } = stubScene();
        const manager = new ChatBubbleManager(scene, () => ({
            setPosition: vi.fn(),
            destroy: vi.fn(),
            extent: () => ({ width: 24, height: 18 }),
        }));
        expect(manager.extentOf('self')).toBeNull();
        manager.show('self', 'hello');
        expect(manager.extentOf('self')).toEqual({ width: 24, height: 18 });
        timers[0]();
        expect(manager.extentOf('self')).toBeNull();
    });

    it('holds a line long enough to read (owner 2026-09-29: "shouldn\'t disappear so quick")', () => {
        const lifetimes: number[] = [];
        const manager = new ChatBubbleManager(
            { time: { delayedCall: (ms: number) => void lifetimes.push(ms) } },
            () => ({ setPosition: vi.fn(), destroy: vi.fn() }),
        );
        manager.show('self', 'hi');
        manager.show('peer-1', 'x'.repeat(140));
        // Was 2580 ms for "hi", then 4620 — still "too quick" (2026-10-21).
        expect(lifetimes[0]).toBeGreaterThanOrEqual(6000);
        expect(lifetimes[1]).toBeGreaterThan(lifetimes[0]);
    });

    it('scales with length, capped (owner 2026-10-21: "give it more time before it goes away")', () => {
        expect(chatBubbleLifetimeMs('hi')).toBe(6120);
        expect(chatBubbleLifetimeMs('x'.repeat(40))).toBe(8400);
        expect(chatBubbleLifetimeMs('x'.repeat(100))).toBe(12000);
        expect(chatBubbleLifetimeMs('x'.repeat(140))).toBe(12000);
    });

    it("a newer line from the same speaker restarts the clock — the old timer cannot take it down", () => {
        const { manager, timers, created } = makeManager();
        manager.show('peer-1', 'first');
        manager.show('peer-1', 'second');
        timers[0]();
        expect(manager.count()).toBe(1);
        expect(created[1].bubble.destroy).not.toHaveBeenCalled();
        timers[1]();
        expect(manager.count()).toBe(0);
    });
});
