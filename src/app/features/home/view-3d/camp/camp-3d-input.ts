import type { LibIconName } from '@singularity/ngx-ui';
import type { HudIconName } from '../../../../shared/components/hud-icon/hud-icon.component';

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
import { VIEW_3D_ZOOM_GROUP_KEY, type View3dCameraTool } from '../../ui/view-3d-hint/view-3d-camera-tools.component';
import { Home3dPointerGestures, home3dCameraKeyGate, type Home3dPointerIntents } from '../home/home-3d-input';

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

/** One camera button: its command, its icon and its name's key. Literal keys, for `i18n-keys.spec.ts`. */
export interface Camp3dCameraButton {
    readonly command: Camp3dCameraCommand;
    readonly icon: LibIconName;
    /** The same in the home's and the shop's row of buttons. */
    readonly drawn: HudIconName;
    readonly key: string;
}

/**
 * Every camera gesture's button twin (WCAG 2.5.7), in reading order; Recenter
 * last, with its words on a wide screen. The lake on a touch device draws
 * only the turns (`CAMP_3D_TOUCH_COMMANDS`): zoom is a pinch, or the touch
 * deck's L and R (the pad's LT and RT, a single-pointer way in, 2.5.1), and
 * the recentre is dropped (owner 2026-11-06). The camp's phone row draws
 * all five again, as icons (owner 2026-11-23: rotate, zoom and recenter in
 * one panel with Decorate and the 2D switch; 2026-11-30: one row that
 * scrolls sideways, zoom in and out one control). Keys and the pad keep
 * every command everywhere. The camp's strip and the lake's (Whiscash
 * Pond) are this one list, so the two cannot drift.
 */
export const CAMP_3D_CAMERA_BUTTONS: readonly Camp3dCameraButton[] = [
    { command: 'turnLeft', icon: 'rotate_left', drawn: 'camera-left', key: 'story.home.view3d.camp.turn-left' },
    { command: 'turnRight', icon: 'rotate_right', drawn: 'camera-right', key: 'story.home.view3d.camp.turn-right' },
    { command: 'zoomIn', icon: 'zoom_in', drawn: 'zoom-in', key: 'story.home.view3d.camera.zoom-in' },
    { command: 'zoomOut', icon: 'zoom_out', drawn: 'zoom-out', key: 'story.home.view3d.camera.zoom-out' },
    { command: 'recentre', icon: 'recenter', drawn: 'whole', key: 'story.home.view3d.recentre' },
];

/** Zoom in and out: the phone row's one segmented control (`View3dCameraTool.group`). */
const ZOOM_COMMANDS: ReadonlySet<Camp3dCameraCommand> = new Set(['zoomIn', 'zoomOut']);

/** The camera buttons the lake draws on a touch device (`turnsOnly`). */
export const CAMP_3D_TOUCH_COMMANDS: ReadonlySet<Camp3dCameraCommand> = new Set(['turnLeft', 'turnRight']);

