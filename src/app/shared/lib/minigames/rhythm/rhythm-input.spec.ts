import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LibGamepadButton } from '@singularity/ngx-ui';

import {
    NO_LANES_HELD,
    QUIT_BUTTONS,
    STICK_LANE_DEADZONE,
    laneForKey,
    laneStateFromPad,
    quitHeldOnPad,
    risingEdges,
} from './rhythm-input';

/** A standard-mapping pad with the named buttons down and the given axes. */
function pad(opts: { buttons?: number[]; axes?: number[] } = {}): Gamepad {
    const down = new Set(opts.buttons ?? []);
    return {
        axes: opts.axes ?? [0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: down.has(i),
            touched: down.has(i),
            value: down.has(i) ? 1 : 0,
        })),
        connected: true,
        id: 'spec',
        index: 0,
        mapping: 'standard',
        timestamp: 0,
    } as unknown as Gamepad;
}

describe('laneForKey', () => {
    it('maps the arrows and WASD to the four lanes', () => {
        expect(laneForKey('ArrowLeft')).toBe('left');
        expect(laneForKey('ArrowDown')).toBe('down');
        expect(laneForKey('ArrowUp')).toBe('up');
        expect(laneForKey('ArrowRight')).toBe('right');
        expect(laneForKey('KeyA')).toBe('left');
        expect(laneForKey('KeyS')).toBe('down');
        expect(laneForKey('KeyW')).toBe('up');
        expect(laneForKey('KeyD')).toBe('right');
    });

    it('maps WASD by physical key, so a non-QWERTY layout keeps the shape', () => {
        // AZERTY: the key under `KeyA` reports key 'q'. The lane follows the
        // finger, not the legend.
        expect(laneForKey('KeyA', 'q')).toBe('left');
        // And a QWERTY 'a' pressed on some other code is NOT a lane.
        expect(laneForKey('KeyJ', 'a')).toBeNull();
    });

    it('falls back to key for the arrows only', () => {
        expect(laneForKey('', 'ArrowUp')).toBe('up');
        expect(laneForKey('', 'w')).toBeNull();
    });

    it('ignores everything else', () => {
        expect(laneForKey('Space', ' ')).toBeNull();
        expect(laneForKey('Escape', 'Escape')).toBeNull();
    });
});

describe('laneStateFromPad', () => {
    it('holds nothing without a pad', () => {
        expect(laneStateFromPad(null)).toEqual(NO_LANES_HELD);
        expect(laneStateFromPad(pad())).toEqual(NO_LANES_HELD);
    });

    it('reads the d-pad', () => {
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.DPAD_UP] }))).toMatchObject({
            up: true,
            down: false,
        });
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.DPAD_LEFT] })).left).toBe(true);
    });

    it('reads the face-button diamond positionally', () => {
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.A] })).down).toBe(true);
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.B] })).right).toBe(true);
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.X] })).left).toBe(true);
        expect(laneStateFromPad(pad({ buttons: [LibGamepadButton.Y] })).up).toBe(true);
    });

    it('reads the stick past a deadzone wider than movement uses', () => {
        const inside = STICK_LANE_DEADZONE - 0.05;
        expect(laneStateFromPad(pad({ axes: [inside, 0] })).right).toBe(false);
        expect(laneStateFromPad(pad({ axes: [STICK_LANE_DEADZONE + 0.05, 0] })).right).toBe(true);
        expect(laneStateFromPad(pad({ axes: [0, -1] })).up).toBe(true);
    });

    it('lets two lanes be held at once — chords are legal', () => {
        const state = laneStateFromPad(
            pad({ buttons: [LibGamepadButton.DPAD_UP, LibGamepadButton.DPAD_LEFT] }),
        );
        expect(state.up && state.left).toBe(true);
    });
});

