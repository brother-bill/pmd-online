import { CAMP_3D } from '../../config/camp-3d.config';
import {
    CAMP_3D_CAMERA_ACTIONS,
    GLOBAL_ACTIONS,
    INPUT_ACTIONS,
    PAD_STICK,
    PLOT_ACTIONS,
    WALK_ACTIONS,
    type InputAction,
} from '../../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import type { StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';

/** What a camp camera binding does: a stop turn, a held zoom, or a recentre. */
export type Camp3dCameraCommand = 'turnLeft' | 'turnRight' | 'zoomIn' | 'zoomOut' | 'recentre';

/**
 * Each command's action. The turns are the camp's own
 * (`INPUT_ACTIONS.CAMP_CAMERA_TURN_*`); zoom and recentre are the room's,
 * so one remap reaches both 3D views. The keys and pad buttons are the
 * player's, from `InputBindingsService`, never a table here.
 */
export const CAMP_3D_CAMERA_COMMANDS: Readonly<Record<Camp3dCameraCommand, InputAction>> = {
    turnLeft: INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT,
    turnRight: INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT,
    zoomIn: INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN,
    zoomOut: INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT,
    recentre: INPUT_ACTIONS.HOME_CAMERA_RECENTRE,
};

const COMMAND_BY_ACTION = new Map<InputAction, Camp3dCameraCommand>(
    (Object.entries(CAMP_3D_CAMERA_COMMANDS) as [Camp3dCameraCommand, InputAction][]).map(([command, action]) => [action, command]),
);

/** Where the camera's routes come from: the player's bindings. */
export interface Camp3dCameraRoutes {
    /** The command a key press means, or null. */
    commandFor(event: KeyboardEvent): Camp3dCameraCommand | null;
    /** The pad routes a command is bound to: button indices, or a `PAD_STICK` flick. */
    buttonsFor(command: Camp3dCameraCommand): readonly number[];
}

/** The routes, read live from `InputBindingsService` (or anything shaped like it). */
export function camp3dCameraRoutes(bindings: {
    actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null;
    buttonsFor(action: InputAction): readonly number[];
}): Camp3dCameraRoutes {
    return {
        commandFor: event => {
            const action = bindings.actionFor(event, CAMP_3D_CAMERA_ACTIONS);
            return action ? (COMMAND_BY_ACTION.get(action) ?? null) : null;
        },
        buttonsFor: command => bindings.buttonsFor(CAMP_3D_CAMERA_COMMANDS[command]),
    };
}

/**
 * How far a pad route is in, 0..1: a button's analog travel (else pressed or
 * not), or for a `PAD_STICK` flick the right stick's travel that way along
 * x. Under `deadzone` is 0. The standard mapping's axis 2 is the right
 * stick's x, negative to the left.
 */
export function padRouteTravel(pad: Gamepad | null, index: number, deadzone: number): number {
    if (!pad) return 0;
    let value: number;
    if (index === PAD_STICK.RIGHT_LEFT || index === PAD_STICK.RIGHT_RIGHT) {
        const x = pad.axes[2] ?? 0;
        value = index === PAD_STICK.RIGHT_LEFT ? -x : x;
    } else {
        const button = pad.buttons[index];
        value = button ? button.value || (button.pressed ? 1 : 0) : 0;
    }
    return value > deadzone ? Math.min(1, value) : 0;
}

/** The furthest-in of a command's routes. */
function travel(pad: Gamepad | null, routes: readonly number[], deadzone: number): number {
    let most = 0;
    for (const index of routes) most = Math.max(most, padRouteTravel(pad, index, deadzone));
    return most;
}

/** The physical key, which no modifier changes; a synthetic event with no `code` falls back to its key. */
function heldKey(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
    return event.code || event.key.toLowerCase();
}

/** Wheel `deltaMode` → pixels, as the room's input scales it. */
const WHEEL_LINE_PX = 16;

const INPUT = CAMP_3D.input;

/** The stage-set camera, as far as the controls drive it. */
export type Camp3dCameraTarget = Pick<StageSetCamera, 'turn' | 'zoom' | 'zoomStep' | 'wheel' | 'recentre' | 'goal'>;

/** The commands a press acts on once (a turn, a recentre); zoom is held instead. */
const PRESS_COMMANDS = ['turnLeft', 'turnRight', 'recentre'] as const satisfies readonly Camp3dCameraCommand[];
type PressCommand = (typeof PRESS_COMMANDS)[number];

/** The parts of a `PointerEvent` the controls read. */
export interface Camp3dPointer {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly clientX: number;
    readonly clientY: number;
    /** The button pressed (0 primary); a touch reads 0. Absent reads as primary. */
    readonly button?: number;
}

