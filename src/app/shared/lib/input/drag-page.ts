/**
 * Turn a page with a sideways touch swipe (doc 29 R2).
 *
 * The one swipe-to-page gesture for paged UI: cursor lists and icon grids
 * (doc 29 R2 ticket 2) and the dungeon HUD's quick item strip (ticket 3,
 * whose own copy in `dungeon-quick-items.component.ts` this was lifted from
 * and replaces). Framework-free, so a directive, a component or a spec can
 * drive it the same way: build one, `attach(host)`, and call what `attach`
 * returns (a directive's `DestroyRef.onDestroy`) to take every listener off.
 *
 * - A touch or pen `pointerdown` on the host starts a gesture. A mouse is
 *   ignored: it has the ▲/▼ buttons and the wheel.
 * - The `pointerup` of THAT pointer decides. It turns ONE page when the
 *   finger travelled at least `minPx` along the axis and further along it
 *   than across it; anything else (a tap, a scroll, a short slip) turns
 *   nothing. `pointercancel` (the browser took the touch for a scroll or a
 *   pinch) forgets the gesture.
 * - The page follows the finger: a swipe to the left brings the next page
 *   in (+1), to the right the previous one (-1). Right-to-left flips both.
 *   On the 'y' axis a swipe up is +1 and right-to-left does not apply.
 * - After a swipe turns a page, the one `click` its lift may still send is
 *   swallowed in the CAPTURE phase on the host (preventDefault and
 *   stopPropagation), so a swipe never presses a row, buys an item or opens
 *   a popout. The next `pointerdown` clears that. A click with `detail` 0 is
 *   never a lift's click (Enter, Space, or a pad's `element.click()`), so it
 *   always passes and clears the flag too: a swipe whose lift sent no click
 *   must not eat the next keyboard or pad press.
 *
 * `clientX` / `clientY` are viewport coordinates even inside a zoomed CDK
 * pane or the transformed overlay wrapper, so `minPx` is viewport CSS px
 * (`BALANCE.listDragPageMinPx`, `BALANCE.quickBarSwipeMinPx`).
 */

/** Which way a page turns: +1 the next page, -1 the previous one. */
export type PageStep = 1 | -1;

/** The axis a swipe pages along. */
export type DragPageAxis = 'x' | 'y';

export interface DragPageOptions {
    /** Turn one page. */
    readonly pageBy: (step: PageStep) => void;
    /** How far along the axis a swipe has to travel, in viewport CSS px. */
    readonly minPx: number;
    /** 'x' (the default) for a sideways swipe; 'y' for an up/down one. */
    readonly axis?: DragPageAxis;
    /** Whether the host reads right to left, asked on every swipe. Only the 'x' axis reads it. */
    readonly rightToLeft?: () => boolean;
}

/** The pointer events this reads, as their fields (a spec can hand it a plain event). */
type PointerLike = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'clientX' | 'clientY'>;

interface Gesture {
    readonly id: number;
    readonly x: number;
    readonly y: number;
}

/** The page a finished gesture turns, or null when it turns none. Pure; exported for the spec. */
export function dragPageStep(
    from: { readonly x: number; readonly y: number },
    to: { readonly x: number; readonly y: number },
    minPx: number,
    axis: DragPageAxis = 'x',
    rightToLeft = false,
): PageStep | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const along = axis === 'x' ? dx : dy;
    const across = axis === 'x' ? dy : dx;
    if (Math.abs(along) < minPx || Math.abs(along) <= Math.abs(across)) return null;
    const flip = axis === 'x' && rightToLeft;
    return along < 0 !== flip ? 1 : -1;
}

export class DragPage {
    private gesture: Gesture | null = null;
    /** A swipe turned the page: the click its lift may still send is not a press. */
    private swallowClick = false;

    constructor(private readonly options: DragPageOptions) {}

    /** Listen on `host`; the returned function takes every listener off again. */
    attach(host: EventTarget): () => void {
        const down = (event: Event) => this.onPointerDown(event as PointerEvent);
        const up = (event: Event) => this.onPointerUp(event as PointerEvent);
        const cancel = () => this.onPointerCancel();
        const click = (event: Event) => this.onClickCapture(event as MouseEvent);
        host.addEventListener('pointerdown', down);
        host.addEventListener('pointerup', up);
        host.addEventListener('pointercancel', cancel);
        host.addEventListener('click', click, { capture: true });
        return () => {
            host.removeEventListener('pointerdown', down);
            host.removeEventListener('pointerup', up);
            host.removeEventListener('pointercancel', cancel);
            host.removeEventListener('click', click, { capture: true });
            this.gesture = null;
            this.swallowClick = false;
        };
    }

    private onPointerDown(event: PointerLike): void {
        this.swallowClick = false;
        this.gesture = event.pointerType === 'mouse' ? null : { id: event.pointerId, x: event.clientX, y: event.clientY };
    }

    private onPointerUp(event: PointerLike): void {
        const from = this.gesture;
        if (!from || from.id !== event.pointerId) return;
        this.gesture = null;
        const { minPx, axis, rightToLeft } = this.options;
        const step = dragPageStep(from, { x: event.clientX, y: event.clientY }, minPx, axis, rightToLeft?.() ?? false);
        if (step === null) return;
        this.swallowClick = true;
        this.options.pageBy(step);
    }

    private onPointerCancel(): void {
        this.gesture = null;
    }

    private onClickCapture(event: MouseEvent): void {
        if (!this.swallowClick) return;
        this.swallowClick = false;
        if (event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
    }
}
