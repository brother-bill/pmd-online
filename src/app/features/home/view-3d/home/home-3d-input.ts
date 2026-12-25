import { HOME_3D } from '../../../../shared/config/home-3d.config';
import {
    DIALOG_PAGE_ACTIONS,
    DIALOG_TAB_ACTIONS,
    GLOBAL_ACTIONS,
    HOME_3D_CAMERA_ACTIONS,
    HOME_EDITOR_ACTIONS,
    INPUT_ACTIONS,
    type InputAction,
} from '../../../../shared/config/input-bindings.config';
import type { Cell, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import type { Home3dPick } from './home-3d-pick';
import type { Home3dStageCamera } from './home-3d-stage-camera';

/** What a camera binding does: hold to zoom, or press to recentre. Nothing turns the camera. */
export type Home3dCameraCommand = 'zoomIn' | 'zoomOut' | 'recentre';

/**
 * Each command's action (`INPUT_ACTIONS.HOME_CAMERA_*`). The keys and pad
 * buttons are the player's, from `InputBindingsService` — minus / equals,
 * C, the triggers and R3 by default — never a table here, so a remap
 * reaches the camera, the Controls dialog and the editor's legend at once.
 */
export const HOME_3D_CAMERA_COMMANDS: Readonly<Record<Home3dCameraCommand, InputAction>> = {
    zoomIn: INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN,
    zoomOut: INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT,
    recentre: INPUT_ACTIONS.HOME_CAMERA_RECENTRE,
};

const COMMAND_BY_ACTION = new Map<InputAction, Home3dCameraCommand>(
    (Object.entries(HOME_3D_CAMERA_COMMANDS) as [Home3dCameraCommand, InputAction][]).map(([command, action]) => [action, command]),
);

/** Where the camera's routes come from: the player's bindings. */
export interface Home3dCameraRoutes {
    /** The command a key press means, or null. */
    commandFor(event: KeyboardEvent): Home3dCameraCommand | null;
    /** The pad buttons a command is bound to. */
    buttonsFor(command: Home3dCameraCommand): readonly number[];
}

/** The routes, read live from `InputBindingsService` (or anything shaped like it). */
export function home3dCameraRoutes(bindings: {
    actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null;
    buttonsFor(action: InputAction): readonly number[];
}): Home3dCameraRoutes {
    return {
        commandFor: event => {
            const action = bindings.actionFor(event, HOME_3D_CAMERA_ACTIONS);
            return action ? (COMMAND_BY_ACTION.get(action) ?? null) : null;
        },
        buttonsFor: command => bindings.buttonsFor(HOME_3D_CAMERA_COMMANDS[command]),
    };
}

/** How far a button is in, 0..1: a trigger's analog travel, else pressed or not; under `deadzone` is 0. */
function buttonTravel(pad: Gamepad | null, index: number, deadzone: number): number {
    const button = pad?.buttons[index];
    if (!button) return 0;
    const value = button.value || (button.pressed ? 1 : 0);
    return value > deadzone ? value : 0;
}

/** The furthest-in of a command's buttons. */
function travel(pad: Gamepad | null, buttons: readonly number[], deadzone: number): number {
    let most = 0;
    for (const index of buttons) most = Math.max(most, buttonTravel(pad, index, deadzone));
    return most;
}

/** Wheel `deltaMode` → pixels, as `bindOrbitInput` scales it. */
const WHEEL_LINE_PX = 16;

/**
 * The camera half the controls drive: the stage camera's zoom,
 * and a slide of the stage measured in CSS px — the view knows how far a
 * pixel reaches at the room (`home3dCameraTarget`).
 */
export interface Home3dCameraTarget extends Pick<Home3dStageCamera, 'zoom' | 'wheel' | 'recentre' | 'goal'> {
    /** A drag's travel along x, CSS px (right = the stage moves right). */
    slide(dxPx: number): void;
}

/**
 * The stage camera as the controls' target: `slide` turns a drag's pixels
 * into world units with `worldPerPx` (one CSS px at the pivot), so the stage
 * moves under the finger, and tells `slid` it happened (the editor stops
 * following its cursor until the cursor moves).
 */
export function home3dCameraTarget(
    camera: Home3dStageCamera,
    worldPerPx: () => number,
    slid: () => void = () => undefined,
): Home3dCameraTarget {
    return {
        zoom: delta => camera.zoom(delta),
        wheel: deltaPx => camera.wheel(deltaPx),
        recentre: () => camera.recentre(),
        get goal() {
            return camera.goal;
        },
        slide: dxPx => {
            if (dxPx === 0) return;
            // Grab the stage: it moves with the hand, so the camera goes the other way.
            camera.slide(-dxPx * worldPerPx());
            slid();
        },
    };
}

/** What a pointer meant, in client px — the view picks a cell from it. */
export interface Home3dPointerIntents {
    /** A mouse or pen moving with no button down: preview the cell. */
    hover(clientX: number, clientY: number): void;
    /** A primary press released where it went down: place, or aim. */
    tap(clientX: number, clientY: number): void;
    /** A mouse or pen left the canvas: it points at nothing now. */
    leave?(): void;
    /**
     * A primary press went down (one finger, or a mouse or pen's primary
     * button): true when it ARMS a drag — Free placement with a piece in
     * hand (doc 73 §6) — and the press has previewed the piece there. An
     * armed press ends in `drop`, never `tap`; false (or no `press`) leaves
     * the press to end as a tap.
     */
    press?(clientX: number, clientY: number): boolean;
    /** An armed press moving: preview the piece under it. */
    drag?(clientX: number, clientY: number): void;
    /** An armed press let go, moved or not: place the piece there. */
    drop?(clientX: number, clientY: number): void;
    /**
     * A mouse or pen's secondary button went down here, or moved while it
     * is held: walk mode turns the leader to face the point, as the
     * dungeon's held right button does. A touch never faces. Given or not,
     * the right press is still no tap, and still slides where the camera
     * slides (the editor gives no `face`).
     */
    face?(clientX: number, clientY: number): void;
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
    /** A Free drag (`Home3dPointerIntents.press`): its release places, and a second finger disarms it. */
    armed: boolean;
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
    /** Given, a lone unarmed pointer dragged past the slop with the primary button turns the camera: its travel along x, CSS px. */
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
 * The pointer matrix the 3D views share (the room's `Home3dControls`, the
 * camp's `Camp3dControls`), with no DOM and no camera of its own: it tells
 * `intents` what a pointer meant and `camera` what a gesture did.
 *
 * - A mouse or pen moving with no button down hovers; one moving with the
 *   primary held hovers too, unless it armed a drag. Leaving the canvas is
 *   `leave`.
 * - A primary press (one finger, or a mouse or pen's primary button) is
 *   offered to `press`; when that arms a drag, the pointer drags and its
 *   release drops, moved or not. Only the first pointer down arms.
 * - Otherwise a primary release within the slop is a tap, unless a gesture
 *   happened while it was down: a second finger, a right press, or a
 *   cancel with another pointer still down. A gesture also disarms a drag,
 *   so a pinch never places.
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
        const first = this.pointers.size === 0;
        const tracked: Tracked = {
            type: event.pointerType,
            button,
            startX: event.clientX,
            startY: event.clientY,
            x: event.clientX,
            y: event.clientY,
            armed: false,
            strayed: false,
        };
        this.pointers.set(event.pointerId, tracked);
        if (this.touches().length >= 2 || button === 2) this.gestured = true;
        if (this.gestured) this.disarm();
        else if (first && button === 0) tracked.armed = this.intents.press?.(event.clientX, event.clientY) ?? false;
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

        if (tracked.armed) {
            this.intents.drag?.(event.clientX, event.clientY);
            return;
        }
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
        if (tracked.armed) this.intents.drop?.(event.clientX, event.clientY);
        else if (still && tracked.button === 0 && !this.gestured) this.intents.tap(event.clientX, event.clientY);
        if (this.pointers.size === 0) this.gestured = false;
        this.measure();
    }

    /** A mouse or pen went off the canvas: whatever it pointed at, it no longer does. */
    leave(event: Pick<Home3dGesturePointer, 'pointerType'>): void {
        if (event.pointerType !== 'touch') this.intents.leave?.();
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

    /** A gesture began over a Free drag: its release places nothing. */
    private disarm(): void {
        for (const pointer of this.pointers.values()) pointer.armed = false;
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

/** The physical key, which no modifier changes; a synthetic event with no `code` falls back to its key. */
function heldKey(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
    return event.code || event.key.toLowerCase();
}

const INPUT = HOME_3D.input;

/** One camera button's command — the gesture-free twin of each gesture (WCAG 2.5.7). */
export type Home3dCameraButton = 'zoomIn' | 'zoomOut' | 'recentre';

/** Which surface the controls drive: walk mode's camera has no slide. */
export interface Home3dControlsOptions {
    readonly walk?: boolean;
}

/**
 * The home's 3D input (ticket #1583, step 3), with no DOM and no three.js —
 * so the whole matrix is a unit spec of plain events. `bindHome3dInput`
 * forwards a canvas's events here; the view supplies what a pointer MEANS
 * (`Home3dPointerIntents`) and the camera.
 *
 * The camera is the stage (`Home3dStageCamera`, owner 2026-10-12: "less
 * rotating perspective"), and nothing here turns it (owner playtest
 * 2026-10-27: "Only allow zooming in/out"). No key, button, stick, drag or
 * pinch changes its yaw or pitch.
 *
 * The rules, chosen so the editor's own inputs are never shadowed:
 * - **Mouse/pen, primary button**: a click places the piece in hand (or
 *   aims the cursor, empty-handed, at the piece clicked); moving with no
 *   button down previews the piece in hand, or with empty hands points at
 *   a piece for the selection highlight.
 *   It never moves the camera — a left drag that did would make every
 *   slightly-moved click a camera move instead of a placement.
 * - **Right button drag**: slides the stage along x. **Wheel**: zoom.
 * - **One finger**: a tap places or aims; a one-finger drag does nothing,
 *   for the same reason. **Two fingers**: dragging slides, pinching zooms.
 * - **Free placement** (doc 73 §6, `PlotScene`'s `freeDragArmed`): when
 *   the view's `press` arms the drag, a held primary pointer — a finger, or
 *   a mouse or pen's primary button — carries the piece (`drag`) and its
 *   release puts it down (`drop`), moved or not, so a tap is still a tap.
 *   A second finger disarms it: a pinch never places. Only one pointer
 *   arms, and a right drag never does. The arrows and the action bar still
 *   reach every point a drag does (WCAG 2.5.7).
 * - **Keys and pad buttons** (`HOME_3D_CAMERA_COMMANDS`, the player's
 *   bindings): zoom is held, a press recentres. Which key presses reach
 *   here is the view's call — never one the editor is bound to.
 * - **Pad**: the bound buttons — the triggers zoom, R3 recentres — are
 *   read in `step`, and zoom only when `step` is told no list has the
 *   triggers for paging. The right stick is not the camera's.
 * - **Buttons** (`press`): one step per press, every gesture covered. A
 *   slide's single-pointer twin is the cursor: the camera follows it to
 *   any cell, and the touch d-pad moves it.
 * - **Walk mode** (`walk`): a drag slides nothing — the camera follows the
 *   leader. Zoom and recentre stay. A tap or a left click walks the leader
 *   there (the view's `tap`, owner 2026-11-21), a held right button turns
 *   it to face the pointer (`face`), and a press that strayed past the
 *   slop is no tap even let go where it began (the camp's rule), so a
 *   wandering press never sends the leader anywhere.
 */
export class Home3dControls {
    private readonly gestures: Home3dPointerGestures;
    /**
     * Held camera keys, by the physical key that holds them (`heldKey`) — its
     * release ends it, whatever the modifiers did meanwhile. Not by
     * `event.key`: hold `=`, press Shift (sprint) and let go, and the keyup
     * says `+`, so a map keyed on it never let the zoom go.
     */
    private readonly held = new Map<string, Home3dCameraCommand>();
    /**
     * The recentre's buttons were down last frame (a press recentres once).
     * Down at first: the press that opened the view may still be.
     */
    private recentreWas = true;
    private readonly walk: boolean;

    constructor(
        private readonly camera: Home3dCameraTarget,
        intents: Home3dPointerIntents,
        private readonly routes: Home3dCameraRoutes,
        options: Home3dControlsOptions = {},
    ) {
        this.walk = options.walk ?? false;
        this.gestures = new Home3dPointerGestures(
            intents,
            {
                slide: dxPx => this.slide(dxPx),
                // A fraction of the distance, so a pinch feels alike near and
                // far; spreading two fingers brings the camera in, as on every map app.
                pinch: (before, after) => this.camera.zoom(this.camera.goal.dist * (before / after - 1)),
            },
            { tapSlopPx: INPUT.tapSlopPx, strayEndsTap: this.walk },
        );
    }

    // ─── keys ───

    /** A key the view has offered. True when it is a camera key (the caller stops it). */
    keyDown(event: KeyboardEvent): boolean {
        const command = this.routes.commandFor(event);
        if (!command) return false;
        if (command === 'zoomIn' || command === 'zoomOut') this.held.set(heldKey(event), command);
        else if (!event.repeat) this.press(command);
        return true;
    }

    /** Released wherever focus went, so a key cannot stick. */
    keyUp(event: Pick<KeyboardEvent, 'key' | 'code'>): void {
        this.held.delete(heldKey(event));
    }

    private holding(command: Home3dCameraCommand): boolean {
        for (const held of this.held.values()) if (held === command) return true;
        return false;
    }

    /** Focus left the window: nothing is held, no gesture is half-done. */
    release(): void {
        this.held.clear();
        this.gestures.release();
    }

    // ─── buttons ───

    /** One camera button press: one step of what the matching gesture does. */
    press(button: Home3dCameraButton): void {
        switch (button) {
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
     * Held zoom keys and bound pad buttons. Zoom's buttons only count when
     * `triggersFree` (no list has focus to page with them — LT/RT are
     * both, by default). A recentre button recentres once per press.
     */
    step(dtSec: number, pad: Gamepad | null, triggersFree: boolean): void {
        const dz = INPUT.triggerDeadzone;
        const button = (command: Home3dCameraCommand) => travel(pad, this.routes.buttonsFor(command), dz);
        const key = (command: Home3dCameraCommand) => (this.holding(command) ? 1 : 0);

        let zoom = key('zoomOut') - key('zoomIn');
        if (triggersFree) zoom += button('zoomOut') - button('zoomIn');
        if (zoom !== 0) this.camera.zoom(zoom * INPUT.zoomPerSec * dtSec);

        const recentre = button('recentre') > 0;
        if (recentre && !this.recentreWas) this.press('recentre');
        this.recentreWas = recentre;
    }

    // ─── pointers (`Home3dPointerGestures`) ───

    pointerDown(event: Home3dPointer): void {
        this.gestures.down(event);
    }

    pointerMove(event: Home3dPointer): void {
        this.gestures.move(event);
    }

    pointerUp(event: Home3dPointer): void {
        this.gestures.up(event);
    }

    /** A mouse or pen went off the canvas: whatever it pointed at, it no longer does. */
    pointerLeave(event: Pick<Home3dPointer, 'pointerType'>): void {
        this.gestures.leave(event);
    }

    /** The browser took the pointer (a scroll, a lost capture): no tap comes of it. */
    pointerCancel(pointerId: number): void {
        this.gestures.cancel(pointerId);
    }

    /** Wheel pixels (down = away). */
    wheel(deltaPx: number): void {
        this.camera.wheel(deltaPx);
    }

    /** A drag along x: the stage slides in the editor; walk mode follows its leader instead. */
    private slide(dxPx: number): void {
        if (!this.walk) this.camera.slide(dxPx);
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
    /** Free placement with a non-garden piece in hand (doc 73 §6): a pointer aims at a point, and a held one drags. */
    fineSteps(): boolean;
    previewAt(cell: Cell): void;
    placeAt(cell: Cell): Promise<boolean>;
    setCursor(cell: Cell): void;
    /**
     * Open the piece toolbar on the piece under the cursor (#4474). Optional,
     * so a target without a toolbar (a spec's fake) needs none, and a tap
     * there only aims. The store has it, so the camp's taps open the menu
     * too; the bar is drawn wherever a view publishes its anchor.
     */
    openPieceMenu?(): boolean;
}

/**
 * Which pick a pointer wants. `'piece'`: the standing piece drawn under it
 * first, at its anchor cell, else the floor (`Home3dScene.pickPiece`).
 * `'floor'`: the floor or wall cell alone (`Home3dScene.pick`) — a piece in
 * hand lands THERE, whatever card stands in front of it. `'free'`: the
 * floor or wall POINT under it, as Free placement aims (`home3dFreePoint`:
 * half a tile up and left, as `PlotScene.editorPoint` does).
 */
export type Home3dPickAim = 'piece' | 'floor' | 'free';

/** What the pointer is over, for `aim` — the view's raycast, or a spec's stand-in. */
export type Home3dPointerPick = (aim: Home3dPickAim) => Home3dPick | null;

/**
 * A mouse or pen moving over the room. With a piece in hand it previews it
 * on the floor cell under the pointer (`previewAt`). With empty hands it
 * moves nothing in the store: it tells the view which piece it points at
 * (`point`, the view-local pointed piece the selection highlight reads), or
 * null over the floor.
 */
export function home3dHover(editor: Home3dEditorTarget, pick: Home3dPointerPick, point: (instanceId: string | null) => void): void {
    if (editor.heldFurnitureId()) {
        point(null);
        // Free placement previews the point, as the press and the drag do, so a click lands where the hover showed.
        const hit = pick(editor.fineSteps() ? 'free' : 'floor');
        if (hit) editor.previewAt(hit.cell);
        return;
    }
    point(pick('piece')?.instanceId ?? null);
}

/**
 * A tap or click on the room — the 2D scene's pointer (`PlotScene`'s
 * pointerdown), plus the picture: with a piece in hand it PUTS IT DOWN on
 * the floor cell under the pointer (`placeAt`, which refuses a cell outside
 * the room out loud). Without one it aims the cursor (`setCursor`) at the
 * piece drawn there — its anchor cell, so Lift takes THAT piece, however
 * tall it stands over the cells behind it — else at the floor cell, inside
 * the room. A tap on a piece also opens its toolbar (`openPieceMenu`, #4474);
 * a tap on an empty cell aims there, and moving the cursor off the menu's
 * piece is what closes it (the store's rule), so a tap on another piece
 * retargets the bar. Nobody awaits the placement, so a rejection goes to
 * `report` (`CrashReportService.reportRejection`, passed in: this file
 * injects nothing).
 */
export function home3dTap(editor: Home3dEditorTarget, pick: Home3dPointerPick, report: (error: unknown) => void): void {
    const room = editor.room();
    if (!room) return;
    if (editor.heldFurnitureId()) {
        const hit = pick('floor');
        if (hit) editor.placeAt(hit.cell).catch(report);
        return;
    }
    const hit = pick('piece');
    const cell = hit?.cell;
    if (!cell || cell.x < 0 || cell.y < 0 || cell.x >= room.w || cell.y >= room.h) return;
    editor.setCursor(cell);
    if (hit.instanceId) editor.openPieceMenu?.();
}

/**
 * A primary press on the room (`Home3dPointerIntents.press`): under Free
 * placement with a piece in hand (`fineSteps`) it arms a drag, as
 * `PlotScene`'s pointerdown arms `freeDragArmed`, and previews the piece at
 * the point under the pointer. True when armed; in Snap, or empty-handed,
 * false, and the press ends as a tap as it always has.
 */
export function home3dPress(editor: Home3dEditorTarget, pick: Home3dPointerPick): boolean {
    if (!editor.fineSteps()) return false;
    const hit = pick('free');
    if (hit) editor.previewAt(hit.cell);
    return true;
}

/** An armed press moving (`Home3dPointerIntents.drag`): the piece follows the point under it. */
export function home3dDrag(editor: Home3dEditorTarget, pick: Home3dPointerPick): void {
    if (!editor.fineSteps()) return;
    const hit = pick('free');
    if (hit) editor.previewAt(hit.cell);
}

/**
 * An armed press let go (`Home3dPointerIntents.drop`): the piece goes down
 * at the point under the release, through the same `placeAt` as a tap, which
 * refuses a point outside the room out loud. Nobody awaits it, so a
 * rejection goes to `report`. If the hand changed mid-drag (a save, a Back)
 * and Free no longer applies, nothing is placed.
 */
export function home3dDrop(editor: Home3dEditorTarget, pick: Home3dPointerPick, report: (error: unknown) => void): void {
    if (!editor.fineSteps()) return;
    const hit = pick('free');
    if (hit) editor.placeAt(hit.cell).catch(report);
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
    const leave = (event: PointerEvent): void => controls.pointerLeave(event);
    // The right button slides the stage; its menu would cover the room mid-drag.
    const menu = (event: Event): void => event.preventDefault();
    const wheel = (event: WheelEvent): void => {
        event.preventDefault();
        const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? canvas.clientHeight || 1 : 1;
        controls.wheel(event.deltaY * scale);
    };
    const keydown = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (!gate(event)) return;
        if (!controls.keyDown(event)) return;
        event.preventDefault();
        event.stopPropagation();
    };
    const keyup = (event: KeyboardEvent): void => controls.keyUp(event);
    const blur = (): void => controls.release();

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('pointerleave', leave);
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
        canvas.removeEventListener('pointerleave', leave);
        canvas.removeEventListener('contextmenu', menu);
        canvas.removeEventListener('wheel', wheel);
        win.removeEventListener('keydown', keydown, true);
        win.removeEventListener('keyup', keyup, true);
        win.removeEventListener('blur', blur);
    };
}
