import { LibGamepadButton } from '@singularity/ngx-ui';

/**
 * The player's input bindings — the one place a key or a pad button is named
 * for the home/plot surfaces.
 *
 * WHY THIS EXISTS: before it, every surface read raw key codes at the call
 * site (`case 'ArrowUp':`, `keydown-F`, `padButtonPressed(pad, 3)`), so a
 * player who remaps anything finds the screen answering to keys they did not
 * choose — and no store existed to remap INTO. Bindings are data now:
 * `InputBindingsService` owns the (persisted) map, call sites ask it what an
 * action's keys and buttons are and never spell one out themselves.
 *
 * Pad buttons are indices from `LibGamepadButton` (the W3C standard mapping),
 * never raw numbers, and every default sits on a button the on-screen virtual
 * pad actually renders (stick/d-pad, A B X Y, L R, START — see
 * `touch-controls.component.ts`), so a touch player can reach all of them.
 */

/**
 * Action ids. These double as `LibGamepadService.registerAction` names, so
 * they are prefixed by surface and can never collide with another overlay's
 * (the `PAD_ACTIONS` rule, doc 22 §5.5).
 */
export const INPUT_ACTIONS = {
    /** Editor: walk the palette rows / move the cursor on the cursor pane. */
    HOME_UP: 'home.up',
    HOME_DOWN: 'home.down',
    HOME_LEFT: 'home.left',
    HOME_RIGHT: 'home.right',
    /** Editor: take the pane's action — choose a row, place, or lift a placed piece to move it. */
    HOME_CONFIRM: 'home.confirm',
    /** Editor: back out — put the carried piece back, else leave the editor. */
    HOME_BACK: 'home.back',
    HOME_ROTATE: 'home.rotate',
    /**
     * Editor: send a piece back to the storeroom — the one in hand if it was
     * lifted off the floor, else the one under the cursor. Its own action
     * since Enter lifts instead of storing (a placed piece is moved far more
     * often than it is put away).
     */
    HOME_PUT_AWAY: 'home.put-away',
    /**
     * Editor: the next room (house → yard → …). There is no pane pair any
     * more: the editor's panes are tabs of the shared strip, so they cycle
     * on `DIALOG_TAB_PREV`/`NEXT` like every other tabbed surface.
     */
    HOME_ROOM_NEXT: 'home.room-next',
    HOME_UNDO: 'home.undo',
    HOME_DONE: 'home.done',
    /**
     * Editor: switch the room between the 2D editor and its 3D view, and
     * back (ticket #1583). Live only while `BALANCE.home3dEnabled` is.
     */
    HOME_VIEW_3D: 'home.view-3d',
    /**
     * Editor: open the Controls dialog at the home's sections (owner
     * playtest 2026-10-07: the controls "should be in an options menu and
     * not clog up the space for the UI"). The one place the editor's keys
     * are listed now; the editor itself shows a single "Controls" button.
     */
    HOME_CONTROLS: 'home.controls',
    /**
     * The home's 3D view: the camera (ticket #1583, step 3). Their own
     * actions, never the editor's keys, so one key never does two things
     * whichever control has focus (doc 56 §4): zoom in / out and recentre.
     * Nothing turns the camera (owner playtest 2026-10-27), so the look
     * left / right pair (`home3d.camera-left`/`-right`) is gone; a saved
     * remap of either is ignored on restore. Live only while
     * `BALANCE.home3dEnabled` is.
     */
    HOME_CAMERA_ZOOM_IN: 'home3d.camera-zoom-in',
    HOME_CAMERA_ZOOM_OUT: 'home3d.camera-zoom-out',
    HOME_CAMERA_RECENTRE: 'home3d.camera-recentre',
    /**
     * The camp's 3D view: the stage-set camera's stop turns (ticket #3303,
     * `StageSetCamera.turn`). The room's camera never turns; the camp's
     * leans round the set to one stop either side, so these are the camp's
     * own, beside the room's zoom and recentre it shares.
     */
    CAMP_CAMERA_TURN_LEFT: 'camp3d.camera-turn-left',
    CAMP_CAMERA_TURN_RIGHT: 'camp3d.camera-turn-right',
    /** Plot: open/close the editor (the overlay owns this, see §5.5). */
    HOME_EDITOR: 'home.editor',
    /** Plot: Chansey's resident form. */
    HOME_RESIDENTS: 'home.residents',
    /** Plot: talk / doors / "leave the house". */
    HOME_INTERACT: 'home.interact',
    /**
     * Dialogs: cycle the tab strip, from anywhere in the dialog
     * (`PmdTabStripComponent`). The shoulders, because the owner asked for
     * them by name — "pressing RB tabs to the right, and pressing LB tabs to
     * the left" (2026-09-21).
     */
    DIALOG_TAB_PREV: 'dialog.tab-prev',
    DIALOG_TAB_NEXT: 'dialog.tab-next',
    /**
     * Dialogs: turn the page of a windowed list or icon grid. The TRIGGERS,
     * because the shoulders above took their old home — see the note on the
     * defaults for why the triggers and not the d-pad.
     */
    DIALOG_PAGE_PREV: 'dialog.page-prev',
    DIALOG_PAGE_NEXT: 'dialog.page-next',
    /**
     * Dialogs: the focused grid cell's PRIMARY action — Withdraw at
     * Kangaskhan's, Buy/Sell at Kecleon's — without opening its menu
     * (`PmdHoverDetailDirective`, owner 2026-09-29).
     */
    DIALOG_DETAIL_PRIMARY: 'dialog.detail-primary',
    /** Dialogs: move focus from the cell into its preview card's actions. */
    DIALOG_DETAIL_ACTIONS: 'dialog.detail-actions',
    /** Fishing: the one configured strike during the lake's bite window. */
    FISHING_STRIKE: 'fishing.strike',
    /** Fishing: leave the lake view, from any phase. */
    FISHING_LEAVE: 'fishing.leave',
    /** Colosseum: open or close the kit panel (doc 64 §4). */
    COLOSSEUM_KIT: 'colosseum.kit',
    /** Colosseum: open or close the battle log. */
    COLOSSEUM_LOG: 'colosseum.log',
    /** Colosseum: switch the arena between its 2D and 3D views. */
    COLOSSEUM_VIEW_3D: 'colosseum.view-3d',
    /**
     * Colosseum: take control of a fighter at the next turn, or hand it back
     * to the AI (hop-in, doc 64 §3.6).
     */
    COLOSSEUM_CONTROL: 'colosseum.control',
    /** Colosseum: pause the bout playing, or resume it (owner 2026-10-27). */
    COLOSSEUM_PAUSE: 'colosseum.pause',
    /**
     * Colosseum: use a seed or an orb at the next turn boundary, or call the
     * request off before it comes (doc 64 §4.3 S5).
     */
    COLOSSEUM_ITEM: 'colosseum.item',
    /**
     * Anywhere: open "Send a report" (`IssueReportShortcutComponent`, mounted
     * once in the game shell). Live beside every surface, so it is checked
     * against every group — see `GLOBAL_ACTIONS`.
     */
    ISSUE_REPORT: 'issue.report',
    /**
     * Walking: HOLD to sprint — the district walker's run pace in town
     * (`BALANCE.walkerRunPxPerSecond`), PMD's run in a dungeon
     * (`BALANCE.dungeonRunSpeedMultiplier`). Polled every frame rather than
     * read off a keydown, so it goes through `HeldInputService`.
     */
    SPRINT: 'walk.sprint',
} as const;

