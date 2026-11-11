import { signal, type Signal } from '@angular/core';
import { vi, type Mock } from 'vitest';
import { Subject, type Observable } from 'rxjs';
import { LibGamepadButton, type LibGamepadDeviceFamily } from '@singularity/ngx-ui';
import type { DialogPageInputService } from '../app/core/services/input/dialog-page-input.service';

/** A button as a pad reports it: its travel and the browser's own bit. */
export interface FakeButton {
    value: number;
    pressed: boolean;
}

/**
 * A synthetic W3C `Gamepad` — jsdom has no Gamepad API, and these are the
 * only fields any reader in this app looks at. A bare number is a digital
 * press (`value` = that number, `pressed` = it is above zero); an object says
 * both halves separately, which is how a spec states a trigger whose
 * `pressed` bit disagrees with its travel.
 */
export function fakeGamepad(
    buttons: Readonly<Record<number, number | FakeButton>> = {},
    { index = 0, mapping = 'standard' }: { index?: number; mapping?: GamepadMappingType } = {},
): Gamepad {
    const list = Array.from({ length: 17 }, (_, i): FakeButton => {
        const state = buttons[i];
        if (state === undefined) return { value: 0, pressed: false };
        return typeof state === 'number' ? { value: state, pressed: state > 0 } : state;
    });
    return {
        id: 'fake-pad',
        index,
        connected: true,
        mapping,
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: list.map(b => ({ ...b, touched: b.pressed })),
    } as unknown as Gamepad;
}

/** One full pull and release of LT (-1) or RT (+1): exactly one page turn. */
export function pullPageTrigger(pages: DialogPageInputService, direction: 1 | -1): void {
    const trigger = direction === 1 ? LibGamepadButton.RT : LibGamepadButton.LT;
    pages.sample(fakeGamepad({ [trigger]: 1 }), 0);
    pages.sample(fakeGamepad(), 0);
}

/** What {@link fakeGamepadService} hands a spec's `useValue`. */
export interface FakeGamepadService {
    registerAction: Mock;
    unregisterAction: Mock;
    armConfirmGrace: Mock;
    deviceFamily: Signal<LibGamepadDeviceFamily>;
    buttonEvents(): Observable<unknown>;
    analog(): Observable<unknown>;
}

/**
 * `LibGamepadService` as a spec provides it (`useValue`) when the subject
 * renders a `lib-game-menu` — the ground menu does — and drives it through
 * named actions: push `{ type: 'down', action }` into `buttonEvents`, and
 * `LibAnalogState`s into `analog` for a stick. Both default to a silent
 * stream.
 *
 * It carries every member the menu calls, `armConfirmGrace` included (the
 * menu arms it on mount and on every options swap), so a spec never meets
 * `this.gamepad.armConfirmGrace is not a function` after the lib grows one,
 * and `deviceFamily` (an Xbox pad), which a `lib-game-glyph` prints its pad
 * button for. A member the menu starts calling goes HERE, not into each spec.
 */
export function fakeGamepadService({
    buttonEvents = new Subject<never>(),
    analog = new Subject<never>(),
}: { buttonEvents?: Observable<unknown>; analog?: Observable<unknown> } = {}): FakeGamepadService {
    return {
        registerAction: vi.fn(),
        unregisterAction: vi.fn(),
        armConfirmGrace: vi.fn(),
        deviceFamily: signal<LibGamepadDeviceFamily>('xbox'),
        buttonEvents: () => buttonEvents,
        analog: () => analog,
    };
}
