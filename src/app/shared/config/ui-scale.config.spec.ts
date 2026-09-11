import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    MIN_UI_MAGNIFICATION,
    UI_DESIGN_FONT_SCALE,
    UI_DESIGN_HEIGHT,
    UI_DESIGN_WIDTH,
    UI_SCALE_VARS,
    computeUiScaleVars,
} from './ui-scale.config';

/**
 * The guard against the two magnification chains splitting again.
 *
 * The app magnifies its UI two ways, because it has two mount points: the
 * HUD is `transform: scale(--ui-scale)` with a font multiplier on top, and a
 * CDK dialog pane is `zoom`. They are SUPPOSED to land on the same effective
 * magnification. Before this, nothing made them: the scale carried a 0.42
 * floor, the zoom carried a 1.3 one that only engaged on touch devices, and
 * between fit scales 0.42 and 0.433 the HUD and the dialogs were genuinely
 * different sizes.
 *
 * So this file asserts two separate things:
 *
 * 1. **Numerically** — at a spread of real viewport sizes, the HUD chain and
 *    the dialog chain, computed from the properties that actually ship,
 *    agree. Both are read out of one `computeUiScaleVars()` result rather
 *    than re-derived here, so a re-split cannot hide behind a spec that
 *    restates the formula.
 * 2. **In the CSS** — that the two stylesheets still consume those
 *    properties (and their pre-measurement fallbacks still match the TS
 *    constant) rather than hard-coding a magnification of their own. jsdom
 *    has no cascade for custom properties, so the wiring is checked as
 *    source text; that is the half a numeric spec cannot see.
 */

/** Container sizes to check parity at: desktop, laptop, small window, phones. */
const VIEWPORTS = [
    { name: '1920x1080 (design size)', w: 1920, h: 1080 },
    { name: '2560x1440 (above design size)', w: 2560, h: 1440 },
    { name: '1366x768 (laptop)', w: 1366, h: 768 },
    { name: '960x540 (half-size window)', w: 960, h: 540 },
    { name: '844x390 (phone, landscape)', w: 844, h: 390 },
    { name: '390x844 (phone, portrait)', w: 390, h: 844 },
    { name: '320x480 (smallest supported)', w: 320, h: 480 },
    { name: '1920x400 (short and wide)', w: 1920, h: 400 },
];

const num = (vars: Record<string, string>, name: string) => Number.parseFloat(vars[name]);

/**
 * The HUD's effective text magnification: its geometry is scaled by the
 * wrapper transform, and its text multiplies by the design font scale on top
 * (base-ui-overlay.component.scss).
 */
const hudMagnification = (vars: Record<string, string>) =>
    num(vars, '--ui-scale') * num(vars, '--ui-design-font-scale');

/** A CDK pane's, which is the pane zoom (styles.scss `.pmd-dialog-pane`). */
const dialogMagnification = (vars: Record<string, string>) => num(vars, '--ui-magnification');

