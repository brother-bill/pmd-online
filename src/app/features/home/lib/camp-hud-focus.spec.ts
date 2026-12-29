import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';

import { PAD_STICK } from '../../../shared/config/input-bindings.config';
import { CAMP_HUD_FOCUS_FLICK, campPromptFoot, firstRowControl, padRouteAmount, padRoutesHeld, promptChipClear } from './camp-hud-focus';

/** A standard-mapping pad: the right stick at `x`, `y`, and the buttons pressed by index. */
function pad(x = 0, y = 0, pressed: readonly number[] = []): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 }));
    return { axes: [0, 0, x, y], buttons, connected: true, id: 'test', index: 0, mapping: 'standard', timestamp: 0, vibrationActuator: null } as unknown as Gamepad;
}

describe('the 3D camp row\'s pad route (ticket 5258)', () => {
    it('reads the right stick pushed up as its own route, apart from the sideways turns', () => {
        expect(padRouteAmount(pad(0, -1), PAD_STICK.RIGHT_UP)).toBe(1);
        expect(padRouteAmount(pad(0, 1), PAD_STICK.RIGHT_UP)).toBe(0);
        expect(padRouteAmount(pad(0, 1), PAD_STICK.RIGHT_DOWN)).toBe(1);
        expect(padRouteAmount(pad(0, -1), PAD_STICK.RIGHT_DOWN)).toBe(0);
        expect(padRouteAmount(pad(-1, 0), PAD_STICK.RIGHT_UP)).toBe(0);
        expect(padRouteAmount(pad(-1, 0), PAD_STICK.RIGHT_LEFT)).toBe(1);
        expect(padRouteAmount(pad(1, 0), PAD_STICK.RIGHT_RIGHT)).toBe(1);
        expect(padRouteAmount(null, PAD_STICK.RIGHT_UP)).toBe(0);
    });

    it('reads a remap onto a real button as that button', () => {
        expect(padRouteAmount(pad(0, 0, [LibGamepadButton.R3]), LibGamepadButton.R3)).toBe(1);
        expect(padRouteAmount(pad(), LibGamepadButton.R3)).toBe(0);
    });

    it('counts a push once past the press line, and again only after it came back under the release line', () => {
        const routes = [PAD_STICK.RIGHT_UP];
        const { press, release } = CAMP_HUD_FOCUS_FLICK;
        expect(press).toBeGreaterThan(release);
        expect(padRoutesHeld(pad(0, -(press - 0.05)), routes, false)).toBe(false);
        expect(padRoutesHeld(pad(0, -press), routes, false)).toBe(true);
        // Held: a stick drifting between the two lines stays one push.
        expect(padRoutesHeld(pad(0, -(release + 0.05)), routes, true)).toBe(true);
        expect(padRoutesHeld(pad(0, -(release - 0.05)), routes, true)).toBe(false);
    });

    it('lands on a camera or HUD button, never on a disabled one or the strip\'s arrows', () => {
        const row = document.createElement('div');
        row.innerHTML = `
            <button class="lib-game-scroll-strip__arrow" tabindex="-1">‹</button>
            <button data-command="turnLeft" disabled>turn</button>
            <button data-command="turnRight">turn</button>`;
        expect(firstRowControl(row)?.dataset['command']).toBe('turnRight');
        expect(firstRowControl(null)).toBeNull();
    });
});

describe('promptChipClear: the prompt and the buttons in the corner', () => {
    const corner = { right: 200, bottom: 60 };
    const chip = { width: 140, height: 30 };

    it('stands beside the buttons where the picture has the room', () => {
        expect(promptChipClear({ x: 230, y: 70 }, chip, corner, 390)).toEqual({ x: 274, y: 70 });
    });

    it('stands just under them where it has not', () => {
        expect(promptChipClear({ x: 150, y: 50 }, { width: 200, height: 30 }, corner, 390)).toEqual({ x: 150, y: 94 });
    });

    it('stays where it is when it is clear of them, or not measured yet', () => {
        for (const foot of [{ x: 300, y: 50 }, { x: 150, y: 94 }]) expect(promptChipClear(foot, chip, corner, 390)).toBe(foot);
        const foot = { x: 100, y: 50 };
        expect(promptChipClear(foot, { width: 0, height: 0 }, corner, 390)).toBe(foot);
    });
});

it('reads the prompt and the buttons as they are drawn beside the camp\'s canvas', () => {
    const view = document.createElement('div');
    view.innerHTML = '<div class="stage-corner"><i></i><i></i></div><canvas></canvas><div class="prompt-chip"></div>';
    const box = (selector: string, sizes: Record<string, number>) => {
        for (const [name, value] of Object.entries(sizes)) Object.defineProperty(view.querySelector(selector)!, name, { value });
    };
    // The corner itself is wider than its two children.
    box('.stage-corner', { offsetLeft: 6, offsetTop: 6, offsetWidth: 320, offsetHeight: 52 });
    box('.stage-corner i', { offsetLeft: 0, offsetWidth: 196 });
    box('.stage-corner i + i', { offsetLeft: 202, offsetWidth: 27 });
    box('canvas', { clientWidth: 390 });
    box('.prompt-chip', { offsetWidth: 140, offsetHeight: 40 });
    expect(campPromptFoot({ x: 229, y: 90 }, { y: 74 }, view.querySelector('canvas')!)).toEqual({ x: 309, y: 70 });
    view.querySelector('.stage-corner')!.remove();
    expect(campPromptFoot({ x: 229.4, y: 90 }, null, view.querySelector('canvas')!)).toEqual({ x: 229, y: 90 });
});
