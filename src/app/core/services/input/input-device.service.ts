import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../../../shared/config/balance.config';
import { type InputAction } from '../../../shared/config/input-bindings.config';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { InputBindingsService } from './input-bindings.service';
import { padFamilyOf, padGlyph, type PadFamily } from './pad-glyphs';
import { padButtonName, padNamesJoined } from '../../../shared/lib/controls-labels/controls-labels';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { NO_PAD_FRAMES, stepPadTouch, type PadFrames } from '../../../shared/lib/input/pad-touch';
import { TOUCH_DEVICE_QUERY } from '../touch-device/touch-device.service';

export type InputDevice = 'keyboard' | 'gamepad' | 'touch';

/** A caller's translator, for the spoken button names (`story.controls.pad.*`). */
export type PadTranslate = (key: string, params?: object) => string;

/**
 * The pad glyph tables live in `pad-glyphs.ts`; `padGlyph` is exported from
 * here too, where every caller has always imported it from.
 */
export { padGlyph, type PadFamily } from './pad-glyphs';

/**
 * The one shape a bound prompt is written in: `[E] Your Door`, or the bare
 * words when nothing is bound or the player is on touch (no shortcut).
 */
export function formatBoundPrompt(shortcut: string, label: string): string {
    return shortcut ? `[${shortcut}] ${label}` : label;
}

/**
 * Some pointer on this device can hover and point finely: a mouse, a
 * trackpad, a pen on a laptop. A touch-only phone has none, and a mouse
 * paired to a tablet adds one.
 */
const FINE_POINTER_QUERY = '(any-pointer: fine)';

/**
 * The touch deck letters its face buttons the Xbox way (A/B/X/Y,
 * `touch-controls.component.ts`), whatever hardware pad was used before,
 * so a prompt that names a deck button prints it in that family.
 */
export const TOUCH_DECK_FAMILY = 'xbox' satisfies PadFamily;

/**
 * A bound prompt's words without its binding (`[E] Your Door` → `Your
 * Door`), for a surface that draws the key as a glyph of its own (the 3D
 * views' `app-view-3d-label`). Text in any other shape comes back as it is.
 * The binding is the SHORTEST bracket run, so a key named `]` still splits.
 */
export function boundPromptLabel(text: string): string {
    const match = /^\[(.+?)\] ([\s\S]*)$/.exec(text);
    return match ? match[2] : text;
}

/**
 * Presentation only: never dispatches actions or captures/default-prevents input.
 * LibGamepadService still owns menus; gamepad-poll still owns gameplay. Their
 * virtual pad intentionally looks like hardware, so neither one's connection /
 * lastDevice flag can tell prompts which device the player actually used.
 * Observe raw hardware edges (including unregistered buttons and sticks), plus
 * DOM input, once app-wide. Touch-generated mouse events and the synthetic
 * keydowns used by pad-driven Aria menus must not switch prompts to keyboard.
 *
 * Touch first (operator, 2026-11-23: a phone's 3D camp said "[E] To Pokémon
 * Square" before any key was pressed). On a device whose primary pointer is
 * a finger (`TOUCH_DEVICE_QUERY`) the device starts as touch, and two things
 * that are not a keyboard player stay touch there:
 * - a `mouse` pointer event while the device has no fine pointer at all
 *   (`FINE_POINTER_QUERY`): an emulator's or a script's click, never a
 *   mouse, since pairing one adds a fine pointer and counts again;
 * - a key typed into a text field while on touch, and any key a soft
 *   keyboard or IME sends as `Unidentified` / 229 / mid-composition: the
 *   on-screen keyboard writing a chat line. A key pressed anywhere else is
 *   a hardware keyboard and switches, as on a desktop.
 *
 * A device can also BECOME touch-primary after boot (a 2-in-1 folded into
 * a tablet, DevTools' device emulation): the query turning true switches to
 * touch then, and the two rules above follow the query as it is now. The
 * touch deck's Auto setting reads this (`touchDeckShown`), so a screen that
 * became a touch screen shows its deck without waiting for a tap.
 */
