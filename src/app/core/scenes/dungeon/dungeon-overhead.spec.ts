import { describe, expect, it, vi } from 'vitest';
import { ChatBubbleManager } from '../../../features/multiplayer/lib/chat/chat-bubbles';
import { OverheadStack } from '../../../features/multiplayer/lib/chat/overhead-stack';

/**
 * The dungeon bubble seam with a registered status row. The real badge rig
 * still needs to register that row (outside this scene's ownership lane).
 */
describe('dungeon speaker overhead contract', () => {
    it.each([false, true])('places speech above visible status rows only: %s', statusVisible => {
        const head = { x: 60, y: 100 };
        const stack = new OverheadStack(() => head, true);
        const status = {};
        stack.show(status, 12, statusVisible);
        const position = vi.fn();
        const bubbles = new ChatBubbleManager(
            { time: { delayedCall: () => undefined } },
            () => ({ setPosition: position, destroy: () => undefined, extent: () => ({ width: 40, height: 32 }) }),
            () => stack,
        );
        bubbles.show('self', 'A long line of speech');
        bubbles.updatePositions(() => head);
        expect(position).toHaveBeenLastCalledWith(60, statusVisible ? 86 : 100);
        stack.remove(status);
        bubbles.updatePositions(() => head);
        expect(position).toHaveBeenLastCalledWith(60, 100);
        bubbles.destroyAll();
    });

    it('keeps existing speech still when a status row arrives later', () => {
        const head = { x: 60, y: 100 };
        const stack = new OverheadStack(() => head, true);
        const position = vi.fn();
        const bubbles = new ChatBubbleManager(
            { time: { delayedCall: () => undefined } },
            () => ({ setPosition: position, destroy: () => undefined, extent: () => ({ width: 40, height: 32 }) }),
            () => stack,
        );
        bubbles.show('self', 'Hello');
        const status = {};
        stack.show(status, 12);
        bubbles.updatePositions(() => head);
        expect(position).toHaveBeenLastCalledWith(60, 100);
        expect(stack.position(status).y).toBe(66);
        bubbles.destroyAll();
        expect(stack.position(status).y).toBe(100);
    });
});
