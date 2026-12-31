import { LibGamepadButton } from '@singularity/ngx-ui';
import { FACE_IN_PLACE_KEYS } from './dungeon-grid/face-in-place-keys';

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
     * Editor: Free placement on or off (doc 73 §6) — fine nudges and 15°
     * turns for the piece in hand instead of whole tiles and quarter-turns.
     */
    HOME_FREE: 'home.free',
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
    /**
     * A camp or a room that can only be drawn in 2D: take focus to the
     * buttons of the notice that says so, and press
     * again to hand it back to the walk (`View3dFallbackNoticeComponent`). Tab
     * reaches them too, as the browser's own key; this is the pad's way
     * there, and the keyboard's straight one, as `DUNGEON_HUD_FOCUS` is
     * on a floor.
     */
    CAMP_HUD_FOCUS: 'camp3d.hud-focus',
    /** Plot: open/close the editor (the overlay owns this, see §5.5). */
    HOME_EDITOR: 'home.editor',
    /** Plot: Chansey's resident form. */
    HOME_RESIDENTS: 'home.residents',
    /** Plot, camp and house: choose the song that plays at home (owner 2026-12-29). */
    HOME_SONG: 'home.song',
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
    /**
     * The bag pages (the dungeon ground menu's Items, the town menu's Bag):
     * Sort, Explorers of Sky's (doc 85 §9 Q1, owner 2026-12-06). Orders the
     * stacks by category, then registry order (`sortBagRows`).
     */
    BAG_SORT: 'bag.sort',
    /** Fishing: the one configured strike during the lake's bite window. */
    FISHING_STRIKE: 'fishing.strike',
    /** Fishing: leave the lake view, from any phase. */
    FISHING_LEAVE: 'fishing.leave',
    /**
     * Fishing: cheer for the player who just landed a rare catch (doc 108
     * §4). Live only while the lake offers it, and only with
     * `BALANCE.sharedPier` on.
     */
    FISHING_CHEER: 'fishing.cheer',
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
     * Anywhere: mute every sound in the game, or turn it back on
     * (`MuteShortcutComponent`, mounted once in the game shell; owner
     * 2026-12-06). Global like the report, so see `GLOBAL_ACTIONS`.
     */
    AUDIO_MUTE: 'audio.mute',
    /**
     * Anywhere: show or hide the performance overlay, the frame rate and
     * what the 3D view draws (`PerformanceOverlayComponent`, mounted once in
     * the game shell; owner 2026-12-21). Global, so see `GLOBAL_ACTIONS`.
     */
    PERFORMANCE_OVERLAY: 'performance.overlay',
    /**
     * Anywhere, on a touch screen: hide the touch buttons, or show them again
     * (`TouchButtonsShortcutComponent`, mounted once in the game shell; owner
     * 2026-12-23). Global, so see `GLOBAL_ACTIONS`.
     */
    TOUCH_BUTTONS: 'touch.buttons',
    /**
     * Walking: HOLD to sprint — the district walker's run pace in town
     * (`BALANCE.walkerRunPxPerSecond`), PMD's run in a dungeon
     * (`BALANCE.dungeonRunSpeedMultiplier`). Polled every frame rather than
     * read off a keydown, so it goes through `HeldInputService`.
     */
    SPRINT: 'walk.sprint',
    /**
     * Dungeon HUD (doc 69 §6.2, ticket F4): cast the leader's move in slot
     * 1-4 from its move card, without the wheel.
     */
    DUNGEON_MOVE_1: 'dhud.move-1',
    DUNGEON_MOVE_2: 'dhud.move-2',
    DUNGEON_MOVE_3: 'dhud.move-3',
    DUNGEON_MOVE_4: 'dhud.move-4',
    /** Dungeon HUD: use the item in quick slot 1-8 on the leader. */
    DUNGEON_ITEM_1: 'dhud.item-1',
    DUNGEON_ITEM_2: 'dhud.item-2',
    DUNGEON_ITEM_3: 'dhud.item-3',
    DUNGEON_ITEM_4: 'dhud.item-4',
    DUNGEON_ITEM_5: 'dhud.item-5',
    DUNGEON_ITEM_6: 'dhud.item-6',
    DUNGEON_ITEM_7: 'dhud.item-7',
    DUNGEON_ITEM_8: 'dhud.item-8',
    /** Dungeon HUD: cycle the minimap small, large, hidden. */
    DUNGEON_MINIMAP: 'dhud.minimap',
    /** Dungeon HUD: fold or unfold the party cards, the log, the requests. */
    DUNGEON_FOLD_PARTY: 'dhud.fold-party',
    DUNGEON_FOLD_LOG: 'dhud.fold-log',
    DUNGEON_FOLD_REQUESTS: 'dhud.fold-requests',
    /**
     * Dungeon HUD: enter HUD focus mode, then cycle its panel groups (doc 69
     * §6.2). Gameplay keeps the keyboard until this is pressed.
     */
    DUNGEON_HUD_FOCUS: 'dhud.hud-focus',
    /**
     * Talk to the client or keeper the walk-up prompt names (owner
     * 2026-12-02), walking the last step to them if one is left.
     */
    DUNGEON_TALK: 'dhud.talk',
    /**
     * Put focus straight on the minimap's walk-to cursor (owner 2026-12-04),
     * as HUD focus mode would on reaching the map; again hands it back. The
     * arrows or the d-pad move the cursor, Enter, Space or Ⓐ walks there.
     */
    DUNGEON_MAP_WALK: 'dhud.map-walk',
    /**
     * Open the ground menu straight on the bag, as the bottom bar's Bag
     * button does (#6105); again, or on any other page, closes the menu.
     * The ground menu reads it, not the HUD overlay's matcher, so it is not
     * in `DUNGEON_ACTIONS` (see `DUNGEON_MENU_ACTIONS`).
     */
    DUNGEON_BAG: 'dhud.bag',
    /**
     * Wait a turn, and rest while it is held (`rest-hold.ts`, owner
     * 2026-12-30: listed and changeable like the others). HELD, and read by
     * the leader every frame, so it is in `HELD_ACTIONS` and not in
     * `DUNGEON_ACTIONS`. It ships as a chord (`REST_CHORD`).
     */
    DUNGEON_REST: 'dhud.rest',
} as const;

