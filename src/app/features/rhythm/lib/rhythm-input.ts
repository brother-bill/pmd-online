/**
 * Lane input: keyboard, WASD and gamepad → the four lanes (doc 26 §10.5),
 * plus the one pad button that LEAVES a run (`quitHeldOnPad`, at the bottom).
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
 * ⚠ Owning them is something the overlay ARRANGES, not something that is true
 * by default. It reaches them through `DialogService.claimInput`, and for a
 * while it did not reach them at all: that bridge drives the top CDK pane or a
 * panel that has claimed the input, and this overlay is neither until it says
 * so — so Again and Leave were mouse-only and "the menu half is somebody
 * else's job" was a sentence in this comment rather than a thing any code did.
 * See `RhythmOverlayComponent`'s class doc.
 *
 * ## Why edges and not "is held"
 *
 * A held arrow must hit ONE note, not every note that scrolls under it while
 * the key is down. So the loop samples a `LaneHeld` every frame and plays the
 * rising edges — `risingEdges(previous, current)` — which is also what makes
 * a keyboard's auto-repeat harmless.
 */
import { LibGamepadButton } from '@singularity/ngx-ui';

import { RHYTHM_LANES, type RhythmLane } from '../config/rhythm.config';
import { padButtonPressed } from '../../../shared/lib/input/gamepad-poll';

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

/**
 * The pad's way OUT of a run — and the reason it is not Ⓑ (owner playtest
 * 2026-09-21: *"On mobile, I couldn't leave the rhythm game until it was over.
 * I was locked into it when I could leave on keyboard with escape"*).
 *
 * Ⓑ is the app's back/cancel everywhere else — `INPUT_ACTIONS.HOME_BACK`,
 * `DialogService`, the hub menu, fishing's leave — so it is the first button
 * anybody reaches for, and the touch deck draws it a thumb away. It cannot be
 * the answer HERE, because in this game **every face button is a lane**: the
 * diamond is read positionally above, and Ⓑ is the RIGHT lane. A quit on Ⓑ
 * would eject a player for playing the right-hand arrow, which is the same
 * mistake the club already fixed once and documented — "that is why Ⓑ no
 * longer leaves — a club that left on the run button would eject anybody who
 * tried to run across it" (`club.scene.ts:pollPad`).
 *
 * So leaving goes on the two buttons that are NOT lanes and are not claimed by
 * anything in this room: START (the menu key — the touch deck draws a START
 * pill, and nothing registers it outside the hub and the dungeon) and SELECT
 * beside it. The keyboard's Escape and the overlay's on-screen Leave control
 * reach the same single `RhythmService.quit()`.
 */
export const QUIT_BUTTONS: readonly number[] = [
    LibGamepadButton.START,
    LibGamepadButton.SELECT,
];

/**
 * True while a "leave the run" button is held. HELD, not pressed: the caller
 * edge-detects, exactly as the lanes do — a held START must leave once, and
 * `quit()` is not idempotent-per-frame cheap (it settles and pays).
 */
export function quitHeldOnPad(pad: Gamepad | null): boolean {
    return QUIT_BUTTONS.some(button => padButtonPressed(pad, button));
}

/**
 * The pad's nudges (doc 72 §6), on the four shoulder buttons — the only ones
 * left that are neither a lane nor the way out: LB / RB pick which friend's
 * preview is targeted, RT shakes that friend, LT cheers the floor.
 */
export type RhythmPadNudge = 'prev' | 'next' | 'shake' | 'cheer';

export const NUDGE_BUTTONS: Readonly<Record<RhythmPadNudge, number>> = {
    prev: LibGamepadButton.LB,
    next: LibGamepadButton.RB,
    shake: LibGamepadButton.RT,
    cheer: LibGamepadButton.LT,
};

export type NudgeHeld = Readonly<Record<RhythmPadNudge, boolean>>;

export const NO_NUDGES_HELD: NudgeHeld = { prev: false, next: false, shake: false, cheer: false };

export function nudgeStateFromPad(pad: Gamepad | null): NudgeHeld {
    if (!pad) return NO_NUDGES_HELD;
    return {
        prev: padButtonPressed(pad, NUDGE_BUTTONS.prev),
        next: padButtonPressed(pad, NUDGE_BUTTONS.next),
        shake: padButtonPressed(pad, NUDGE_BUTTONS.shake),
        cheer: padButtonPressed(pad, NUDGE_BUTTONS.cheer),
    };
}

/** Nudge buttons that went down between two samples. */
export function nudgeEdges(previous: NudgeHeld, next: NudgeHeld): RhythmPadNudge[] {
    return (Object.keys(NUDGE_BUTTONS) as RhythmPadNudge[]).filter(name => next[name] && !previous[name]);
}

/** The keyboard's nudges: 1–3 shake that friend's preview, C cheers. Null for any other key. */
export function nudgeForKey(code: string): { act: 'shake'; slot: number } | { act: 'cheer' } | null {
    if (code === 'KeyC') return { act: 'cheer' };
    const digit = /^(?:Digit|Numpad)([1-3])$/.exec(code);
    return digit ? { act: 'shake', slot: Number(digit[1]) - 1 } : null;
}