export type InputAction = (typeof INPUT_ACTIONS)[keyof typeof INPUT_ACTIONS];

/**
 * The right stick's two sideways flicks, bound as pad "buttons" past the
 * standard mapping's last index (META, 16), so a binding, a conflict check
 * and the Controls dialog treat them as any other route. Only
 * `padRouteTravel` (`features/camp-3d/camp-3d-input.ts`) reads them; the
 * Controls dialog cannot capture one (it hears buttons), so a remap moves
 * the turn onto a real button and Reset puts the flick back.
 */
export const PAD_STICK = {
    RIGHT_LEFT: 32,
    RIGHT_RIGHT: 33,
} as const;

/** One action's routes: keyboard tokens (see `keyToken`) and pad indices. */
export interface InputBinding {
    readonly keys: readonly string[];
    readonly buttons: readonly number[];
}

export type InputBindingMap = Readonly<Record<InputAction, InputBinding>>;

/**
 * Ships-with bindings. Editor face buttons follow doc 22 §5.5 — A takes a
 * piece and places it, B backs out, X rotates, Y opens the editor and then
 * walks the rooms, START opens the editor's Controls (it was Done until
 * 2026-10-07; Done is B from an empty palette, and the named button). The
 * shoulders are the tab pair, as in
 * every tabbed dialog, so undo moved off RB onto SELECT (owner, 2026-09-23:
 * "Select/Back"). SELECT is the one editor default the touch deck does not
 * render; a finger's undo is the named Undo button in the editor's own
 * action bar, which is always on screen when the deck is.
 */