describe('risingEdges', () => {
    it('reports only lanes that went from up to down', () => {
        const held = { ...NO_LANES_HELD, up: true };
        expect(risingEdges(NO_LANES_HELD, held)).toEqual(['up']);
        // Still held next frame: no second note is eaten.
        expect(risingEdges(held, held)).toEqual([]);
        expect(risingEdges(held, NO_LANES_HELD)).toEqual([]);
    });

    it('returns edges in screen order, so a chord reads left to right', () => {
        const all = { left: true, down: true, up: true, right: true };
        expect(risingEdges(NO_LANES_HELD, all)).toEqual(['left', 'down', 'up', 'right']);
    });
});

/**
 * The way OUT on a pad (owner, 2026-09-21: *"On mobile, I couldn't leave the
 * rhythm game until it was over"*).
 *
 * The hard part of this is not the reading, it is WHICH BUTTONS, so that is
 * what these lock: the two that are not lanes, and the four that are. A quit
 * that crept onto the face diamond would be a quit a player triggers by
 * playing the right-hand arrow.
 */
describe('quitHeldOnPad', () => {
    it('reads the two menu buttons', () => {
        expect(quitHeldOnPad(pad({ buttons: [LibGamepadButton.START] }))).toBe(true);
        expect(quitHeldOnPad(pad({ buttons: [LibGamepadButton.SELECT] }))).toBe(true);
        expect(QUIT_BUTTONS).toEqual([LibGamepadButton.START, LibGamepadButton.SELECT]);
    });

    it('never reads the face diamond — every one of those is a LANE', () => {
        for (const button of [
            LibGamepadButton.A,
            LibGamepadButton.B,
            LibGamepadButton.X,
            LibGamepadButton.Y,
        ]) {
            expect(quitHeldOnPad(pad({ buttons: [button] }))).toBe(false);
            // …and the lane is still there to be played.
            expect(laneStateFromPad(pad({ buttons: [button] }))).not.toEqual(NO_LANES_HELD);
        }
    });

    it('never reads a direction, on the d-pad or the stick', () => {
        expect(quitHeldOnPad(pad({ buttons: [LibGamepadButton.DPAD_LEFT] }))).toBe(false);
        expect(quitHeldOnPad(pad({ axes: [0, -1] }))).toBe(false);
    });

    it('holds nothing without a pad, or with an idle one', () => {
        expect(quitHeldOnPad(null)).toBe(false);
        expect(quitHeldOnPad(pad())).toBe(false);
    });

    it('is a HELD reading, so the caller can edge-detect it', () => {
        // Nothing in here is stateful: the same pad reads the same way twice,
        // and one press leaving once is the service's job (`padQuitDown`).
        const held = pad({ buttons: [LibGamepadButton.START] });
        expect(quitHeldOnPad(held)).toBe(true);
        expect(quitHeldOnPad(held)).toBe(true);
    });
});

/**
 * The fourth input path, which is not in this file because it cannot be: a
 * tap lands on a DOM element, so the overlay owns it. These assertions live
 * here anyway because they are about INPUT, and because the two mistakes
 * they lock are both silent — a receptor that stops taking `pointerdown`
 * leaves a phone with no way to play the lane in front of it, and a receptor
 * that stops being a named control leaves a screen-reader user with four
 * unlabelled boxes.
 *
 * Source-text assertions rather than a rendered component: mounting the
 * overlay needs RhythmService, MusicService, SaveService and a translation
 * loader, which is a lot of scaffolding to prove that a handler is bound.
 */
describe('the receptors are the touch path (doc 26 §10.5a)', () => {
    const source = readOverlaySource();

    it('binds a pointerdown to every receptor, not a click', () => {
        expect(source).toMatch(/\(pointerdown\)="tap\(\$event, lane\)"/);
        // `click` fires on RELEASE; a rhythm press is judged on the frame it
        // happens, so the press path must never be a click.
        expect(source).not.toMatch(/class="receptor"[\s\S]{0,400}\(click\)=/);
    });

    it('names each receptor for assistive tech', () => {
        expect(source).toMatch(/\[attr\.aria-label\]="t\(laneName\(lane\)\)"/);
    });

    it('keeps a 2.5.8 target under the smallest magnification', () => {
        // 56 design px x the 1.3 magnification floor / the design font scale
        // 3 = 24.3 real px, which is SC 2.5.8's minimum.
        expect(source).toMatch(/min-width:\s*56px/);
        expect(source).toMatch(/min-height:\s*56px/);
    });
});

