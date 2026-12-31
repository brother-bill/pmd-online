import { LibGamepadButton } from '@singularity/ngx-ui';
import { INPUT_ACTIONS, PAD_STICK, REST_CHORD } from '../../config/input-bindings.config';
import type { FloorPadUse, InputAction, InputActionGroupId, InputBindingMap } from '../../config/input-bindings.config';
import type { PadFamily } from '../../../core/services/input/pad-glyphs';

/**
 * The words the Controls dialog says for an action, a surface, a key and a
 * pad button. Words, not glyphs: a row reading "Ⓨ" tells a screen reader
 * nothing, so every route is spelled out, in the printing of the pad in hand
 * (`padButtonName`'s `family`), and the i18n packs own the spelling.
 *
 * Literal keys throughout rather than a template, so `i18n-keys.spec.ts`
 * sees each one, and `Record<InputAction, …>` makes a new action without a
 * name a type error instead of a raw key on screen.
 */

export const ACTION_LABEL_KEYS: Readonly<Record<InputAction, string>> = {
    [INPUT_ACTIONS.HOME_UP]: 'story.controls.action.homeUp',
    [INPUT_ACTIONS.HOME_DOWN]: 'story.controls.action.homeDown',
    [INPUT_ACTIONS.HOME_LEFT]: 'story.controls.action.homeLeft',
    [INPUT_ACTIONS.HOME_RIGHT]: 'story.controls.action.homeRight',
    [INPUT_ACTIONS.HOME_CONFIRM]: 'story.controls.action.homeSelectPlace',
    [INPUT_ACTIONS.HOME_BACK]: 'story.controls.action.homeBack',
    [INPUT_ACTIONS.HOME_ROTATE]: 'story.controls.action.homeRotate',
    [INPUT_ACTIONS.HOME_FREE]: 'story.controls.action.homeFree',
    [INPUT_ACTIONS.HOME_PUT_AWAY]: 'story.controls.action.homePutAway',
    [INPUT_ACTIONS.HOME_ROOM_NEXT]: 'story.controls.action.homeRoomNext',
    [INPUT_ACTIONS.HOME_UNDO]: 'story.controls.action.homeUndo',
    [INPUT_ACTIONS.HOME_DONE]: 'story.controls.action.homeDone',
    [INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN]: 'story.controls.action.homeCameraZoomIn',
    [INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT]: 'story.controls.action.homeCameraZoomOut',
    [INPUT_ACTIONS.HOME_CAMERA_RECENTRE]: 'story.controls.action.homeCameraRecentre',
    [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT]: 'story.controls.action.campCameraTurnLeft',
    [INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT]: 'story.controls.action.campCameraTurnRight',
    [INPUT_ACTIONS.CAMP_HUD_FOCUS]: 'story.controls.action.campHudFocus',
    [INPUT_ACTIONS.HOME_EDITOR]: 'story.controls.action.homeEditor',
    [INPUT_ACTIONS.HOME_VIEW_3D]: 'story.controls.action.homeView3d',
    [INPUT_ACTIONS.HOME_CONTROLS]: 'story.controls.action.homeControls',
    [INPUT_ACTIONS.HOME_RESIDENTS]: 'story.controls.action.homeResidents',
    [INPUT_ACTIONS.HOME_SONG]: 'story.controls.action.homeSong',
    [INPUT_ACTIONS.HOME_INTERACT]: 'story.controls.action.homeInteract',
    [INPUT_ACTIONS.DIALOG_TAB_PREV]: 'story.controls.action.dialogTabPrev',
    [INPUT_ACTIONS.DIALOG_TAB_NEXT]: 'story.controls.action.dialogTabNext',
    [INPUT_ACTIONS.DIALOG_PAGE_PREV]: 'story.controls.action.dialogPagePrev',
    [INPUT_ACTIONS.DIALOG_PAGE_NEXT]: 'story.controls.action.dialogPageNext',
    [INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY]: 'story.controls.action.dialogDetailPrimary',
    [INPUT_ACTIONS.DIALOG_DETAIL_ACTIONS]: 'story.controls.action.dialogDetailActions',
    [INPUT_ACTIONS.BAG_SORT]: 'story.controls.action.bagSort',
    [INPUT_ACTIONS.FISHING_STRIKE]: 'story.controls.action.fishingStrike',
    [INPUT_ACTIONS.FISHING_LEAVE]: 'story.controls.action.fishingLeave',
    [INPUT_ACTIONS.FISHING_CHEER]: 'story.controls.action.fishingCheer',
    [INPUT_ACTIONS.COLOSSEUM_KIT]: 'story.controls.action.colosseumKit',
    [INPUT_ACTIONS.COLOSSEUM_LOG]: 'story.controls.action.colosseumLog',
    [INPUT_ACTIONS.COLOSSEUM_CONTROL]: 'story.controls.action.colosseumControl',
    [INPUT_ACTIONS.COLOSSEUM_PAUSE]: 'story.controls.action.colosseumPause',
    [INPUT_ACTIONS.COLOSSEUM_ITEM]: 'story.controls.action.colosseumItem',
    [INPUT_ACTIONS.COLOSSEUM_VIEW_3D]: 'story.controls.action.colosseumView3d',
    [INPUT_ACTIONS.ISSUE_REPORT]: 'story.controls.action.issueReport',
    [INPUT_ACTIONS.AUDIO_MUTE]: 'story.controls.action.audioMute',
    [INPUT_ACTIONS.PERFORMANCE_OVERLAY]: 'story.controls.action.performanceOverlay',
    [INPUT_ACTIONS.TOUCH_BUTTONS]: 'story.controls.action.touchButtons',
    [INPUT_ACTIONS.SPRINT]: 'story.controls.action.sprint',
    [INPUT_ACTIONS.DUNGEON_MOVE_1]: 'story.controls.action.dungeonMove1',
    [INPUT_ACTIONS.DUNGEON_MOVE_2]: 'story.controls.action.dungeonMove2',
    [INPUT_ACTIONS.DUNGEON_MOVE_3]: 'story.controls.action.dungeonMove3',
    [INPUT_ACTIONS.DUNGEON_MOVE_4]: 'story.controls.action.dungeonMove4',
    [INPUT_ACTIONS.DUNGEON_ITEM_1]: 'story.controls.action.dungeonItem1',
    [INPUT_ACTIONS.DUNGEON_ITEM_2]: 'story.controls.action.dungeonItem2',
    [INPUT_ACTIONS.DUNGEON_ITEM_3]: 'story.controls.action.dungeonItem3',
    [INPUT_ACTIONS.DUNGEON_ITEM_4]: 'story.controls.action.dungeonItem4',
    [INPUT_ACTIONS.DUNGEON_ITEM_5]: 'story.controls.action.dungeonItem5',
    [INPUT_ACTIONS.DUNGEON_ITEM_6]: 'story.controls.action.dungeonItem6',
    [INPUT_ACTIONS.DUNGEON_ITEM_7]: 'story.controls.action.dungeonItem7',
    [INPUT_ACTIONS.DUNGEON_ITEM_8]: 'story.controls.action.dungeonItem8',
    [INPUT_ACTIONS.DUNGEON_MINIMAP]: 'story.controls.action.dungeonMinimap',
    [INPUT_ACTIONS.DUNGEON_FOLD_PARTY]: 'story.controls.action.dungeonFoldParty',
    [INPUT_ACTIONS.DUNGEON_FOLD_LOG]: 'story.controls.action.dungeonFoldLog',
    [INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS]: 'story.controls.action.dungeonFoldRequests',
    [INPUT_ACTIONS.DUNGEON_HUD_FOCUS]: 'story.controls.action.dungeonHudFocus',
    [INPUT_ACTIONS.DUNGEON_TALK]: 'story.controls.action.dungeonTalk',
    [INPUT_ACTIONS.DUNGEON_MAP_WALK]: 'story.controls.action.dungeonMapWalk',
    [INPUT_ACTIONS.DUNGEON_BAG]: 'story.controls.action.dungeonBag',
    [INPUT_ACTIONS.DUNGEON_REST]: 'story.controls.action.dungeonRest',
};

