/**
 * The guide's control tables, built from the game's own bindings and words
 * (#5123). Nothing here names a key or a button by hand:
 *
 * - The sections, their actions and the default keys and pad buttons are
 *   `INPUT_ACTION_GROUPS` and `DEFAULT_INPUT_BINDINGS`
 *   (`input-bindings.config.ts`), grouped as the in-game Controls dialog
 *   groups them: each action once, in the first section that lists it.
 * - Every name is the dialog's: `ACTION_LABEL_KEYS`, `GROUP_LABEL_KEYS`,
 *   `GROUP_INTRO_KEYS`, `keyName` and `padButtonName`
 *   (`controls-labels.ts`), read through the English pack.
 * - The basics table is the Settings screen's control reference
 *   (`story.settings.controls.ref.*`).
 *
 * The one table of facts kept here is {@link TOUCH_DECK}: which pad button
 * each control of the on-screen touch pad sends. `page.spec.ts` holds it to
 * `touch-controls.component.ts`.
 *
 * Load this module through `loadControls()` (`ngx-ui-shim.ts`), never with a
 * static import: the bindings import `@singularity/ngx-ui`, which only
 * resolves in plain Node with that hook in place.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { CAMP_3D_TERRAINS } from '../../../../src/app/shared/config/camp-3d-pilot.config.ts';
import {
    CAMP_3D_CAMERA_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    FIXED_ACTIONS,
    GLOBAL_ACTIONS,
    HOME_3D_CAMERA_ACTIONS,
    INPUT_ACTION_GROUPS,
    INPUT_ACTIONS,
    type InputAction,
    type InputActionGroup,
    type InputActionGroupId,
} from '../../../../src/app/shared/config/input-bindings.config.ts';
import {
    ACTION_LABEL_KEYS,
    GROUP_INTRO_KEYS,
    GROUP_LABEL_KEYS,
    keyName,
    padButtonName,
} from '../../../../src/app/shared/lib/controls-labels/controls-labels.ts';
import { APP_ROOT } from '../../core/site.ts';

/** The pad's button indices, for the spec: this module's import is the one the hook resolves. */
export { LibGamepadButton };

export type Translate = (key: string, params?: object) => string;

