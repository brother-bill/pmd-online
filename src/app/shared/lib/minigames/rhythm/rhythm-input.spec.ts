import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LibGamepadButton } from '@singularity/ngx-ui';

import {
    NO_LANES_HELD,
    STICK_LANE_DEADZONE,
    laneForKey,
    laneStateFromPad,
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

/** The overlay's own source, read from disk (see the note above). */
function readOverlaySource(): string {
    // `process` reached through globalThis — a bare `process` fails the
    // bundle step in this builder (see ui-scale.config.spec.ts).
    const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
    return readFileSync(
        join(
            nodeProcess?.cwd() ?? '',
            'src/app/shared/components/overlays/rhythm/rhythm-overlay.component.ts',
        ),
        'utf8',
    );
}