export const GROUP_LABEL_KEYS: Readonly<Record<InputActionGroupId, string>> = {
    walking: 'story.controls.group.walking',
    dungeon: 'story.controls.group.dungeon',
    homeEditor: 'story.controls.group.homeEditor',
    home3d: 'story.controls.group.home3d',
    camp3d: 'story.controls.group.camp3d',
    plot: 'story.controls.group.plot',
    dialogs: 'story.controls.group.dialogs',
    bag: 'story.controls.group.bag',
    fishing: 'story.controls.group.fishing',
    colosseum: 'story.controls.group.colosseum',
    global: 'story.controls.group.global',
};

/**
 * What a dungeon floor does with one of its fixed pad buttons
 * (`DUNGEON_FLOOR_PAD_BUTTONS`), as the Controls dialog's refusal names it:
 * "RT opens the quick-item wheel on a dungeon floor." `{{button}}` is the
 * button's name in the pad in hand's printing.
 */
export const FLOOR_USE_KEYS: Readonly<Record<FloorPadUse, string>> = {
    attack: 'story.controls.floorUse.attack',
    menu: 'story.controls.floorUse.menu',
    aim: 'story.controls.floorUse.aim',
    moveWheel: 'story.controls.floorUse.moveWheel',
    itemWheel: 'story.controls.floorUse.itemWheel',
    emote: 'story.controls.floorUse.emote',
    quickChat: 'story.controls.floorUse.quickChat',
    chat: 'story.controls.floorUse.chat',
    walk: 'story.controls.floorUse.walk',
};

