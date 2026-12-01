import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';

import { PAD_STICK } from '../../../shared/config/input-bindings.config';
import { CAMP_HUD_FOCUS_FLICK, firstRowControl, padRouteAmount, padRoutesHeld } from './camp-hud-focus';

/** A standard-mapping pad: the right stick at `x`, `y`, and the buttons pressed by index. */
function pad(x = 0, y = 0, pressed: readonly number[] = []): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 }));
    return { axes: [0, 0, x, y], buttons, connected: true, id: 'test', index: 0, mapping: 'standard', timestamp: 0, vibrationActuator: null } as unknown as Gamepad;
}

describe('the 3D camp row\'s pad route (ticket 5258)', () => {
    it('reads the right stick pushed up as its own route, apart from the sideways turns', () => {
        expect(padRouteAmount(pad(0, -1), PAD_STICK.RIGHT_UP)).toBe(1);
        expect(padRouteAmount(pad(0, 1), PAD_STICK.RIGHT_UP)).toBe(0);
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