/** The English pack the game ships (`public/i18n/en.json`). */
export function englishPack(): Record<string, unknown> {
    return JSON.parse(readFileSync(join(APP_ROOT, 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;
}

/** The value at a dotted key of a pack, or undefined. */
export function lookup(pack: Record<string, unknown>, key: string): unknown {
    let value: unknown = pack;
    for (const part of key.split('.')) {
        value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
    }
    return value;
}

/**
 * A translator over a pack, as the game's: a dotted key, `{{name}}` params.
 * A key the pack lacks throws, so a renamed key fails the build instead of
 * printing a raw key on the page.
 */
export function translator(pack: Record<string, unknown> = englishPack()): Translate {
    return (key, params) => {
        const value = lookup(pack, key);
        if (typeof value !== 'string') throw new Error(`guide: no English text for "${key}"`);
        const values = (params ?? {}) as Record<string, unknown>;
        return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
    };
}

/** "none" → "None": a table cell starts with a capital. */
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What each control of the on-screen touch pad sends, by pad button, in the
 * words printed on it (`touch-controls.component.ts`): the four face
 * buttons, the L and R pills (the triggers), START, and the stick, which
 * also sends the d-pad to menus. LB, RB, Select and the stick presses have
 * no control there.
 */
export const TOUCH_DECK: Readonly<Record<number, string>> = {
    [LibGamepadButton.A]: 'A',
    [LibGamepadButton.B]: 'B',
    [LibGamepadButton.X]: 'X',
    [LibGamepadButton.Y]: 'Y',
    [LibGamepadButton.LT]: 'L',
    [LibGamepadButton.RT]: 'R',
    [LibGamepadButton.START]: 'START',
    [LibGamepadButton.DPAD_UP]: 'Stick up',
    [LibGamepadButton.DPAD_DOWN]: 'Stick down',
    [LibGamepadButton.DPAD_LEFT]: 'Stick left',
    [LibGamepadButton.DPAD_RIGHT]: 'Stick right',
};

/**
 * Actions a touch screen reaches by a control of their own rather than by
 * their pad button: the report is the pad's "!" button, which opens the
 * report rather than pressing Select. The quick mute has no touch control
 * (`mute-shortcut.component.ts`): a finger mutes with the Master slider in
 * Settings, and while the game is muted the HUD dock's speaker button turns
 * sound back on, both named in the game's own words. The performance panel's
 * is its switch in Settings. The touch buttons' is the small button a tap
 * offers while they are hidden (`touch-buttons-shortcut.component.ts`).
 */
export const TOUCH_OWN_CONTROL: Readonly<Partial<Record<InputAction, (t: Translate) => string>>> = {
    [INPUT_ACTIONS.ISSUE_REPORT]: () => '! (Report)',
    [INPUT_ACTIONS.AUDIO_MUTE]: t =>
        `${t('story.settings.audio.master')} slider in ${t('common_settings')}, or the ${t('story.settings.audio.mute.indicator')} button while muted`,
    [INPUT_ACTIONS.PERFORMANCE_OVERLAY]: t => t('story.settings.controls.ref.performance.touch'),
    [INPUT_ACTIONS.TOUCH_BUTTONS]: t => `While they are hidden, tap the screen, then ${t('story.settings.controls.touchButtons.show')}`,
};

/** An action with no touch pad control: its button or panel on screen takes the tap. */
export const TOUCH_ON_SCREEN = 'Tap it on screen';

/**
 * The actions the Controls dialog offers a player (its `offered`): the 3D
 * rows only while the 3D views are on, the camp's turns only while a camp
 * is drawn in 3D.
 */
export function offered(action: InputAction): boolean {
    if (CAMP_3D_CAMERA_ACTIONS.includes(action) && !HOME_3D_CAMERA_ACTIONS.includes(action)) {
        return BALANCE.home3dEnabled && CAMP_3D_TERRAINS.length > 0;
    }
    return (action !== INPUT_ACTIONS.HOME_VIEW_3D && !HOME_3D_CAMERA_ACTIONS.includes(action)) || BALANCE.home3dEnabled;
}

/** Each group's own rows: what no earlier group lists, minus what a later one lists (`listedBelow`). */
export function sectionActions(groups: readonly InputActionGroup[] = INPUT_ACTION_GROUPS): { group: InputActionGroup; actions: InputAction[] }[] {
    const listsHere = (group: InputActionGroup, action: InputAction) =>
        group.actions.includes(action) && !(group.listedBelow ?? []).includes(action);
    return groups
        .map((group, index) => ({
            group,
            actions: group.actions.filter(
                action =>
                    offered(action) &&
                    !FIXED_ACTIONS.includes(action) &&
                    !groups.slice(0, index).some(earlier => listsHere(earlier, action)) &&
                    !(group.listedBelow ?? []).includes(action),
            ),
        }))
        .filter(section => section.actions.length > 0);
}

export interface ControlRow {
    action: InputAction;
    /** The action, as the Controls dialog names it. */
    label: string;
    keyboard: string;
    controller: string;
    touch: string;
}

export interface ControlSection {
    id: InputActionGroupId;
    heading: string;
    /** The dialog's lines above the section, where it has any. */
    intro: string[];
    rows: ControlRow[];
}

/** The keyboard cell: every default key, named as the dialog names it. */
export function keyboardText(action: InputAction, t: Translate): string {
    const keys = DEFAULT_INPUT_BINDINGS[action].keys;
    return keys.length === 0 ? capitalized(t('story.controls.none')) : keys.map(key => keyName(key, t)).join(', ');
}

/** The controller cell: every default pad button, named the Xbox way (as the dialog does without a pad in hand). */
export function controllerText(action: InputAction, t: Translate): string {
    const buttons = DEFAULT_INPUT_BINDINGS[action].buttons;
    return buttons.length === 0 ? capitalized(t('story.controls.none')) : buttons.map(button => padButtonName(button, t)).join(', ');
}

/** The touch cell: the action's own touch control, else the touch pad's control for it, else a tap on its own on-screen control. */
export function touchText(action: InputAction, t: Translate = translator()): string {
    const own = TOUCH_OWN_CONTROL[action];
    if (own) return own(t);
    const controls = DEFAULT_INPUT_BINDINGS[action].buttons.flatMap(button => TOUCH_DECK[button] ?? []);
    return controls.length > 0 ? controls.join(', ') : TOUCH_ON_SCREEN;
}

/** Every section of the Controls dialog, with its rows at the shipped defaults. */
export function controlSections(t: Translate = translator()): ControlSection[] {
    return sectionActions().map(({ group, actions }) => ({
        id: group.id,
        heading: t(GROUP_LABEL_KEYS[group.id]),
        intro: (GROUP_INTRO_KEYS[group.id] ?? []).map(key => t(key)),
        rows: actions.map(action => ({
            action,
            label: t(ACTION_LABEL_KEYS[action]),
            keyboard: keyboardText(action, t),
            controller: controllerText(action, t),
            touch: touchText(action, t),
        })),
    }));
}

/**
 * What a Mac's keyboard calls the key that stands in for Ctrl: a press with
 * Cmd held reads as Ctrl (`eventToken` takes `ctrlKey || metaKey`).
 */
export const MAC_CTRL = 'Cmd';

/** The quick mute, for the guide's Settings section: its name, its default keys, and the words of the controls around it. */
export interface MuteShortcut {
    /** The action, as the Controls dialog names it. */
    label: string;
    /** Every default key, named as the dialog names it, joined with "or". */
    keys: string;
    /** The same keys with Cmd for Ctrl, or null when no default key holds Ctrl. */
    macKeys: string | null;
}

/** The quick mute (`INPUT_ACTIONS.AUDIO_MUTE`, one of `GLOBAL_ACTIONS`) at its shipped default. */
export function muteShortcut(t: Translate = translator()): MuteShortcut {
    const action = INPUT_ACTIONS.AUDIO_MUTE;
    if (!GLOBAL_ACTIONS.includes(action)) throw new Error('guide: the quick mute is no longer a global action');
    const keys = DEFAULT_INPUT_BINDINGS[action].keys;
    if (keys.length === 0) throw new Error('guide: the quick mute has no default key');
    const named = (list: readonly string[]) => list.map(key => keyName(key, t)).join(' or ');
    const onMac = keys.map(key => key.split('+').map(part => (part === 'ctrl' ? MAC_CTRL.toLowerCase() : part)).join('+'));
    return {
        label: t(ACTION_LABEL_KEYS[action]),
        keys: named(keys),
        macKeys: keys.some(key => key.split('+').includes('ctrl')) ? named(onMac) : null,
    };
}

export interface BasicRow {
    label: string;
    keyboard: string;
    controller: string;
    touch: string;
}

/** The circled letters the reference prints for face buttons, as plain letters a screen reader says. */
const CIRCLED: Readonly<Record<string, string>> = { 'Ⓐ': 'A', 'Ⓑ': 'B', 'Ⓧ': 'X', 'Ⓨ': 'Y' };
export const plainLetters = (text: string) => text.replace(/[ⒶⒷⓍⓎ]/g, glyph => CIRCLED[glyph] ?? glyph);

/**
 * The Settings screen's control reference (`story.settings.controls.ref`),
 * row by row in the pack's order: moving, attacking, quick moves, the menu
 * and the rest, which the bindings do not cover.
 */
export function basicRows(pack: Record<string, unknown> = englishPack()): BasicRow[] {
    const t = translator(pack);
    const none = capitalized(t('story.controls.none'));
    const ref = lookup(pack, 'story.settings.controls.ref');
    if (!ref || typeof ref !== 'object') throw new Error('guide: no control reference in the English pack');
    return Object.values(ref as Record<string, Record<string, string | undefined>>).map(row => ({
        label: row['label'] ?? '',
        keyboard: row['keyboard'] ? plainLetters(row['keyboard']) : none,
        controller: row['gamepad'] ? plainLetters(row['gamepad']) : none,
        touch: row['touch'] ? plainLetters(row['touch']) : none,
    }));
}

export interface PadNameRow {
    xbox: string;
    playstation: string;
    nintendo: string;
}

/** The buttons whose print differs by pad, in the dialog's own words for each family. */
const FAMILY_BUTTONS = [
    LibGamepadButton.A,
    LibGamepadButton.B,
    LibGamepadButton.X,
    LibGamepadButton.Y,
    LibGamepadButton.LB,
    LibGamepadButton.RB,
    LibGamepadButton.LT,
    LibGamepadButton.RT,
    LibGamepadButton.SELECT,
    LibGamepadButton.START,
] as const;

/** What each pad family calls the buttons the tables name the Xbox way (by position, as the game reads them). */
export function padNameRows(t: Translate = translator()): PadNameRow[] {
    return FAMILY_BUTTONS.map(button => ({
        xbox: padButtonName(button, t, 'xbox'),
        playstation: padButtonName(button, t, 'playstation'),
        nintendo: padButtonName(button, t, 'nintendo'),
    }));
}