@Injectable({ providedIn: 'root' })
export class InputDeviceService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly bindings = inject(InputBindingsService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly current = signal<InputDevice>('keyboard');
    readonly device = this.current.asReadonly();
    readonly isTouch = computed(() => this.device() === 'touch');
    /**
     * The device a prompt in the WORLD names its control for (`worldPrompt`):
     * `device`, except that a touch with the touch buttons hidden by their
     * shortcut reads as the keyboard. The deck's button is not on screen
     * then, and the player who hid it did so with a key.
     */
    readonly promptDevice = computed<InputDevice>(() =>
        this.device() === 'touch' && this.uiSettings.touchButtonsHidden() ? 'keyboard' : this.device(),
    );
    private beforePress: InputDevice = 'keyboard';
    private readonly family = signal<PadFamily>('xbox');
    /**
     * The printing of the hardware pad the player last pressed something on
     * (`padFamilyOf` its `Gamepad.id`), Xbox before any. It outlives a switch
     * to keys or touch, so a prompt is already right when the pad comes back.
     */
    readonly padFamily = this.family.asReadonly();
    private frames: PadFrames = NO_PAD_FRAMES;
    private started = false;
    private lastInput: number | null = null;
    private readonly inputListeners = new Set<(at: number) => void>();

    /**
     * When the player last touched anything (`performance.now()`, so a
     * changed wall clock cannot move it), or null before the first input.
     * Wider than the device switch on purpose: a typed chat line (soft
     * keyboard and IME keys too) and a stick HELD to walk count, because
     * the question here is "is somebody playing", not "which device".
     * Read by the active play timer (`PlaytimeService`).
     */
    lastInputAt(): number | null {
        return this.lastInput;
    }

    /** Milliseconds since `lastInputAt`; Infinity before the first input. */
    idleMs(): number {
        return this.lastInput === null ? Infinity : performance.now() - this.lastInput;
    }

    /**
     * `listener(at)` on every input `lastInputAt` records, with the same
     * time. A held button or stick calls it once a frame, so a listener
     * stays cheap. Returns the unsubscribe.
     */
    onInput(listener: (at: number) => void): () => void {
        this.inputListeners.add(listener);
        return () => this.inputListeners.delete(listener);
    }

    private stampInput(): void {
        const at = performance.now();
        this.lastInput = at;
        for (const listener of this.inputListeners) listener(at);
    }

    /**
     * The device in use before the key or pad press being handled, its held
     * modifiers included: the press itself has already switched `device` by
     * the time a shortcut hears it. On Auto that is whether the touch deck
     * was up when the player pressed (`TouchButtonsShortcutComponent`).
     */
    deviceBeforePress(): InputDevice {
        return this.beforePress;
    }

    /** Mounted by the app, including before Phaser/menu startup. */
    start(): void {
        const win = this.document.defaultView;
        if (this.started || !win) return;
        this.started = true;
        const matches = (query: string) => win.matchMedia?.(query)?.matches === true;
        const touchQuery = win.matchMedia?.(TOUCH_DEVICE_QUERY);
        const touchFirst = () => touchQuery?.matches === true;
        if (touchFirst()) this.use('touch');
        const becameTouch = (event: MediaQueryListEvent) => {
            if (event.matches) this.use('touch');
        };
        const key = (event: KeyboardEvent) => {
            if (!event.isTrusted) return;
            this.stampInput();
            if (startsPress(event)) this.beforePress = this.device();
            if (softKeyboardKey(event)) return;
            if (touchFirst() && this.device() === 'touch' && acceptsTypedText(event.target)) return;
            this.use('keyboard');
        };
        const pointer = (event: PointerEvent) => {
            if (event.isTrusted) this.stampInput();
            if (event.pointerType === 'touch' || event.pointerType === 'pen') this.use('touch');
            else if (event.pointerType === 'mouse' && !(touchFirst() && !matches(FINE_POINTER_QUERY))) this.use('keyboard');
        };
        const wheel = (event: WheelEvent) => {
            if (!event.isTrusted) return;
            this.stampInput();
            this.use('keyboard');
        };
        // Capture sees input even when an editor/dialog stops propagation.
        win.addEventListener('keydown', key, true);
        win.addEventListener('pointerdown', pointer, true);
        win.addEventListener('pointermove', pointer, true);
        win.addEventListener('wheel', wheel, { capture: true, passive: true });
        touchQuery?.addEventListener?.('change', becameTouch);
        let frame = 0;
        const poll = () => {
            this.observeGamepads(win.navigator.getGamepads?.() ?? []);
            frame = win.requestAnimationFrame(poll);
        };
        poll();
        this.destroyRef.onDestroy(() => {
            win.cancelAnimationFrame(frame);
            win.removeEventListener('keydown', key, true);
            win.removeEventListener('pointerdown', pointer, true);
            win.removeEventListener('pointermove', pointer, true);
            win.removeEventListener('wheel', wheel, true);
            touchQuery?.removeEventListener?.('change', becameTouch);
        });
    }

    use(device: InputDevice): void {
        this.current.set(device);
    }

    /**
     * Releases, idle connected pads and stick drift are not new input. For
     * `lastInputAt` a button HELD or a stick past the deadzone is, every
     * frame it lasts: walking with the stick is play, though only its first
     * frame switches the device. The touch rule is `pad-touch.ts`'s
     * `stepPadTouch`, the same step gameplay's active pad reads
     * (`gamepad-poll.ts`), so the two cannot drift apart.
     */
    observeGamepads(pads: readonly (Gamepad | null)[]): void {
        const step = stepPadTouch(this.frames, pads, BALANCE.inputDeviceDeadzone);
        this.frames = step.frames;
        if (step.touched) {
            this.family.set(padFamilyOf(step.touched.pad.id));
            this.beforePress = this.device();
            this.use('gamepad');
        }
        if (step.held) this.stampInput();
        if (step.frames.size === 0 && this.device() === 'gamepad') this.use('keyboard');
    }

    choose(keyboard: string, gamepad: string, touch = ''): string {
        return this.device() === 'touch' ? touch : this.device() === 'gamepad' ? gamepad : keyboard;
    }

    /** The key or pad button to press on `device` (the one in use by default); nothing on touch. */
    shortcut(keys: readonly string[], buttons: readonly number[], device: InputDevice = this.device()): string {
        if (device === 'touch') return '';
        if (device === 'gamepad') return buttons.map(button => this.padGlyph(button)).join('/');
        const names: Record<string, string> = {
            arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→',
            enter: 'Enter', escape: 'Esc', backspace: 'Backspace', space: 'Space',
            pageup: 'PgUp', pagedown: 'PgDn', delete: 'Del',
        };
        return keys[0]?.split('+').map(part => names[part] ?? part.toUpperCase()).join('+') ?? '';
    }

    /** A pad button as text, in the printing of the pad in use (`padFamily`). */
    padGlyph(button: number): string {
        return padGlyph(button, this.family());
    }

    /**
     * `shortcut` as a screen reader should say it: on a pad, each button's
     * NAME in the pad's own printing ("Cross button", "ZR button"), where
     * `shortcut` prints a glyph that is read out as a symbol. Keys and touch
     * read as `shortcut` does. `translate` is the caller's: this root
     * service is built in hosts and specs with no translation providers.
     */
    spokenShortcut(keys: readonly string[], buttons: readonly number[], translate: PadTranslate): string {
        if (this.device() !== 'gamepad') return this.shortcut(keys, buttons);
        return padNamesJoined(buttons.map(button => padButtonName(button, translate, this.family())), translate);
    }

    /** `binding` as a screen reader should say it (`spokenShortcut`). */
    spokenBinding(action: InputAction, translate: PadTranslate): string {
        return this.spokenShortcut(this.bindings.keysFor(action), this.bindings.buttonsFor(action), translate);
    }

    binding(action: InputAction): string {
        return this.shortcut(this.bindings.keysFor(action), this.bindings.buttonsFor(action));
    }

    prompt(label: string, keys: readonly string[], buttons: readonly number[]): string {
        return formatBoundPrompt(this.shortcut(keys, buttons), label);
    }

    boundPrompt(label: string, action: InputAction): string {
        return formatBoundPrompt(this.binding(action), label);
    }

    /**
     * A prompt hung in the WORLD (a walk-up `[E] To Pokémon Square`, a
     * stall, a For sale sign): `prompt`, except on touch. There a bare
     * label would leave a player with no idea what to press, since the
     * words are not a control, so it names the touch deck's button for it,
     * lettered as the deck letters it (`TOUCH_DECK_FAMILY`): `[Ⓧ] To
     * Pokémon Square`. A prompt ON a control (a button's own label) stays
     * `prompt` / `boundPrompt`, bare on touch, where the control is the
     * thing you press. With the buttons hidden by their shortcut there is
     * no such button, so it names the key (`promptDevice`).
     */
    worldPrompt(label: string, keys: readonly string[], buttons: readonly number[]): string {
        const device = this.promptDevice();
        if (device !== 'touch') return formatBoundPrompt(this.shortcut(keys, buttons, device), label);
        const button = buttons[0];
        return formatBoundPrompt(button === undefined ? '' : padGlyph(button, TOUCH_DECK_FAMILY), label);
    }

    /** `worldPrompt` for a bound action. */
    boundWorldPrompt(label: string, action: InputAction): string {
        return this.worldPrompt(label, this.bindings.keysFor(action), this.bindings.buttonsFor(action));
    }
}

/**
 * A key a soft keyboard or an IME sends: no key identity (Android's
 * on-screen keyboard reports `Unidentified`, keyCode 229) or part of a
 * composition. Text being written, never a keyboard player's command.
 */
function softKeyboardKey(event: KeyboardEvent): boolean {
    return event.isComposing || event.key === 'Unidentified' || event.keyCode === 229;
}

/**
 * Does this keydown begin a press, rather than repeat one or land on
 * modifiers already held? Shift, then X with Shift down, is one press that
 * began at Shift.
 */
function startsPress(event: KeyboardEvent): boolean {
    if (event.repeat) return false;
    const held: readonly (readonly [boolean, string])[] = [
        [event.shiftKey, 'Shift'],
        [event.ctrlKey, 'Control'],
        [event.altKey, 'Alt'],
        [event.metaKey, 'Meta'],
    ];
    return !held.some(([down, key]) => down && key !== event.key);
}
