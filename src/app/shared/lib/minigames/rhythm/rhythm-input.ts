/**
 * Lane input: keyboard, WASD and gamepad → the four lanes (doc 26 §10.5).
 *
 * Pure and Phaser-free so the mapping is a spec rather than a thing you
 * discover with a controller in your hand.
 *
 * ## Which input world this is
 *
 * The app has two (CLAUDE.md): `LibGamepadService` drives Angular MENUS by
 * moving DOM focus, and gameplay polls `navigator.getGamepads()` directly
 * through `gamepad-poll.ts`. A rhythm run is GAMEPLAY — a press has to be
 * sampled on the same frame the note is judged, and a focus-moving menu
 * service cannot express "both arrows at once" — so it polls, exactly as the
 * dungeon does. `LibGamepadService` still owns the results panel's buttons,
 * which are a menu. That boundary is the reason this file only produces lane
 * edges and never touches focus.
 *
 * ## Why edges and not "is held"
 *
 * A held arrow must hit ONE note, not every note that scrolls under it while
 * the key is down. So the loop samples a `LaneHeld` every frame and plays the
 * rising edges — `risingEdges(previous, current)` — which is also what makes
 * a keyboard's auto-repeat harmless.
 */
import { LibGamepadButton } from '@singularity/ngx-ui';

import { RHYTHM_LANES, type RhythmLane } from '../../../config/rhythm.config';
import { padButtonPressed } from '../../input/gamepad-poll';

/** Which lanes are down right now. */
export type LaneHeld = Readonly<Record<RhythmLane, boolean>>;

export const NO_LANES_HELD: LaneHeld = Object.freeze({
    left: false,
    down: false,
    up: false,
    right: false,
});

/**
 * Deadzone for the left stick.
 *
 * Deliberately larger than movement's 0.3: a stick resting at 0.35 would hold
 * a lane down forever, and a lane held forever is a lane whose every rising
 * edge is lost. Rhythm wants a decisive flick.
 */
export const STICK_LANE_DEADZONE = 0.5;

/**
 * The keyboard map: arrows and WASD, by PHYSICAL key (`KeyboardEvent.code`),
 * so WASD stays under the same four fingers on AZERTY and Dvorak. `key` is
 * accepted as a fallback for the arrows only, where the two agree on every
 * layout.
 */
export function laneForKey(code: string, key?: string): RhythmLane | null {
    switch (code) {
        case 'ArrowLeft':
        case 'KeyA':
            return 'left';
        case 'ArrowDown':
        case 'KeyS':
            return 'down';
        case 'ArrowUp':
        case 'KeyW':
            return 'up';
        case 'ArrowRight':
        case 'KeyD':
            return 'right';
        default:
            break;
    }
    switch (key) {
        case 'ArrowLeft':
            return 'left';
        case 'ArrowDown':
            return 'down';
        case 'ArrowUp':
            return 'up';
        case 'ArrowRight':
            return 'right';
        default:
            return null;
    }
}

/**
 * Lanes held on a pad: d-pad, left stick, and the face-button diamond.
 *
 * The face buttons are mapped POSITIONALLY on the W3C standard layout — 0 is
 * the bottom button, 1 the right, 2 the left, 3 the top — so the diamond
 * reads as the same four directions as the d-pad. That is a real affordance
 * rather than a convenience: on a lot of pads the d-pad is the worst input on
 * the controller, and a rhythm game is the one place that shows.
 */
export function laneStateFromPad(pad: Gamepad | null): LaneHeld {
    if (!pad) return NO_LANES_HELD;

    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    return {
        left:
            lx < -STICK_LANE_DEADZONE ||
            padButtonPressed(pad, LibGamepadButton.DPAD_LEFT) ||
            padButtonPressed(pad, LibGamepadButton.X),
        right:
            lx > STICK_LANE_DEADZONE ||
            padButtonPressed(pad, LibGamepadButton.DPAD_RIGHT) ||
            padButtonPressed(pad, LibGamepadButton.B),
        up:
            ly < -STICK_LANE_DEADZONE ||
            padButtonPressed(pad, LibGamepadButton.DPAD_UP) ||
            padButtonPressed(pad, LibGamepadButton.Y),
        down:
            ly > STICK_LANE_DEADZONE ||
            padButtonPressed(pad, LibGamepadButton.DPAD_DOWN) ||
            padButtonPressed(pad, LibGamepadButton.A),
    };
}

/** Lanes that went from up to down between two samples, in screen order. */
export function risingEdges(previous: LaneHeld, next: LaneHeld): RhythmLane[] {
    return RHYTHM_LANES.filter(lane => next[lane] && !previous[lane]);
}
