import { HOME_3D, HOME_3D_CAMERA_KEYS, type Home3dCameraKey } from '../../shared/config/home-3d.config';
import {
    DIALOG_PAGE_ACTIONS,
    DIALOG_TAB_ACTIONS,
    GLOBAL_ACTIONS,
    HOME_EDITOR_ACTIONS,
    type InputAction,
} from '../../shared/config/input-bindings.config';
import type { Cell, RoomLayout } from '../../shared/lib/home/placement';
import { acceptsTypedText } from '../../shared/lib/input/typed-text';
import { padTriggerPull, type PmdOrbitCamera } from '../../shared/lib/three/pmd-orbit-camera';

/** Wheel `deltaMode` → pixels, as `bindOrbitInput` scales it. */
const WHEEL_LINE_PX = 16;

/** The camera half the controls drive: the orbit's public commands. */
export type Home3dCameraTarget = Pick<PmdOrbitCamera, 'turn' | 'zoom' | 'wheel' | 'recentre' | 'goal'>;

/** What a pointer meant, in client px — the view picks a cell from it. */
export interface Home3dPointerIntents {
    /** A mouse or pen moving with no button down: preview the cell. */
    hover(clientX: number, clientY: number): void;
    /** A primary press released where it went down: place, or aim. */
    tap(clientX: number, clientY: number): void;
}

/** The parts of a `PointerEvent` the controls read. */
export interface Home3dPointer {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly button: number;
    readonly buttons: number;
    readonly clientX: number;
    readonly clientY: number;
}

interface Tracked {
    readonly type: string;
    /** Mouse/pen: which button went down; touch is always 0. */
    readonly button: number;
    readonly startX: number;
    readonly startY: number;
    x: number;
    y: number;
}

const ORBIT = HOME_3D.orbit;
const INPUT = HOME_3D.input;

/** One camera button's command — the gesture-free twin of each drag (WCAG 2.5.7). */
export type Home3dCameraButton = 'turnLeft' | 'turnRight' | 'raise' | 'lower' | 'zoomIn' | 'zoomOut' | 'recentre';

/**
 * The home's 3D input (ticket #1583, step 3), with no DOM and no three.js —
 * so the whole matrix is a unit spec of plain events. `bindHome3dInput`
 * forwards a canvas's events here; the view supplies what a pointer MEANS
 * (`Home3dPointerIntents`) and the camera.
 *
 * The rules, chosen so the editor's own inputs are never shadowed:
 * - **Mouse/pen, primary button**: a click places the piece in hand (or
 *   aims the cursor, empty-handed); moving with no button down previews.
 *   It never orbits — a left drag that turned the room would make every
 *   slightly-moved click a camera move instead of a placement.
 * - **Right button drag**: orbit. **Wheel**: zoom.
 * - **One finger**: a tap places or aims; a one-finger drag does nothing,
 *   for the same reason. **Two fingers**: dragging orbits, pinching zooms.
 * - **Keys** (`HOME_3D_CAMERA_KEYS`): held turn and zoom, a press recentres.
 *   Which key presses reach here is the view's call — never one the editor
 *   is bound to.
 * - **Pad**: the right stick orbits and R3 recentres (the camera reads
 *   those itself); the triggers zoom only when `step` is told they are free.
 * - **Buttons** (`press`): one step per press, every gesture covered.
 */
export class Home3dControls {
    private readonly pointers = new Map<number, Tracked>();
    /** A two-finger gesture (or a right drag) happened: nothing in it may end as a tap. */
    private gestured = false;
    private midX = 0;
    private midY = 0;
    private span = 0;
    private readonly held = new Set<Home3dCameraKey>();

    constructor(
        private readonly camera: Home3dCameraTarget,
        private readonly intents: Home3dPointerIntents,
    ) {}

    // ─── keys ───

    /** A key the view has offered. True when it is a camera key (the caller stops it). */
    keyDown(key: string): boolean {
        const meaning = HOME_3D_CAMERA_KEYS[key.toLowerCase()];
        if (!meaning) return false;
        if (meaning === 'recentre') this.camera.recentre();
        else this.held.add(meaning);
        return true;
    }

    /** Released wherever focus went, so a key cannot stick. */
    keyUp(key: string): void {
        const meaning = HOME_3D_CAMERA_KEYS[key.toLowerCase()];
        if (meaning) this.held.delete(meaning);
    }

    /** Focus left the window: nothing is held, no gesture is half-done. */
    release(): void {
        this.held.clear();
        this.pointers.clear();
        this.gestured = false;
    }

    // ─── buttons ───