describe('UI magnification — one model, two mount points', () => {
    for (const { name, w, h } of VIEWPORTS) {
        describe(name, () => {
            const vars = computeUiScaleVars(w, h);

            it('magnifies the HUD and a dialog by the same amount', () => {
                // toBeCloseTo, not toBe: --ui-scale is magnification / 3, so
                // multiplying it back by 3 costs a float ulp (1.3 -> 1.3000000000000003).
                // Ten decimal places is far below a subpixel at any zoom.
                expect(hudMagnification(vars)).toBeCloseTo(dialogMagnification(vars), 10);
            });

            it('never magnifies below the one legibility floor', () => {
                expect(dialogMagnification(vars)).toBeGreaterThanOrEqual(MIN_UI_MAGNIFICATION);
                expect(hudMagnification(vars)).toBeGreaterThanOrEqual(
                    MIN_UI_MAGNIFICATION - 1e-9,
                );
            });

            it('floors both chains at the same viewport, or neither', () => {
                const atFloor = (m: number) => Math.abs(m - MIN_UI_MAGNIFICATION) < 1e-9;
                expect(atFloor(hudMagnification(vars))).toBe(
                    atFloor(dialogMagnification(vars)),
                );
            });

            it('undoes the pane zoom exactly for viewport-relative caps', () => {
                expect(num(vars, '--ui-dialog-zoom-inv') * dialogMagnification(vars)).toBeCloseTo(
                    1,
                    10,
                );
            });

            it('sizes the design box to cover the container exactly', () => {
                expect(num(vars, '--ui-box-w') * num(vars, '--ui-scale')).toBeCloseTo(w, 6);
                expect(num(vars, '--ui-box-h') * num(vars, '--ui-scale')).toBeCloseTo(h, 6);
            });

            it('publishes every property the model owns', () => {
                for (const property of UI_SCALE_VARS) {
                    expect(vars[property], property).toBeTruthy();
                    expect(Number.isNaN(Number.parseFloat(vars[property]))).toBe(false);
                }
            });
        });
    }

    it('is unchanged at the design size: scale 1, magnification 3, a 1920x1080 box', () => {
        // The no-visual-regression lock for every desktop: a 16:9 container
        // at or above the design size must still compute exactly what it did
        // before the two chains were merged.
        const vars = computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT);
        expect(vars['--ui-scale']).toBe('1');
        expect(vars['--ui-magnification']).toBe(String(UI_DESIGN_FONT_SCALE));
        expect(vars['--ui-box-w']).toBe('1920px');
        expect(vars['--ui-box-h']).toBe('1080px');
    });

    it('tracks the container above the floor, on the constrained axis', () => {
        // Half-size window: everything halves, both chains together. This is
        // the band where a second floor used to be able to hide.
        const vars = computeUiScaleVars(960, 540);
        expect(num(vars, '--ui-scale')).toBeCloseTo(0.5, 10);
        expect(dialogMagnification(vars)).toBeCloseTo(1.5, 10);
        // Letterboxed: the short axis wins, and both chains follow it.
        const wide = computeUiScaleVars(3840, 1080);
        expect(num(wide, '--ui-scale')).toBeCloseTo(1, 10);
        expect(hudMagnification(wide)).toBeCloseTo(dialogMagnification(wide), 10);
    });

    it('floors at one viewport size, not two', () => {
        // Just under the floor's fit scale (1.3 / 3 = 0.43333): floored.
        // Just over: tracking. One transition, shared by both chains.
        const belowW = UI_DESIGN_WIDTH * (MIN_UI_MAGNIFICATION / UI_DESIGN_FONT_SCALE - 0.01);
        const below = computeUiScaleVars(belowW, UI_DESIGN_HEIGHT);
        expect(dialogMagnification(below)).toBe(MIN_UI_MAGNIFICATION);
        expect(hudMagnification(below)).toBeCloseTo(MIN_UI_MAGNIFICATION, 10);

        const aboveW = UI_DESIGN_WIDTH * (MIN_UI_MAGNIFICATION / UI_DESIGN_FONT_SCALE + 0.01);
        const above = computeUiScaleVars(aboveW, UI_DESIGN_HEIGHT);
        expect(dialogMagnification(above)).toBeGreaterThan(MIN_UI_MAGNIFICATION);
        expect(hudMagnification(above)).toBeCloseTo(dialogMagnification(above), 10);
    });
});

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

describe('UI magnification — the CSS reads the model rather than restating it', () => {
    const globalStyles = read('src/styles.scss');
    const overlayStyles = read(
        'src/app/core/components/phaser-game/base-ui/base-ui-overlay.component.scss',
    );

    it('zooms CDK panes by --ui-magnification itself', () => {
        expect(globalStyles).toMatch(/\.pmd-dialog-pane\s*\{[^}]*zoom:\s*var\(--ui-magnification/);
    });

    it('derives the design-space font multiplier from the same constant', () => {
        expect(overlayStyles).toMatch(
            /--ui-font-scale:\s*var\(--ui-design-font-scale/,
        );
        // The transform is the other half of design space's chain; if this
        // ever stops being --ui-scale, hudMagnification() above is a lie.
        expect(overlayStyles).toMatch(/transform:\s*scale\(var\(--ui-scale/);
    });

    it('declares --ui-font-scale at :root so screen space is not a bare fallback', () => {
        // A dialog writing `calc(13px * var(--ui-font-scale, 1))` used to hit
        // an UNSET variable in the body-level CDK overlay container and work
        // by luck. The declaration is what makes it a contract.
        expect(globalStyles).toMatch(/--ui-font-scale:\s*1\s*;/);
    });

    it('keeps every CSS fallback pinned to UI_DESIGN_FONT_SCALE', () => {
        const fallbacks = [
            /--ui-magnification:\s*([\d.]+)\s*;/.exec(globalStyles)?.[1],
            /--ui-font-scale:\s*var\(--ui-design-font-scale,\s*([\d.]+)\)/.exec(
                overlayStyles,
            )?.[1],
        ];
        for (const fallback of fallbacks) {
            expect(fallback).toBeDefined();
            expect(Number(fallback)).toBe(UI_DESIGN_FONT_SCALE);
        }
    });

    it('leaves no second magnification chain behind', () => {
        // --ui-dialog-zoom was the old restatement of --ui-magnification, set
        // from a second floor. Nothing should read or write it again; the
        // INVERSE (--ui-dialog-zoom-inv) is a different property and stays.
        const sources = [globalStyles, overlayStyles].join('\n');
        expect(sources).not.toMatch(/--ui-dialog-zoom(?!-inv)/);
    });

    it('computes the floor in exactly one place', () => {
        const component = read(
            'src/app/core/components/phaser-game/base-ui/base-ui-overlay.component.ts',
        );
        // The component publishes what the config computed; it must not clamp,
        // branch on device type, or otherwise reintroduce a per-chain floor.
        expect(component).not.toMatch(/Math\.max|Math\.min/);
        expect(component).toContain('computeUiScaleVars');
    });
});