/**
 * What a section says above its rows, where a surface has more to it than
 * its bindable keys: the home editor's loop in one sentence and its touch
 * route, and the 3D view's pointer and touch gestures (and, on a yard over
 * the camp, its turns). These used to be
 * printed on the editor itself (owner playtest 2026-10-07: "the home editor
 * is already overwhelming"); the editor's "Controls" button opens this
 * dialog at the section.
 */
export const GROUP_INTRO_KEYS: Readonly<Partial<Record<InputActionGroupId, readonly string[]>>> = {
    // Turn in place (`face-in-place.ts`, wiki comments 2026-12-09): the
    // dungeon's fixed hold, live on every town map too, so it has no row to
    // remap; this line is where a player finds it.
    walking: ['story.controls.intro.walkingTurn'],
    homeEditor: ['story.home.editor.how', 'story.controls.intro.homeTouch'],
    // The second line: the camp's turns, live beside the docked editor once
    // the yard is drawn on the 3D camp (doc 77 §2.3).
    home3d: ['story.controls.intro.home3d', 'story.controls.intro.home3dCampTurn'],
    camp3d: ['story.controls.intro.camp3d'],
    // The pointer's routes in a dungeon (#4540): click or tap to walk, the
    // right button held to turn (and the left one to attack that way), and
    // what stops a walk. Then Wait: its keys are its own row (owner
    // 2026-12-30), and this line says what it does and what ends a rest.
    // The minimap's walk (owner 2026-12-04): a click or a tap on the map, or
    // its cursor by keyboard and pad.
    dungeon: ['story.controls.intro.dungeon', 'story.controls.intro.dungeonWait', 'story.controls.intro.dungeonMap'],
};

/**
 * An intro line that reads differently while the player is on touch, by the
 * line it stands in for. Wait's names Space and a pad's Ⓐ, and a phone has
 * neither (player report 2026-12-27: nobody could find how to rest), so on
 * touch the same line names the deck's buttons: `{{sprint}}` and
 * `{{attack}}`, as the tutorial's wait tip has them.
 */
export const TOUCH_INTRO_KEYS: Readonly<Record<string, string>> = {
    'story.controls.intro.dungeonWait': 'story.controls.intro.dungeonWaitTouch',
};

