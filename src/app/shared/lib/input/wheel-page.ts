import type { PageStep } from './drag-page';

/**
 * Turn a page with the mouse wheel or a trackpad (doc 29 R2, the wheel's
 * half of `DragPage`).
 *
 * The one wheel-to-page gesture for paged UI: cursor lists and icon grids
 * (the dungeon bag, the town Bag, storage, the shops; Discord QoL request
 * 2026-12-18) and the dungeon HUD's quick item strip (doc 86 §4), whose own
 * copy in `dungeon-quick-items.component.ts` this was lifted from and
 * replaces. Framework-free like `DragPage`: build one, `attach(host)`, and
 * call what `attach` returns to take the listener off.
 *
 * - **One page per gesture.** A wheel event less than `gapMs` after the last
 *   one belongs to the same gesture (a trackpad's inertia sends dozens), so
 *   it turns nothing and keeps the gesture open. Down or right is the next
 *   page, up or left the previous one; the larger of the two deltas decides.
 * - **Only a list that pages takes the wheel.** When `paged()` says there is
 *   one page, the event is left alone, so a column that scrolls still
 *   scrolls under a short list. A paged list cancels the wheel's default for
 *   the whole gesture, at an end too: a list has no free scrolling (doc 29),
 *   and a gesture that ran off the last page must not start scrolling the
 *   pane under the cursor half way through.
 * - **Ctrl+wheel is never a page.** It is the browser's zoom (and a
 *   trackpad's pinch), so it passes untouched.
 * - A turn past either end is the caller's to refuse (`pageBy` does nothing
 *   there); the wheel never asks for one it cannot see.
 */
export interface WheelPageOptions {
    /** Turn one page. */
    readonly pageBy: (step: PageStep) => void;
    /** Wheel events closer together than this are one gesture (ms). */
    readonly gapMs: number;
    /** Whether there is more than one page right now. Absent: always. */
    readonly paged?: () => boolean;
    /** The clock (`performance.now()` by default), for a spec. */
    readonly now?: () => number;
}

/** The wheel event fields this reads, so a spec can hand it a plain object. */
export type WheelLike = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'ctrlKey'>;

/** The page a wheel event points at, or null for none (no travel, or Ctrl's zoom). Pure. */
export function wheelPageStep(event: WheelLike): PageStep | null {
    if (event.ctrlKey) return null;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (delta === 0 || !Number.isFinite(delta)) return null;
    return delta > 0 ? 1 : -1;
}

export class WheelPage {
    /** When the last wheel event of a paging gesture came. */
    private lastAt = Number.NEGATIVE_INFINITY;

    constructor(private readonly options: WheelPageOptions) {}

    /** Listen on `host`; the returned function takes the listener off again. */
    attach(host: EventTarget): () => void {
        const wheel = (event: Event) => this.onWheel(event as WheelEvent);
        // Not passive: a paged list cancels the wheel's scroll.
        host.addEventListener('wheel', wheel, { passive: false });
        return () => {
            host.removeEventListener('wheel', wheel);
            this.lastAt = Number.NEGATIVE_INFINITY;
        };
    }

    /** One wheel event. Public for a host that binds the event itself. */
    onWheel(event: WheelLike & Pick<WheelEvent, 'preventDefault'>): void {
        const step = wheelPageStep(event);
        if (step === null) return;
        if (this.options.paged && !this.options.paged()) return;
        event.preventDefault();
        const now = this.options.now?.() ?? performance.now();
        const fresh = now - this.lastAt >= this.options.gapMs;
        this.lastAt = now;
        if (fresh) this.options.pageBy(step);
    }
}
