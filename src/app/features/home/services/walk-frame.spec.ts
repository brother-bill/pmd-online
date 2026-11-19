import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { walkActorAnimation, walkActorPose, walkFrameAnimation } from './walk-frame';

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

describe('walkActorPose: the run and the sit as 2D shows them (doc 77 §6)', () => {
    const body = { species: 'Pikachu', variant: {}, x: 0, y: 0, dir: 'left' as const, moving: true };

    it('plays a sprinting walker\'s Walk at the run\'s legs speed, and every other Walk at 1', () => {
        expect(walkActorPose({ ...body, running: true, sitting: false })).toEqual({ dir: 'left', animation: 'Walk', speed: BALANCE.walkerRunLegsTimeScale, seated: false });
        expect(walkActorPose({ ...body, running: false, sitting: false }).speed).toBe(1);
        // A ghost or a resident carries no running flag.
        expect(walkActorPose(body)).toEqual({ dir: 'left', animation: 'Walk', speed: 1, seated: false });
        // Only Walk is sped up: an emote over a run plays at its own speed.
        expect(walkActorPose({ ...body, anim: 'Dance', running: true, sitting: false }).speed).toBe(1);
        expect(BALANCE.walkerRunLegsTimeScale).toBeGreaterThan(1);
    });

    it('holds a seated walker on Idle facing down, whatever it faced and however its frame reads', () => {
        expect(walkActorPose({ ...body, running: true, sitting: true })).toEqual({ dir: 'down', animation: 'Idle', speed: 1, seated: true });
        expect(walkActorPose({ ...body, moving: false, dir: 'up', running: false, sitting: true })).toEqual({ dir: 'down', animation: 'Idle', speed: 1, seated: true });
        // What else its body plays on the seat (an emote) still shows, as in 2D.
        expect(walkActorPose({ ...body, anim: 'Dance', running: false, sitting: true }).animation).toBe('Dance');
    });
});