const DEFAULTS: Record<InputAction, InputBinding> = {
    [INPUT_ACTIONS.HOME_UP]: { keys: ['ArrowUp'], buttons: [LibGamepadButton.DPAD_UP] },
    [INPUT_ACTIONS.HOME_DOWN]: { keys: ['ArrowDown'], buttons: [LibGamepadButton.DPAD_DOWN] },
    [INPUT_ACTIONS.HOME_LEFT]: { keys: ['ArrowLeft'], buttons: [LibGamepadButton.DPAD_LEFT] },
    [INPUT_ACTIONS.HOME_RIGHT]: { keys: ['ArrowRight'], buttons: [LibGamepadButton.DPAD_RIGHT] },
    [INPUT_ACTIONS.HOME_CONFIRM]: { keys: ['Enter'], buttons: [LibGamepadButton.A] },
    [INPUT_ACTIONS.HOME_BACK]: { keys: ['Escape'], buttons: [LibGamepadButton.B] },
    [INPUT_ACTIONS.HOME_ROTATE]: { keys: ['r'], buttons: [LibGamepadButton.X] },
    // Delete is what a desktop editor stores a selection with. No pad
    // button: every face button, both shoulder pairs, SELECT, START and L3
    // already mean something in the editor and R3 is the 3D camera's
    // recentre — a pad reaches the action bar's named Put away button.
    [INPUT_ACTIONS.HOME_PUT_AWAY]: { keys: ['Delete'], buttons: [] },
    [INPUT_ACTIONS.HOME_ROOM_NEXT]: { keys: ['h'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.HOME_UNDO]: { keys: ['Backspace'], buttons: [LibGamepadButton.SELECT] },
    // No pad button since 2026-10-07: START is the editor's options button
    // now (HOME_CONTROLS), and a pad still leaves by B from an empty
    // palette — which is what Done does, since everything saves as it goes.
    [INPUT_ACTIONS.HOME_DONE]: { keys: [], buttons: [] },
    // ? is the help key the owner named; START is the pad's options button.
    // `actionFor` falls back to the unshifted token, so Shift+/ is '?' on
    // every layout that types one.
    [INPUT_ACTIONS.HOME_CONTROLS]: { keys: ['?'], buttons: [LibGamepadButton.START] },
    // J keeps V available to the global emote wheel. L3 because every face
    // button, both shoulder pairs, SELECT and START already mean something
    // in the editor, and the 3D view keeps
    // R3 for its camera's recentre. A finger has the button itself.
    [INPUT_ACTIONS.HOME_VIEW_3D]: { keys: ['j'], buttons: [LibGamepadButton.L3] },
    // The 3D camera: zoom and recentre, never a turn (owner playtest
    // 2026-10-27). Not R for recentre: R turns the piece in hand, and the
    // owner's rule (2026-10-06) is that a key never means two things
    // depending on where focus is. C is "centre". On the pad the zoom is the
    // triggers, shared with list paging by design — they zoom only while no
    // list has focus — and R3 recentres. A finger has the camera buttons,
    // one per command.
    [INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN]: { keys: ['='], buttons: [LibGamepadButton.RT] },
    [INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT]: { keys: ['-'], buttons: [LibGamepadButton.LT] },
    [INPUT_ACTIONS.HOME_CAMERA_RECENTRE]: { keys: ['c'], buttons: [LibGamepadButton.R3] },
    // The camp's stop turns: comma and full stop, the keys under < and >,
    // which nothing on the plot binds. On the pad, a flick of the RIGHT
    // stick (`PAD_STICK`): every button is already live on the plot — the
    // face buttons, L3/R3 and the triggers are its verbs and the camera's,
    // LB holds the emote ring and RB opens Quick Chat (neither a binding
    // here, both live outdoors), so a shoulder would turn the camera AND
    // open a wheel. The right stick is read by nothing in town. A finger
    // has the view's own Turn buttons.
    [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT]: { keys: [','], buttons: [PAD_STICK.RIGHT_LEFT] },
    [INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT]: { keys: ['.'], buttons: [PAD_STICK.RIGHT_RIGHT] },
    [INPUT_ACTIONS.HOME_EDITOR]: { keys: ['f'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.HOME_RESIDENTS]: { keys: ['g'], buttons: [LibGamepadButton.A] },
    [INPUT_ACTIONS.HOME_INTERACT]: { keys: ['e', ' '], buttons: [LibGamepadButton.X] },
    // Q/E is the PC convention for "the shoulders", and both are free in a
    // dialog: no dialog binds a bare letter. The home editor, the one surface
    // that does (r/h/f/g), uses the strip itself for its panes, so Q/E mean
    // the same thing there too.
    // The strip declines them on anything that takes typed text, so they are
    // still letters in a team-name field (`acceptsTypedText`).
    [INPUT_ACTIONS.DIALOG_TAB_PREV]: { keys: ['q'], buttons: [LibGamepadButton.LB] },
    [INPUT_ACTIONS.DIALOG_TAB_NEXT]: { keys: ['e'], buttons: [LibGamepadButton.RB] },
    // Paging moved OFF the shoulders when the tabs took them, and it could
    // not move onto the d-pad: `DialogService.forwardToArrowOwner` already
    // turns the d-pad into arrow keydowns for the focused grid, so a d-pad
    // page binding would make one press both move the cursor and turn the
    // page. The triggers are the free pair, and they are what the on-screen
    // touch deck's L/R pills actually send (`touch-controls.component.ts`),
    // so paging is reachable by finger for the first time. The grid ALSO
    // pages when the cursor is pushed past the edge of a page, which is the
    // d-pad answer the owner was asking for.
    // The pad half is read by `DialogPageInputService` off each button's
    // analog TRAVEL, not through LibGamepadService's `pressed` bit — a
    // trigger is the one analog pair here, and that bit chatters and can
    // fail to rise at all (owner playtest 2026-09-27).
    [INPUT_ACTIONS.DIALOG_PAGE_PREV]: { keys: ['PageUp'], buttons: [LibGamepadButton.LT] },
    [INPUT_ACTIONS.DIALOG_PAGE_NEXT]: { keys: ['PageDown'], buttons: [LibGamepadButton.RT] },
    // The two face buttons A and B leave free in a dialog. The letters are
    // the pairing the home surfaces already taught: F is Y there (the
    // editor) and R is X (rotate). Space was the obvious key and is not
    // free: on a focused cell it is the button's own activation, which
    // opens the cell's menu — taking it would make Space mean two things
    // on one control, and a screen reader user expects the native one.
    [INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY]: { keys: ['f'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.DIALOG_DETAIL_ACTIONS]: { keys: ['r'], buttons: [LibGamepadButton.X] },
    [INPUT_ACTIONS.FISHING_STRIKE]: { keys: [' ', 'e'], buttons: [LibGamepadButton.A] },
    [INPUT_ACTIONS.FISHING_LEAVE]: { keys: ['Escape'], buttons: [LibGamepadButton.B] },
    // The Colosseum's two panels: the face buttons A and B leave free (A
    // presses, B backs out), the same pairing the dialogs' detail actions
    // use. K and L are bound by nothing else live there.
    [INPUT_ACTIONS.COLOSSEUM_KIT]: { keys: ['k'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.COLOSSEUM_LOG]: { keys: ['l'], buttons: [LibGamepadButton.X] },
    // H for "hop in"; the right shoulder, which nothing in the arena holds
    // (the dialogs' tab paging owns it only inside a tabbed dialog).
    [INPUT_ACTIONS.COLOSSEUM_CONTROL]: { keys: ['h'], buttons: [LibGamepadButton.RB] },
    // P for "pause", and START, the pad's pause everywhere. The arena has
    // no Tab menu (`scene-registry.ts`), so START is free there. Escape
    // pauses too when it has nothing to close (`ColosseumHudComponent`).
    [INPUT_ACTIONS.COLOSSEUM_PAUSE]: { keys: ['p'], buttons: [LibGamepadButton.START] },
    // U for "use", and the left shoulder, RB's pair for control's pair. The
    // arena is not a world scene, so the emote wheel's LB hold is not live
    // there, and the dialogs' tab paging owns LB only inside a tabbed dialog.
    [INPUT_ACTIONS.COLOSSEUM_ITEM]: { keys: ['u'], buttons: [LibGamepadButton.LB] },
    // The home's 2D/3D toggle keys (J, L3), so one pair means "the other
    // view" wherever a 3D view exists.
    [INPUT_ACTIONS.COLOSSEUM_VIEW_3D]: { keys: ['j'], buttons: [LibGamepadButton.L3] },
    // F8 is bound by nothing else in the game or by the browser, and it is
    // not a key anyone types. SELECT is shared on purpose: chat's toggle,
    // home-editor undo and the rhythm game's exit keep it while they are
    // live, and the game shell tells the shortcut so (`padClaimed`). A
    // finger reports through the deck's own Report button instead.
    [INPUT_ACTIONS.ISSUE_REPORT]: { keys: ['F8'], buttons: [LibGamepadButton.SELECT] },
    // Shift is the PC convention (owner 2026-10-05: "should be able to
    // sprint with Shift"). B stays beside it because it was the dungeon's
    // run key before there was a binding, and pad B was already the run in
    // town and in a dungeon alike.
    [INPUT_ACTIONS.SPRINT]: { keys: ['Shift', 'b'], buttons: [LibGamepadButton.B] },
};

export const ALL_INPUT_ACTIONS: readonly InputAction[] = Object.values(INPUT_ACTIONS);

/** The editor overlay's own actions, in the order it resolves a key. */
export const HOME_EDITOR_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_RIGHT,
    INPUT_ACTIONS.HOME_CONFIRM,
    INPUT_ACTIONS.HOME_BACK,
    INPUT_ACTIONS.HOME_ROTATE,
    INPUT_ACTIONS.HOME_PUT_AWAY,
    INPUT_ACTIONS.HOME_ROOM_NEXT,
    INPUT_ACTIONS.HOME_UNDO,
    INPUT_ACTIONS.HOME_DONE,
    INPUT_ACTIONS.HOME_EDITOR,
    INPUT_ACTIONS.HOME_VIEW_3D,
    INPUT_ACTIONS.HOME_CONTROLS,
];

/** The home 3D view's camera, in the order its keyboard matcher resolves them. */
export const HOME_3D_CAMERA_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN,
    INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT,
    INPUT_ACTIONS.HOME_CAMERA_RECENTRE,
];

/**
 * The camp's 3D camera, in the order its keyboard matcher resolves them: its
 * own stop turns, then the room's zoom and recentre, which it shares.
 */
export const CAMP_3D_CAMERA_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT,
    INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT,
    ...HOME_3D_CAMERA_ACTIONS,
];

/**
 * The plot scene's house verbs (the Phaser half of doc 22 §5.5). The four
 * directions are here too because the scene owns the cursor while the editor
 * is CLOSED — visitors browsing a room, and the hand you point at a resident.
 * The overlay owns them the moment it opens, so the two never both move it.
 */
export const PLOT_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_VIEW_3D,
    INPUT_ACTIONS.HOME_INTERACT,
    INPUT_ACTIONS.HOME_RESIDENTS,
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_RIGHT,
];

