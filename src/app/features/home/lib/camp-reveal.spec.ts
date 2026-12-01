import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../config/camp-3d.config';
import { CAMP_REVEAL, campGrowRadius, campGrowShare, CampLawnGrow, CampRevealGate, settledWithin } from './camp-reveal';

describe('CAMP_REVEAL: what the first frame waits for, and what streams in after it (owner 2026-11-30)', () => {
    it('waits for what the player stands on, walks into and is lit by, and the leader', () => {
        expect(CAMP_REVEAL.required).toEqual(['ground', 'lighting', 'house', 'props', 'leader', 'clouds', 'programs']);
    });

    it('defers the set dressing, every program first so a zoom or a turn compiles nothing', () => {
        expect(CAMP_REVEAL.deferred).toEqual(['programs', 'lawn', 'wildFlowers', 'scenery']);
        // Nothing the player stands on or walks into is in the second half.
        for (const part of ['ground', 'house', 'props', 'leader'] as const) expect(CAMP_REVEAL.deferred).not.toContain(part);
    });
});

describe('the lawn growing in, nearest first', () => {
    it('travels out from nothing to its reach over the grow, quick first and slowing, then is over', () => {
        const radii = [0, 150, 300, 450, 600, 750, 899].map(ms => campGrowRadius(ms, 900, 40)!);
        expect(radii[0]).toBe(0);
        for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1]);
        // An ease out: the first step is the widest.
        expect(radii[1] - radii[0]).toBeGreaterThan(radii[6] - radii[5]);
        expect(radii[6]).toBeLessThanOrEqual(40);
        expect(campGrowRadius(900, 900, 40)).toBeNull();
        expect(campGrowRadius(5000, 900, 40)).toBeNull();
    });

    it('has no grow to show with no time or no reach', () => {
        expect(campGrowRadius(0, 0, 40)).toBeNull();
        expect(campGrowRadius(0, 900, 0)).toBeNull();
    });

    it('stands a nearer plant at least as whole as a farther one, at every point of the grow', () => {
        for (let ms = 0; ms < 900; ms += 60) {
            const radius = campGrowRadius(ms, 900, 40)!;
            let last = Infinity;
            for (let distance = 0; distance <= 40; distance += 0.5) {
                const share = campGrowShare(distance, radius, 3);
                expect(share).toBeLessThanOrEqual(last);
                expect(share).toBeGreaterThanOrEqual(0);
                expect(share).toBeLessThanOrEqual(1);
                last = share;
            }
        }
        expect(campGrowShare(1, 10, 3)).toBe(1);
        expect(campGrowShare(10, 10, 3)).toBe(0);
        expect(campGrowShare(8.5, 10, 3)).toBeCloseTo(0.5, 9);
    });
});

describe('CampRevealGate', () => {
    it('opens once, and only when told', async () => {
        const gate = new CampRevealGate();
        const opened = vi.fn();
        void gate.opened.then(opened);
        await Promise.resolve();
        expect([gate.isOpen, opened.mock.calls.length]).toEqual([false, 0]);
        gate.open();
        gate.open();
        await gate.opened;
        expect([gate.isOpen, opened.mock.calls.length]).toEqual([true, 1]);
    });

    it('built open, it has already opened', async () => {
        const gate = new CampRevealGate(true);
        expect(gate.isOpen).toBe(true);
        await expect(gate.opened).resolves.toBeUndefined();
    });

    it('opens once the reveal has been on screen for its drawn frames and its ms, both, never before', () => {
        const { afterFrames, afterMs } = CAMP_3D.reveal;
        const gate = new CampRevealGate();
        gate.drawn(100, 1e6);
        expect(gate.isOpen).toBe(false);
        gate.shown(10, 1000);
        // A second word changes nothing: the first one's clock stands.
        gate.shown(50, 5000);
        gate.drawn(10 + afterFrames - 1, 1000 + afterMs);
        expect(gate.isOpen).toBe(false);
        gate.drawn(10 + afterFrames, 1000 + afterMs - 1);
        expect(gate.isOpen).toBe(false);
        gate.drawn(10 + afterFrames, 1000 + afterMs);
        expect(gate.isOpen).toBe(true);
    });

    it('opens at its backstop whatever the reveal is doing, and not once let go of', () => {
        vi.useFakeTimers();
        try {
            const gate = new CampRevealGate();
            gate.backstop();
            gate.backstop();
            vi.advanceTimersByTime(CAMP_3D.reveal.openMs - 1);
            expect(gate.isOpen).toBe(false);
            vi.advanceTimersByTime(1);
            expect(gate.isOpen).toBe(true);
            const gone = new CampRevealGate();
            gone.backstop();
            gone.dispose();
            vi.advanceTimersByTime(CAMP_3D.reveal.openMs);
            expect(gone.isOpen).toBe(false);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('CampLawnGrow', () => {
    it('starts on its first draw, travels out to its reach, then is over', () => {
        const grow = new CampLawnGrow();
        expect([grow.growing, grow.step(0, false)]).toEqual([false, null]);
        grow.begin(40);
        expect(grow.growing).toBe(true);
        // The first draw is the grow's start, whenever it falls.
        expect(grow.step(5000, false)).toBe(0);
        const half = grow.step(5000 + CAMP_3D.reveal.growMs / 2, false)!;
        expect(half).toBeGreaterThan(20);
        expect(half).toBeLessThan(40);
        expect(grow.step(5000 + CAMP_3D.reveal.growMs, false)).toBeNull();
        expect(grow.growing).toBe(false);
    });

    it('under reduced motion is over at once, whole', () => {
        const grow = new CampLawnGrow();
        grow.begin(40);
        expect(grow.step(0, true)).toBeNull();
        expect(grow.growing).toBe(false);
    });
});

describe('settledWithin', () => {
    it('answers true when the promise settles first, rejected or not, and false at the limit', async () => {
        vi.useFakeTimers();
        try {
            await expect(settledWithin(Promise.resolve(), 100)).resolves.toBe(true);
            await expect(settledWithin(Promise.reject(new Error('no')), 100)).resolves.toBe(true);
            const late = settledWithin(new Promise(() => undefined), 100);
            vi.advanceTimersByTime(100);
            await expect(late).resolves.toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});