/** Keys whose `keyToken` is not already readable as written. */
const KEY_NAME_KEYS: Readonly<Record<string, string>> = {
    arrowup: 'story.controls.key.arrowUp',
    arrowdown: 'story.controls.key.arrowDown',
    arrowleft: 'story.controls.key.arrowLeft',
    arrowright: 'story.controls.key.arrowRight',
    enter: 'story.controls.key.enter',
    escape: 'story.controls.key.escape',
    space: 'story.controls.key.space',
    backspace: 'story.controls.key.backspace',
    tab: 'story.controls.key.tab',
    pageup: 'story.controls.key.pageUp',
    pagedown: 'story.controls.key.pageDown',
    home: 'story.controls.key.home',
    end: 'story.controls.key.end',
    delete: 'story.controls.key.delete',
    insert: 'story.controls.key.insert',
    ctrl: 'story.controls.key.ctrl',
    alt: 'story.controls.key.alt',
    shift: 'story.controls.key.shift',
    // Punctuation a screen reader may skip, or read as a pause.
    ',': 'story.controls.key.comma',
    '.': 'story.controls.key.period',
};

const PAD_NAME_KEYS: Readonly<Record<number, string>> = {
    [LibGamepadButton.A]: 'story.controls.pad.a',
    [LibGamepadButton.B]: 'story.controls.pad.b',
    [LibGamepadButton.X]: 'story.controls.pad.x',
    [LibGamepadButton.Y]: 'story.controls.pad.y',
    [LibGamepadButton.LB]: 'story.controls.pad.lb',
    [LibGamepadButton.RB]: 'story.controls.pad.rb',
    [LibGamepadButton.LT]: 'story.controls.pad.lt',
    [LibGamepadButton.RT]: 'story.controls.pad.rt',
    [LibGamepadButton.SELECT]: 'story.controls.pad.select',
    [LibGamepadButton.START]: 'story.controls.pad.start',
    [LibGamepadButton.L3]: 'story.controls.pad.l3',
    [LibGamepadButton.R3]: 'story.controls.pad.r3',
    [LibGamepadButton.DPAD_UP]: 'story.controls.pad.dpadUp',
    [LibGamepadButton.DPAD_DOWN]: 'story.controls.pad.dpadDown',
    [LibGamepadButton.DPAD_LEFT]: 'story.controls.pad.dpadLeft',
    [LibGamepadButton.DPAD_RIGHT]: 'story.controls.pad.dpadRight',
};

/**
 * What a PlayStation or a Nintendo pad calls a button where its print is
 * not the Xbox one's (by W3C index, so by POSITION: a Nintendo pad's bottom
 * button, index 0, is its B). Anything not listed reads as `PAD_NAME_KEYS`.
 */
const FAMILY_PAD_NAME_KEYS: Readonly<Record<Exclude<PadFamily, 'xbox'>, Readonly<Record<number, string>>>> = {
    playstation: {
        [LibGamepadButton.A]: 'story.controls.pad.playstation.cross',
        [LibGamepadButton.B]: 'story.controls.pad.playstation.circle',
        [LibGamepadButton.X]: 'story.controls.pad.playstation.square',
        [LibGamepadButton.Y]: 'story.controls.pad.playstation.triangle',
        [LibGamepadButton.LB]: 'story.controls.pad.playstation.l1',
        [LibGamepadButton.RB]: 'story.controls.pad.playstation.r1',
        [LibGamepadButton.LT]: 'story.controls.pad.playstation.l2',
        [LibGamepadButton.RT]: 'story.controls.pad.playstation.r2',
        [LibGamepadButton.SELECT]: 'story.controls.pad.playstation.create',
        [LibGamepadButton.START]: 'story.controls.pad.playstation.options',
    },
    nintendo: {
        [LibGamepadButton.A]: 'story.controls.pad.b',
        [LibGamepadButton.B]: 'story.controls.pad.a',
        [LibGamepadButton.X]: 'story.controls.pad.y',
        [LibGamepadButton.Y]: 'story.controls.pad.x',
        [LibGamepadButton.LB]: 'story.controls.pad.nintendo.l',
        [LibGamepadButton.RB]: 'story.controls.pad.nintendo.r',
        [LibGamepadButton.LT]: 'story.controls.pad.nintendo.zl',
        [LibGamepadButton.RT]: 'story.controls.pad.nintendo.zr',
        [LibGamepadButton.SELECT]: 'story.controls.pad.nintendo.minus',
        [LibGamepadButton.START]: 'story.controls.pad.nintendo.plus',
    },
};