/**
 * The tab strip's pair, in the order its keyboard matcher resolves them.
 * Every tabbed dialog shares these, so remapping once remaps all of them.
 */
export const DIALOG_TAB_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DIALOG_TAB_PREV,
    INPUT_ACTIONS.DIALOG_TAB_NEXT,
];

/** The windowed list/grid paging pair — the triggers and PageUp/PageDown. */
export const DIALOG_PAGE_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DIALOG_PAGE_PREV,
    INPUT_ACTIONS.DIALOG_PAGE_NEXT,
];

/** A grid preview card's two shortcuts — the primary action and "into the card". */
export const DIALOG_DETAIL_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY,
    INPUT_ACTIONS.DIALOG_DETAIL_ACTIONS,
];

/** The pond's pair, in the order its keyboard matcher resolves them. */
export const FISHING_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.FISHING_STRIKE,
    INPUT_ACTIONS.FISHING_LEAVE,
];

/** The Colosseum overlay's panels. */
export const COLOSSEUM_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.COLOSSEUM_KIT,
    INPUT_ACTIONS.COLOSSEUM_LOG,
    INPUT_ACTIONS.COLOSSEUM_CONTROL,
    INPUT_ACTIONS.COLOSSEUM_PAUSE,
    INPUT_ACTIONS.COLOSSEUM_ITEM,
];

