import type { CatalogPiece } from '../../view-3d/rooms/pack-room-decor';

/** A press on a piece in the list, which may become a drag of it. */
export interface PieceLift {
    readonly piece: CatalogPiece;
    readonly event: PointerEvent;
}

export interface PagePoint {
    readonly x: number;
    readonly y: number;
}

export interface PieceDragHost {
    /** The piece leaves the list; false for one that may not. */
    readonly start: (piece: CatalogPiece, at: PagePoint) => boolean;
    readonly move: (at: PagePoint) => void;
    readonly drop: (at: PagePoint) => void;
    readonly cancel: () => void;
}

/** A mouse drags once it has moved this far, CSS px; a finger that moves further before it has held still is paging the list. */
const FAR = 6;
/** A finger holds a piece still this long to take it, ms: a swipe or a scroll is always quicker. */
export const PIECE_HOLD_MS = 250;
/** The click a browser sends after a drag comes within this, ms. */
const CLICK_AFTER = 400;

/**
 * Taking a piece out of the list by dragging it. A mouse takes it by moving;
 * a finger by holding it first, whichever way it then goes, so a swipe over
 * the list still turns its pages. A plain click or tap stays a click. Heard
 * on the window, before anything else: the pressed button may leave the list
 * while its piece is in hand.
 */
export class PieceDrag {
    private held: { readonly piece: CatalogPiece; readonly id: number; readonly from: PagePoint; readonly target: EventTarget | null; taken: boolean; moved: boolean } | null = null;
    private timer = 0;
    private stopQuiet: (() => void) | null = null;

    constructor(private readonly host: PieceDragHost) {}

    lift({ piece, event }: PieceLift): void {
        this.stopQuiet?.();
        if (this.held || event.button !== 0 || !event.isPrimary) return;
        this.held = { piece, id: event.pointerId, from: { x: event.clientX, y: event.clientY }, target: event.target, taken: false, moved: false };
        for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(type, this.onPointer, true);
        window.addEventListener('keydown', this.onKey, true);
        window.addEventListener('blur', this.stop);
        if (event.pointerType === 'mouse') return;
        // On the button itself too: once out of the page it is still told of the finger, and nothing round it is.
        event.target?.addEventListener('touchmove', this.keepStill, { passive: false });
        window.addEventListener('contextmenu', this.keepStill, true);
        this.timer = window.setTimeout(() => this.take(), PIECE_HOLD_MS);
    }

    /** Whether a piece is in hand: the page must not scroll under it then. */
    get active(): boolean {
        return !!this.held?.taken;
    }

    readonly keepStill = (event: Event): void => {
        if (this.active && event.cancelable) event.preventDefault();
    };

    /** Let go of it, with nothing done. */
    readonly stop = (): void => {
        const taken = this.active;
        this.end();
        if (taken) this.host.cancel();
    };

    private take(): void {
        const { held } = this;
        if (!held) return;
        held.taken = true;
        if (!this.host.start(held.piece, held.from)) this.end();
    }

    private readonly onPointer = (event: PointerEvent): void => {
        const { held } = this;
        if (!held || event.pointerId !== held.id) return;
        const at = { x: event.clientX, y: event.clientY };
        if (event.type === 'pointercancel') {
            this.stop();
            return;
        }
        if (event.type === 'pointermove') {
            const far = Math.hypot(at.x - held.from.x, at.y - held.from.y) >= FAR;
            if (!held.taken) {
                if (!far) return;
                if (event.pointerType !== 'mouse') {
                    this.end();
                    return;
                }
                this.take();
                if (!this.active) return;
            }
            held.moved ||= far;
            event.stopPropagation();
            this.host.move(at);
            return;
        }
        if (!held.taken) {
            this.end();
            return;
        }
        this.end();
        // Held and let go where it was: a slow tap, and its click does what a click does.
        if (!held.moved) {
            this.host.cancel();
            return;
        }
        event.stopPropagation();
        this.quietClick();
        this.host.drop(at);
    };

    private readonly onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || !this.active) return;
        event.preventDefault();
        event.stopPropagation();
        this.quietClick();
        this.stop();
    };

    private end(): void {
        clearTimeout(this.timer);
        for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const) window.removeEventListener(type, this.onPointer, true);
        window.removeEventListener('keydown', this.onKey, true);
        window.removeEventListener('blur', this.stop);
        window.removeEventListener('contextmenu', this.keepStill, true);
        this.held?.target?.removeEventListener('touchmove', this.keepStill);
        this.held = null;
    }

    /** Dropped on the list again, the button would hear a click and add a piece. The next press is a new one. */
    private quietClick(): void {
        this.stopQuiet?.();
        const quiet = (event: MouseEvent): void => {
            if (event.detail === 0) return;
            event.preventDefault();
            event.stopPropagation();
        };
        // An Escape comes while the button is still held down, so its click is waited for from the release.
        let timer = 0;
        const off = (): void => {
            clearTimeout(timer);
            window.removeEventListener('click', quiet, true);
            window.removeEventListener('pointerup', wait, true);
            window.removeEventListener('pointerdown', off, true);
            this.stopQuiet = null;
        };
        const wait = (): void => { timer = window.setTimeout(off, CLICK_AFTER); };
        window.addEventListener('click', quiet, true);
        window.addEventListener('pointerup', wait, true);
        window.addEventListener('pointerdown', off, true);
        this.stopQuiet = off;
        if (!this.held) wait();
    }

    dispose(): void {
        this.stop();
        this.stopQuiet?.();
    }
}
