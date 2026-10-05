import { afterEach, describe, expect, it } from 'vitest';
import { HeldKeys } from './held-keys';

/**
 * The keyboard half of a HELD action (Sprint). Driven with real
 * KeyboardEvents on a real target, as the browser would deliver them.
 */
describe('HeldKeys', () => {
    let keys: HeldKeys | undefined;
    const target = new EventTarget();
    const press = (type: 'keydown' | 'keyup', key: string, code = '', on: EventTarget = target) =>
        on.dispatchEvent(new KeyboardEvent(type, { key, code, bubbles: true }));

    afterEach(() => {
        keys?.dispose();
        keys = undefined;
        document.body.replaceChildren();
    });

    it('holds a key from its keydown to its keyup, by binding token', () => {
        keys = new HeldKeys(target);
        expect(keys.isDown('shift')).toBe(false);
        press('keydown', 'Shift', 'ShiftLeft');
        expect(keys.isDown('shift')).toBe(true);
        press('keydown', 'B', 'KeyB');
        expect(keys.isDown('b')).toBe(true);
        press('keyup', 'Shift', 'ShiftLeft');
        expect(keys.isDown('shift')).toBe(false);
        expect(keys.isDown('b')).toBe(true);
    });

    it('spells keys the way the bindings do', () => {
        keys = new HeldKeys(target);
        press('keydown', ' ', 'Space');
        press('keydown', 'Control', 'ControlLeft');
        expect(keys.isDown('space')).toBe(true);
        expect(keys.isDown('ctrl')).toBe(true);
        // A chord token is held while every part of it is.
        expect(keys.isDown('ctrl+space')).toBe(true);
        expect(keys.isDown('shift+space')).toBe(false);
    });

    it('lets a key go on its physical keyup even when its character changed', () => {
        keys = new HeldKeys(target);
        press('keydown', '1', 'Digit1');
        // Shift went down in between, so the same key comes back up as '!'.
        press('keyup', '!', 'Digit1');
        expect(keys.isDown('1')).toBe(false);
    });

    it('does not count a key typed into a text field — typing is not holding', () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        keys = new HeldKeys(document);
        press('keydown', 'Shift', 'ShiftLeft', input);
        expect(keys.isDown('shift')).toBe(false);
        // A checkbox takes no typed text, so it is not a reason to decline.
        const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
        document.body.appendChild(box);
        press('keydown', 'Shift', 'ShiftLeft', box);
        expect(keys.isDown('shift')).toBe(true);
        // …and a keyup is honoured wherever it lands, so nothing sticks.
        press('keyup', 'Shift', 'ShiftLeft', input);
        expect(keys.isDown('shift')).toBe(false);
    });

    it('drops every key when the page loses focus, and stops listening on dispose', () => {
        keys = new HeldKeys(target);
        press('keydown', 'Shift', 'ShiftLeft');
        target.dispatchEvent(new Event('blur'));
        expect(keys.isDown('shift')).toBe(false);

        keys.dispose();
        press('keydown', 'Shift', 'ShiftLeft');
        expect(keys.isDown('shift')).toBe(false);
    });
});