/** The arena's view toggle: live beside the panels, handled by its own button. */
export const COLOSSEUM_VIEW_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.COLOSSEUM_VIEW_3D];

/**
 * Actions live on EVERY surface at once. Each is listed in its own Controls
 * section, and a remap is checked against every group, both ways: neither
 * a global action nor a surface's action may take a route the other holds.
 */
export const GLOBAL_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.ISSUE_REPORT];

/** The walker's own actions — live in every town, on the plot and in a dungeon. */
export const WALK_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.SPRINT];

/**
 * Actions that are HELD rather than pressed: read as "is a bound key down
 * right now" (`HeldInputService`), never off a keydown. The Controls dialog
 * captures them as one bare key, and takes a lone Shift as that key —
 * every other surface waits for the key a modifier modifies.
 */
export const HELD_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.SPRINT];

export type InputActionGroupId = 'walking' | 'homeEditor' | 'home3d' | 'camp3d' | 'plot' | 'dialogs' | 'fishing' | 'colosseum' | 'global';

/** One surface's actions — the ones that are live at the same time. */
export interface InputActionGroup {
    readonly id: InputActionGroupId;
    readonly actions: readonly InputAction[];
}

/**
 * The surfaces, as the Controls dialog lists them and as a remap is checked
 * for collisions: two actions in one group are live together, so they may
 * not share a key or a button. The tab and page pairs are one group because
 * every dialog that pages can also have a tab strip.
 *
 * An action may sit in more than one group (the four directions are the
 * editor's AND the plot's); it is checked against every group it is in.
 * `global` is the exception: its actions are live alongside all the others.
 */
