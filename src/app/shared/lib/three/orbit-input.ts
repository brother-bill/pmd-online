import type { PmdOrbitCamera } from './pmd-orbit-camera';

/** Wheel `deltaMode` → pixels: DOM_DELTA_LINE is ~16px, DOM_DELTA_PAGE a canvas. */
const WHEEL_LINE_PX = 16;
/** A trackpad's pinch arrives as a wheel with Ctrl held, in much smaller steps. */
const TRACKPAD_PINCH = 6;

/** What the binding drives: the camera's event half. */
export type OrbitInputTarget = Pick<
    PmdOrbitCamera,
    'pointerDown' | 'pointerMove' | 'pointerUp' | 'wheel' | 'keyDown' | 'keyUp' | 'releaseKeys'
> & Partial<Pick<PmdOrbitCamera, 'pans' | 'pan'>>;

export interface OrbitInputOptions {
    /**
     * The view's own keys, heard first, on the window's capture phase. Return
     * `'done'` when the view has dealt with the event (handled it, or decided
     * it is not for the scene — it calls `preventDefault` itself), or
     * `'camera'` to offer it to the camera, which stops it when it is one of
     * the camera's keys (`PmdOrbitCamera.keyDown`). Default: offer every key pressed on
     * the canvas itself, outside an IME composition.
     */
    readonly keydown?: (event: KeyboardEvent) => 'done' | 'camera';
    /** After the camera has heard a key come up, wherever focus went. */
    readonly keyup?: (event: KeyboardEvent) => void;
    /** After the camera has dropped every held key (the canvas or the window lost focus). */
    readonly release?: () => void;
}

/**
 * Forward a 3D view's canvas input to its orbit camera (doc 44 §1.5); returns
 * the unbind. Pointers and the wheel are the canvas's own; keys are heard on
 * the window's capture phase, so a camera key is stopped before an overlay's
 * focus walk (arrows, WASD) sees it, and a key released after focus moved
 * still comes up.
 *
 * A camera that pans (`PmdOrbitCameraOptions.onPan`) is slid by a drag with
 * the right or the middle button, or with Shift held, as other 3D viewers do.
 */
export function bindOrbitInput(
    canvas: HTMLCanvasElement,
    camera: OrbitInputTarget,
    options: OrbitInputOptions = {},
): () => void {
    const win = canvas.ownerDocument.defaultView ?? window;
    const viewKeys = options.keydown ?? ((event: KeyboardEvent) =>
        event.target === canvas && !event.isComposing ? 'camera' : 'done');

    /** The mouse sliding the view, and where it was last. */
    let sliding: { readonly id: number; x: number; y: number } | null = null;

    const down = (event: PointerEvent): void => {
        const mouse = event.pointerType === 'mouse';
        const slides = mouse && !!camera.pans && (event.button === 1 || event.button === 2 || (event.button === 0 && event.shiftKey));
        // A mouse orbits on the primary button only; touch and pen always.
        if (mouse && event.button !== 0 && !slides) return;
        // The middle button would start the browser's own scroll.
        if (slides) event.preventDefault();
        try {
            canvas.setPointerCapture?.(event.pointerId);
        } catch {
            // Not every environment can capture (jsdom); the drag still works on the canvas.
        }
        if (slides) sliding = { id: event.pointerId, x: event.clientX, y: event.clientY };
        else camera.pointerDown(event.pointerId, event.clientX, event.clientY);
    };
    const move = (event: PointerEvent): void => {
        if (sliding?.id !== event.pointerId) {
            camera.pointerMove(event.pointerId, event.clientX, event.clientY);
            return;
        }
        camera.pan?.(event.clientX - sliding.x, event.clientY - sliding.y);
        sliding = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent): void => {
        if (sliding?.id === event.pointerId) sliding = null;
        camera.pointerUp(event.pointerId);
    };
    const menu = (event: Event): void => {
        if (camera.pans) event.preventDefault();
    };
    const wheel = (event: WheelEvent): void => {
        // Ours, not the page's scroll: the scene is sized to its overlay.
        event.preventDefault();
        // A line- or page-mode wheel (`deltaMode` 1 / 2, Firefox's default) is scaled to pixels.
        const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? canvas.clientHeight || 1 : 1;
        camera.wheel(event.deltaY * scale * (event.ctrlKey ? TRACKPAD_PINCH : 1));
    };
    const keydown = (event: KeyboardEvent): void => {
        if (viewKeys(event) === 'done') return;
        if (!camera.keyDown(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
    };
    const keyup = (event: KeyboardEvent): void => {
        camera.keyUp(event.key);
        options.keyup?.(event);
    };
    const release = (): void => {
        camera.releaseKeys();
        options.release?.();
    };

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('contextmenu', menu);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('blur', release);
    win.addEventListener('keydown', keydown, true);
    win.addEventListener('keyup', keyup, true);
    win.addEventListener('blur', release);
    return () => {
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('contextmenu', menu);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
        canvas.removeEventListener('lostpointercapture', up);
        canvas.removeEventListener('wheel', wheel);
        canvas.removeEventListener('blur', release);
        win.removeEventListener('keydown', keydown, true);
        win.removeEventListener('keyup', keyup, true);
        win.removeEventListener('blur', release);
    };
}
