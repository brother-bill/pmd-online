import { describe, expect, it, vi } from 'vitest';
import { lostTouchPointers, releaseLostTouches, type TouchPointerLike } from './release-lost-touches';

/**
 * A touch pointer Phaser never heard lift is let go of on the next touch
 * event (Discord 2026-12-04: a move wheel spoke left the page under the
 * finger, its touchend never reached window, and the pointer read as half a
 * pinch for the rest of the session).
 */

function touchList(...touches: { identifier: number; pageX?: number; pageY?: number }[]) {
    return Object.assign([...touches], { length: touches.length });
}

function pointer(over: Partial<TouchPointerLike> = {}): TouchPointerLike {
    return { active: false, identifier: 0, wasTouch: true, ...over };
}

function touchEvent(type: string, touches: number[], changed: number[]): Event {
    const event = new Event(type);
    Object.assign(event, {
        touches: touchList(...touches.map(identifier => ({ identifier }))),
        changedTouches: touchList(...changed.map(identifier => ({ identifier }))),
    });
    return event;
}

describe('lostTouchPointers', () => {
    const mouse = pointer({ active: true, identifier: 0, wasTouch: false });

    it('names an active touch pointer whose finger is in neither list', () => {
        const stuck = pointer({ active: true, identifier: 7 });
        const live = pointer({ active: true, identifier: 8 });
        const lost = lostTouchPointers([mouse, stuck, live], {
            touches: touchList({ identifier: 8 }, { identifier: 9 }),
            changedTouches: touchList({ identifier: 9 }),
        });
        expect(lost).toEqual([stuck]);
    });

    it('leaves a pointer whose own end is the event under way to Phaser', () => {
        const ending = pointer({ active: true, identifier: 4 });
        expect(lostTouchPointers([mouse, ending], { touches: touchList(), changedTouches: touchList({ identifier: 4 }) })).toEqual([]);
    });

    it('never touches the mouse, an idle slot or a mouse-driven pointer', () => {
        const idle = pointer({ active: false, identifier: 3 });
        const mouseDriven = pointer({ active: true, identifier: 5, wasTouch: false });
        expect(lostTouchPointers([mouse, idle, mouseDriven], { touches: touchList(), changedTouches: touchList() })).toEqual([]);
    });
});

describe('releaseLostTouches', () => {
    it('cancels the lost pointer through the input manager, where its finger was last seen', () => {
        const target = new EventTarget();
        const start = { changedTouches: touchList({ identifier: 7, pageX: 120, pageY: 340 }) };
        const stuck = pointer({ active: true, identifier: 7, event: start });
        const onTouchCancel = vi.fn();
        const release = releaseLostTouches({ pointers: [pointer({ wasTouch: false }), stuck], onTouchCancel }, target);

        target.dispatchEvent(touchEvent('touchstart', [9], [9]));
        expect(onTouchCancel).toHaveBeenCalledTimes(1);
        expect(onTouchCancel.mock.calls[0][0].changedTouches).toEqual([
            { identifier: 7, target: null, pageX: 120, pageY: 340 },
        ]);

        release();
        target.dispatchEvent(touchEvent('touchstart', [9], [9]));
        expect(onTouchCancel).toHaveBeenCalledTimes(1);
    });

    it('stays quiet while every pointer is a finger still down', () => {
        const target = new EventTarget();
        const onTouchCancel = vi.fn();
        releaseLostTouches({ pointers: [pointer({ wasTouch: false }), pointer({ active: true, identifier: 2 })], onTouchCancel }, target);
        target.dispatchEvent(touchEvent('touchstart', [2, 3], [3]));
        target.dispatchEvent(touchEvent('touchend', [2], [3]));
        expect(onTouchCancel).not.toHaveBeenCalled();
    });
});