/**
 * The camp's 3D camera input (ticket #3303, B3D-10), with no DOM and no
 * three.js, so the whole matrix is a unit spec of plain events.
 * `bindCamp3dInput` forwards a canvas's events here.
 *
 * The camp is WALKED: the 2D plot scene keeps every movement and verb, and
 * hears its own keys and pad, so nothing here moves the leader. The camera
 * is `StageSetCamera` (doc 56 §4): a fixed pitch, a few azimuth stops that
 * only ever look at the set's front, a clamped zoom and a follow.
 *
 * - **Keys and pad** (`CAMP_3D_CAMERA_COMMANDS`, the player's bindings): a
 *   press turns one stop (the ends hold) or recentres; zoom is held. Which
 *   key presses reach here is the view's call — never one the plot or the
 *   walker is bound to.
 * - **Pad**, read in `step`: a turn is an edge — a button pressed, or the
 *   right stick flicked past `stickFlick` and let back under `stickRest`
 *   before the next — so a held flick turns once. The triggers zoom only
 *   when `step` is told no list has them for paging.
 * - **Wheel**: zoom. **Two fingers**: pinching zooms (and tells `onPinch`).
 *   A finger walks with the touch deck, and taps the view's own buttons
 *   (WCAG 2.5.7): one per command on a desktop, the turns alone on a touch
 *   device, where the deck's L and R are the pad's zoom triggers.
 * - **A tap** (doc 77 §6, W2): one finger, or a mouse or pen's primary
 *   button, pressed and let go within `tapSlopPx`, tells `onTap` — the 2D
 *   plot's own pointerdown, which stands a seated leader up. It never moves
 *   the leader (2D has no tap to walk). A second finger, a moved press or a
 *   cancelled one is no tap, so a pinch never stands anybody up.
 */
export class Camp3dControls {
    /** Held zoom keys, by the physical key that holds them (`heldKey`), so a modifier cannot strand one. */
    private readonly held = new Map<string, 'zoomIn' | 'zoomOut'>();
    /**
     * Each press command's pad routes were in last frame. True at first:
     * the press that opened the view may still be down.
     */
    private readonly padWas = new Map<PressCommand, boolean>(PRESS_COMMANDS.map(command => [command, true]));
    private readonly touches = new Map<number, { x: number; y: number }>();
    private span = 0;
    /** The press that may still end as a tap: the only pointer down, not yet moved past the slop. */
    private tapping: { pointerId: number; x: number; y: number } | null = null;

    /**
     * @param onPinch told each time a two-finger pinch zooms the camera
     *   (the view's pinch hint fades on the first).
     * @param onTap told when a one-finger tap or a primary click ends.
     */
    constructor(
        private readonly camera: Camp3dCameraTarget,
        private readonly routes: Camp3dCameraRoutes,
        private readonly onPinch: () => void = () => undefined,
        private readonly onTap: () => void = () => undefined,
    ) {}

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

    /** Focus left the window: nothing is held, no pinch is half-done. */
    release(): void {
        this.held.clear();
        this.touches.clear();
        this.span = 0;
        this.tapping = null;
    }

    private holding(command: 'zoomIn' | 'zoomOut'): boolean {
        for (const held of this.held.values()) if (held === command) return true;
        return false;
    }

    // ─── buttons ───

    /** One press of a command: a stop turn, one zoom step, or the recentre. */
    press(command: Camp3dCameraCommand): void {
        switch (command) {
            case 'turnLeft':
                this.camera.turn(-1);
                break;
            case 'turnRight':
                this.camera.turn(1);
                break;
            case 'zoomIn':
                this.camera.zoomStep(-1);
                break;
            case 'zoomOut':
                this.camera.zoomStep(1);
                break;
            case 'recentre':
                this.camera.recentre();
                break;
        }
    }

    // ─── every frame ───

    /**
     * Held zoom keys and the pad. The zoom routes count only when
     * `triggersFree` (LT/RT page a focused list too, by default). A turn
     * or a recentre acts once per press, a stick flick once per flick.
     */
    step(dtSec: number, pad: Gamepad | null, triggersFree: boolean): void {
        const dz = INPUT.triggerDeadzone;
        let zoom = (this.holding('zoomOut') ? 1 : 0) - (this.holding('zoomIn') ? 1 : 0);
        if (triggersFree) zoom += travel(pad, this.routes.buttonsFor('zoomOut'), dz) - travel(pad, this.routes.buttonsFor('zoomIn'), dz);
        if (zoom !== 0 && dtSec > 0) this.camera.zoom(zoom * INPUT.zoomPerSec * dtSec);

        for (const command of PRESS_COMMANDS) {
            const was = this.padWas.get(command) ?? false;
            // Hysteresis: a flick past `stickFlick` is in, and stays in until
            // it falls under `stickRest`, so a stick hovering at the line
            // cannot chatter into a run of turns.
            const down = travel(pad, this.routes.buttonsFor(command), 0) >= (was ? INPUT.stickRest : INPUT.stickFlick);
            if (down && !was) this.press(command);
            this.padWas.set(command, down);
        }
    }