    /** One camera button press: one step of what the matching gesture does. */
    press(button: Home3dCameraButton): void {
        switch (button) {
            case 'turnLeft':
                this.camera.turn(-INPUT.buttonTurnRad, 0);
                break;
            case 'turnRight':
                this.camera.turn(INPUT.buttonTurnRad, 0);
                break;
            // Polar is measured from straight down: raising the camera is a
            // smaller polar, which the thumb convention spells as +y.
            case 'raise':
                this.camera.turn(0, INPUT.buttonTurnRad);
                break;
            case 'lower':
                this.camera.turn(0, -INPUT.buttonTurnRad);
                break;
            case 'zoomIn':
                this.camera.zoom(-INPUT.buttonZoom);
                break;
            case 'zoomOut':
                this.camera.zoom(INPUT.buttonZoom);
                break;
            case 'recentre':
                this.camera.recentre();
                break;
        }
    }

    // ─── every frame ───

    /**
     * Held keys, and the triggers when they are free (`triggersFree`: no
     * list has focus to page). The sticks and R3 are the camera's own step.
     */
    step(dtSec: number, pad: Gamepad | null, triggersFree: boolean): void {
        const turn = (this.held.has('turnRight') ? 1 : 0) - (this.held.has('turnLeft') ? 1 : 0);
        if (turn !== 0) this.camera.turn(turn * ORBIT.keyRadPerSec * dtSec, 0);
        let zoom = (this.held.has('zoomOut') ? 1 : 0) - (this.held.has('zoomIn') ? 1 : 0);
        if (triggersFree) zoom += padTriggerPull(pad, ORBIT.stickDeadzone);
        if (zoom !== 0) this.camera.zoom(zoom * ORBIT.zoomPerSec * dtSec);
    }

    // ─── pointers ───

    pointerDown(event: Home3dPointer): void {
        const touch = event.pointerType === 'touch';
        if (!touch && event.button !== 0 && event.button !== 2) return;
        this.pointers.set(event.pointerId, {
            type: event.pointerType,
            button: touch ? 0 : event.button,
            startX: event.clientX,
            startY: event.clientY,
            x: event.clientX,
            y: event.clientY,
        });
        if (this.touches().length >= 2 || (!touch && event.button === 2)) this.gestured = true;
        this.measure();
    }

    pointerMove(event: Home3dPointer): void {
        const tracked = this.pointers.get(event.pointerId);
        if (!tracked) {
            // A mouse or pen moving with nothing pressed: the preview.
            if (event.pointerType !== 'touch' && event.buttons === 0 && this.pointers.size === 0) {
                this.intents.hover(event.clientX, event.clientY);
            }
            return;
        }
        const dx = event.clientX - tracked.x;
        const dy = event.clientY - tracked.y;
        tracked.x = event.clientX;
        tracked.y = event.clientY;

        if (tracked.type !== 'touch') {
            if (tracked.button === 2) this.camera.turn(dx * ORBIT.dragRadPerPx, dy * ORBIT.dragRadPerPx);
            else this.intents.hover(event.clientX, event.clientY);
            return;
        }
        const touches = this.touches();
        if (touches.length < 2) return;
        // Two fingers: the midpoint's travel orbits, the span's change zooms
        // (spreading them brings the camera in, as on every map app).
        const prevMidX = this.midX;
        const prevMidY = this.midY;
        const prevSpan = this.span;
        this.measure();
        this.camera.turn((this.midX - prevMidX) * ORBIT.dragRadPerPx, (this.midY - prevMidY) * ORBIT.dragRadPerPx);
        // A fraction of the distance, so a pinch feels alike near and far.
        if (prevSpan > 0 && this.span > 0) this.camera.zoom(this.camera.goal.dist * (prevSpan / this.span - 1));
    }

    pointerUp(event: Home3dPointer): void {
        const tracked = this.pointers.get(event.pointerId);
        if (!tracked) return;
        this.pointers.delete(event.pointerId);
        const still = Math.hypot(event.clientX - tracked.startX, event.clientY - tracked.startY) <= INPUT.tapSlopPx;
        if (still && tracked.button === 0 && !this.gestured) this.intents.tap(event.clientX, event.clientY);
        if (this.pointers.size === 0) this.gestured = false;
        this.measure();
    }

    /** The browser took the pointer (a scroll, a lost capture): no tap comes of it. */
    pointerCancel(pointerId: number): void {
        if (!this.pointers.delete(pointerId)) return;
        if (this.pointers.size === 0) this.gestured = false;
        else this.gestured = true;
        this.measure();
    }

    /** Wheel pixels (down = away). */
    wheel(deltaPx: number): void {
        this.camera.wheel(deltaPx);
    }

    /** Is a gesture steering the camera right now? */
    get gesturing(): boolean {
        return this.gestured && this.pointers.size > 0;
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
        this.midY = (a.y + b.y) / 2;
        this.span = Math.hypot(a.x - b.x, a.y - b.y);
    }
}

