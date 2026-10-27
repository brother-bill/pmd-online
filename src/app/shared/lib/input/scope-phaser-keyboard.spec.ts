import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    domOwnsKey,
    scopePhaserKeyboardCapture,
    type KeyboardCaptureManager,
} from './scope-phaser-keyboard';

/**
 * The root cause of "enter/space bar don't check the checkbox" (playtest
 * 2026-09-12). Phaser captures SPACE for the walker the moment a scene
 * builds its player, and its window-level listener calls preventDefault on
 * every captured key regardless of what has focus — which cancels the
 * browser's activation behaviour for a checkbox in a dialog.
 *
 * These specs drive the real listener chain: a stand-in manager, a
 * capture-phase guard on a target, and a stand-in for Phaser's bubble-phase
 * handler reading `preventDefault` exactly the way `KeyboardManager.onKeyDown`
 * does. What is asserted is the OUTCOME the browser would act on —
 * `event.defaultPrevented` — never the flag.
 */

/** SPACE's keyCode, which is what Phaser's capture list holds. */
const SPACE = 32;
const ARROW_DOWN = 40;

describe('scope-phaser-keyboard', () => {
    let manager: KeyboardCaptureManager;
    let release: () => void;
    let releasePhaser: () => void;
    let host: HTMLElement;

    /** Phaser's `onKeyDown` tail, verbatim in behaviour. */
    function phaserListener(event: Event): void {
        const key = event as KeyboardEvent;
        if (key.defaultPrevented) return;
        const modified = key.altKey || key.ctrlKey || key.shiftKey || key.metaKey;
        if (manager.preventDefault && !modified && manager.captures.indexOf(key.keyCode) > -1) {
            key.preventDefault();
        }
    }

    function press(target: Element, key: string, keyCode: number): KeyboardEvent {
        const event = new KeyboardEvent('keydown', {
            key,
            keyCode,
            bubbles: true,
            cancelable: true,
        } as KeyboardEventInit);
        target.dispatchEvent(event);
        return event;
    }

    beforeEach(() => {
        manager = { preventDefault: true, captures: [SPACE, ARROW_DOWN] };
        host = document.createElement('div');
        document.body.appendChild(host);
        release = scopePhaserKeyboardCapture(manager, window);
        // Phaser listens on window in the BUBBLE phase — the last step of
        // the dispatch, after our capture-phase guard has decided.
        window.addEventListener('keydown', phaserListener, false);
        releasePhaser = () => window.removeEventListener('keydown', phaserListener, false);
    });

    afterEach(() => {
        release();
        releasePhaser();
        host.remove();
    });

    it('leaves SPACE alone on a checkbox, so the browser can toggle it', () => {
        host.innerHTML = '<input type="checkbox" />';
        const box = host.querySelector('input')!;
        box.focus();
        expect(press(box, ' ', SPACE).defaultPrevented).toBe(false);
    });

    it('still captures SPACE for the game when nothing but the body has focus', () => {
        // The regression fence: this is the attack key, and scoping it must
        // not cost the game its page-scroll suppression during play.
        expect(press(document.body, ' ', SPACE).defaultPrevented).toBe(true);
    });

    it('still captures SPACE over the canvas', () => {
        host.innerHTML = '<canvas></canvas>';
        const canvas = host.querySelector('canvas')!;
        expect(press(canvas, ' ', SPACE).defaultPrevented).toBe(true);
    });

    it('leaves SPACE alone on a focused button (2.1.1: activation is the button’s)', () => {
        host.innerHTML = '<button type="button" libGameBtn variant="secondary">ok</button>';
        const button = host.querySelector('button')!;
        button.focus();
        expect(press(button, ' ', SPACE).defaultPrevented).toBe(false);
    });

    it('lets a space be typed into a text field', () => {
        host.innerHTML = '<input type="text" />';
        const field = host.querySelector('input')!;
        field.focus();
        expect(press(field, ' ', SPACE).defaultPrevented).toBe(false);
    });

    it('leaves the arrow keys to a focused slider', () => {
        host.innerHTML = '<input type="range" min="0" max="100" />';
        const slider = host.querySelector('input')!;
        slider.focus();
        expect(press(slider, 'ArrowDown', ARROW_DOWN).defaultPrevented).toBe(false);
    });

    it('keeps the arrow keys for the game when a BUTTON has focus', () => {
        // Only the activation keys belong to a button; arrows do not, and
        // the dialog layer's own roving walk expects to still see them.
        host.innerHTML = '<button type="button">ok</button>';
        const button = host.querySelector('button')!;
        button.focus();
        expect(press(button, 'ArrowDown', ARROW_DOWN).defaultPrevented).toBe(true);
    });

    it('leaves SPACE alone on a role="checkbox" widget', () => {
        host.innerHTML = '<div role="checkbox" tabindex="0" aria-checked="false"></div>';
        const widget = host.querySelector('[role="checkbox"]')!;
        expect(press(widget, ' ', SPACE).defaultPrevented).toBe(false);
    });

    it('keeps the capture under a plain focusable container', () => {
        // NOT every [tabindex]: a focus sink or roving container acts on no
        // key, and the game should keep its own bindings under one.
        host.innerHTML = '<div tabindex="0" class="sink"></div>';
        const sink = host.querySelector('.sink')!;
        expect(press(sink, ' ', SPACE).defaultPrevented).toBe(true);
    });

    it('restores the capture for the next key after a DOM-owned one', () => {
        host.innerHTML = '<input type="checkbox" />';
        const box = host.querySelector('input')!;
        expect(press(box, ' ', SPACE).defaultPrevented).toBe(false);
        expect(press(document.body, ' ', SPACE).defaultPrevented).toBe(true);
    });

    it('honours a scene that released its captures', () => {
        // Phaser's own invariant (`addCapture`): preventDefault is on
        // exactly while something is captured. Scoping must not override it.
        manager.captures = [];
        expect(press(document.body, ' ', SPACE).defaultPrevented).toBe(false);
    });

    it('keeps Phaser receiving the event, so key state never desynchronises', () => {
        // Swallowing the event instead of scoping the default would leave a
        // key held over the canvas stuck down when its keyup lands in a
        // dialog. The bubble listener must still run.
        host.innerHTML = '<input type="checkbox" />';
        const box = host.querySelector('input')!;
        let seen = 0;
        const count = (): void => void seen++;
        window.addEventListener('keydown', count, false);
        press(box, ' ', SPACE);
        window.removeEventListener('keydown', count, false);
        expect(seen).toBe(1);
    });

    it('stops listening once released', () => {
        release();
        manager.preventDefault = true;
        host.innerHTML = '<input type="checkbox" />';
        const box = host.querySelector('input')!;
        expect(press(box, ' ', SPACE).defaultPrevented).toBe(true);
    });

    describe('domOwnsKey', () => {
        function keyOn(target: Element, key: string): boolean {
            const event = new KeyboardEvent('keydown', { key, bubbles: true });
            let owned = false;
            const probe = (e: Event): void => void (owned = domOwnsKey(e as KeyboardEvent));
            target.addEventListener('keydown', probe);
            target.dispatchEvent(event);
            target.removeEventListener('keydown', probe);
            return owned;
        }

        it('claims every key for a form control, and only activation keys elsewhere', () => {
            host.innerHTML =
                '<textarea></textarea><button type="button">b</button><a href="#">l</a>';
            const area = host.querySelector('textarea')!;
            const button = host.querySelector('button')!;
            const link = host.querySelector('a')!;
            expect(keyOn(area, 'w')).toBe(true);
            expect(keyOn(area, ' ')).toBe(true);
            expect(keyOn(button, ' ')).toBe(true);
            expect(keyOn(button, 'Enter')).toBe(true);
            expect(keyOn(button, 'w')).toBe(false);
            expect(keyOn(link, 'Enter')).toBe(true);
        });

        it('claims every key for a contenteditable', () => {
            host.innerHTML = '<div contenteditable="true" class="edit"></div>';
            const editable = host.querySelector('.edit') as HTMLElement;
            // jsdom does not derive isContentEditable from the attribute
            Object.defineProperty(editable, 'isContentEditable', { value: true });
            expect(keyOn(editable, 'w')).toBe(true);
        });
    });
});