/**
 * Every button a player can bind: the standard mapping's A through the
 * d-pad. META (the pad's home/logo button) belongs to the OS on most
 * platforms and never reaches the page reliably.
 */
export const BINDABLE_PAD_BUTTONS: readonly number[] = Object.keys(PAD_NAME_KEYS).map(Number);

/**
 * The stick flicks a default may name (`PAD_STICK`): named like a button,
 * but never bindable — the dialog's capture hears buttons, not sticks.
 */
const STICK_NAME_KEYS: Readonly<Record<number, string>> = {
    [PAD_STICK.RIGHT_LEFT]: 'story.controls.pad.rightStickLeft',
    [PAD_STICK.RIGHT_RIGHT]: 'story.controls.pad.rightStickRight',
    [PAD_STICK.RIGHT_UP]: 'story.controls.pad.rightStickUp',
    [PAD_STICK.RIGHT_DOWN]: 'story.controls.pad.rightStickDown',
};

type Translate = (key: string, params?: object) => string;

/** `'shift+p'` → "Shift + P", `'arrowup'` → "Arrow Up", `'f5'` → "F5". */
export function keyName(token: string, t: Translate): string {
    return token
        .split('+')
        .map(part => {
            const named = KEY_NAME_KEYS[part];
            if (named) return t(named);
            if (part.length === 1 || /^f\d+$/.test(part)) return part.toUpperCase();
            return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join(' + ');
}

/**
 * A pad button's name, as the pad in hand prints it: pass
 * `InputDeviceService.padFamily()` ("Cross button" on a DualSense, "ZR
 * button" on a Switch pad). Without one it is named the Xbox way, which is
 * also how an unknown pad and the touch deck are named.
 */
export function padButtonName(button: number, t: Translate, family: PadFamily = 'xbox'): string {
    const named =
        (family === 'xbox' ? undefined : FAMILY_PAD_NAME_KEYS[family][button]) ??
        PAD_NAME_KEYS[button] ??
        STICK_NAME_KEYS[button];
    return named ? t(named) : t('story.controls.pad.other', { n: button + 1 });
}

/**
 * An action's keys in words, Rest's shipped chord (`REST_CHORD`) spelled out
 * with the Sprint key it goes with: "Shift + Space".
 */
export function keyRouteNames(map: InputBindingMap, action: InputAction, t: Translate): string[] {
    return map[action].keys.flatMap(key =>
        key === REST_CHORD.KEY
            ? map[INPUT_ACTIONS.SPRINT].keys.map(sprint => keyName(`${sprint}+space`, t))
            : [keyName(key, t)],
    );
}

/** An action's pad buttons in words, as `keyRouteNames`: "B button + A button". */
export function padRouteNames(map: InputBindingMap, action: InputAction, t: Translate, family: PadFamily = 'xbox'): string[] {
    const name = (button: number) => padButtonName(button, t, family);
    return map[action].buttons.flatMap(button =>
        button === REST_CHORD.BUTTON
            ? map[INPUT_ACTIONS.SPRINT].buttons.map(sprint => `${name(sprint)} + ${name(LibGamepadButton.A)}`)
            : [name(button)],
    );
}

/** Two routes to one action, said as one ("L1 button or R1 button"). */
export function padNamesJoined(names: readonly string[], t: Translate): string {
    return names.length === 0 ? '' : names.reduce((first, second) => t('story.controls.pad.or', { first, second }));
}