/**
 * What `bindHome3dInput` asks the view before a key reaches the camera: may
 * this key be the camera's? False for an editor binding, typed text, or a
 * prompt raised over the view.
 */
export type Home3dKeyGate = (event: KeyboardEvent) => boolean;

/** The actions whose keys the camera must never take, whatever they are bound to. */
export const HOME_3D_EDITOR_KEYS: readonly InputAction[] = [
    ...HOME_EDITOR_ACTIONS,
    ...DIALOG_TAB_ACTIONS,
    ...DIALOG_PAGE_ACTIONS,
    ...GLOBAL_ACTIONS,
];

/**
 * The camera's key gate: never a key the player has bound to an editor
 * action, a tab or a page turn, or the report shortcut — so a remap can
 * never make one key do two things — never typed text, and never while
 * something is raised over the view (`driving` false).
 */
export function home3dCameraKeyGate(
    bindings: { actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null },
    driving: () => boolean,
): Home3dKeyGate {
    return event => driving() && !acceptsTypedText(event.target) && bindings.actionFor(event, HOME_3D_EDITOR_KEYS) === null;
}

/**
 * Are the triggers the camera's zoom right now? Not while focus is in a
 * list that pages on them (the palette, the swatches — any arrow owner),
 * so one pull never both zooms and turns a page.
 */
export function home3dTriggersFree(focused: Element | null): boolean {
    return !focused?.closest('[data-pmd-arrow-owner]');
}

/** The store calls a pointer makes — `HomeEditorStore`'s, and nothing else. */
export interface Home3dEditorTarget {
    room(): Pick<RoomLayout, 'w' | 'h'> | undefined;
    heldFurnitureId(): string | null;
    previewAt(cell: Cell): void;
    placeAt(cell: Cell): Promise<boolean>;
    setCursor(cell: Cell): void;
}

/** A mouse or pen over a cell: preview the piece in hand there (the store ignores empty hands). */
export function home3dHover(editor: Home3dEditorTarget, cell: Cell | null): void {
    if (cell) editor.previewAt(cell);
}

/**
 * A tap or click on a cell — the 2D scene's pointer, verbatim
 * (`PlotScene`'s pointerdown): with a piece in hand it PUTS IT DOWN
 * (`placeAt`, which refuses a cell outside the room out loud), and without
 * one it aims the cursor at a cell inside the room.
 */
export function home3dTap(editor: Home3dEditorTarget, cell: Cell | null): void {
    const room = editor.room();
    if (!cell || !room) return;
    if (editor.heldFurnitureId()) {
        void editor.placeAt(cell);
        return;
    }
    if (cell.x >= 0 && cell.y >= 0 && cell.x < room.w && cell.y < room.h) editor.setCursor(cell);
}

/**
 * Forward a canvas's pointers and the window's keys to `Home3dControls`;
 * returns the unbind. Keys are heard on the window's capture phase, as the
 * other 3D views hear theirs, so a camera key is stopped before anything
 * else sees it — and only after `gate` has said it is not the editor's.
 */
export function bindHome3dInput(canvas: HTMLCanvasElement, controls: Home3dControls, gate: Home3dKeyGate): () => void {
    const win = canvas.ownerDocument.defaultView ?? window;
    const down = (event: PointerEvent): void => {
        controls.pointerDown(event);
        try {
            canvas.setPointerCapture?.(event.pointerId);
        } catch {
            // Not every environment can capture (jsdom); the gesture still works on the canvas.
        }
    };
    const move = (event: PointerEvent): void => controls.pointerMove(event);
    const up = (event: PointerEvent): void => controls.pointerUp(event);
    const cancel = (event: PointerEvent): void => controls.pointerCancel(event.pointerId);
    // The right button orbits; its menu would cover the room mid-drag.
    const menu = (event: Event): void => event.preventDefault();
    const wheel = (event: WheelEvent): void => {
        event.preventDefault();
        const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? canvas.clientHeight || 1 : 1;
        controls.wheel(event.deltaY * scale);
    };
    const keydown = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (!gate(event)) return;
        if (!controls.keyDown(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
    };
    const keyup = (event: KeyboardEvent): void => controls.keyUp(event.key);
    const blur = (): void => controls.release();

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('contextmenu', menu);
    canvas.addEventListener('wheel', wheel, { passive: false });
    win.addEventListener('keydown', keydown, true);
    win.addEventListener('keyup', keyup, true);
    win.addEventListener('blur', blur);
    return () => {
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', cancel);
        canvas.removeEventListener('contextmenu', menu);
        canvas.removeEventListener('wheel', wheel);
        win.removeEventListener('keydown', keydown, true);
        win.removeEventListener('keyup', keyup, true);
        win.removeEventListener('blur', blur);
    };
}