export type InputAction = (typeof INPUT_ACTIONS)[keyof typeof INPUT_ACTIONS];

/**
 * The right stick's two sideways flicks, bound as pad "buttons" past the
 * standard mapping's last index (META, 16), so a binding, a conflict check
 * and the Controls dialog treat them as any other route. Only
 * `padRouteTravel` (`features/home/view-3d/camp/camp-3d-input.ts`) reads them; the
 * Controls dialog cannot capture one (it hears buttons), so a remap moves
 * the turn onto a real button and Reset puts the flick back.
 */
export const PAD_STICK = {
    RIGHT_LEFT: 32,
    RIGHT_RIGHT: 33,
    /** The right stick pushed up (`CAMP_HUD_FOCUS`'s default: the notice stands at the top). */
    RIGHT_UP: 34,
    /** …and pulled down (`HOME_SONG`'s default). */
    RIGHT_DOWN: 35,
} as const;

/**
 * Rest's shipped route: Sprint held with the attack press (Shift+Space, pad
 * Ⓑ+Ⓐ). Spelled as one key token and one pad "button" of its own, past
 * `PAD_STICK`'s, rather than as the four controls it is made of: it follows
 * the player's Sprint wherever that is bound, as it did before it had a row.
 * No real key or button produces either, so a capture can only replace them
 * and Reset is what puts them back. `restRoutes` reads them, and
 * `keyRouteNames` / `padRouteNames` spell them out.
 */
