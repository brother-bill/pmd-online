import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DragPage, dragPageStep, type DragPageOptions, type PageStep } from './drag-page';

/**
 * The shared sideways-swipe page gesture (doc 29 R2): one page per swipe on
 * lift, a mouse ignored, the lift's click swallowed after a turn.
 */

const MIN = BALANCE.listDragPageMinPx;

function pointer(target: EventTarget, type: string, x: number, y = 10, over: { id?: number; kind?: string } = {}): void {
    target.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), {
            pointerId: over.id ?? 1,
            pointerType: over.kind ?? 'touch',
        }),
    );
}

/** A click as a finger's lift sends it (`detail` 1), or as a key or pad sends it (`detail` 0). */
function click(target: EventTarget, detail = 1): MouseEvent {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
    target.dispatchEvent(event);
    return event;
}

function setup(over: Partial<DragPageOptions> = {}) {
    const host = document.createElement('div');
    const row = document.createElement('button');
    host.append(row);
    document.body.append(host);
    const steps: PageStep[] = [];
    const drag = new DragPage({ pageBy: step => steps.push(step), minPx: MIN, ...over });
    const detach = drag.attach(host);
    const pressed = vi.fn();
    row.addEventListener('click', pressed);
    const swipe = (fromX: number, toX: number, fromY = 10, toY = 10, target: EventTarget = row) => {
        pointer(target, 'pointerdown', fromX, fromY);
        pointer(target, 'pointerup', toX, toY);
    };
    return { host, row, steps, detach, pressed, swipe };
}

describe('BALANCE.listDragPageMinPx', () => {
    it('is a positive distance in CSS px', () => {
        expect(MIN).toBe(24);
        expect(BALANCE.quickBarSwipeMinPx).toBe(24);
    });
});

describe('dragPageStep', () => {
    const at = (x: number, y = 0) => ({ x, y });

    it('pages along the axis it is given', () => {
        expect(dragPageStep(at(0, 100), at(0, 100 - MIN), MIN, 'y')).toBe(1);
        expect(dragPageStep(at(0, 100), at(0, 100 + MIN), MIN, 'y')).toBe(-1);
        expect(dragPageStep(at(100), at(100 - MIN - 5), MIN, 'y')).toBeNull();
    });

    it('reads right-to-left on the x axis only', () => {
        expect(dragPageStep(at(0, 100), at(0, 100 - MIN), MIN, 'y', true)).toBe(1);
        expect(dragPageStep(at(100), at(100 - MIN), MIN, 'x', true)).toBe(-1);
    });

    it('a diagonal exactly as tall as it is wide turns nothing', () => {
        expect(dragPageStep(at(100, 0), at(100 - MIN, MIN), MIN)).toBeNull();
    });
});

