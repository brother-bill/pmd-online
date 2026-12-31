import type { DungeonActionService } from '../../services/dungeon-action.service';
import type { EntityAction } from './entity-types';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import { PadPressEdge } from '../../../../shared/lib/input/pad-press-edge';
import { isChordedPress } from '../../../../shared/lib/input/chorded-press';
import { bufferedActionLabel } from './buffered-action';

/**
 * Any other input cancels a buffered action (owner 2026-12-06, Discord pass
 * dec7): "if I buffer an ability or move in a dungeon while it is not my
 * turn, ANY other input must cancel it, even when I did not move or act and
 * am just waiting."
 *
 * A buffered action (`DungeonActionService.buffered`) is a menu pick or a
 * cast made while no prompt was open; it runs when the next one opens. Until
 * this, only Esc, pad Ⓑ and the HUD chip took it back, and every other
 * press while it waited did nothing at all: a direction key, the Wait
 * chord, the attack button and a click on the field are all ignored while
 * the turn is locked. Now each of them cancels it.
 *
 * What counts, while an action is buffered:
 *  - a key going down, except an auto-repeat, a lone modifier other than
 *    Shift (Shift is the Sprint key, and half the Wait chord), a chord with
 *    Ctrl, Alt or Meta (the browser's and the system's shortcuts), an IME
 *    composition, and anything typed into a text field (the chat box);
 *  - a pointer going down anywhere on the page (the field, the HUD, the
 *    touch deck), except on a text field; a second mouse button pressed
 *    while one is held is a press too (`isChordedPress`);
 *  - a pad button going down, or a stick pushed (`PadPressEdge`), the touch
 *    deck's virtual pad included. What was already held when the action
 *    parked is not a press: the Ⓐ that picked a menu row is still down then.
 *
 * Focus and blur, pointer moves and the mouse wheel are not inputs here.
 *
 * Only an action that was ALREADY buffered at the last frame can be
 * canceled (`armedFor`). That keeps the press that parked it (a menu row's
 * Enter, a cast's click) from canceling it on its way up to the window, and
 * a newer pick replaces the old one rather than canceling it: the slot no
 * longer holds the action this was armed for, so the press that made the
 * pick is left alone.
 *
 * The input that cancels does nothing else it would not have done anyway:
 * the turn is locked, so a step or a swing is still ignored, and a press on
 * the field is kept from planning a click walk (`onPressCancel`). A key that
 * stays held past the next prompt is read by the walker then, as any held
 * key is.
 *
 * Every player cancel, this one or Esc, pad Ⓑ and the chip, is said in the
 * combat log with the line a halted buffer already uses (`onCancelled`,
 * `bufferedCancelLine`).
 *
 * Lifetime: one per scene visit, as `DungeonPointerWalk`. `install` adds the
 * window listeners, `tick` runs once a frame, `dispose` takes them off.
 */

/** Keys that are no player's input on their own: lone modifiers and lock keys (Shift is not one). */
const NOT_INPUT_KEYS: ReadonlySet<string> = new Set([
    'Control',
    'Alt',
    'AltGraph',
    'Meta',
    'OS',
    'Super',
    'Hyper',
    'Fn',
    'FnLock',
    'CapsLock',
    'NumLock',
    'ScrollLock',
    'Symbol',
    'SymbolLock',
    'Process',
    'Dead',
    'Unidentified',
]);

/** Input types a player types words into. */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
    '',
    'text',
    'search',
    'email',
    'url',
    'tel',
    'password',
    'number',
]);

/** Is `target` a place the player types words (a text input, a textarea, editable content)? */
export function isTextEntry(target: EventTarget | null): boolean {
    const element = target as Partial<HTMLElement> | null;
    if (!element || typeof element.closest !== 'function') return false;
    if (element.closest('textarea, [contenteditable]:not([contenteditable="false"])')) return true;
    const input = element.closest('input');
    return !!input && TEXT_INPUT_TYPES.has((input.getAttribute('type') ?? '').toLowerCase());
}

/** Does this keydown cancel a buffered action? */
export function keyCancelsBuffered(event: KeyboardEvent): boolean {
    if (event.repeat || event.isComposing) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    if (NOT_INPUT_KEYS.has(event.key)) return false;
    return !isTextEntry(event.target);
}

/** Does this pointerdown cancel a buffered action? */
export function pressCancelsBuffered(event: Event): boolean {
    return !isTextEntry(event.target);
}

