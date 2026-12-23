import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { bindOrbitInput, type OrbitInputTarget } from './orbit-input';

type Heard = Omit<OrbitInputTarget, 'pans' | 'pan'>;
type FakeCamera = { [K in keyof Heard]: Mock<Heard[K]> };

function fakeCamera(): FakeCamera {
    return {
        pointerDown: vi.fn<OrbitInputTarget['pointerDown']>(),
        pointerMove: vi.fn<OrbitInputTarget['pointerMove']>(),
        pointerUp: vi.fn<OrbitInputTarget['pointerUp']>(),
        wheel: vi.fn<OrbitInputTarget['wheel']>(),
        keyDown: vi.fn<OrbitInputTarget['keyDown']>((key: string) => key === 'a'),
        keyUp: vi.fn<OrbitInputTarget['keyUp']>(),
        releaseKeys: vi.fn<OrbitInputTarget['releaseKeys']>(),
    };
}

function mount(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    document.body.appendChild(canvas);
    return canvas;
}

function key(target: EventTarget, type: 'keydown' | 'keyup', k: string): KeyboardEvent {
    const event = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function wheel(target: EventTarget, deltaY: number, deltaMode: number): void {
    target.dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode, cancelable: true }));
}

describe('bindOrbitInput', () => {
    let unbind = (): void => undefined;
    afterEach(() => {
        unbind();
        document.body.innerHTML = '';
    });

    it('offers keys on the canvas to the camera, and stops only the camera\'s', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        expect(key(canvas, 'keydown', 'a').defaultPrevented).toBe(true);
        expect(key(canvas, 'keydown', 'x').defaultPrevented).toBe(false);
        // Not on the canvas: not the scene's.
        key(document.body, 'keydown', 'a');
        expect(camera.keyDown).toHaveBeenCalledTimes(2);
    });

    it('lets the view take a key first, and hears key-ups and focus loss after the camera', () => {
        const canvas = mount();
        const camera = fakeCamera();
        const order: string[] = [];
        camera.keyUp.mockImplementation(() => void order.push('camera-up'));
        camera.releaseKeys.mockImplementation(() => void order.push('camera-release'));
        unbind = bindOrbitInput(canvas, camera, {
            keydown: event => (event.key === 'a' ? 'done' : 'camera'),
            keyup: () => order.push('view-up'),
            release: () => order.push('view-release'),
        });
        key(canvas, 'keydown', 'a');
        expect(camera.keyDown).not.toHaveBeenCalled();
        key(document.body, 'keyup', 'a');
        canvas.dispatchEvent(new FocusEvent('blur'));
        expect(order).toEqual(['camera-up', 'view-up', 'camera-release', 'view-release']);
    });

    it('scales line-mode wheels to pixels', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        wheel(canvas, 3, 1);
        wheel(canvas, 40, 0);
        expect(camera.wheel.mock.calls).toEqual([[48], [40]]);
    });

    it('takes a trackpad\'s pinch, a wheel with Ctrl held, in bigger steps', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        const pinch = new WheelEvent('wheel', { deltaY: 4, ctrlKey: true, cancelable: true });
        // jsdom drops a WheelEvent's modifiers on some builds; the browser's own event carries it.
        Object.defineProperty(pinch, 'ctrlKey', { value: true });
        canvas.dispatchEvent(pinch);
        expect(camera.wheel).toHaveBeenCalledExactlyOnceWith(24);
        expect(pinch.defaultPrevented, 'not the page\'s zoom').toBe(true);
    });

    describe('sliding the view', () => {
        function drag(canvas: HTMLElement, init: MouseEventInit, kind = 'mouse'): MouseEvent {
            const send = (type: string, x: number, y: number): MouseEvent => {
                const event = new MouseEvent(type, { ...init, clientX: x, clientY: y, cancelable: true });
                Object.defineProperty(event, 'pointerId', { value: 7 });
                Object.defineProperty(event, 'pointerType', { value: kind });
                canvas.dispatchEvent(event);
                return event;
            };
            const down = send('pointerdown', 10, 10);
            send('pointermove', 14, 9);
            send('pointermove', 20, 12);
            send('pointerup', 20, 12);
            // Let go: the next move is a hover, the camera's to ignore.
            send('pointermove', 90, 90);
            return down;
        }

        it.each([
            ['the right button', { button: 2 }],
            ['the middle button', { button: 1 }],
            ['the primary button with Shift', { button: 0, shiftKey: true }],
        ])('%s slides a camera that pans, by each step of the drag, and never orbits it', (_name, init) => {
            const canvas = mount();
            const pan = vi.fn();
            const camera = { ...fakeCamera(), pans: true, pan };
            unbind = bindOrbitInput(canvas, camera);
            const down = drag(canvas, init);
            expect(pan.mock.calls).toEqual([[4, -1], [6, 3]]);
            expect(camera.pointerDown).not.toHaveBeenCalled();
            expect(down.defaultPrevented, 'no browser autoscroll').toBe(true);
        });

        it('leaves the plain primary drag and a finger to the orbit', () => {
            const canvas = mount();
            const pan = vi.fn();
            const camera = { ...fakeCamera(), pans: true, pan };
            unbind = bindOrbitInput(canvas, camera);
            drag(canvas, { button: 0 });
            drag(canvas, { button: 0, shiftKey: true }, 'touch');
            expect(camera.pointerDown).toHaveBeenCalledTimes(2);
            expect(pan).not.toHaveBeenCalled();
        });

        it('a camera that does not pan orbits on Shift and ignores the other buttons', () => {
            const canvas = mount();
            const camera = fakeCamera();
            unbind = bindOrbitInput(canvas, camera);
            drag(canvas, { button: 2 });
            drag(canvas, { button: 1 });
            expect(camera.pointerDown).not.toHaveBeenCalled();
            drag(canvas, { button: 0, shiftKey: true });
            expect(camera.pointerDown).toHaveBeenCalledOnce();
        });

        it('keeps the browser menu off a view the right button slides, and off no other', () => {
            const canvas = mount();
            const menu = (): boolean => {
                const event = new MouseEvent('contextmenu', { cancelable: true });
                canvas.dispatchEvent(event);
                return event.defaultPrevented;
            };
            unbind = bindOrbitInput(canvas, { ...fakeCamera(), pans: true, pan: vi.fn() });
            expect(menu()).toBe(true);
            unbind();
            unbind = bindOrbitInput(canvas, fakeCamera());
            expect(menu()).toBe(false);
        });
    });

    it('orbits on a primary-button or touch drag, and lets go however the pointer leaves', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        const pointer = (type: string, kind: string, button = 0): void => {
            const event = new MouseEvent(type, { button, clientX: 4, clientY: 5 });
            Object.defineProperty(event, 'pointerId', { value: 7 });
            Object.defineProperty(event, 'pointerType', { value: kind });
            canvas.dispatchEvent(event);
        };
        pointer('pointerdown', 'mouse', 2);
        expect(camera.pointerDown).not.toHaveBeenCalled();
        pointer('pointerdown', 'touch');
        expect(camera.pointerDown).toHaveBeenCalledWith(7, 4, 5);
        pointer('pointercancel', 'touch');
        pointer('lostpointercapture', 'touch');
        expect(camera.pointerUp).toHaveBeenCalledTimes(2);
    });

    it('unbinds everything', () => {
        const canvas = mount();
        const camera = fakeCamera();
        bindOrbitInput(canvas, camera)();
        key(canvas, 'keydown', 'a');
        wheel(canvas, 1, 0);
        expect(camera.keyDown).not.toHaveBeenCalled();
        expect(camera.wheel).not.toHaveBeenCalled();
    });
});
