import { describe, expect, it } from 'vitest';

import { walkActorAnimation, walkFrameAnimation } from './walk-frame';

describe("walk-frame: a body's animation (gaps 5 and 12 of the 2026-11-18 parity audit)", () => {
    it('carries an animation the 2D body shows beyond its walk and rest, and nothing for those', () => {
        expect(walkFrameAnimation('Sleep')).toBe('Sleep');
        expect(walkFrameAnimation('Dance')).toBe('Dance');
        expect(walkFrameAnimation('Walk')).toBeUndefined();
        expect(walkFrameAnimation('Idle')).toBeUndefined();
        expect(walkFrameAnimation(null)).toBeUndefined();
        expect(walkFrameAnimation('')).toBeUndefined();
    });

    it("plays the frame's animation, else Walk while moving, else Idle", () => {
        expect(walkActorAnimation({ anim: 'Sleep', moving: true })).toBe('Sleep');
        expect(walkActorAnimation({ moving: true })).toBe('Walk');
        expect(walkActorAnimation({ moving: false })).toBe('Idle');
    });
});
