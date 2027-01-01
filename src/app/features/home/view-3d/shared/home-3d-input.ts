/** What a pointer meant, in client px. */
export interface Home3dPointerIntents {
    /** A mouse or pen moving with no button down. */
    hover(clientX: number, clientY: number): void;
    /** A primary press released where it went down. */
    tap(clientX: number, clientY: number): void;
    /**
     * A mouse or pen's secondary button went down here, or moved while it
     * is held: walk mode turns the leader to face the point, as the
     * dungeon's held right button does. A touch never faces.
     */
    face?(clientX: number, clientY: number): void;
}

interface Tracked {
    readonly type: string;
    /** Mouse/pen: which button went down; touch is always 0. */
    readonly button: number;
    readonly startX: number;
    readonly startY: number;
    x: number;
    y: number;
    /** It has been further than the slop from where it went down, whether or not it came back. */
    strayed: boolean;
}

/** The parts of a pointer event `Home3dPointerGestures` reads. */
export interface Home3dGesturePointer {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly clientX: number;
    readonly clientY: number;
    /** The button pressed (0 primary, 2 secondary); a touch reads 0. Absent reads as primary. */
    readonly button?: number;
    /** The buttons held during a move; absent reads as none. */
    readonly buttons?: number;
}

/** What a gesture does to a camera: the room slides and zooms, the camp only zooms. */
export interface Home3dGestureCamera {
    /**
     * A right drag's, or two fingers' midpoint's (`touch`), travel along x in
     * CSS px (right = the stage moves right).
     */
    slide(dxPx: number, touch: boolean): void;
    /** Given, a lone pointer dragged past the slop with the primary button turns the camera: its travel along x, CSS px. */
    turn?(dxPx: number): void;
    /** Two fingers' span went from `before` to `after` CSS px, both above 0. */
    pinch(before: number, after: number): void;
}

export interface Home3dPointerGesturesOptions {
    /** How far a press may end from where it went down and still be a tap, CSS px. */
    readonly tapSlopPx: number;
    /**
     * A press that ever went past the slop is no tap, even let go back where
     * it began (the camp). False, the room's rule: only the release point counts.
     */
    readonly strayEndsTap?: boolean;
}

/**
 * The camp's pointer matrix (`Camp3dControls`), with no DOM and no camera of its own: it tells
 * `intents` what a pointer meant and `camera` what a gesture did.
 *
 * - A mouse or pen moving with no button down hovers; one moving with the
 *   primary held hovers too.
 * - A primary release within the slop is a tap, unless a gesture happened
 *   while it was down: a second finger, a right press, or a cancel with
 *   another pointer still down.
 * - A right drag slides; two fingers slide by their midpoint's travel and
 *   pinch by their span. One finger moving does nothing. A mouse or pen's
 *   right press, and each move while it is held, also tells `face`.
 * - Any other button is not tracked at all.
 */
export class Home3dPointerGestures {
    private readonly pointers = new Map<number, Tracked>();
    /** A two-finger gesture (or a right drag) happened: nothing in it may end as a tap. */
    private gestured = false;
    private midX = 0;
    private span = 0;

    constructor(
        private readonly intents: Home3dPointerIntents,
        private readonly camera: Home3dGestureCamera,
        private readonly options: Home3dPointerGesturesOptions,
    ) {}

    /** Focus left the window: no gesture is half-done. */
    release(): void {
        this.pointers.clear();
        this.gestured = false;
    }

    down(event: Home3dGesturePointer): void {
        const touch = event.pointerType === 'touch';
        const pressed = event.button ?? 0;
        if (!touch && pressed !== 0 && pressed !== 2) return;
        const button = touch ? 0 : pressed;
        const tracked: Tracked = {
            type: event.pointerType,
            button,
            startX: event.clientX,
            startY: event.clientY,
            x: event.clientX,
            y: event.clientY,
            strayed: false,
        };
        this.pointers.set(event.pointerId, tracked);
        if (this.touches().length >= 2 || button === 2) this.gestured = true;
        if (!touch && button === 2) this.intents.face?.(event.clientX, event.clientY);
        this.measure();
    }

    move(event: Home3dGesturePointer): void {
        const tracked = this.pointers.get(event.pointerId);
        if (!tracked) {
            // A mouse or pen moving with nothing pressed: the preview.
            if (event.pointerType !== 'touch' && (event.buttons ?? 0) === 0 && this.pointers.size === 0) {
                this.intents.hover(event.clientX, event.clientY);
            }
            return;
        }
        // Only x is read: the stage slides sideways, and nothing tilts.
        const dx = event.clientX - tracked.x;
        tracked.x = event.clientX;
        tracked.y = event.clientY;
        if (!tracked.strayed && this.beyondSlop(tracked, event)) tracked.strayed = true;

        if (tracked.strayed && tracked.button === 0 && !this.gestured && this.camera.turn) {
            this.camera.turn(dx);
            return;
        }
        if (tracked.type !== 'touch') {
            if (tracked.button === 2) {
                this.camera.slide(dx, false);
                this.intents.face?.(event.clientX, event.clientY);
            } else {
                this.intents.hover(event.clientX, event.clientY);
            }
            return;
        }
        const touches = this.touches();
        if (touches.length < 2) return;
        // Two fingers: the midpoint's travel along x slides, the span's
        // change pinches. Up and down do nothing: nothing tilts the camera.
        const prevMidX = this.midX;
        const prevSpan = this.span;
        this.measure();
        this.camera.slide(this.midX - prevMidX, true);
        if (prevSpan > 0 && this.span > 0) this.camera.pinch(prevSpan, this.span);
    }

    up(event: Pick<Home3dGesturePointer, 'pointerId' | 'clientX' | 'clientY'>): void {
        const tracked = this.pointers.get(event.pointerId);
        if (!tracked) return;
        this.pointers.delete(event.pointerId);
        const strayed = (this.options.strayEndsTap ?? false) && tracked.strayed;
        const still = !strayed && !this.beyondSlop(tracked, event);
        if (still && tracked.button === 0 && !this.gestured) this.intents.tap(event.clientX, event.clientY);
        if (this.pointers.size === 0) this.gestured = false;
        this.measure();
    }

    /** The browser took the pointer (a scroll, a lost capture): no tap comes of it. */
    cancel(pointerId: number): void {
        if (!this.pointers.delete(pointerId)) return;
        if (this.pointers.size === 0) this.gestured = false;
        else this.gestured = true;
        this.measure();
    }

    private beyondSlop(tracked: Tracked, at: Pick<Home3dGesturePointer, 'clientX' | 'clientY'>): boolean {
        return Math.hypot(at.clientX - tracked.startX, at.clientY - tracked.startY) > this.options.tapSlopPx;
    }

    private touches(): Tracked[] {
        return [...this.pointers.values()].filter(pointer => pointer.type === 'touch');
    }

    private measure(): void {
        const touches = this.touches();
        if (touches.length < 2) {
            this.span = 0;
            return;
        }
        const [a, b] = touches;
        this.midX = (a.x + b.x) / 2;
        this.span = Math.hypot(a.x - b.x, a.y - b.y);
    }
}

/**
 * Are the triggers the camera's zoom right now? Not while focus is in a
 * list that pages on them (the palette, the swatches — any arrow owner),
 * so one pull never both zooms and turns a page.
 */
export function home3dTriggersFree(focused: Element | null): boolean {
    return !focused?.closest('[data-pmd-arrow-owner]');
}
