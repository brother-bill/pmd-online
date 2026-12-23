import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { UNIVERSAL_ANIMATIONS } from '../../config/emotes/emote-registry';
import type { Direction8 } from '../../types/grid';
import { setReducedMotionOverride } from '../motion/reduced-motion';
import { FAINT_SPIN_ANIMATION, faintSpinFacings, prepareFaintSpin, startFaintSpin, type FaintSpinDriver } from './faint-spin';

/**
 * The faint spin (owner 2026-12-21): the body's own Rotate once, else its
 * Idle through the eight facings; about 0.4 s at most, nothing under Reduce
 * motion. Every call the driver gets is recorded in order.
 */
function driver(opts: { rotate?: boolean; rotateMs?: number; holds?: boolean } = {}) {
    const calls: string[] = [];
    const d = {
        hasAnimation: (name: string) => opts.rotate === true && name === FAINT_SPIN_ANIMATION,
        getAnimDurationMs: () => opts.rotateMs ?? 300,
        playNamed: vi.fn(),
        playEmote: vi.fn((name: string, dir: Direction8, hold: number | 'until-moved') => void calls.push(`emote ${name} ${dir} ${hold}`)),
        endEmote: vi.fn((dir: Direction8) => void calls.push(`end ${dir}`)),
        holdFrame: vi.fn((name: string, dir: Direction8, frame: number) => {
            if (opts.holds === false) return false;
            calls.push(`hold ${name} ${dir} ${frame}`);
            return true;
        }),
        setIdle: vi.fn((dir: Direction8) => void calls.push(`idle ${dir}`)),
        preloadAnimations: vi.fn(async () => undefined),
    } satisfies FaintSpinDriver;
    return { d, calls };
}

function clock() {
    const waits: number[] = [];
    return { waits, wait: async (ms: number) => void waits.push(ms) };
}

const total = (waits: number[]) => waits.reduce((a, b) => a + b, 0);

afterEach(() => setReducedMotionOverride(undefined));

describe('the faint spin', () => {
    it('plays the body’s own Rotate once, for its own length, and rests facing as before', async () => {
        const { d, calls } = driver({ rotate: true });
        const { waits, wait } = clock();
        await startFaintSpin(d, { facing: 'left', wait, alive: () => true });
        expect(calls).toEqual(['emote Rotate left 300', 'end left']);
        expect(waits).toEqual([300]);
    });

    it('cuts a longer sheet at the cap', async () => {
        const { d } = driver({ rotate: true, rotateMs: 2000 });
        const { waits, wait } = clock();
        await startFaintSpin(d, { facing: 'down', wait, alive: () => true });
        expect(waits).toEqual([BALANCE.faintSpin.maxMs]);
    });

    it('steps the Idle through all eight facings with no Rotate, within the cap', async () => {
        const { d, calls } = driver();
        const { waits, wait } = clock();
        await startFaintSpin(d, { facing: 'right', wait, alive: () => true });
        expect(calls).toEqual([...faintSpinFacings('right').map(dir => `hold Idle ${dir} 0`), 'end right']);
        expect(new Set(faintSpinFacings('right')).size).toBe(8);
        expect(faintSpinFacings('right').at(-1)).toBe('right');
        expect(total(waits)).toBeLessThanOrEqual(BALANCE.faintSpin.maxMs);
    });

    it('turns at rest when the driver cannot hold a frame', async () => {
        const { d, calls } = driver({ holds: false });
        await startFaintSpin(d, { facing: 'down', wait: clock().wait, alive: () => true });
        expect(calls).toEqual([...faintSpinFacings('down').map(dir => `idle ${dir}`), 'end down']);
    });

    it('runs at the caller’s speed', async () => {
        const { d } = driver({ rotate: true });
        const { waits, wait } = clock();
        const body = { anims: { timeScale: 1 } };
        await startFaintSpin(d, { facing: 'down', wait, alive: () => true, rate: 2, bodies: [body, null] });
        expect(waits).toEqual([150]);
        expect(body.anims.timeScale).toBe(2);
    });

    it('stops touching a body that has gone', async () => {
        const { d, calls } = driver();
        let steps = 0;
        await startFaintSpin(d, { facing: 'down', wait: async () => void steps++, alive: () => steps < 2 });
        expect(calls).toHaveLength(2);
    });

    it('does nothing at all under Reduce motion', () => {
        setReducedMotionOverride(true);
        const { d, calls } = driver({ rotate: true });
        expect(startFaintSpin(d, { facing: 'down', wait: clock().wait, alive: () => true })).toBeNull();
        prepareFaintSpin(d);
        expect(calls).toEqual([]);
        expect(d.preloadAnimations).not.toHaveBeenCalled();
    });

    it('fetches the sheet ahead, only while the body lacks it', () => {
        expect(UNIVERSAL_ANIMATIONS).toContain(FAINT_SPIN_ANIMATION);
        const without = driver().d;
        prepareFaintSpin(without);
        expect(without.preloadAnimations).toHaveBeenCalledExactlyOnceWith([FAINT_SPIN_ANIMATION]);
        const loaded = driver({ rotate: true }).d;
        prepareFaintSpin(loaded);
        expect(loaded.preloadAnimations).not.toHaveBeenCalled();
        expect(() => prepareFaintSpin(null)).not.toThrow();
    });
});