export const INPUT_ACTION_GROUPS: readonly InputActionGroup[] = [
    // First, because it is the one every player uses everywhere.
    { id: 'walking', actions: WALK_ACTIONS },
    { id: 'homeEditor', actions: HOME_EDITOR_ACTIONS },
    // The plot is walked, so sprint is live beside its verbs and is checked
    // against them; the dialog lists it under Walking and notes it here.
    { id: 'plot', actions: [...PLOT_ACTIONS, ...WALK_ACTIONS] },
    {
        id: 'dialogs',
        actions: [...DIALOG_TAB_ACTIONS, ...DIALOG_PAGE_ACTIONS, ...DIALOG_DETAIL_ACTIONS],
    },
    // The 3D view's camera is live beside the docked editor and its pane
    // tabs and pages, so a remap is checked against all of them. After the
    // dialogs, so the tab and page rows stay theirs and are named here in a
    // note. The triggers are shared with paging on purpose (a shipped
    // overlap, so not a collision): they zoom only while no list has focus.
    {
        id: 'home3d',
        actions: [...HOME_3D_CAMERA_ACTIONS, ...HOME_EDITOR_ACTIONS, ...DIALOG_TAB_ACTIONS, ...DIALOG_PAGE_ACTIONS],
    },
    // The camp's 3D view (ticket #3303) is walked: its camera is live beside
    // the plot's verbs and the sprint, never beside the editor (the editor
    // closes the view). So a turn key is checked against those, and the
    // zoom and recentre it shares are named here in a note.
    { id: 'camp3d', actions: [...CAMP_3D_CAMERA_ACTIONS, ...PLOT_ACTIONS, ...WALK_ACTIONS] },
    { id: 'fishing', actions: FISHING_ACTIONS },
    { id: 'colosseum', actions: [...COLOSSEUM_ACTIONS, ...COLOSSEUM_VIEW_ACTIONS] },
    { id: 'global', actions: GLOBAL_ACTIONS },
];

/** One route a remap would add: a key token or a pad button. */
export type InputRoute = { readonly key: string } | { readonly button: number };

/** Who already answers to a route — see `findBindingConflict`. */
export interface InputBindingConflict {
    readonly action: InputAction;
    readonly group: InputActionGroupId;
}