/** A binding token as `aria-keyshortcuts` spells it: `'shift+p'` → `Shift+P`, `'arrowup'` → `ArrowUp`. */
export function ariaKeyShortcut(token: string): string {
    const names: Readonly<Record<string, string>> = {
        ctrl: 'Control', alt: 'Alt', shift: 'Shift', space: 'Space', enter: 'Enter', escape: 'Escape',
        arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
        backspace: 'Backspace', pageup: 'PageUp', pagedown: 'PageDown',
    };
    return token
        .split('+')
        .map(part => names[part] ?? (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
        .join('+');
}

/**
 * The camera strip's buttons (`View3dCameraToolsComponent`), named, each
 * with the first key bound to it: the five, Recenter labelled, or the five
 * as icons alone with zoom in and out one group (`iconOnly`, the phone
 * row), or the turns alone (`turnsOnly`, the lake on a touch device).
 */
export function camp3dCameraTools(options: {
    readonly turnsOnly?: boolean;
    readonly iconOnly?: boolean;
    readonly name: (key: string) => string;
    readonly keysFor: (action: InputAction) => readonly string[];
}): View3dCameraTool[] {
    return CAMP_3D_CAMERA_BUTTONS.filter(button => !options.turnsOnly || CAMP_3D_TOUCH_COMMANDS.has(button.command)).map(button => {
        const key = options.keysFor(CAMP_3D_CAMERA_COMMANDS[button.command])[0];
        return {
            command: button.command,
            icon: button.icon,
            drawn: button.drawn,
            name: options.name(button.key),
            shortcut: key ? ariaKeyShortcut(key) : null,
            labelled: button.command === 'recentre' && !options.iconOnly,
            // The phone row draws zoom in and out as one control (owner 2026-11-30).
            group: options.iconOnly && ZOOM_COMMANDS.has(button.command) ? options.name(VIEW_3D_ZOOM_GROUP_KEY) : null,
        };
    });
}

/** A strip button's command back from its string, or null for one this table does not hold. */
export function camp3dCameraCommand(command: string): Camp3dCameraCommand | null {
    return CAMP_3D_CAMERA_BUTTONS.find(button => button.command === command)?.command ?? null;
}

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
export type Camp3dCameraTarget = Pick<StageSetCamera, 'turn' | 'zoom' | 'zoomStep' | 'wheel' | 'recentre' | 'goal'> & Partial<Pick<StageSetCamera, 'swing' | 'turnsFreely'>>;

/** The commands a press acts on once (a turn, a recentre); zoom is held instead. */
const PRESS_COMMANDS = ['turnLeft', 'turnRight', 'recentre'] as const satisfies readonly Camp3dCameraCommand[];
type PressCommand = (typeof PRESS_COMMANDS)[number];
type HeldCommand = Exclude<Camp3dCameraCommand, 'recentre'>;

/** The parts of a `PointerEvent` the controls read. */
export interface Camp3dPointer {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly clientX: number;
    readonly clientY: number;
    /** The button pressed (0 primary); a touch reads 0. Absent reads as primary. */
    readonly button?: number;
    /** The buttons held during a move; absent reads as none (a hover). */
    readonly buttons?: number;
}

/**
 * The camp's 3D camera input (ticket #3303, B3D-10), with no DOM and no
 * three.js, so the whole matrix is a unit spec of plain events.
 * `bindCamp3dInput` forwards a canvas's events here.
 *
 * The camp is WALKED: the 2D plot scene keeps every movement and verb, and
 * hears its own keys and pad, so nothing here moves the leader. The camera
 * is `StageSetCamera` (doc 56 §4): a fixed pitch, a clamped zoom, a follow,
 * and a turn all the way round (`turnsFreely`, owner 2026-12-25) by a held
 * turn key or stick, a drag with the primary button or one finger, two
 * fingers, and in the editor a right drag. The lake's camera keeps to its
 * stops, and only a press or a flick turns that one.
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
 *   button, pressed and let go within `tapSlopPx`, tells `onTap` where it
 *   landed. The view hands it to the plot, which stands a seated leader up
 *   or walks the leader there (owner 2026-11-21: "Using left/right mouse
 *   click in 3D mode should also move my character"). A second finger, a
 *   moved press or a cancelled one is no tap, so a pinch or a drag never
 *   sends anybody anywhere.
 * - **The right button** (walking): a mouse or pen's secondary press, and
 *   each move while it is held, tells `onFace`, and the plot turns the
 *   leader to the pointer without a step (the dungeon's rule). It is never
 *   a tap, and the canvas keeps the browser's menu shut
 *   (`bindCamp3dInput`).
 * - **The editor over the yard** (doc 77 §2.3): given `intents`, the same
 *   pointer matrix as the room's (`Home3dPointerGestures`, shared with
 *   `Home3dControls`) carries the editor's pointer instead of the walk's
 *   tap. A mouse or pen moving with no button down hovers, leaving the
 *   canvas is `leave`, and a tap (as above) is `tap(x, y)`, never `onTap`.
 *   Free placement's `press` arms a drag: the held pointer `drag`s and its
 *   release `drop`s, moved or not. A second finger disarms it and pinches,
 *   so a pinch never places. Unlike the room, a right drag slides nothing
 *   (the camp turns by stops), and a press that strayed past the slop is
 *   no tap even let go where it began, as the walk's tap has always been.
 */
export class Camp3dControls {
    /** Held zoom keys, and turn keys where the camera turns freely, by the physical key that holds them (`heldKey`), so a modifier cannot strand one. */
    private readonly held = new Map<string, HeldCommand>();
    /**
     * Each press command's pad routes were in last frame. True at first:
     * the press that opened the view may still be down.
     */
    private readonly padWas = new Map<PressCommand, boolean>(PRESS_COMMANDS.map(command => [command, true]));
    private readonly gestures: Home3dPointerGestures;
    private readonly editing: boolean;

    /**
     * @param onPinch told each time a two-finger pinch zooms the camera
     *   (the view's pinch hint fades on the first).
     * @param onTap told where (client px) a one-finger tap or a primary
     *   click ended, while no `intents` are given (the walk).
     * @param intents the editor's pointer over the yard; given, a pointer
     *   means what it means in the room's editor, and neither `onTap` nor
     *   `onFace` is ever told.
     * @param onFace told where (client px) a mouse or pen's right button
     *   went down, and each point it moves to while held, walking.
     */
    constructor(
        private readonly camera: Camp3dCameraTarget,
        private readonly routes: Camp3dCameraRoutes,
        private readonly onPinch: () => void = () => undefined,
        onTap: (clientX: number, clientY: number) => void = () => undefined,
        intents?: Home3dPointerIntents,
        onFace: (clientX: number, clientY: number) => void = () => undefined,
    ) {
        this.editing = intents !== undefined;
        this.gestures = new Home3dPointerGestures(
            intents ?? { hover: () => undefined, tap: (x, y) => onTap(x, y), face: (x, y) => onFace(x, y) },
            {
                // Two fingers turn it; so does the right button in the editor, where a held press places (walking, it faces the leader).
                slide: (dx, touch) => {
                    if (touch || this.editing) this.drag(dx);
                },
                ...(camera.turnsFreely && !intents ? { turn: (dx: number) => this.drag(dx) } : {}),
                pinch: (before, after) => this.pinch(before, after),
            },
            { tapSlopPx: INPUT.tapSlopPx, strayEndsTap: true },
        );
    }

    /** True when the controls carry the editor's pointer (`intents` given): the canvas captures each press. */
    get editsYard(): boolean {
        return this.editing;
    }

    // ─── keys ───

    /** A key the view has offered. True when it is a camera key (the caller stops it). */
    keyDown(event: KeyboardEvent): boolean {
        const command = this.routes.commandFor(event);
        if (!command) return false;
        if (command === 'zoomIn' || command === 'zoomOut' || (this.camera.turnsFreely && command !== 'recentre')) this.held.set(heldKey(event), command);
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
        this.gestures.release();
    }

    private holding(command: HeldCommand): boolean {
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

        const free = this.camera.turnsFreely ?? false;
        if (free && dtSec > 0) {
            const turn = this.turning('turnRight', pad) - this.turning('turnLeft', pad);
            if (turn !== 0) this.camera.swing?.(turn * INPUT.turnPerSec * dtSec);
        }

        for (const command of PRESS_COMMANDS) {
            if (free && command !== 'recentre') continue;
            const was = this.padWas.get(command) ?? false;
            // Hysteresis: a flick past `stickFlick` is in, and stays in until
            // it falls under `stickRest`, so a stick hovering at the line
            // cannot chatter into a run of turns.
            const down = travel(pad, this.routes.buttonsFor(command), 0) >= (was ? INPUT.stickRest : INPUT.stickFlick);
            if (down && !was) this.press(command);
            this.padWas.set(command, down);
        }
    }

    /** How hard a turn is held, 0..1, by its keys or its pad routes. */
    private turning(command: 'turnLeft' | 'turnRight', pad: Gamepad | null): number {
        return this.holding(command) ? 1 : travel(pad, this.routes.buttonsFor(command), INPUT.stickRest);
    }

    /** A drag along x: the camp follows the pointer, as the room does. */
    private drag(dxPx: number): void {
        this.camera.swing?.(-dxPx * INPUT.dragRadPerPx);
    }

    // ─── pointers ───

    pointerDown(event: Camp3dPointer): void {
        this.gestures.down(event);
    }

    pointerMove(event: Camp3dPointer): void {
        this.gestures.move(event);
    }

    pointerUp(event: Pick<Camp3dPointer, 'pointerId' | 'clientX' | 'clientY'>): void {
        this.gestures.up(event);
    }

    /** A mouse or pen went off the canvas: the editor's hover points at nothing now. */
    pointerLeave(event: Pick<Camp3dPointer, 'pointerType'>): void {
        this.gestures.leave(event);
    }

    /** The browser took the pointer (a scroll, a lost capture): it lets go, and no tap comes of it. */
    pointerCancel(event: Pick<Camp3dPointer, 'pointerId'>): void {
        this.gestures.cancel(event.pointerId);
    }

    /** Wheel pixels (down = away). */
    wheel(deltaPx: number): void {
        this.camera.wheel(deltaPx);
    }

    /**
     * Two fingers' span changed: spreading them brings the camera in, as on
     * every map app, by a fraction of the distance so a pinch feels alike
     * near and far.
     */
    private pinch(before: number, after: number): void {
        if (before === after) return;
        this.camera.zoom(this.camera.goal.dist * (before / after - 1));
        this.onPinch();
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
 * The camera's key gate while the editor works the yard (doc 77 §2.3): never
 * a key the player has bound to an editor action, a tab or a page turn, or
 * the report shortcut (`HOME_3D_EDITOR_KEYS`, the room's own list), never
 * typed text, and never while the view is not driving (a prompt or a pane
 * has the keys). Every other camera key passes, so the turns, zoom and
 * recentre stay the camera's: `Camp3dControls`' routes take only those.
 * The room's gate by another name, so the two editors can never disagree on
 * which keys are theirs.
 */
export function camp3dEditorKeyGate(
    bindings: { actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null },
    driving: () => boolean,
): Camp3dKeyGate {
    return home3dCameraKeyGate(bindings, driving);
}

/**
 * Forward a canvas's pointers and the window's keys to `Camp3dControls`;
 * returns the unbind. The canvas's context menu stays shut: the right
 * button faces the leader. Keys are heard on the window's capture phase, as the
 * room's are, so a camera key is stopped before Phaser's keyboard sees it —
 * and only after `gate` has said it is not the plot's (or, editing, the
 * editor's: `camp3dEditorKeyGate`). Carrying the editor's pointer, the
 * canvas captures each press, as the room's does, so a Free drag dragged
 * off the canvas still ends in its drop.
 */
export function bindCamp3dInput(canvas: HTMLCanvasElement, controls: Camp3dControls, gate: Camp3dKeyGate): () => void {
    const win = canvas.ownerDocument.defaultView ?? window;
    const down = (event: PointerEvent): void => {
        controls.pointerDown(event);
        if (!controls.editsYard) return;
        try {
            canvas.setPointerCapture?.(event.pointerId);
        } catch {
            // Not every environment can capture (jsdom); the gesture still works on the canvas.
        }
    };
    const move = (event: PointerEvent): void => controls.pointerMove(event);
    const up = (event: PointerEvent): void => controls.pointerUp(event);
    const cancel = (event: PointerEvent): void => controls.pointerCancel(event);
    const leave = (event: PointerEvent): void => controls.pointerLeave(event);
    // The held right button faces the leader; its menu would cover the camp mid-hold.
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
