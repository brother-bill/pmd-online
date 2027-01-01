import { describe, expect, it, vi } from 'vitest';
import { DungeonActionService } from '../../services/dungeon-action.service';
import {
    BufferedActionCancel,
    bufferedCancelLine,
    isTextEntry,
    keyCancelsBuffered,
} from './buffered-action-cancel';
import { bufferedActionLabel } from './buffered-action';
import type { EntityAction } from './entity-types';

/**
 * Any other input cancels a buffered action (owner 2026-12-06, Discord pass
 * dec7): a walk key, the Wait chord, a pad press, a click on the field, a
 * menu key. Not the press that parked it, not an auto-repeat, not chat
 * typing, and a newer pick still REPLACES it rather than canceling it.
 */

function fakePad(pressed: number[] = [], axes: number[] = [0, 0, 0, 0]): Gamepad {
    return {
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: 0 })),
        axes,
    } as unknown as Gamepad;
}

function setup() {
    const actions = new DungeonActionService();
    const root = document.createElement('div');
    const field = document.createElement('canvas');
    const chat = document.createElement('input');
    chat.type = 'text';
    const slider = document.createElement('input');
    slider.type = 'range';
    root.append(field, chat, slider);
    let pad: Gamepad | null = null;
    const onPressCancel = vi.fn();
    const onCancelled = vi.fn();
    const watch = new BufferedActionCancel(actions, {
        domTarget: root,
        readPad: () => pad,
        onPressCancel,
        onCancelled,
    });
    watch.install();
    const key = (init: KeyboardEventInit, target: EventTarget = root) =>
        target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    const press = (target: EventTarget = field) => target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    /** Park, then let a frame pass so the watch arms for it. */
    const parkAndArm = (action: EntityAction) => {
        actions.park(action);
        watch.tick();
    };
    return {
        actions,
        watch,
        root,
        field,
        chat,
        slider,
        key,
        press,
        parkAndArm,
        onPressCancel,
        onCancelled,
        setPad: (next: Gamepad | null) => (pad = next),
    };
}

const TACKLE: EntityAction = { type: 'attack', moveName: 'Tackle' };