/**
 * The Leave control, for the same reason the receptors are asserted here: it
 * is INPUT, and every way it can regress is silent. A phone with no Leave
 * control and no pad on screen is a game you cannot get out of, which is the
 * bug this block exists to keep fixed.
 */
describe('the run can be left without a keyboard (2.1.1 / 2.5.8)', () => {
    const source = readOverlaySource();

    it('draws a Leave control while the song is running', () => {
        expect(source).toMatch(/libGameBtn variant="secondary" class="action leave"/);
        expect(source).toMatch(/\(click\)="leaveRun\(\)"/);
    });

    it('routes it to the service’s one quit, never a payout of its own', () => {
        expect(withoutComments(source)).toMatch(
            /leaveRun\(\): void \{[\s\S]{0,200}rhythm\.quit\(\)/,
        );
        // The guard that makes a double fire harmless: the tap that lands in
        // the frame a song ends finds the run already over.
        expect(withoutComments(source)).toMatch(
            /leaveRun\(\): void \{\s*if \(!this\.rhythm\.running\(\)\) return;/,
        );
    });

    it('keeps it out of the lanes it must not be tapped instead of', () => {
        // In the TOPBAR, above the highway — not in `.controls` next to the
        // receptors, where a thumb aiming at the right-hand arrow would find
        // it at ~2.2 notes a second.
        expect(source).toMatch(/class="topbar-end"[\s\S]{0,900}libGameBtn variant="secondary" class="action leave"/);
    });

    it('is reachable by keyboard, which an aria-hidden header would have broken', () => {
        // A focusable button inside an aria-hidden subtree is a control AT
        // cannot name but Tab still lands on.
        expect(source).not.toMatch(/<header class="topbar" aria-hidden/);
    });

    it('is named by the same key as the results panel’s Leave', () => {
        expect(source).toMatch(/t\('story\.rhythm\.ui\.leave'\)/);
    });
});

/**
 * Two ways this overlay has already drifted out of the app's look, both of
 * which read as "it works" in code review and neither of which a typecheck
 * can see.
 */
describe('the overlay wears the app’s chrome (doc 26 §10.5)', () => {
    const source = readOverlaySource();

    it('declares the game font, so it cannot fall back to the browser serif', () => {
        // Shipped 2026-09-20 with no font-family at all: every word on the
        // highway and the results panel rendered in Times while the menu
        // beside it rendered in Pokemon-MD. That WAS the "it doesn't match".
        expect(source).toMatch(/font-family:\s*var\(--font-family-base/);
    });

    it('never substitutes --pmd-menu-border into a border shorthand', () => {
        // It is a border-IMAGE value (`url(...) 8`); in a `border` shorthand
        // the whole declaration is invalid at computed-value time and the
        // panel loses its border the moment the CDN asset loads.
        //
        // Comments stripped first, because the class doc QUOTES the broken
        // declaration to explain it — an audit that cannot tell the bug from
        // the note about the bug is an audit nobody can document around.
        expect(withoutComments(source)).not.toMatch(/border:[^;]*var\(--pmd-menu-border/);
        expect(source).toMatch(/border-image:\s*var\(--pmd-menu-border\)/);
    });
});

/** Block and line comments out, so an audit cannot match prose. */
function withoutComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * The overlay's source and its highway's (the receptors moved there with
 * doc 72's redraw), read from disk (see the note above), as one text.
 */
function readOverlaySource(): string {
    // `process` reached through globalThis — a bare `process` fails the
    // bundle step in this builder (see ui-scale.config.spec.ts).
    const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
    const dir = join(nodeProcess?.cwd() ?? '', 'src/app/shared/components/overlays/rhythm');
    return ['rhythm-overlay.component.ts', 'rhythm-highway.component.ts']
        .map(file => readFileSync(join(dir, file), 'utf8'))
        .join('\n');
}
