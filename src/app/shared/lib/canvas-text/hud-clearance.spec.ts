import { describe, expect, it, vi } from 'vitest';
import {
    boxesOverlap,
    claimHudClearance,
    clearanceBoxes,
    hudClearanceCount,
    onRenderedFrame,
} from './hud-clearance';

/** A game whose 1920-px-wide canvas is drawn 480 CSS px wide at (10, 20). */
function fakeGame() {
    return {
        canvas: { getBoundingClientRect: () => ({ left: 10, top: 20 }) },
        scale: { displayScale: { x: 4, y: 4 } },
    };
}

function fakeScene(game: object, opts: { active?: boolean; visible?: boolean } = {}) {
    return {
        game,
        sys: { isActive: () => opts.active ?? true, isVisible: () => opts.visible ?? true },
        cameras: { main: { x: 0, y: 0, zoom: 4, worldView: { x: 100, y: 50 } } },
    };
}

describe('hud-clearance — where the canvas is speaking', () => {
    it('reports a claimed world box in viewport CSS px, through the camera and the display scale', () => {
        const game = fakeGame();
        const release = claimHudClearance(fakeScene(game), () => ({ left: 110, top: 60, width: 20, height: 10 }));
        // (110 - 100) world px x zoom 4 = 40 game px = 10 CSS px, plus the canvas's 10.
        expect(clearanceBoxes(game)).toEqual([{ left: 20, top: 30, right: 40, bottom: 40 }]);
        release();
        expect(clearanceBoxes(game)).toEqual([]);
        release();
        expect(hudClearanceCount(game)).toBe(0);
    });

    it('is per game: a claim on one screen says nothing about another', () => {
        const a = fakeGame();
        const b = fakeGame();
        const release = claimHudClearance(fakeScene(a), () => ({ left: 100, top: 50, width: 1, height: 1 }));
        expect(hudClearanceCount(a)).toBe(1);
        expect(hudClearanceCount(b)).toBe(0);
        expect(clearanceBoxes(b)).toEqual([]);
        release();
    });

    it('leaves out a scene that is asleep or hidden, and a claim with no box yet', () => {
        const game = fakeGame();
        const box = () => ({ left: 100, top: 50, width: 4, height: 4 });
        const releases = [
            claimHudClearance(fakeScene(game, { active: false }), box),
            claimHudClearance(fakeScene(game, { visible: false }), box),
            claimHudClearance(fakeScene(game), () => null),
        ];
        expect(hudClearanceCount(game)).toBe(3);
        expect(clearanceBoxes(game)).toEqual([]);
        for (const release of releases) release();
    });

    it('overlaps on shared area only; touching edges do not count', () => {
        const a = { left: 0, top: 0, right: 10, bottom: 10 };
        expect(boxesOverlap(a, { left: 9, top: 9, right: 20, bottom: 20 })).toBe(true);
        expect(boxesOverlap(a, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false);
        expect(boxesOverlap(a, { left: 0, top: 10, right: 10, bottom: 20 })).toBe(false);
    });

    it('runs a check after every rendered frame until unsubscribed', () => {
        const listeners = new Map<string, () => void>();
        const game = {
            events: {
                on: vi.fn((event: string, fn: () => void) => void listeners.set(event, fn)),
                off: vi.fn((event: string) => void listeners.delete(event)),
            },
        };
        const fn = vi.fn();
        const off = onRenderedFrame(game, fn);
        listeners.get('postrender')?.();
        expect(fn).toHaveBeenCalledTimes(1);
        off();
        expect(listeners.has('postrender')).toBe(false);
        expect(onRenderedFrame(undefined, fn)).toBeTypeOf('function');
    });
});
