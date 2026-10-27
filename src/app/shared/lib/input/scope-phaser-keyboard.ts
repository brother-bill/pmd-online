import type Phaser from 'phaser';

/**
 * Phaser's keyboard capture, scoped to the game (WCAG 2.1.1 Keyboard).
 *
 * PLAYTEST 2026-09-12: "enter/space bar don't check the checkbox". Every
 * checkbox in the app is a native `<input type="checkbox">`, so SPACE should
 * toggle it for free — and it did not, in any dialog, for the same reason
 * SPACE could not be typed into the chat field.
 *
 * Phaser's `KeyboardManager` listens on **window**, in the BUBBLE phase, and
 * calls `preventDefault()` on every key in its capture list
 * (`KeyboardManager.js` `onKeyDown`). `createCursorKeys()` and
 * `addKey(SPACE)` register their keys with capture ON by default, so the
 * walker's own bindings (arrows, SPACE, SHIFT, WASD, …) are captured
 * process-wide the moment a scene builds its player. Window is the LAST
 * place an event goes and `preventDefault` is read after the whole dispatch,
 * so the canvas's key bindings were cancelling the browser's activation
 * behaviour for a control focused on the other side of the app.
 *
 * This is the gameplay side of the bug, not the dialogs': patching each
 * checkbox would leave every `.lib-game-btn`, slider and text field in the
 * same hole. The scoping rule is the accessible one — a key the FOCUSED
 * control is going to act on is not the game's to cancel:
 *
 * - a focused form control or contenteditable owns every key (typing a
 *   space, arrowing a volume slider, SPACE on a checkbox);
 * - any other activatable control — button, link, or an ARIA widget role —
 *   owns SPACE and ENTER, the two activation keys;
 * - everything else (body, the canvas, a plain div) is the game's, and the
 *   capture list applies unchanged.
 *
 * Phaser still SEES every event: only the `preventDefault` is scoped, never
 * the dispatch. Swallowing the event instead would desynchronise
 * `Key.isDown` — a key held down over the canvas whose keyup lands after
 * focus moved into a dialog would stay down forever. Scene-side handlers
 * need no change either; `keydown-SPACE` consumers already self-guard on
 * `DialogService.hasOpenDialogs()` / `isUiCaptured`.
 *
 * Consequence worth knowing: a HUD button that still holds focus (the
 * player clicked it with the mouse) now answers SPACE itself instead of
 * attacking. That is what 2.1.1 asks for, and clicking the canvas — which
 * is not focusable — blurs back to the body and hands SPACE to the game.
 */

/** The keys a control is activated with. */
const ACTIVATION_KEYS = new Set([' ', 'Spacebar', 'Enter']);

/**
 * Controls the browser (or an ARIA widget) activates on SPACE/ENTER.
 * Deliberately NOT `[tabindex]`: a roving container or a focus-trap sink
 * takes focus without ever acting on a key, and the game should keep its
 * capture under one.
 */
const ACTIVATABLE_SELECTOR =
    'button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"], ' +
    '[role="radio"], [role="menuitem"], [role="menuitemcheckbox"], [role="tab"], [role="option"]';

/** Form controls that own the whole keyboard while focused. */
const EDITABLE_TAGS = /^(INPUT|SELECT|TEXTAREA)$/;

/** The slice of `Phaser.Input.Keyboard.KeyboardManager` this touches. */
export interface KeyboardCaptureManager {
    preventDefault: boolean;
    captures: number[];
}

/**
 * True when the focused DOM control — not the game — is the one that should
 * act on this key, so Phaser must leave the default action alone.
 */
export function domOwnsKey(event: KeyboardEvent): boolean {
    const target = event.target;
    if (!(target instanceof Element)) return false;
    if (EDITABLE_TAGS.test(target.tagName)) return true;
    if (target instanceof HTMLElement && target.isContentEditable) return true;
    return ACTIVATION_KEYS.has(event.key) && !!target.closest(ACTIVATABLE_SELECTOR);
}

/**
 * Re-decide `manager.preventDefault` for each key event before Phaser's own
 * listener reads it. Ours is CAPTURE-phase on the same target, which is the
 * first step of the dispatch; Phaser's is bubble-phase, the last.
 *
 * Returns a teardown. Exported separately from the game so a spec can drive
 * it with a plain object standing in for the manager.
 */
export function scopePhaserKeyboardCapture(
    manager: KeyboardCaptureManager,
    target: EventTarget,
): () => void {
    const onKey = (event: Event): void => {
        if (!(event instanceof KeyboardEvent)) return;
        // The else branch restores Phaser's own invariant (`addCapture`:
        // "preventDefault is on exactly while something is captured"), so a
        // scene that captures or releases a key mid-session still decides.
        manager.preventDefault = domOwnsKey(event) ? false : manager.captures.length > 0;
    };
    target.addEventListener('keydown', onKey, true);
    target.addEventListener('keyup', onKey, true);
    return () => {
        target.removeEventListener('keydown', onKey, true);
        target.removeEventListener('keyup', onKey, true);
    };
}

/**
 * Install for a freshly constructed game. `Phaser.Game`'s constructor builds
 * the InputManager (and its KeyboardManager) synchronously, so this is safe
 * to call on the next line; the listener target is window because that is
 * what `KeyboardManager.boot()` falls back to and this app never sets
 * `input.keyboard.target`.
 */
export function scopeGameKeyboardCapture(game: Phaser.Game): () => void {
    const manager = game.input?.keyboard as KeyboardCaptureManager | null | undefined;
    if (!manager) return () => undefined;
    return scopePhaserKeyboardCapture(manager, window);
}