function routeIn(binding: InputBinding, route: InputRoute): boolean {
    return 'key' in route
        ? binding.keys.includes(keyToken(route.key))
        : binding.buttons.includes(route.button);
}

/**
 * The action in one of `action`'s groups that already answers to `route`,
 * or null when the route is free.
 *
 * An overlap the SHIPPED map already has between the same two actions is not
 * a collision: Y opens the editor and then walks its rooms by design (doc 22
 * §5.5), and a player putting that back after a remap must not be refused.
 */
export function findBindingConflict(
    map: InputBindingMap,
    action: InputAction,
    route: InputRoute,
): InputBindingConflict | null {
    const global = GLOBAL_ACTIONS.includes(action);
    for (const group of INPUT_ACTION_GROUPS) {
        if (!global && !group.actions.includes(action)) continue;
        // A global action is live beside this group's, so they compete.
        const live = [...group.actions, ...GLOBAL_ACTIONS.filter(a => !group.actions.includes(a))];
        for (const other of live) {
            if (other === action || !routeIn(map[other], route)) continue;
            const shipped =
                routeIn(DEFAULT_INPUT_BINDINGS[other], route) &&
                routeIn(DEFAULT_INPUT_BINDINGS[action], route);
            if (shipped) continue;
            const owner = group.actions.includes(other) ? group.id : 'global';
            return { action: other, group: owner };
        }
    }
    return null;
}

/**
 * Canonical form of a key: lower case, space spelled out (`' '` is unreadable
 * in a settings row and unloggable), modifiers in a fixed order. Authored
 * defaults and stored remaps both pass through here, so `'ArrowUp'`,
 * `'arrowup'` and `'Shift+P'` cannot disagree.
 */
export function keyToken(raw: string): string {
    const parts = raw.split('+').map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
    const base = parts.pop() ?? '';
    const mods = new Set(parts);
    const name = base === '' || base === 'space' || base === 'spacebar' ? 'space' : base;
    return [
        mods.has('ctrl') ? 'ctrl' : null,
        mods.has('alt') ? 'alt' : null,
        mods.has('shift') ? 'shift' : null,
        name,
    ]
        .filter(Boolean)
        .join('+');
}

/** The token a real keypress produces, modifiers included. */
export function eventToken(event: KeyboardEvent): string {
    const base = event.key === ' ' ? 'space' : event.key.toLowerCase();
    return [
        event.ctrlKey || event.metaKey ? 'ctrl' : null,
        event.altKey ? 'alt' : null,
        event.shiftKey ? 'shift' : null,
        base,
    ]
        .filter(Boolean)
        .join('+');
}

/**
 * The same press with Shift dropped. Shift is the one modifier that also
 * arrives incidentally (an arrow pressed while a shift-run is held), so a
 * binding with no shifted claimant still answers to it; ctrl/alt/meta never
 * fall back, or `Ctrl+R` would rotate the room on its way to reloading.
 */
export function unshiftedToken(event: KeyboardEvent): string | null {
    if (event.ctrlKey || event.metaKey || event.altKey || !event.shiftKey) return null;
    return event.key === ' ' ? 'space' : event.key.toLowerCase();
}

/**
 * The bare token of the one key this event is about — no modifiers, since
 * a held binding is one key held, and Shift held for a sprint is not a
 * modifier of anything. `'Shift'` → `'shift'`, `'Control'` → `'ctrl'`,
 * `'B'` → `'b'`, `' '` → `'space'`: the same spelling `keyToken` gives the
 * authored default.
 */
export function heldKeyToken(event: KeyboardEvent): string {
    if (event.key === 'Control') return 'ctrl';
    return keyToken(event.key === ' ' ? 'space' : event.key);
}

/** Defaults, normalized once — the shape every consumer reads. */
export const DEFAULT_INPUT_BINDINGS: InputBindingMap = Object.freeze(
    Object.fromEntries(
        (Object.entries(DEFAULTS) as [InputAction, InputBinding][]).map(([action, binding]) => [
            action,
            Object.freeze({
                keys: Object.freeze(binding.keys.map(keyToken)),
                buttons: Object.freeze([...binding.buttons]),
            }),
        ]),
    ) as Record<InputAction, InputBinding>,
);
