import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { HeldInputService } from './held-input.service';
import { InputBindingsService } from './input-bindings.service';

/** A pad with only the listed buttons down. */
function pad(...down: number[]): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => ({
        pressed: down.includes(i),
        touched: down.includes(i),
        value: down.includes(i) ? 1 : 0,
    }));
    return { buttons, axes: [0, 0, 0, 0], connected: true } as unknown as Gamepad;
}

const key = (type: 'keydown' | 'keyup', name: string, code: string) =>
    window.dispatchEvent(new KeyboardEvent(type, { key: name, code }));

describe('HeldInputService — Sprint', () => {
    const SPRINT = INPUT_ACTIONS.SPRINT;

    afterEach(() => {
        key('keyup', 'Shift', 'ShiftLeft');
        key('keyup', 'b', 'KeyB');
        key('keyup', 'v', 'KeyV');
        TestBed.resetTestingModule();
    });

    it('ships on Shift and the pad B button (owner 2026-10-05); the keyboard B is the bag now', () => {
        expect(DEFAULT_INPUT_BINDINGS[SPRINT]).toEqual({
            keys: ['shift'],
            buttons: [LibGamepadButton.B],
        });
        expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.DUNGEON_BAG].keys).toContain('b');
    });

    it('is held while Shift is, on the keyboard', () => {
        const held = TestBed.inject(HeldInputService);
        expect(held.isHeld(SPRINT, null)).toBe(false);
        key('keydown', 'Shift', 'ShiftLeft');
        expect(held.isHeld(SPRINT, null)).toBe(true);
        key('keyup', 'Shift', 'ShiftLeft');
        expect(held.isHeld(SPRINT, null)).toBe(false);
        // B, the dungeon's run key before Sprint was a binding, opens the
        // bag now (Discord QoL request 2026-12-18), and runs no more.
        key('keydown', 'b', 'KeyB');
        expect(held.isHeld(SPRINT, null)).toBe(false);
    });

    it('is held while its pad button is, and no other', () => {
        const held = TestBed.inject(HeldInputService);
        expect(held.isHeld(SPRINT, pad(LibGamepadButton.B))).toBe(true);
        expect(held.isHeld(SPRINT, pad(LibGamepadButton.A))).toBe(false);
        expect(held.isHeld(SPRINT, pad())).toBe(false);
    });

    it('answers to the remap on the next read, with nothing rebuilt', () => {
        const held = TestBed.inject(HeldInputService);
        TestBed.inject(InputBindingsService).setBinding(SPRINT, {
            keys: ['v'],
            buttons: [LibGamepadButton.RB],
        });
        key('keydown', 'Shift', 'ShiftLeft');
        expect(held.isHeld(SPRINT, null)).toBe(false);
        key('keydown', 'v', 'KeyV');
        expect(held.isHeld(SPRINT, null)).toBe(true);
        expect(held.isHeld(SPRINT, pad(LibGamepadButton.B))).toBe(true); // V still down
        key('keyup', 'v', 'KeyV');
        expect(held.isHeld(SPRINT, pad(LibGamepadButton.B))).toBe(false);
        expect(held.isHeld(SPRINT, pad(LibGamepadButton.RB))).toBe(true);
    });

    it('does not sprint off a Shift typed into the chat field', () => {
        const held = TestBed.inject(HeldInputService);
        const chat = document.createElement('input');
        document.body.appendChild(chat);
        try {
            chat.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', bubbles: true }),
            );
            expect(held.isHeld(SPRINT, null)).toBe(false);
        } finally {
            chat.remove();
        }
    });

    it('counts presses, an auto-repeat not one, so a tap between two frames is seen', () => {
        const held = TestBed.inject(HeldInputService);
        const before = held.keyPresses(SPRINT);
        key('keydown', 'Shift', 'ShiftLeft');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', repeat: true }));
        key('keyup', 'Shift', 'ShiftLeft');
        expect(held.isHeld(SPRINT, null)).toBe(false);
        expect(held.keyPresses(SPRINT)).toBe(before + 1);
    });

    it('stops listening when its injector goes', () => {
        const held = TestBed.inject(HeldInputService);
        TestBed.resetTestingModule();
        key('keydown', 'Shift', 'ShiftLeft');
        expect(held.isHeld(SPRINT, null)).toBe(false);
    });
});