    // ─── pointers ───

    pointerDown(event: Camp3dPointer): void {
        const touch = event.pointerType === 'touch';
        if (!touch) {
            // A mouse or pen: the primary button may tap, nothing else does.
            this.tapping = (event.button ?? 0) === 0 ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY } : null;
            return;
        }
        this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        // Only a lone finger taps; the second one makes it a pinch for good.
        this.tapping = this.touches.size === 1 ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY } : null;
        this.measure();
    }

    pointerMove(event: Camp3dPointer): void {
        const tap = this.tapping;
        if (tap?.pointerId === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > INPUT.tapSlopPx) {
            this.tapping = null;
        }
        const touch = this.touches.get(event.pointerId);
        if (!touch) return;
        touch.x = event.clientX;
        touch.y = event.clientY;
        const before = this.span;
        this.measure();
        // Spreading two fingers brings the camera in, as on every map app; a
        // fraction of the distance, so a pinch feels alike near and far.
        if (before > 0 && this.span > 0 && before !== this.span) {
            this.camera.zoom(this.camera.goal.dist * (before / this.span - 1));
            this.onPinch();
        }
    }

    pointerUp(event: Pick<Camp3dPointer, 'pointerId' | 'clientX' | 'clientY'>): void {
        const tap = this.tapping;
        if (tap?.pointerId === event.pointerId) {
            this.tapping = null;
            if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= INPUT.tapSlopPx) this.onTap();
        }
        if (this.touches.delete(event.pointerId)) this.measure();
    }

    /** The browser took the pointer (a scroll, a lost capture): it lets go, and no tap comes of it. */
    pointerCancel(event: Pick<Camp3dPointer, 'pointerId'>): void {
        if (this.tapping?.pointerId === event.pointerId) this.tapping = null;
        if (this.touches.delete(event.pointerId)) this.measure();
    }

    /** Wheel pixels (down = away). */
    wheel(deltaPx: number): void {
        this.camera.wheel(deltaPx);
    }

    private measure(): void {
        const [a, b] = [...this.touches.values()];
        this.span = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }
}

/**
 * What `bindCamp3dInput` asks the view before a key reaches the camera: may
 * this key be the camera's? False for a plot or walker key, typed text, or a
 * prompt raised over the view.
 */
export type Camp3dKeyGate = (event: KeyboardEvent) => boolean;

/**
 * The actions whose keys the camera must never take, whatever they are bound
 * to: the plot's verbs and directions, the sprint and the report shortcut —
 * all live while the camp is walked in 3D.
 */
export const CAMP_3D_WALK_KEYS: readonly InputAction[] = [...PLOT_ACTIONS, ...WALK_ACTIONS, ...GLOBAL_ACTIONS];

/**
 * The camera's key gate: never a key the player has bound to a plot verb,
 * a direction, the sprint or the report shortcut — so a remap can never
 * make one key do two things — never typed text, and never while something
 * is raised over the view (`driving` false).
 */
export function camp3dCameraKeyGate(
    bindings: { actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null },
    driving: () => boolean,
): Camp3dKeyGate {
    return event => driving() && !acceptsTypedText(event.target) && bindings.actionFor(event, CAMP_3D_WALK_KEYS) === null;
}

/**
 * Forward a canvas's pointers and the window's keys to `Camp3dControls`;
 * returns the unbind. Keys are heard on the window's capture phase, as the
 * room's are, so a camera key is stopped before Phaser's keyboard sees it —
 * and only after `gate` has said it is not the plot's.
 */
export function bindCamp3dInput(canvas: HTMLCanvasElement, controls: Camp3dControls, gate: Camp3dKeyGate): () => void {
    const win = canvas.ownerDocument.defaultView ?? window;
    const down = (event: PointerEvent): void => controls.pointerDown(event);
    const move = (event: PointerEvent): void => controls.pointerMove(event);
    const up = (event: PointerEvent): void => controls.pointerUp(event);
    const cancel = (event: PointerEvent): void => controls.pointerCancel(event);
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
    canvas.addEventListener('wheel', wheel, { passive: false });
    win.addEventListener('keydown', keydown, true);
    win.addEventListener('keyup', keyup, true);
    win.addEventListener('blur', blur);
    return () => {
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', cancel);
        canvas.removeEventListener('wheel', wheel);
        win.removeEventListener('keydown', keydown, true);
        win.removeEventListener('keyup', keyup, true);
        win.removeEventListener('blur', blur);
    };
}
