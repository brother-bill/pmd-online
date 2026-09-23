import { describe, expect, it } from 'vitest';
import { InteractEdge } from './interact-edge';

/**
 * The Stadium soft-lock (owner 2026-09-23), frame by frame.
 *
 * The press that left the room was still down on the Guild Grounds' first
 * frames, and the district read it as a new one. These are the two shapes
 * that press takes — a polled button and an auto-repeating key — and the
 * press that must still work afterwards.
 */
describe('InteractEdge', () => {
    it('does not take a pad/touch button held across the arrival', () => {
        const edge = new InteractEdge();
        // Ⓧ still down from the room's own "leave", for several frames.
        expect([true, true, true].map(pressed => edge.pad(pressed))).toEqual([false, false, false]);
        // Let go, then a real press: that one is the player's.
        expect(edge.pad(false)).toBe(false);
        expect(edge.pad(true)).toBe(true);
        // …and holding it is still one press, not one a frame.
        expect(edge.pad(true)).toBe(false);
    });

    it('takes the first press on a visit that arrived with nothing held', () => {
        const edge = new InteractEdge();
        expect(edge.pad(false)).toBe(false);
        expect(edge.pad(true)).toBe(true);
    });

    it('ignores key auto-repeat, which is a key held from before', () => {
        const edge = new InteractEdge();
        expect(edge.key({ repeat: true })).toBe(false);
        expect(edge.key({ repeat: false })).toBe(true);
        // Phaser passes the DOM event through; a caller without one is a
        // synthetic press, and a synthetic press is a press.
        expect(edge.key(undefined)).toBe(true);
    });
});
