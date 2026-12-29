import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrikeFaints } from './strike-faints';

const FAINT_MS = 250;
const STAGGER = 80;
const after = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
interface Foe { id: string }
const body = (id: string): Foe => ({ id });

function row(play: (foe: Foe) => Promise<void> | undefined = () => after(FAINT_MS), stagger = STAGGER) {
    const from = Date.now();
    const starts: Record<string, number> = {};
    const foes = ['a', 'b', 'c'].map(body);
    const faints = new StrikeFaints(
        foes,
        { now: () => Date.now() - from, delay: after },
        foe => {
            starts[foe.id] = Date.now() - from;
            return play(foe);
        },
        () => stagger,
    );
    return { foes, faints, starts };
}

describe('StrikeFaints', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('starts nothing until a foe asks, then each a stagger after the one before', async () => {
        const { foes, faints, starts } = row();
        await vi.advanceTimersByTimeAsync(500);
        expect(starts).toEqual({});
        const last = faints.of(foes[0]) && faints.of(foes[2])!;
        expect(last!.startedAt()).toBeNull();
        await vi.advanceTimersByTimeAsync(1000);
        expect(starts).toEqual({ a: 500, b: 500 + STAGGER, c: 500 + 2 * STAGGER });
        expect(last!.startedAt()).toBe(500 + 2 * STAGGER);
    });

    it('leaves out a foe passed over, and a body that is not in the row does not start it', async () => {
        const { foes, faints, starts } = row();
        expect(faints.of(body('partner'))).toBeUndefined();
        expect(starts).toEqual({});
        expect(faints.of(foes[1])).toBeDefined();
        await vi.advanceTimersByTimeAsync(1000);
        expect(starts).toEqual({ b: 0, c: STAGGER });
        expect(faints.of(foes[0])).toBeUndefined();
    });

    it('does not wait out the stagger after a faint that takes no time', async () => {
        const { foes, faints, starts } = row(() => undefined);
        await faints.of(foes[0])!.played;
        await faints.of(foes[2])!.played;
        expect(starts).toEqual({ a: 0, b: 0, c: 0 });
    });

    it('takes the stagger it is given (shorter late in a long partner phase)', async () => {
        const { foes, faints, starts } = row(undefined, STAGGER / 2);
        faints.of(foes[0]);
        await vi.advanceTimersByTimeAsync(1000);
        expect(starts).toEqual({ a: 0, b: STAGGER / 2, c: STAGGER });
    });

    it('a faint that fails fails its own wait only', async () => {
        const { foes, faints, starts } = row(foe => foe.id === 'b' ? Promise.reject(new Error('gone')) : after(FAINT_MS));
        const first = faints.of(foes[0])!;
        await vi.advanceTimersByTimeAsync(1000);
        await first.played;
        await expect(faints.of(foes[1])!.played).rejects.toThrow('gone');
        await faints.of(foes[2])!.played;
        expect(starts['c']).toBe(STAGGER);
    });
});