describe('BufferedActionCancel', () => {
    it('a direction key cancels the buffered action, and the log hears it at the next frame', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        t.key({ key: 'ArrowRight' });
        expect(t.actions.buffered()).toBeNull();
        expect(t.actions.cancelled()?.action).toEqual(TACKLE);
        expect(t.onCancelled).not.toHaveBeenCalled();
        t.watch.tick();
        expect(t.onCancelled).toHaveBeenCalledExactlyOnceWith(TACKLE);
        t.watch.tick();
        expect(t.onCancelled).toHaveBeenCalledOnce();
    });

    it('the Wait chord, the attack key, a menu key and Shift alone each cancel it', () => {
        for (const init of [
            { key: ' ', shiftKey: true },
            { key: ' ' },
            { key: 'Escape' },
            { key: 'Shift', shiftKey: true },
            { key: 'z' },
        ] satisfies KeyboardEventInit[]) {
            const t = setup();
            t.parkAndArm({ type: 'useItem', itemKey: 'apple' });
            t.key(init);
            expect(t.actions.buffered(), JSON.stringify(init)).toBeNull();
        }
    });

    it('an auto-repeat, a lone modifier, a browser shortcut and an IME composition do not', () => {
        for (const init of [
            { key: 'ArrowRight', repeat: true },
            { key: 'Control', ctrlKey: true },
            { key: 'Alt', altKey: true },
            { key: 'Meta', metaKey: true },
            { key: 'r', ctrlKey: true },
            { key: 'Tab', altKey: true },
            { key: 'a', isComposing: true },
        ] satisfies KeyboardEventInit[]) {
            const t = setup();
            t.parkAndArm(TACKLE);
            t.key(init);
            expect(t.actions.buffered(), JSON.stringify(init)).toEqual(TACKLE);
        }
    });

    it('typing in the chat box does not cancel it, a key on any other control does', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        t.key({ key: 'h' }, t.chat);
        t.key({ key: 'Enter' }, t.chat);
        expect(t.actions.buffered()).toEqual(TACKLE);
        t.key({ key: 'ArrowLeft' }, t.slider);
        expect(t.actions.buffered()).toBeNull();
    });

    it('the press that parked it does not cancel it: only an action buffered at the last frame is armed', () => {
        const t = setup();
        // The menu row's Enter parks the pick, then reaches the window.
        t.root.addEventListener('keydown', () => t.actions.park(TACKLE), { capture: true });
        t.key({ key: 'Enter' });
        expect(t.actions.buffered()).toEqual(TACKLE);
        t.watch.tick();
        // A frame later it is armed: the next key cancels it.
        t.key({ key: 'ArrowUp' });
        expect(t.actions.buffered()).toBeNull();
    });

    it('a newer pick replaces it rather than canceling it', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        const thunder: EntityAction = { type: 'attack', moveName: 'Thunderbolt' };
        // The cast's key handler sits below the window: it parks first.
        t.field.addEventListener('keydown', () => t.actions.park(thunder));
        t.key({ key: '2' }, t.field);
        expect(t.actions.buffered()).toEqual(thunder);
        expect(t.actions.cancelled()).toBeNull();
        t.watch.tick();
        expect(t.onCancelled).not.toHaveBeenCalled();
    });

    it('a press on the field cancels it and is handed to the scene, so it does not also walk', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        t.press(t.field);
        expect(t.actions.buffered()).toBeNull();
        expect(t.onPressCancel).toHaveBeenCalledOnce();
        expect((t.onPressCancel.mock.calls[0][0] as Event).target).toBe(t.field);
        // Nothing left to cancel: the next press is the scene's own.
        t.press(t.field);
        expect(t.onPressCancel).toHaveBeenCalledOnce();
    });

    it('a press into the chat box does not cancel it', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        t.press(t.chat);
        expect(t.actions.buffered()).toEqual(TACKLE);
        expect(t.onPressCancel).not.toHaveBeenCalled();
    });

    it('a pad press cancels it; what was held as it parked does not, until it is pressed again', () => {
        const t = setup();
        // Ⓐ picked the menu row and is still down as the pick parks.
        t.setPad(fakePad([0]));
        t.parkAndArm(TACKLE);
        t.watch.tick();
        expect(t.actions.buffered()).toEqual(TACKLE);
        // Released: still nothing.
        t.setPad(fakePad([]));
        t.watch.tick();
        expect(t.actions.buffered()).toEqual(TACKLE);
        // A d-pad press.
        t.setPad(fakePad([15]));
        t.watch.tick();
        expect(t.actions.buffered()).toBeNull();
    });

    it('a stick push cancels it; drift inside the threshold does not', () => {
        const t = setup();
        t.setPad(fakePad([], [0.2, -0.1, 0, 0]));
        t.parkAndArm(TACKLE);
        t.setPad(fakePad([], [0.3, 0.2, 0, 0]));
        t.watch.tick();
        expect(t.actions.buffered()).toEqual(TACKLE);
        t.setPad(fakePad([], [0.9, 0, 0, 0]));
        t.watch.tick();
        expect(t.actions.buffered()).toBeNull();
    });

    it('nothing buffered: input does nothing and nothing is logged', () => {
        const t = setup();
        t.watch.tick();
        t.key({ key: 'ArrowDown' });
        t.press();
        t.setPad(fakePad([0]));
        t.watch.tick();
        expect(t.actions.cancelled()).toBeNull();
        expect(t.onPressCancel).not.toHaveBeenCalled();
        expect(t.onCancelled).not.toHaveBeenCalled();
    });

    it('Esc, pad B and the chip cancel through the service; the log says those too', () => {
        const t = setup();
        t.parkAndArm({ type: 'wait' });
        t.actions.cancelBuffered();
        t.watch.tick();
        expect(t.onCancelled).toHaveBeenCalledExactlyOnceWith({ type: 'wait' });
    });

    it('a cancel from before this visit is not said again', () => {
        const actions = new DungeonActionService();
        actions.park(TACKLE);
        actions.cancelBuffered();
        const onCancelled = vi.fn();
        const watch = new BufferedActionCancel(actions, { domTarget: new EventTarget(), readPad: () => null, onCancelled });
        watch.tick();
        expect(onCancelled).not.toHaveBeenCalled();
    });

    it('dispose takes the listeners off', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        t.watch.dispose();
        t.key({ key: 'ArrowRight' });
        t.press();
        expect(t.actions.buffered()).toEqual(TACKLE);
    });

    it('the log line is the one a halted buffer already uses, naming the action', () => {
        expect(bufferedCancelLine(TACKLE)).toEqual({
            key: 'dungeon.log.buffer.dropped-halt',
            params: { action: bufferedActionLabel(TACKLE) },
        });
    });

    it('a left click while the right button is held cancels it too: a mousedown with no pointerdown', () => {
        const t = setup();
        t.parkAndArm(TACKLE);
        const down = (buttons: number) =>
            t.field.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons }));
        down(1);
        expect(t.actions.buffered()).toBe(TACKLE);
        down(3);
        expect(t.actions.buffered()).toBeNull();
        expect(t.onPressCancel).toHaveBeenCalledOnce();
    });
});

describe('keyCancelsBuffered / isTextEntry', () => {
    it('reads text fields and editable content as typing, other controls as not', () => {
        const editable = document.createElement('div');
        editable.setAttribute('contenteditable', 'true');
        const inside = document.createElement('span');
        editable.append(inside);
        const area = document.createElement('textarea');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        const bare = document.createElement('input');
        expect([isTextEntry(inside), isTextEntry(area), isTextEntry(bare)]).toEqual([true, true, true]);
        expect([isTextEntry(checkbox), isTextEntry(document.createElement('button')), isTextEntry(null)]).toEqual([
            false,
            false,
            false,
        ]);
    });

    it('a plain key on the page cancels', () => {
        expect(keyCancelsBuffered(new KeyboardEvent('keydown', { key: 'd' }))).toBe(true);
    });
});
