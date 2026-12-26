import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DragPage } from '../../../../shared/lib/input/drag-page';
import type { CatalogPiece } from '../../view-3d/rooms/pack-room-decor';
import { PIECE_HOLD_MS, PieceDrag } from './piece-drag';

const PIECE = { name: 'Chair', file: 1 } as unknown as CatalogPiece;

describe('dragging a piece out of the list', () => {
    let button: HTMLButtonElement;
    let drag: PieceDrag;
    const host = { start: vi.fn(() => true), move: vi.fn(), drop: vi.fn(), cancel: vi.fn() };
    const clicked = vi.fn();
    const send = (type: string, x: number, pointerType = 'touch', on: EventTarget = button): Event => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, detail: type === 'click' ? 1 : 0 });
        Object.assign(event, { pointerId: 7, isPrimary: true, pointerType });
        on.dispatchEvent(event);
        return event;
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        button = document.body.appendChild(document.createElement('button'));
        button.addEventListener('click', clicked);
        button.addEventListener('pointerdown', event => drag.lift({ piece: PIECE, event }));
        drag = new PieceDrag(host);
    });

    afterEach(() => {
        drag.dispose();
        button.remove();
        vi.useRealTimers();
    });

    const still = (): boolean => {
        const event = new Event('touchmove', { cancelable: true });
        button.dispatchEvent(event);
        return event.defaultPrevented;
    };

    it('a held drag turns no page, and a quick swipe over the same piece does', () => {
        const pageBy = vi.fn();
        const off = new DragPage({ pageBy, minPx: 40 }).attach(button);
        send('pointerdown', 200);
        vi.advanceTimersByTime(PIECE_HOLD_MS);
        send('pointermove', 60);
        send('pointerup', 60);
        expect(host.drop).toHaveBeenCalledOnce();
        expect(pageBy).not.toHaveBeenCalled();

        send('pointerdown', 200);
        send('pointermove', 60);
        send('pointerup', 60);
        expect(pageBy).toHaveBeenCalledExactlyOnceWith(1);
        expect(host.drop).toHaveBeenCalledOnce();
        off();
    });

    it('leaves a finger that moves at once to the list, which pages or scrolls', () => {
        send('pointerdown', 0);
        send('pointermove', 30);
        expect(still()).toBe(false);
        vi.advanceTimersByTime(PIECE_HOLD_MS * 2);
        expect(host.start).not.toHaveBeenCalled();
    });

    it('takes the piece under a finger held still, keeps the page still, and drops it', () => {
        send('pointerdown', 0);
        expect(still()).toBe(false);
        vi.advanceTimersByTime(PIECE_HOLD_MS);
        expect(host.start).toHaveBeenCalledWith(PIECE, { x: 0, y: 0 });
        expect(still()).toBe(true);
        // The button may be gone by now: the last of its ware is in hand.
        button.remove();
        send('pointermove', 50, 'touch', window);
        expect(host.move).toHaveBeenLastCalledWith({ x: 50, y: 0 });
        send('pointerup', 60, 'touch', window);
        expect(host.drop).toHaveBeenCalledExactlyOnceWith({ x: 60, y: 0 });
        expect(host.cancel).not.toHaveBeenCalled();
    });

    it('lets a slow tap be a tap', () => {
        send('pointerdown', 0);
        vi.advanceTimersByTime(PIECE_HOLD_MS);
        send('pointerup', 1);
        send('click', 1);
        expect(host.cancel).toHaveBeenCalledOnce();
        expect(clicked).toHaveBeenCalledOnce();
    });

    it('goes back when the browser takes the finger, and at Escape, whose click adds nothing', () => {
        send('pointerdown', 0);
        vi.advanceTimersByTime(PIECE_HOLD_MS);
        send('pointercancel', 0);
        expect(host.cancel).toHaveBeenCalledOnce();

        send('pointerdown', 0, 'mouse');
        send('pointermove', 20, 'mouse');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(host.cancel).toHaveBeenCalledTimes(2);
        // Held on for a while yet.
        vi.advanceTimersByTime(3000);
        send('pointerup', 20, 'mouse');
        send('click', 20, 'mouse');
        expect(host.drop).not.toHaveBeenCalled();
        expect(clicked).not.toHaveBeenCalled();
        // The next one is a new press.
        send('click', 0, 'mouse');
        vi.advanceTimersByTime(1000);
        send('click', 0, 'mouse');
        expect(clicked).toHaveBeenCalledOnce();
    });
});