export const REST_CHORD = { KEY: 'sprint-attack', BUTTON: 48 } as const;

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
    // G for "grid", the key a desktop editor toggles its snap with; nothing
    // in the editor or its 3D view binds it (the plot's Residents G is not
    // live while the editor is open). R3 is the one pad button the 2D
    // editor leaves free: every face button, both shoulder pairs, SELECT,
    // START and L3 already mean something there. In the 3D view R3 is the
    // camera's recentre and keeps it, so the docked editor stands its pad
    // route down there and a pad toggles by the HUD's Free button instead
    // (a shipped overlap, like the triggers' zoom and paging).
    [INPUT_ACTIONS.HOME_FREE]: { keys: ['g'], buttons: [LibGamepadButton.R3] },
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
    // F6, the browser's own "cycle the page's panes" key, as the dungeon's
    // HUD focus is. On the pad, the right stick pushed UP, toward the notice at
    // the top of the screen: every button is live on the walked camp (the
    // turns' note above), and R3, the dungeon's, is the camera's recentre
    // here. The stick's sideways flicks stay the turns. A remap moves it
    // onto a real button, and Reset puts the flick back.
    [INPUT_ACTIONS.CAMP_HUD_FOCUS]: { keys: ['F6'], buttons: [PAD_STICK.RIGHT_UP] },
    [INPUT_ACTIONS.HOME_EDITOR]: { keys: ['f'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.HOME_RESIDENTS]: { keys: ['g'], buttons: [LibGamepadButton.A] },
    // M for music: a bare M is only the dungeon's map elsewhere, and Ctrl+M
    // is the mute. On the pad the one flick of the right stick the camp's
    // turns and the notice leave free, since every button is live here.
    [INPUT_ACTIONS.HOME_SONG]: { keys: ['m'], buttons: [PAD_STICK.RIGHT_DOWN] },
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
    // S for "sort", and Y. Both are free on a bag page: the ground menu's
    // pad is A (pick), B (back), X and START (close), the d-pad and the
    // page triggers, and the town menu's is a subset of those; the walker
    // that owns S (and the face-in-place Y) is paused while either menu is
    // open. Neither bag list reads letters (no typeahead).
    [INPUT_ACTIONS.BAG_SORT]: { keys: ['s'], buttons: [LibGamepadButton.Y] },
    [INPUT_ACTIONS.FISHING_STRIKE]: { keys: [' ', 'e'], buttons: [LibGamepadButton.A] },
    [INPUT_ACTIONS.FISHING_LEAVE]: { keys: ['Escape'], buttons: [LibGamepadButton.B] },
    // H for "hooray", and Y, both free at the lake: the camera there has C,
    // comma, period, minus, equals, R3, the triggers and the right stick,
    // the emote wheel V and LB, the chat T, Y (the key) and /.
    [INPUT_ACTIONS.FISHING_CHEER]: { keys: ['h'], buttons: [LibGamepadButton.Y] },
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
    // The home's 3D view keys (J, L3), so one pair means "the 3D view"
    // wherever one exists.
    [INPUT_ACTIONS.COLOSSEUM_VIEW_3D]: { keys: ['j'], buttons: [LibGamepadButton.L3] },
    // F8 is bound by nothing else in the game or by the browser, and it is
    // not a key anyone types. SELECT is shared on purpose: chat's toggle,
    // home-editor undo and the rhythm game's exit keep it while they are
    // live, and the game shell tells the shortcut so (`padClaimed`). A
    // finger reports through the deck's own Report button instead.
    [INPUT_ACTIONS.ISSUE_REPORT]: { keys: ['F8'], buttons: [LibGamepadButton.SELECT] },
    // Ctrl+M, which is Cmd+M on a Mac too: `eventToken` reads Cmd as Ctrl
    // (owner 2026-12-06). Not a bare M, which is the dungeon minimap's
    // (DUNGEON_MINIMAP), and Ctrl never falls back to the bare key
    // (`unshiftedToken`), so the two cannot both answer one press. No pad
    // button: every button is something somewhere, and a global action
    // competes with all of them. A pad can bind one in Change controls; a
    // finger turns sound back on with the HUD dock's speaker button.
    [INPUT_ACTIONS.AUDIO_MUTE]: { keys: ['ctrl+m'], buttons: [] },
    // F for frame rate, with Ctrl (owner 2026-12-21) and Shift: Ctrl+F is the
    // browser's Find, and Ctrl+Shift+F is on none of Chrome's, Edge's or
    // Firefox's shortcut lists (2026-12-21), where most Ctrl+Shift letters
    // are taken. Not Ctrl+Alt: that is AltGr, which types letters on many
    // layouts. On a Mac the Control key: Firefox there has Cmd+Shift+F for
    // full screen. No pad button, for the mute's reason; a pad and a finger
    // have Settings → Video → Show performance.
    [INPUT_ACTIONS.PERFORMANCE_OVERLAY]: { keys: ['ctrl+shift+f'], buttons: [] },
    // X: one key a tablet's keyboard has without its Fn row, on every Latin
    // layout, and read by nothing else in the game, bound or not (checked
    // 2026-12-23: chat has T, Y and /, turning in place Z, C and R, the
    // emotes V, the floor's debug keys N, G and O). A letter, so it types in
    // a text field and never acts there. No pad button, for the mute's
    // reason; a player can bind one.
    [INPUT_ACTIONS.TOUCH_BUTTONS]: { keys: ['x'], buttons: [] },
    // Shift is the PC convention (owner 2026-10-05: "should be able to
    // sprint with Shift"), and the one key the game teaches (the tutorial
    // coach and the floor's run hint name Shift). Pad B is the run in town
    // and in a dungeon alike. The keyboard's B ran too, as the dungeon's run
    // key from before there was a binding, until the bag took it
    // (`DUNGEON_BAG` below, Discord QoL request 2026-12-18): a player can
    // put it back in Change controls once the bag lets go of it.
    [INPUT_ACTIONS.SPRINT]: { keys: ['Shift'], buttons: [LibGamepadButton.B] },
    // The dungeon HUD (doc 69 §6.2). Number keys cast the move cards; on a
    // pad the move wheel (LT hold) stays the way to cast, so no button. A
    // button bound here works (the HUD overlay registers the binding), on
    // anything but the floor's own buttons (`DUNGEON_FLOOR_PAD_BUTTONS`).
    // Digits are matched by their physical key (`eventToken` reads
    // `event.code` for them), so Shift+1 is quick item 1 on every layout,
    // not "!" on one and "1" on another.
    [INPUT_ACTIONS.DUNGEON_MOVE_1]: { keys: ['1'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_MOVE_2]: { keys: ['2'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_MOVE_3]: { keys: ['3'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_MOVE_4]: { keys: ['4'], buttons: [] },
    // Quick items: Shift+digit. A pad holds RT for the quick-item wheel.
    // Shift is also Sprint's hold, harmless here: an item use is a turn, and
    // nobody is walking while it resolves.
    [INPUT_ACTIONS.DUNGEON_ITEM_1]: { keys: ['shift+1'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_2]: { keys: ['shift+2'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_3]: { keys: ['shift+3'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_4]: { keys: ['shift+4'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_5]: { keys: ['shift+5'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_6]: { keys: ['shift+6'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_7]: { keys: ['shift+7'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_ITEM_8]: { keys: ['shift+8'], buttons: [] },
    // M for map. Doc 69 §6.2 proposed pad View (SELECT); it is not free in a
    // dungeon: SELECT already opens chat there (`chat-widget`) and is the
    // report shortcut, so one press would do three things. A pad reaches the
    // map button through HUD focus mode (R3), and can bind a button here.
    [INPUT_ACTIONS.DUNGEON_MINIMAP]: { keys: ['m'], buttons: [] },
    // P, L, J as doc 69 names them. The ?debug species picker that used to
    // sit on P in a dungeon moved to O with H5 (`dungeon.scene.ts`).
    [INPUT_ACTIONS.DUNGEON_FOLD_PARTY]: { keys: ['p'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_FOLD_LOG]: { keys: ['l'], buttons: [] },
    [INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS]: { keys: ['j'], buttons: [] },
    // F6 is the browser's own "cycle the page's panes" key, so it means the
    // same here; R3 is read by nothing in a dungeon.
    [INPUT_ACTIONS.DUNGEON_HUD_FOCUS]: { keys: ['F6'], buttons: [LibGamepadButton.R3] },
    // E, as every town's walk-up is. No pad button: every face button is
    // taken on a floor (Ⓐ attacks, Ⓑ runs, Ⓧ is the menu, Ⓨ aims), and the
    // pad already has Talk two ways: walking up beside a client or a keeper
    // starts them talking, and Ⓐ facing one talks instead of swinging at the
    // air (`DungeonPlayer.talkInstead`). A pad can still bind one here.
    [INPUT_ACTIONS.DUNGEON_TALK]: { keys: ['e'], buttons: [] },
    // Shift+M, beside M's map size (the modified key wins, `actionFor`). L3,
    // which nothing reads on a floor (R3 is HUD focus mode, its twin): the
    // pad's one press to the map's cursor, where the d-pad moves it.
    [INPUT_ACTIONS.DUNGEON_MAP_WALK]: { keys: ['shift+m'], buttons: [LibGamepadButton.L3] },
    // I for "inventory", the PC convention, and B for "bag", the key
    // players asked for by name (Discord QoL request 2026-12-18, owner
    // 2026-12-19: build as recommended). B was Sprint's second key, which
    // gave it up: Shift is the sprint key the game teaches, and pad B still
    // runs. Neither is bound by anything else on a floor or globally. No
    // pad button: every one already has a job on a floor
    // (Ⓐ attacks, Ⓑ runs, Ⓧ and START open the menu, Ⓨ aims, LT holds the
    // move wheel, RT the quick-item wheel, LB the emotes, RB Quick Chat,
    // SELECT chat and the report, L3 the map's cursor, R3 HUD focus mode),
    // and a pad already reaches the bag two ways: Ⓧ then Items, or R3 to
    // the bar's Bag. A button bound here in Change controls works (the
    // ground menu registers the binding, so a remap is live at once).
    [INPUT_ACTIONS.DUNGEON_BAG]: { keys: ['i', 'b'], buttons: [] },
    // Sprint held with the attack press, as the original games have it
    // (owner 2026-12-02). The touch deck always answers to its own Ⓑ+Ⓐ,
    // whatever a pad's button is changed to (`restRoutes`).
    [INPUT_ACTIONS.DUNGEON_REST]: { keys: [REST_CHORD.KEY], buttons: [REST_CHORD.BUTTON] },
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
    INPUT_ACTIONS.HOME_FREE,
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

/** The camp camera's stop turns, left first. */
export const CAMP_3D_TURN_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT,
    INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT,
];

/**
 * The camp's 3D camera, in the order its keyboard matcher resolves them: its
 * own stop turns, then the room's zoom and recentre, which it shares.
 */
export const CAMP_3D_CAMERA_ACTIONS: readonly InputAction[] = [
    ...CAMP_3D_TURN_ACTIONS,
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
    INPUT_ACTIONS.HOME_SONG,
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

/** The bag pages' own command: Sort (doc 85 §9 Q1). */
export const BAG_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.BAG_SORT];

/** The pond's own actions. */
export const FISHING_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.FISHING_STRIKE,
    INPUT_ACTIONS.FISHING_LEAVE,
    INPUT_ACTIONS.FISHING_CHEER,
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

/** The dungeon HUD's move-card keys, slot 1 first (doc 69 §3 [H]). */
export const DUNGEON_MOVE_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DUNGEON_MOVE_1,
    INPUT_ACTIONS.DUNGEON_MOVE_2,
    INPUT_ACTIONS.DUNGEON_MOVE_3,
    INPUT_ACTIONS.DUNGEON_MOVE_4,
];

/** The dungeon HUD's quick-item keys, slot 1 first (doc 69 §3 [I]). */
export const DUNGEON_ITEM_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DUNGEON_ITEM_1,
    INPUT_ACTIONS.DUNGEON_ITEM_2,
    INPUT_ACTIONS.DUNGEON_ITEM_3,
    INPUT_ACTIONS.DUNGEON_ITEM_4,
    INPUT_ACTIONS.DUNGEON_ITEM_5,
    INPUT_ACTIONS.DUNGEON_ITEM_6,
    INPUT_ACTIONS.DUNGEON_ITEM_7,
    INPUT_ACTIONS.DUNGEON_ITEM_8,
];

/** The dungeon HUD's view keys: map size, the three folds, focus mode. */
export const DUNGEON_VIEW_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.DUNGEON_MINIMAP,
    INPUT_ACTIONS.DUNGEON_FOLD_PARTY,
    INPUT_ACTIONS.DUNGEON_FOLD_LOG,
    INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS,
    INPUT_ACTIONS.DUNGEON_HUD_FOCUS,
    INPUT_ACTIONS.DUNGEON_TALK,
    INPUT_ACTIONS.DUNGEON_MAP_WALK,
];

/** Every dungeon HUD action, in the order its keyboard matcher resolves them. */
export const DUNGEON_ACTIONS: readonly InputAction[] = [
    ...DUNGEON_MOVE_ACTIONS,
    ...DUNGEON_ITEM_ACTIONS,
    ...DUNGEON_VIEW_ACTIONS,
];

/**
 * The ground menu's own direct key on a floor: the bag (#6105). Live beside
 * the HUD's keys, so it sits in the `dungeon` group and is checked against
 * them, but the HUD overlay's matcher never reads it: the menu does
 * (`DungeonGroundMenuComponent.onGlobalKeydown`), because it must also
 * answer while the menu is open, when the overlay's keys are not live.
 */
export const DUNGEON_MENU_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.DUNGEON_BAG];

/** The leader's own bindable action on a floor: Rest, polled by `DungeonPlayer`, never by the HUD's matcher. */
export const DUNGEON_LEADER_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.DUNGEON_REST];

/**
 * Actions live on EVERY surface at once. Each is listed in its own Controls
 * section, and a remap is checked against every group, both ways: neither
 * a global action nor a surface's action may take a route the other holds.
 */
export const GLOBAL_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.ISSUE_REPORT,
    INPUT_ACTIONS.AUDIO_MUTE,
    INPUT_ACTIONS.PERFORMANCE_OVERLAY,
    INPUT_ACTIONS.TOUCH_BUTTONS,
];

/** The walker's own actions — live in every town, on the plot and in a dungeon. */
export const WALK_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.SPRINT];

/**
 * Actions that are HELD rather than pressed: read as "is a bound key down
 * right now" (`HeldInputService`), never off a keydown. The Controls dialog
 * captures them as one bare key, and takes a lone Shift as that key —
 * every other surface waits for the key a modifier modifies.
 */
export const HELD_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.SPRINT, INPUT_ACTIONS.DUNGEON_REST];

export type InputActionGroupId =
    | 'walking'
    | 'dungeon'
    | 'homeEditor'
    | 'home3d'
    | 'camp3d'
    | 'plot'
    | 'dialogs'
    | 'bag'
    | 'fishing'
    | 'colosseum'
    | 'global';

/** One surface's actions — the ones that are live at the same time. */
export interface InputActionGroup {
    readonly id: InputActionGroupId;
    readonly actions: readonly InputAction[];
    /**
     * Actions of this group whose Controls rows a LATER group lists, where
     * they belong to the player's eye; this group names them in a note. By
     * default an action's rows go to the first group it is in.
     */
    readonly listedBelow?: readonly InputAction[];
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
    // A bag page (the ground menu's Items, the town menu's Bag) pages on
    // the dialogs' page pair, so Sort is checked against it. The page rows
    // stay the dialogs' and are named here in a note. The dungeon's bag
    // key is live on the ground menu's Items page too (it closes the menu),
    // so it may not take Sort's or a page key's route; its row is listed
    // under In a dungeon, and named here in a note.
    {
        id: 'bag',
        actions: [...BAG_ACTIONS, ...DIALOG_PAGE_ACTIONS, ...DUNGEON_MENU_ACTIONS],
        listedBelow: DUNGEON_MENU_ACTIONS,
    },
    // The 3D view's camera is live beside the docked editor and its pane
    // tabs and pages, so a remap is checked against all of them. After the
    // dialogs, so the tab and page rows stay theirs and are named here in a
    // note. The triggers are shared with paging on purpose (a shipped
    // overlap, so not a collision): they zoom only while no list has focus.
    // The camp's turns are live here too once the yard is edited over the
    // 3D camp (doc 77 §2.2, `Home3dOverlayService.campYard`), so a remap of
    // either side is checked against the other. Their rows stay the camp's,
    // where they are named, and this section notes them.
    {
        id: 'home3d',
        actions: [
            ...HOME_3D_CAMERA_ACTIONS,
            ...HOME_EDITOR_ACTIONS,
            ...DIALOG_TAB_ACTIONS,
            ...DIALOG_PAGE_ACTIONS,
            ...CAMP_3D_TURN_ACTIONS,
        ],
        listedBelow: CAMP_3D_TURN_ACTIONS,
    },
    // The camp's 3D view (ticket #3303) is walked: its camera is live beside
    // the plot's verbs and the sprint, so a turn key is checked against
    // those, and the zoom and recentre it shares are named here in a note.
    // The turns are ALSO live beside the docked editor when the yard is
    // drawn on the camp, which the `home3d` group checks; their rows are
    // listed here.
    { id: 'camp3d', actions: [...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS, ...PLOT_ACTIONS, ...WALK_ACTIONS] },
    { id: 'fishing', actions: FISHING_ACTIONS },
    { id: 'colosseum', actions: [...COLOSSEUM_ACTIONS, ...COLOSSEUM_VIEW_ACTIONS] },
    // A dungeon is walked, so Sprint is live beside the HUD keys and is
    // checked against them (doc 69 §6.2); the dialog lists it under Walking.
    // After the town surfaces, so a refusal there still names the town's own
    // action first.
    // The bag key is the ground menu's, not the overlay's, but live on the
    // same floor, so it is checked against the HUD's keys here.
    { id: 'dungeon', actions: [...DUNGEON_ACTIONS, ...DUNGEON_MENU_ACTIONS, ...DUNGEON_LEADER_ACTIONS, ...WALK_ACTIONS] },
    { id: 'global', actions: GLOBAL_ACTIONS },
];

/**
 * What a dungeon floor does with one of its fixed pad buttons, for the
 * Controls dialog's refusal (`story.controls.floorUse.*`).
 */
export type FloorPadUse =
    | 'attack'
    | 'menu'
    | 'aim'
    | 'moveWheel'
    | 'itemWheel'
    | 'emote'
    | 'quickChat'
    | 'chat'
    | 'walk';

/**
 * The pad buttons a dungeon floor uses OUTSIDE the binding map (#6105):
 * each is registered by its owner with a fixed index, so no binding moves
 * it, and a `dungeon`-group action bound to one would answer on the same
 * press as the floor's own use. `findBindingConflict` refuses them.
 *
 * B, L3 and R3 are not here, on purpose: their owners on a floor are
 * bindings (Sprint, `dhud.map-walk`, `dhud.hud-focus`), so the ordinary
 * collision check covers them, and a player who moves Sprint off B may give
 * B to a quick slot.
 */
export const DUNGEON_FLOOR_PAD_BUTTONS: readonly { readonly button: number; readonly use: FloorPadUse }[] = [
    // `DungeonPlayer`'s attack, and its talk when facing a client or keeper
    // (`talkInstead`); also the ground menu's and the wheels' confirm.
    { button: LibGamepadButton.A, use: 'attack' },
    // The ground menu's toggle (`DungeonGroundMenuComponent.registerPadActions`).
    { button: LibGamepadButton.X, use: 'menu' },
    { button: LibGamepadButton.START, use: 'menu' },
    // The aim hold (`DungeonPlayer`, face in place).
    { button: LibGamepadButton.Y, use: 'aim' },
    // The move wheel's hold (`DungeonMoveWheelComponent`).
    { button: LibGamepadButton.LT, use: 'moveWheel' },
    // The quick-item wheel's hold (`DungeonItemWheelComponent`).
    { button: LibGamepadButton.RT, use: 'itemWheel' },
    // The emote ring's hold (`EmoteWheelComponent`): live on a floor, since
    // the dungeon is in `WORLD_SCENES`.
    { button: LibGamepadButton.LB, use: 'emote' },
    // Quick Chat (`ChatWidgetComponent`).
    { button: LibGamepadButton.RB, use: 'quickChat' },
    // Opens chat (`ChatWidgetComponent`); also the report shortcut's default.
    { button: LibGamepadButton.SELECT, use: 'chat' },
    // The walk (`DungeonPlayer`'s pad read) and every menu's cursor.
    { button: LibGamepadButton.DPAD_UP, use: 'walk' },
    { button: LibGamepadButton.DPAD_DOWN, use: 'walk' },
    { button: LibGamepadButton.DPAD_LEFT, use: 'walk' },
    { button: LibGamepadButton.DPAD_RIGHT, use: 'walk' },
];

/** What a floor does with `button` outside the binding map, or null when it is free. */
export function floorPadUse(button: number): FloorPadUse | null {
    return DUNGEON_FLOOR_PAD_BUTTONS.find(entry => entry.button === button)?.use ?? null;
}

/**
 * The keys a floor reads outside the binding map, as `DUNGEON_FLOOR_PAD_BUTTONS`
 * lists its buttons. Refused to Rest alone: it is read as a key HELD, so on
 * one of these the leader would rest and walk, swing or turn at once.
 */
const DUNGEON_FLOOR_KEYS: Readonly<Partial<Record<FloorPadUse, readonly string[]>>> = {
    // `DungeonPlayer`'s space key, cursors and WASD, and its face-in-place hold.
    attack: ['space'],
    walk: ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'],
    aim: FACE_IN_PLACE_KEYS.map(key => key.toLowerCase()),
    // `DungeonMoveWheelComponent`, `EmoteWheelComponent`, `ChatWidgetComponent`.
    moveWheel: ['q'],
    emote: ['v'],
    chat: ['t', 'y', '/'],
};

/** What a floor does with the bare key `token` outside the binding map, or null when it is free. */
export function floorKeyUse(token: string): FloorPadUse | null {
    const uses = Object.entries(DUNGEON_FLOOR_KEYS) as [FloorPadUse, readonly string[]][];
    return uses.find(([, keys]) => keys.includes(token))?.[0] ?? null;
}

/** The dungeon group's actions: the ones a floor's fixed buttons are refused to. */
function dungeonGroupActions(): readonly InputAction[] {
    return INPUT_ACTION_GROUPS.find(group => group.id === 'dungeon')?.actions ?? [];
}

/**
 * The first of `action`'s bound buttons a floor uses itself, for a binding
 * saved before the refusal (#6105): it is kept, but gives way on a floor,
 * and the Controls dialog says so on its row. Null for an action outside the
 * dungeon group, or one with no such button. A shipped button never counts.
 */
export function floorPadClash(
    map: InputBindingMap,
    action: InputAction,
): { readonly button: number; readonly use: FloorPadUse } | null {
    if (!dungeonGroupActions().includes(action)) return null;
    for (const button of map[action].buttons) {
        const use = floorPadUse(button);
        if (use && !DEFAULT_INPUT_BINDINGS[action].buttons.includes(button)) return { button, use };
    }
    return null;
}

/** `buttons` without the ones a floor uses itself: what a floor's pad route may register. */
export function floorFreeButtons(buttons: readonly number[]): number[] {
    return buttons.filter(button => floorPadUse(button) === null);
}

/** One route a remap would add: a key token or a pad button. */
export type InputRoute = { readonly key: string } | { readonly button: number };

/** Who already answers to a route — see `findBindingConflict`. */
export type InputBindingConflict = InputActionConflict | FloorPadConflict;

/** Another action on the same surface answers to the route. */
export interface InputActionConflict {
    readonly action: InputAction;
    readonly group: InputActionGroupId;
}

/** A dungeon floor uses the pad button itself (`DUNGEON_FLOOR_PAD_BUTTONS`), or the key (`floorKeyUse`). */
export type FloorPadConflict = { readonly floor: FloorPadUse } & InputRoute;

function routeIn(map: InputBindingMap, action: InputAction, route: InputRoute): boolean {
    const binding = map[action];
    if (!('key' in route)) return binding.buttons.includes(route.button);
    const token = keyToken(route.key);
    if (binding.keys.includes(token)) return true;
    // Rest's chord is a press another action could be given: Shift+Space.
    return (
        binding.keys.includes(REST_CHORD.KEY) &&
        map[INPUT_ACTIONS.SPRINT].keys.some(sprint => keyToken(`${sprint}+space`) === token && token !== 'space')
    );
}

/**
 * The action in one of `action`'s groups that already answers to `route`,
 * or null when the route is free.
 *
 * An overlap the SHIPPED map already has between the same two actions is not
 * a collision: Y opens the editor and then walks its rooms by design (doc 22
 * §5.5), and a player putting that back after a remap must not be refused.
 *
 * A `dungeon`-group action is also refused a pad button the floor uses
 * outside the binding map (`DUNGEON_FLOOR_PAD_BUTTONS`): binding RT to a
 * quick slot would open the item wheel and use the slot on one press. Rest is
 * refused the floor's own keys the same way (`floorKeyUse`).
 *
 * `exists` says which actions there are at all: one whose feature is switched off
 * holds nothing, so no player is refused a key by an action they cannot see.
 */
export function findBindingConflict(
    map: InputBindingMap,
    action: InputAction,
    route: InputRoute,
    exists: (action: InputAction) => boolean = () => true,
): InputBindingConflict | null {
    if ('button' in route && dungeonGroupActions().includes(action)) {
        const floor = floorPadUse(route.button);
        if (floor && !DEFAULT_INPUT_BINDINGS[action].buttons.includes(route.button)) {
            return { floor, button: route.button };
        }
    }
    if ('key' in route && action === INPUT_ACTIONS.DUNGEON_REST) {
        const floor = floorKeyUse(keyToken(route.key));
        if (floor) return { floor, key: route.key };
    }
    const global = GLOBAL_ACTIONS.includes(action);
    for (const group of INPUT_ACTION_GROUPS) {
        if (!global && !group.actions.includes(action)) continue;
        // A global action is live beside this group's, so they compete.
        const live = [...group.actions, ...GLOBAL_ACTIONS.filter(a => !group.actions.includes(a))];
        for (const other of live) {
            if (other === action || !exists(other) || !routeIn(map, other, route)) continue;
            const shipped =
                routeIn(DEFAULT_INPUT_BINDINGS, other, route) &&
                routeIn(DEFAULT_INPUT_BINDINGS, action, route);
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
    const base = event.key === ' ' ? 'space' : (digitOf(event) ?? event.key.toLowerCase());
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
 * The digit a top-row or numpad digit key stands for, by its PHYSICAL key
 * (`event.code`), or null for any other key. Shift+1 types "!" on a US
 * layout and "1" on AZERTY (where the unshifted key types "&"), so reading
 * `event.key` would make the dungeon's Shift+1 quick item (doc 69 §6.2)
 * depend on the layout. A synthetic event with no `code` falls back to the
 * key as before.
 */
function digitOf(event: KeyboardEvent): string | null {
    const match = /^(?:Digit|Numpad)(\d)$/.exec(event.code ?? '');
    return match ? match[1] : null;
}

/**
 * The same press with Shift dropped. Shift is the one modifier that also
 * arrives incidentally (an arrow pressed while a shift-run is held), so a
 * binding with no shifted claimant still answers to it; ctrl/alt/meta never
 * fall back, or `Ctrl+R` would rotate the room on its way to reloading.
 */
export function unshiftedToken(event: KeyboardEvent): string | null {
    if (event.ctrlKey || event.metaKey || event.altKey || !event.shiftKey) return null;
    return event.key === ' ' ? 'space' : (digitOf(event) ?? event.key.toLowerCase());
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
