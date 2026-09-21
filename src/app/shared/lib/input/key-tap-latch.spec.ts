import { describe, it, expect } from 'vitest';
import { KeyTapLatch } from './key-tap-latch';

/**
 * The latch's whole job is the press Phaser has already thrown away by the
 * time gameplay polls, so every case here drives it the way the real thing
 * is driven: `tapped()` between frames (that is when a DOM event lands —
 * it cannot interleave with a frame's body), `beginFrame()` at the top of
 * the frame, and the reads inside it.
 */

/** A Phaser `Key`, reduced to the one property the poll looks at. */
class FakeKey {
    isDown = false;
}

/** Press and release inside one gap — the case that leaves no trace. */
function tapBetweenFrames(latch: KeyTapLatch, key: FakeKey): void {
    key.isDown = true; // Key.onDown, fired straight from the DOM handler
    latch.tapped(key);
    key.isDown = false; // Key.onUp, same gap — _justDown is cleared too
}

describe('KeyTapLatch', () => {
    it('shows a sub-frame tap to the frame that follows it', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();

        tapBetweenFrames(latch, left);
        // The poll on its own sees nothing: this is the bug.
        expect(left.isDown).toBe(false);

        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true);
    });

    it('retires the tap after that one frame', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();

        tapBetweenFrames(latch, left);
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true);

        // No new edge: the press is spent, not queued into the next round.
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(false);
    });

    it('retires a tap the frame never read — a locked turn still drops it', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();

        tapBetweenFrames(latch, left);
        latch.beginFrame(); // the frame that COULD have read it, and didn't
        latch.beginFrame();

        expect(latch.isDown(left)).toBe(false);
    });

    it('collapses repeat taps in one gap into a single press', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();

        tapBetweenFrames(latch, left);
        tapBetweenFrames(latch, left);
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true);

        latch.beginFrame();
        expect(latch.isDown(left)).toBe(false);
    });

    it('leaves a held key alone — it is down for as long as it is down', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();

        left.isDown = true;
        latch.tapped(left); // the down edge banks too, held or not

        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true);
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true); // still held, no latch needed
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(true);

        left.isDown = false;
        latch.beginFrame();
        expect(latch.isDown(left)).toBe(false);
    });

    it('keeps keys apart: a tapped LEFT is not a tapped RIGHT', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();
        const right = new FakeKey();

        tapBetweenFrames(latch, left);
        latch.beginFrame();

        expect(latch.isDown(left)).toBe(true);
        expect(latch.isDown(right)).toBe(false);
    });

    it('reports an absent key as up rather than throwing', () => {
        const latch = new KeyTapLatch();
        // Every read site is `this.cursors?.left` — undefined until the
        // scene has a keyboard, which a headless/spec scene may never have.
        expect(latch.isDown(undefined)).toBe(false);
        expect(latch.wasTapped(undefined)).toBe(false);
    });

    it('wasTapped covers ONLY the sub-frame case', () => {
        const latch = new KeyTapLatch();
        const space = new FakeKey();

        // Held: the caller's own JustDown owns this one, so the latch must
        // not claim it — else the swing fires twice off one press.
        space.isDown = true;
        latch.tapped(space);
        latch.beginFrame();
        expect(latch.wasTapped(space)).toBe(true); // the edge frame, still one press
        latch.beginFrame();
        expect(latch.wasTapped(space)).toBe(false);
        expect(latch.isDown(space)).toBe(true);
    });

    it('does not leak a tap banked during the frame it is read in', () => {
        const latch = new KeyTapLatch();
        const left = new FakeKey();
        const right = new FakeKey();

        tapBetweenFrames(latch, left);
        latch.beginFrame();
        // A second key banked after beginFrame belongs to the NEXT frame;
        // the two sets are swapped rather than reallocated, so this is the
        // case that would break if they ever aliased.
        tapBetweenFrames(latch, right);
        expect(latch.isDown(left)).toBe(true);
        expect(latch.isDown(right)).toBe(false);

        latch.beginFrame();
        expect(latch.isDown(left)).toBe(false);
        expect(latch.isDown(right)).toBe(true);
    });
});
