import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { WheelPage, wheelPageStep } from './wheel-page';

/**
 * The wheel's page turn (Discord QoL request 2026-12-18): one page per
 * gesture, down or right for the next, a list of one page left alone, and
 * Ctrl's zoom never a page. Driven with real WheelEvents on a real target.
 */
describe('wheelPageStep', () => {
    it('down and right are the next page, up and left the previous; the larger delta decides', () => {
        expect(wheelPageStep({ deltaX: 0, deltaY: 40, ctrlKey: false })).toBe(1);
        expect(wheelPageStep({ deltaX: 0, deltaY: -3, ctrlKey: false })).toBe(-1);
        expect(wheelPageStep({ deltaX: 30, deltaY: 2, ctrlKey: false })).toBe(1);
        expect(wheelPageStep({ deltaX: -30, deltaY: 2, ctrlKey: false })).toBe(-1);
        expect(wheelPageStep({ deltaX: -2, deltaY: 30, ctrlKey: false })).toBe(1);
    });

    it('no travel and a Ctrl+wheel (the browser zoom, a pinch) are no page', () => {
        expect(wheelPageStep({ deltaX: 0, deltaY: 0, ctrlKey: false })).toBeNull();
        expect(wheelPageStep({ deltaX: 0, deltaY: 40, ctrlKey: true })).toBeNull();
        expect(wheelPageStep({ deltaX: 0, deltaY: Number.NaN, ctrlKey: false })).toBeNull();
    });
});

describe('WheelPage', () => {
    function setup(paged = true) {
        let now = 1000;
        let isPaged = paged;
        const turned: number[] = [];
        const host = document.createElement('div');
        const wheel = new WheelPage({
            pageBy: step => turned.push(step),
            gapMs: BALANCE.listWheelGapMs,
            paged: () => isPaged,
            now: () => now,
        });
        const detach = wheel.attach(host);
        const send = (deltaY: number, init: WheelEventInit = {}) => {
            const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...init });
            host.dispatchEvent(event);
            return event;
        };
        return {
            turned,
            send,
            detach,
            advance: (ms: number) => (now += ms),
            setPaged: (value: boolean) => (isPaged = value),
        };
    }

    it('turns ONE page per gesture: the events inside the gap after its first turn nothing', () => {
        const t = setup();
        expect(t.send(40).defaultPrevented).toBe(true);
        expect(t.turned).toEqual([1]);
        // A trackpad's inertia: a stream of events, each inside the gap of the last
        for (let i = 0; i < 20; i++) {
            t.advance(16);
            expect(t.send(40).defaultPrevented).toBe(true);
        }
        expect(t.turned).toEqual([1]);
        // A new gesture after a pause
        t.advance(BALANCE.listWheelGapMs);
        t.send(-40);
        expect(t.turned).toEqual([1, -1]);
    });

    it('leaves a list of one page to whatever scrolls under it', () => {
        const t = setup(false);
        expect(t.send(40).defaultPrevented).toBe(false);
        expect(t.turned).toEqual([]);
        // …and takes the wheel the moment it has a second page
        t.setPaged(true);
        expect(t.send(40).defaultPrevented).toBe(true);
        expect(t.turned).toEqual([1]);
    });

    it('lets a Ctrl+wheel through untouched: it is the zoom', () => {
        const t = setup();
        expect(t.send(40, { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(t.turned).toEqual([]);
    });

    it('a Ctrl+wheel does not open a gesture, so the next plain wheel still turns', () => {
        const t = setup();
        t.send(40, { ctrlKey: true });
        t.advance(16);
        t.send(40);
        expect(t.turned).toEqual([1]);
    });

    it('stops listening once detached', () => {
        const t = setup();
        t.detach();
        expect(t.send(40).defaultPrevented).toBe(false);
        expect(t.turned).toEqual([]);
    });

    it('listens non-passively, so a paged list can cancel the scroll', () => {
        const host = document.createElement('div');
        const add = vi.spyOn(host, 'addEventListener');
        new WheelPage({ pageBy: () => undefined, gapMs: 1 }).attach(host);
        expect(add).toHaveBeenCalledWith('wheel', expect.any(Function), { passive: false });
    });
});