/** The combat log's line for a buffered action the player took back. */
export function bufferedCancelLine(action: EntityAction): LogLine {
    return { key: 'dungeon.log.buffer.dropped-halt', params: { action: bufferedActionLabel(action) } };
}

export interface BufferedActionCancelOptions {
    /** Where keys and presses are heard. Default `window`. */
    readonly domTarget?: EventTarget;
    /** The pad to watch for a press. Default `activeGamepad`. */
    readonly readPad?: () => Gamepad | null;
    /**
     * A pointer press canceled the action. Called in the capture phase,
     * before anything below the window hears the press, so the scene can
     * keep a press on the field from also walking.
     */
    readonly onPressCancel?: (event: Event) => void;
    /** The player took a buffered action back, by any route. Heard at the next `tick`. */
    readonly onCancelled?: (action: EntityAction) => void;
}

export class BufferedActionCancel {
    /** The action that was buffered at the last tick: the one an input may cancel. */
    private armedFor: EntityAction | null = null;
    private readonly padEdge = new PadPressEdge();
    /** The last `DungeonActionService.cancelled` seq this has passed on. */
    private heardCancel: number;
    private installed = false;

    private readonly domTarget: EventTarget | undefined;
    private readonly readPad: () => Gamepad | null;

    constructor(
        private readonly actions: Pick<DungeonActionService, 'buffered' | 'cancelled' | 'cancelBuffered'>,
        private readonly options: BufferedActionCancelOptions = {},
    ) {
        this.domTarget = options.domTarget ?? (typeof window === 'undefined' ? undefined : window);
        this.readPad = options.readPad ?? activeGamepad;
        // A cancel from before this visit was said then.
        this.heardCancel = actions.cancelled()?.seq ?? 0;
    }

    /** Register the window listeners. Once; `dispose` takes them off. */
    install(): void {
        if (this.installed) return;
        this.installed = true;
        // Keys in the bubble phase: the ground menu's own Esc / Ⓑ cancel
        // (document) has had its turn, so Esc never both cancels and opens
        // the menu. Presses in the capture phase: ahead of Phaser and of any
        // control that keeps its press to itself.
        this.domTarget?.addEventListener('keydown', this.onKeyDown);
        this.domTarget?.addEventListener('pointerdown', this.onPointerDown, { capture: true });
        this.domTarget?.addEventListener('mousedown', this.onMouseDown, { capture: true });
    }

    /** Leaving the scene: take the listeners off. */
    dispose(): void {
        this.armedFor = null;
        if (!this.installed) return;
        this.installed = false;
        this.domTarget?.removeEventListener('keydown', this.onKeyDown);
        this.domTarget?.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
        this.domTarget?.removeEventListener('mousedown', this.onMouseDown, { capture: true });
    }

    /**
     * Once a frame: arm for the action buffered now (its pad baseline is
     * what is held as it parks), cancel it on a pad press, and pass on a
     * cancel made since the last frame.
     */
    tick(): void {
        const buffered = this.actions.buffered();
        if (buffered !== this.armedFor) {
            this.armedFor = buffered;
            this.padEdge.reset(this.readPad());
        } else if (buffered && this.padEdge.pressed(this.readPad())) {
            this.cancel();
        }
        const cancelled = this.actions.cancelled();
        if (cancelled && cancelled.seq !== this.heardCancel) {
            this.heardCancel = cancelled.seq;
            this.options.onCancelled?.(cancelled.action);
        }
    }

    /** Is there an action an input would cancel right now? */
    private get armed(): boolean {
        return this.armedFor !== null && this.actions.buffered() === this.armedFor;
    }

    /** Cancel the armed action. False when the prompt had already taken it. */
    private cancel(): boolean {
        this.armedFor = null;
        return this.actions.cancelBuffered() !== null;
    }

    private readonly onKeyDown = (event: Event): void => {
        if (this.armed && keyCancelsBuffered(event as KeyboardEvent)) this.cancel();
    };

    private readonly onPointerDown = (event: Event): void => {
        if (!this.armed || !pressCancelsBuffered(event)) return;
        if (this.cancel()) this.options.onPressCancel?.(event);
    };

    private readonly onMouseDown = (event: Event): void => {
        if (isChordedPress(event)) this.onPointerDown(event);
    };
}