describe('DragPage', () => {
    afterEach(() => document.body.replaceChildren());

    it('a swipe to the left turns to the next page, to the right the previous one', () => {
        const { steps, swipe } = setup();
        swipe(200, 200 - MIN);
        swipe(100, 100 + MIN + 30);
        expect(steps).toEqual([1, -1]);
    });

    it('right-to-left flips both directions, read on every swipe', () => {
        let rtl = true;
        const { steps, swipe } = setup({ rightToLeft: () => rtl });
        swipe(200, 150);
        swipe(100, 150);
        rtl = false;
        swipe(200, 150);
        expect(steps).toEqual([-1, 1, 1]);
    });

    it('ignores a mouse: it has the buttons and the wheel', () => {
        const { row, steps } = setup();
        pointer(row, 'pointerdown', 200, 10, { kind: 'mouse' });
        pointer(row, 'pointerup', 100, 10, { kind: 'mouse' });
        expect(steps).toEqual([]);
    });

    it('takes a pen like a finger', () => {
        const { row, steps } = setup();
        pointer(row, 'pointerdown', 200, 10, { kind: 'pen' });
        pointer(row, 'pointerup', 100, 10, { kind: 'pen' });
        expect(steps).toEqual([1]);
    });

    it('a move under the threshold turns nothing', () => {
        const { steps, swipe } = setup();
        swipe(200, 200 - MIN + 1);
        swipe(200, 200 + MIN - 1);
        expect(steps).toEqual([]);
    });

    it('a mostly vertical move turns nothing', () => {
        const { steps, swipe } = setup();
        swipe(200, 200 - MIN - 10, 10, 10 + MIN + 40);
        expect(steps).toEqual([]);
    });

    it('a different pointer lifting is ignored, and the one that went down still decides', () => {
        const { row, steps } = setup();
        pointer(row, 'pointerdown', 200, 10, { id: 1 });
        pointer(row, 'pointerup', 100, 10, { id: 2 });
        expect(steps).toEqual([]);
        pointer(row, 'pointerup', 100, 10, { id: 1 });
        expect(steps).toEqual([1]);
    });

    it('a cancel forgets the gesture', () => {
        const { row, steps } = setup();
        pointer(row, 'pointerdown', 200);
        pointer(row, 'pointercancel', 200);
        pointer(row, 'pointerup', 100);
        expect(steps).toEqual([]);
    });

    it('a lift turns one page at most: a second lift of the same pointer turns nothing', () => {
        const { row, steps } = setup();
        pointer(row, 'pointerdown', 200);
        pointer(row, 'pointerup', 100);
        pointer(row, 'pointerup', 0);
        expect(steps).toEqual([1]);
    });

    it('swallows only the click right after a swipe', () => {
        const { row, pressed, swipe } = setup();
        const outer = vi.fn();
        document.body.addEventListener('click', outer);
        swipe(200, 100);
        const swallowed = click(row);
        expect(swallowed.defaultPrevented).toBe(true);
        expect(pressed).not.toHaveBeenCalled();
        expect(outer).not.toHaveBeenCalled();
        const next = click(row);
        expect(next.defaultPrevented).toBe(false);
        expect(pressed).toHaveBeenCalledTimes(1);
        document.body.removeEventListener('click', outer);
    });

    it("lets a plain tap's click through", () => {
        const { row, pressed, swipe } = setup();
        swipe(100, 103);
        expect(click(row).defaultPrevented).toBe(false);
        expect(pressed).toHaveBeenCalledTimes(1);
    });

    it('the next pointerdown clears a swallow its swipe never used', () => {
        const { row, pressed, swipe } = setup();
        swipe(200, 100);
        swipe(100, 102);
        click(row);
        expect(pressed).toHaveBeenCalledTimes(1);
    });

    it('never swallows a key or pad press after a swipe whose lift sent no click', () => {
        const { row, pressed, steps, swipe } = setup();
        swipe(200, 100);
        expect(steps).toEqual([1]);
        expect(click(row, 0).defaultPrevented).toBe(false);
        expect(pressed).toHaveBeenCalledTimes(1);
        // ... and that press used the flag up: a later tap's click passes too
        click(row);
        expect(pressed).toHaveBeenCalledTimes(2);
    });

    it('detach takes every listener off, the capture click listener included', () => {
        const { host, row, steps, pressed, detach, swipe } = setup();
        const added = vi.spyOn(host, 'addEventListener');
        const removed = vi.spyOn(host, 'removeEventListener');
        swipe(200, 100);
        detach();
        // The pending swallow does not outlive the detach
        click(row);
        expect(pressed).toHaveBeenCalledTimes(1);
        swipe(200, 100);
        expect(steps).toEqual([1]);
        expect(added).not.toHaveBeenCalled();
        expect(removed.mock.calls.map(([type, , opts]) => [type, opts])).toEqual([
            ['pointerdown', undefined],
            ['pointerup', undefined],
            ['pointercancel', undefined],
            ['click', { capture: true }],
        ]);
    });

    it('detach mid-gesture forgets it, and a fresh attach starts clean', () => {
        const steps: PageStep[] = [];
        const host = document.createElement('div');
        const drag = new DragPage({ pageBy: step => steps.push(step), minPx: MIN });
        const detach = drag.attach(host);
        pointer(host, 'pointerdown', 200);
        detach();
        drag.attach(host);
        pointer(host, 'pointerup', 100);
        expect(steps).toEqual([]);
        pointer(host, 'pointerdown', 200);
        pointer(host, 'pointerup', 100);
        expect(steps).toEqual([1]);
    });
});
