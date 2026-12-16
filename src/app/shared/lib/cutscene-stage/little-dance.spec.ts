import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { UNIVERSAL_ANIMATIONS } from '../../config/emotes/emote-registry';
import { LITTLE_DANCE_ANIMATIONS } from '../../config/sprite-animation-sets';
import { LITTLE_DANCE_HOP, LITTLE_DANCE_WALK, littleDance, littleDanceSteps, type LittleDanceDriver } from './little-dance';

/**
 * The little dance (doc 71 §15 item 9): two Walk frames held left and right
 * as a wiggle, then one Hop, for any species; the two-step alone under
 * Reduce motion. Every call the driver gets is recorded in order, and each
 * wait with the ms it was asked for.
 */

function driver(opts: { manifest?: readonly string[]; holds?: boolean; walkFrames?: number } = {}) {
    const calls: string[] = [];
    const manifest = opts.manifest ?? ['Idle', 'Walk', 'Hop'];
    const d = {
        holdFrame: vi.fn((name: string, direction: string, frame: number) => {
            if (opts.holds === false) return false;
            calls.push(`hold ${name} ${direction} ${frame}`);
            return true;
        }),
        getWalkFrameCount: () => opts.walkFrames ?? 4,
        playNamed: vi.fn((name: string, direction: string) => void calls.push(`play ${name} ${direction}`)),
        setIdle: vi.fn((direction: string) => void calls.push(`idle ${direction}`)),
        hasAnimationInManifest: (name: string) => manifest.includes(name),
        getAnimDurationMs: (name: string) => (name === 'Hop' ? 400 : 0),
        preloadAnimations: vi.fn(async () => undefined),
    } satisfies LittleDanceDriver;
    return { driver: d, calls };
}

function clock() {
    const waits: number[] = [];
    return { waits, wait: async (ms: number) => void waits.push(ms) };
}

describe('the little dance', () => {
    it('uses only animations every species has, and declares exactly those', () => {
        expect([...LITTLE_DANCE_ANIMATIONS].sort()).toEqual([LITTLE_DANCE_HOP, LITTLE_DANCE_WALK].sort());
        for (const name of LITTLE_DANCE_ANIMATIONS) expect(UNIVERSAL_ANIMATIONS).toContain(name);
    });

    it('holds the two strides of the walk cycle, a half cycle apart, left then right', () => {
        expect(littleDanceSteps(4)).toEqual([{ facing: 'left', frame: 1 }, { facing: 'right', frame: 3 }]);
        expect(littleDanceSteps(8)).toEqual([{ facing: 'left', frame: 2 }, { facing: 'right', frame: 6 }]);
        expect(littleDanceSteps(3)).toEqual([{ facing: 'left', frame: 0 }, { facing: 'right', frame: 1 }]);
        // A one-pose walk (or no timing at all) still wiggles, on its one frame.
        expect(littleDanceSteps(1)).toEqual([{ facing: 'left', frame: 0 }, { facing: 'right', frame: 0 }]);
        expect(littleDanceSteps(Number.NaN)).toEqual([{ facing: 'left', frame: 0 }, { facing: 'right', frame: 0 }]);
    });

    it('wiggles, hops once facing the way it faced, and rests facing that way', async () => {
        const { driver: d, calls } = driver();
        const { waits, wait } = clock();
        const result = await littleDance(d, { facing: 'down', reducedMotion: false, wait });
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'play Hop down', 'idle down']);
        expect(waits).toEqual([BALANCE.littleDance.stepMs, BALANCE.littleDance.stepMs, 400]);
        expect(result).toEqual({ hopped: true });
        expect(d.preloadAnimations).toHaveBeenCalledWith(LITTLE_DANCE_ANIMATIONS);
    });

    it('bounds a hop with no timing at hopMaxMs', async () => {
        const { driver: d } = driver();
        const { waits, wait } = clock();
        await littleDance({ ...d, getAnimDurationMs: () => 0 }, { facing: 'up', reducedMotion: false, wait });
        expect(waits.at(-1)).toBe(BALANCE.littleDance.hopMaxMs);
    });

    it('under Reduce motion is the two-step only: no hop, no lift, and asks for no Hop', async () => {
        const { driver: d, calls } = driver();
        const { wait } = clock();
        const result = await littleDance(d, { facing: 'right', reducedMotion: true, wait });
        expect(calls).toEqual(['hold Walk left 1', 'hold Walk right 3', 'idle right']);
        expect(result).toEqual({ hopped: false });
        expect(d.preloadAnimations).toHaveBeenCalledWith(['Walk']);
    });

    it('halfway holds the first step only, then rests, with no hop and no Hop asked for, Reduce motion or not', async () => {
        for (const reducedMotion of [false, true]) {
            const { driver: d, calls } = driver();
            const { waits, wait } = clock();
            const result = await littleDance(d, { facing: 'up', reducedMotion, wait, halfway: true });
            expect(calls).toEqual(['hold Walk left 1', 'idle up']);
            expect(waits).toEqual([BALANCE.littleDance.stepMs]);
            expect(result).toEqual({ hopped: false });
            expect(d.preloadAnimations).toHaveBeenCalledWith(['Walk']);
        }
    });

    it('turns at rest for the wiggle when the walk frame cannot be held, and skips a hop the manifest lacks', async () => {
        const { driver: d, calls } = driver({ holds: false, manifest: ['Idle', 'Walk'] });
        const { wait } = clock();
        const result = await littleDance(d, { facing: 'down', reducedMotion: false, wait });
        expect(calls).toEqual(['idle left', 'idle right', 'idle down']);
        expect(result).toEqual({ hopped: false });
    });

    it('works on a driver that only rests (no hold, no one-shot)', async () => {
        const calls: string[] = [];
        const { wait } = clock();
        await littleDance({ setIdle: direction => void calls.push(direction) }, { facing: 'down', reducedMotion: false, wait });
        expect(calls).toEqual(['left', 'right', 'down']);
    });

    it('stops where it is once the body is gone', async () => {
        const { driver: d, calls } = driver();
        let alive = true;
        const wait = async () => void (alive = false);
        const result = await littleDance(d, { facing: 'down', reducedMotion: false, wait, alive: () => alive });
        expect(calls).toEqual(['hold Walk left 1']);
        expect(result).toEqual({ hopped: false });
    });
});
