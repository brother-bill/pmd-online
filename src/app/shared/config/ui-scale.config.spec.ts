import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, relative as relativePath } from 'node:path';
import { appSourceFiles } from '../../../testing/app-sources';
import { NON_TEXT_INPUT_TYPES } from '../lib/input/typed-text';
import {
    MAX_UI_MAGNIFICATION,
    MIN_UI_MAGNIFICATION,
    UI_CHROME_MAX_MAGNIFICATION,
    UI_DESIGN_FONT_SCALE,
    UI_DESIGN_HEIGHT,
    UI_DESIGN_WIDTH,
    UI_DIALOG_WIDTH_FRACTION,
    UI_DIALOG_HEIGHT_FRACTION,
    UI_FALLBACK_LINE_HEIGHT,
    UI_FONT_LINE_HEIGHT,
    UI_OVERLAY_GUTTER_PX,
    UI_OVERSIZE_TRACKING,
    UI_PHONE_LAYOUT_QUERY,
    UI_PHONE_MAX_SHORT_SIDE_PX,
    UI_PHONE_STORY_BOX_FRACTION,
    UI_REFLOW_WIDTH,
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_MAX,
    UI_SCALE_PREF_MIN,
    UI_SCALE_PREF_STEP,
    UI_SCALE_PREF_STEPS,
    UI_SCALE_VARS,
    UI_TEXT_FLOOR_PX,
    UI_TOUCH_TARGET_PX,
    ICON_GRID_PORTRAIT_PX,
    ICON_GRID_PORTRAIT_UPSCALE,
    clampUiScalePref,
    computeUiScaleVars,
    isPhoneLayout,
    uiMagnificationFloor,
    UI_FIELD_FONT_MIN_PX,
} from './ui-scale.config';
import {
    APP_ROOT,
    readUiFont,
    uiFontAdvances,
    uiFontCodepoints,
} from '../../../testing/ui-font-metrics';
import { enInstant, enNode } from '../../../testing/en-pack';
import { dialogDirs } from '../../../testing/dialog-dirs';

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
                const floor = uiMagnificationFloor(w);
                expect(dialogMagnification(vars)).toBeGreaterThanOrEqual(floor);
                expect(hudMagnification(vars)).toBeGreaterThanOrEqual(floor - 1e-9);
            });

            it('never magnifies above the ceiling, automatically', () => {
                // The preference is what may exceed the ceiling; the
                // container on its own may not.
                expect(dialogMagnification(vars)).toBeLessThanOrEqual(MAX_UI_MAGNIFICATION);
                expect(hudMagnification(vars)).toBeLessThanOrEqual(
                    MAX_UI_MAGNIFICATION + 1e-9,
                );
            });

            it('leaves a dialog its reflow width whenever the screen can grant it', () => {
                // SC 1.4.10 in the app's own units: a pane capped at 96dvw,
                // divided by the magnification, is how many authored px the
                // layout inside it gets. Below 320 the content is clipped
                // rather than laid out — the "ellipsing in dialogs" report.
                //
                // It holds at every size for two different reasons, which is
                // why it is asserted at every size: above the floor the fit
                // scale alone leaves 614+ authored px (0.96 x 1920 / 3), and
                // at the floor the cap IS this budget.
                const authoredWidth =
                    (UI_DIALOG_WIDTH_FRACTION * w) / dialogMagnification(vars);
                expect(authoredWidth).toBeGreaterThanOrEqual(UI_REFLOW_WIDTH - 1e-6);
            });

            it('floors both chains at the same viewport, or neither', () => {
                const floor = uiMagnificationFloor(w);
                const atFloor = (m: number) => Math.abs(m - floor) < 1e-9;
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

    it('splits a container bigger than the canvas between text size and box area', () => {
        // Both halves of the 1440p history in one table. Pinning at the
        // design size (what shipped 2026-09-21) read as "too small at 1440p";
        // tracking linearly (what it replaced) read as "the same two list
        // rows, just bigger". UI_OVERSIZE_TRACKING gives BOTH more text than
        // pinning and more box than tracking, and the box lands on the
        // geometric mean of the authored size and the container.
        for (const [w, h, magnification] of [
            [2560, 1440, 3 * Math.sqrt(4 / 3)],
            [3840, 2160, 3 * Math.sqrt(2)],
        ]) {
            const vars = computeUiScaleVars(w, h);
            expect(dialogMagnification(vars), `${w}x${h}`).toBeCloseTo(magnification, 10);
            // More text than the old ceiling gave...
            expect(dialogMagnification(vars)).toBeGreaterThan(UI_DESIGN_FONT_SCALE);
            // ...and more box than linear tracking gave (which held the box
            // at the authored 1920x1080 on every monitor above the canvas).
            expect(num(vars, '--ui-box-w')).toBeGreaterThan(UI_DESIGN_WIDTH);
            expect(num(vars, '--ui-box-w')).toBeCloseTo(Math.sqrt(UI_DESIGN_WIDTH * w), 6);
            expect(num(vars, '--ui-box-h')).toBeCloseTo(Math.sqrt(UI_DESIGN_HEIGHT * h), 6);
        }
        // Sublinear, not merely "bigger": doubling the container must not
        // double the text, or the 2026-09-21 report is back.
        const at1080 = dialogMagnification(computeUiScaleVars(1920, 1080));
        const at4k = dialogMagnification(computeUiScaleVars(3840, 2160));
        expect(at4k).toBeGreaterThan(at1080);
        expect(at4k).toBeLessThan(at1080 * 2);
        // The exponent is the thing being asserted, so a change to it has to
        // come here rather than land as four new magic numbers above.
        expect(UI_OVERSIZE_TRACKING).toBeGreaterThan(0);
        expect(UI_OVERSIZE_TRACKING).toBeLessThan(1);

        // The ceiling is a backstop past every real display: 4K is under it,
        // 8K is on it, and there --ui-scale pins and only the box grows.
        expect(at4k).toBeLessThan(MAX_UI_MAGNIFICATION);
        const huge = computeUiScaleVars(7680, 4320);
        expect(dialogMagnification(huge)).toBe(MAX_UI_MAGNIFICATION);
        expect(num(huge, '--ui-box-w')).toBeCloseTo(
            (7680 * UI_DESIGN_FONT_SCALE) / MAX_UI_MAGNIFICATION,
            6,
        );

        // ...and the split engages exactly AT the design size, not before:
        // one step under it the container is still what decides, linearly.
        const under = computeUiScaleVars(UI_DESIGN_WIDTH - 192, UI_DESIGN_HEIGHT - 108);
        expect(dialogMagnification(under)).toBeCloseTo(UI_DESIGN_FONT_SCALE * 0.9, 10);
    });

    it('caps the floor at the width, so a phone is not magnified past its own screen', () => {
        // A 390px phone used to floor at a flat 1.3 and hand a 96dvw pane
        // 300 authored px — under SC 1.4.10's 320, i.e. clipped content.
        expect(uiMagnificationFloor(390)).toBeCloseTo(1.17, 10);
        expect(uiMagnificationFloor(320)).toBeCloseTo(0.96, 10);
        expect(dialogMagnification(computeUiScaleVars(390, 180))).toBeCloseTo(1.17, 10);

        // Wherever the cap binds, the design box is exactly this wide —
        // whatever the phone is. The budget IS the box, by construction, and
        // it is the number the quiz-dock matrix below has to lay out in.
        const cappedBoxWidth = (UI_DESIGN_FONT_SCALE * UI_REFLOW_WIDTH) / UI_DIALOG_WIDTH_FRACTION;
        expect(cappedBoxWidth).toBeCloseTo(1000, 6);
        for (const [w, h] of [
            [320, 480],
            [360, 202.5],
            [390, 180],
        ]) {
            expect(num(computeUiScaleVars(w, h), '--ui-box-w'), `${w}x${h}`).toBeCloseTo(
                cappedBoxWidth,
                6,
            );
        }

        // Inert everywhere the screen can afford the flat floor — which is
        // every container from a 434px-wide one upward, desktops included.
        const firstAfforded = (UI_REFLOW_WIDTH * MIN_UI_MAGNIFICATION) / UI_DIALOG_WIDTH_FRACTION;
        expect(firstAfforded).toBeCloseTo(433.33, 2);
        for (const width of [434, 844, 1366, 1920, 3840]) {
            expect(uiMagnificationFloor(width), `${width}px`).toBe(MIN_UI_MAGNIFICATION);
        }

        // A container that has not been measured yet (0, or a detached
        // element) must not compute a floor of 0 and publish a 0x interface.
        for (const rubbish of [0, -10, Number.NaN]) {
            expect(uiMagnificationFloor(rubbish)).toBe(MIN_UI_MAGNIFICATION);
        }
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

/**
 * The player's magnification preference (WCAG 2.2 SC 1.4.4).
 *
 * It multiplies into the SAME `--ui-magnification` the two chains already
 * share, upstream of where they split, so the interesting question is not
 * "does it scale" but "does every invariant the model already had survive
 * at every step of the range" — parity, the floor, the pane's viewport cap
 * and the design box covering the container. Those four are the whole of
 * what keeps the UI on-screen, so they are re-asserted per step rather than
 * only at 1x.
 */
describe('UI magnification — the player preference', () => {
    it('enumerates the range as an ordered step grid', () => {
        expect(UI_SCALE_PREF_STEPS[0]).toBe(UI_SCALE_PREF_MIN);
        expect(UI_SCALE_PREF_STEPS[UI_SCALE_PREF_STEPS.length - 1]).toBe(UI_SCALE_PREF_MAX);
        expect(UI_SCALE_PREF_STEPS).toContain(UI_SCALE_PREF_DEFAULT);
        for (let i = 1; i < UI_SCALE_PREF_STEPS.length; i++) {
            expect(UI_SCALE_PREF_STEPS[i] - UI_SCALE_PREF_STEPS[i - 1]).toBeCloseTo(
                UI_SCALE_PREF_STEP,
                10,
            );
        }
        // SC 1.4.4 asks for 200%; the top of the range has to actually reach it.
        expect(UI_SCALE_PREF_MAX).toBeGreaterThanOrEqual(2);
    });

    it('snaps anything off-grid, out of range or not a number onto a step', () => {
        for (const step of UI_SCALE_PREF_STEPS) {
            expect(clampUiScalePref(step)).toBe(step);
        }
        expect(clampUiScalePref(UI_SCALE_PREF_MIN - 5)).toBe(UI_SCALE_PREF_MIN);
        expect(clampUiScalePref(UI_SCALE_PREF_MAX + 5)).toBe(UI_SCALE_PREF_MAX);
        expect(clampUiScalePref(1.3)).toBe(1.25);
        expect(clampUiScalePref(1.2)).toBe(1.25);
        for (const rubbish of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            expect(clampUiScalePref(rubbish)).toBe(UI_SCALE_PREF_DEFAULT);
        }
    });

    it('changes nothing at the default', () => {
        // The no-regression lock: a player who never opens the setting must
        // get byte-identical properties to before it shipped.
        for (const { w, h } of VIEWPORTS) {
            expect(computeUiScaleVars(w, h, UI_SCALE_PREF_DEFAULT)).toEqual(
                computeUiScaleVars(w, h),
            );
        }
        expect(computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT, UI_SCALE_PREF_DEFAULT)[
            '--ui-magnification'
        ]).toBe(String(UI_DESIGN_FONT_SCALE));
    });

    it('clamps a corrupted preference before it reaches the properties', () => {
        // A hand-edited localStorage blob must not be able to publish a 40x
        // interface — the service clamps on read, and so does this.
        const wild = computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT, 40);
        expect(wild).toEqual(computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT, UI_SCALE_PREF_MAX));
        const broken = computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT, Number.NaN);
        expect(broken).toEqual(computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT));
    });

    for (const preference of UI_SCALE_PREF_STEPS) {
        describe(`at ${preference}x`, () => {
            for (const { name, w, h } of VIEWPORTS) {
                it(`keeps every invariant on ${name}`, () => {
                    const vars = computeUiScaleVars(w, h, preference);

                    // 1. The two chains still agree — the preference lands
                    //    upstream of the split, so it cannot separate them.
                    expect(hudMagnification(vars)).toBeCloseTo(dialogMagnification(vars), 10);

                    // 2. No setting breaches the floor, which a reduction
                    //    takes down with it (owner, dec7 review 2026-12-06):
                    //    the bare floor at 1x and above, the floor times
                    //    the preference below.
                    expect(dialogMagnification(vars)).toBeGreaterThanOrEqual(
                        uiMagnificationFloor(w) * Math.min(1, preference) - 1e-9,
                    );

                    // 3. The largest setting cannot push a dialog off-screen:
                    //    the pane's 96dvw/92dvh caps multiply by this, so the
                    //    product staying 1 IS "capped to the real viewport".
                    expect(
                        num(vars, '--ui-dialog-zoom-inv') * dialogMagnification(vars),
                    ).toBeCloseTo(1, 10);

                    // 4. ...and cannot push the HUD off either: the design box
                    //    still covers the container exactly, so edge anchors
                    //    land on real edges. Magnifying costs design-space
                    //    area, never position.
                    expect(num(vars, '--ui-box-w') * num(vars, '--ui-scale')).toBeCloseTo(w, 6);
                    expect(num(vars, '--ui-box-h') * num(vars, '--ui-scale')).toBeCloseTo(h, 6);
                });
            }
        });
    }

    it('never shrinks the UI as the player asks for more of it', () => {
        for (const { name, w, h } of VIEWPORTS) {
            let previous = 0;
            for (const preference of UI_SCALE_PREF_STEPS) {
                const magnification = dialogMagnification(computeUiScaleVars(w, h, preference));
                expect(magnification, `${name} @ ${preference}x`).toBeGreaterThanOrEqual(previous);
                previous = magnification;
            }
        }
    });

    it('scales the whole range on a desktop, where nothing is floored', () => {
        const base = dialogMagnification(computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT));
        for (const preference of UI_SCALE_PREF_STEPS) {
            const vars = computeUiScaleVars(UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT, preference);
            expect(dialogMagnification(vars)).toBeCloseTo(base * preference, 10);
        }
    });

    it('reaches SC 1.4.4’s 200% above the ceiling too', () => {
        // The ceiling bounds the AUTOMATIC magnification only. If it were
        // re-applied after the preference, the resize control would be dead
        // on exactly the large monitors the ceiling engages on.
        for (const [w, h] of [
            [UI_DESIGN_WIDTH, UI_DESIGN_HEIGHT],
            [2560, 1440],
            [3840, 2160],
            [7680, 4320],
        ]) {
            const at1x = dialogMagnification(computeUiScaleVars(w, h));
            const at2x = dialogMagnification(computeUiScaleVars(w, h, UI_SCALE_PREF_MAX));
            expect(at2x, `${w}x${h}`).toBeCloseTo(at1x * UI_SCALE_PREF_MAX, 10);
        }
        // The 8K row above is the one that proves it: that container IS at
        // the ceiling automatically, so 200% of it can only come from the
        // preference landing outside the clamp.
        expect(dialogMagnification(computeUiScaleVars(7680, 4320))).toBe(MAX_UI_MAGNIFICATION);
        expect(
            dialogMagnification(computeUiScaleVars(7680, 4320, UI_SCALE_PREF_MAX)),
        ).toBeGreaterThan(MAX_UI_MAGNIFICATION);
    });

    it('still does something on a phone, where the automatic scale is floored', () => {
        // The reason the preference multiplies the FLOORED magnification and
        // not the raw fit: a portrait phone's raw magnification is ~0.5, so
        // multiplying that would leave the setting inert from 1x to 2.6x —
        // no effect at exactly the size where a player most wants one.
        const floor = uiMagnificationFloor(390);
        const at1x = dialogMagnification(computeUiScaleVars(390, 844));
        expect(at1x).toBeCloseTo(floor, 10);
        const at2x = dialogMagnification(computeUiScaleVars(390, 844, UI_SCALE_PREF_MAX));
        expect(at2x).toBeCloseTo(floor * UI_SCALE_PREF_MAX, 10);
        // ...and so does a reduction (Discord 2026-12-05, owner dec7 review
        // 2026-12-06): it used to be floored straight back to 1x, so every
        // step under 100% did nothing on a phone. The floor goes down with it.
        for (const preference of UI_SCALE_PREF_STEPS.filter(step => step < 1)) {
            const reduced = dialogMagnification(computeUiScaleVars(390, 844, preference));
            expect(reduced, `${preference}x`).toBeCloseTo(floor * preference, 10);
            expect(reduced, `${preference}x`).toBeLessThan(at1x);
        }
    });

    it('takes a reduction on every phone, portrait or landscape', () => {
        for (const [w, h] of [
            [320, 568],
            [360, 640],
            [390, 844],
            [844, 390],
            [932, 430],
        ]) {
            const at1x = dialogMagnification(computeUiScaleVars(w, h));
            const atMin = dialogMagnification(computeUiScaleVars(w, h, UI_SCALE_PREF_MIN));
            expect(atMin, `${w}x${h}`).toBeCloseTo(at1x * UI_SCALE_PREF_MIN, 10);
        }
    });
});

const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

/**
 * Every innermost `{ … }` block of `source`, with the brace-free text before
 * it: what `/([^{}]*)\{([^{}]*)\}/g` matches, in one pass. That regex scans a
 * brace-free run again from every start position it fails at, which is
 * quadratic in a long component file: 0.6s alone over the dialog components,
 * and 4.9s on a loaded whole-suite run (2026-11-29), near the 5s timeout.
 */
function innermostBlocks(source: string): [selector: string, body: string][] {
    const blocks: [string, string][] = [];
    let lastBrace = -1;
    let open = -1;
    let selectorStart = 0;
    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (char === '{') {
            open = i;
            selectorStart = lastBrace + 1;
            lastBrace = i;
        } else if (char === '}') {
            if (open !== -1) blocks.push([source.slice(selectorStart, open), source.slice(open + 1, i)]);
            open = -1;
            lastBrace = i;
        }
    }
    return blocks;
}

/**
 * A selector's specificity as [ids, classes, types], for the selector shapes
 * styles.scss writes: `:is()`/`:not()`/`:has()` count their weightiest
 * argument, `:where()` counts nothing, and any other pseudo-class one class.
 */
function specificity(selector: string): [number, number, number] {
    const total: [number, number, number] = [0, 0, 0];
    let rest = selector;
    // Innermost functional pseudo-classes first, replaced by a neutral token.
    const fn = /:(is|not|has|where)\(([^()]*)\)/;
    for (let m = fn.exec(rest); m; m = fn.exec(rest)) {
        if (m[1] !== 'where') {
            const args = m[2].split(',').map(a => specificity(a.replace(/^\s*[>+~]/, '')));
            const max = args.reduce((a, b) => (compareSpecificity(a, b) >= 0 ? a : b));
            total[0] += max[0];
            total[1] += max[1];
            total[2] += max[2];
        }
        rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
    }
    total[0] += (rest.match(/#[\w-]+/g) ?? []).length;
    total[1] += (rest.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
    total[2] += (rest.replace(/\[[^\]]*\]/g, '').match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
    return total;
}

function compareSpecificity(a: readonly number[], b: readonly number[]): number {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
}

/** Every dialog folder, app-root relative: the shared one and each feature's `ui/dialog`. */
const DIALOG_DIRS = dialogDirs(APP_ROOT).map(dir => relative(APP_ROOT, dir));
/** Every file in a dialog folder, app-root relative. */
const dialogFiles = () =>
    DIALOG_DIRS.flatMap(dir => appSourceFiles(dir, { specs: true }).map(file => relative(APP_ROOT, file)));

describe('UI magnification — the CSS reads the model rather than restating it', () => {
    const globalStyles = read('src/styles.scss');
    const overlayStyles = read(
        'src/app/shell/phaser-game/base-ui/base-ui-overlay.component.scss',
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

    it('states the dialog heading’s line box as a ratio, not as `normal`', () => {
        // The proportionality half of the pane's contract. `zoom` multiplies
        // the USED font size, and `line-height: normal` is re-resolved (and
        // re-rounded to whole device pixels) at every used size — so without
        // an explicit ratio the heading's height does not track the viewport
        // (measured 22/33/46/68 against 22/33/44/66 by the retired
        // proportional-rendering probe). Why the heading and not the whole
        // pane: UI_FONT_LINE_HEIGHT's doc comment.
        const declared = /\.pmd-dialog-pane\s+h2\.title\s*\{[^}]*line-height:\s*([\d.]+)\s*;/.exec(
            globalStyles,
        )?.[1];
        expect(declared, 'h2.title must declare a unitless line-height').toBeDefined();
        expect(Number(declared)).toBe(UI_FONT_LINE_HEIGHT);
    });

    it('keeps UI_FONT_LINE_HEIGHT equal to the shipped font’s own line box', () => {
        // The number is only "not a restyle" for as long as it IS the font's
        // metrics. Swap pokemon-mystery-dungeon.otf for a face with a different
        // ascent/descent and the explicit ratio silently becomes a design
        // decision nobody made — so read it out of the .ttf that ships.
        const { view, tables } = readUiFont();
        const head = tables.get('head');
        const hhea = tables.get('hhea');
        expect(head, 'head table').toBeDefined();
        expect(hhea, 'hhea table').toBeDefined();

        const unitsPerEm = view.getUint16(head! + 18);
        const ascender = view.getInt16(hhea! + 4);
        const descender = view.getInt16(hhea! + 6);
        const lineGap = view.getInt16(hhea! + 8);

        // Blink takes the win metrics unless OS/2 fsSelection bit 7
        // (USE_TYPO_METRICS) is set; in this face they agree with hhea, so
        // assert the pair that is actually used stays in agreement too.
        const os2 = tables.get('OS/2');
        expect(os2, 'OS/2 table').toBeDefined();
        expect(view.getUint16(os2! + 62) & 0x80, 'USE_TYPO_METRICS').toBe(0);
        expect(view.getUint16(os2! + 74)).toBe(ascender);
        expect(view.getUint16(os2! + 76)).toBe(-descender);

        expect((ascender - descender + lineGap) / unitsPerEm).toBe(UI_FONT_LINE_HEIGHT);
    });

    /**
     * The fallback-face heading rule in styles.scss: its selectors, and the
     * line-height it declares. One rule, so one match.
     */
    function fallbackTitleRule() {
        const rules = [
            ...globalStyles.matchAll(
                /((?:\.pmd-dialog-pane\s+h2\.title[^\s,{][^,{]*,\s*)*\.pmd-dialog-pane\s+h2\.title[^\s,{][^,{]*)\{([^}]*)\}/g,
            ),
        ];
        expect(rules, 'one fallback-face h2.title rule in styles.scss').toHaveLength(1);
        const [, selectorList, body] = rules[0];
        return {
            selectors: selectorList.split(',').map(selector => selector.trim()),
            lineHeight: /line-height:\s*([\d.]+)\s*;/.exec(body)?.[1],
        };
    }

    it('gives fallback-face titles one global line box, keyed on language', () => {
        // 0.625 is the GAME font's line box. A title containing a glyph this
        // 80-codepoint face does not carry (kana, an accent, an inverted
        // question mark, an emoji) is drawn by a fallback face whose box is
        // roughly twice as tall, and 0.625 halves it. es and ja titles are
        // that almost without exception, so the box is keyed on the document
        // language — every pack but English — and not re-declared per dialog
        // (fifteen copies had piled up by 2026-09-28, one per translation
        // pass). A new pack in public/i18n fails here until it is listed.
        const { selectors, lineHeight } = fallbackTitleRule();
        expect(Number(lineHeight)).toBe(UI_FALLBACK_LINE_HEIGHT);
        expect(UI_FALLBACK_LINE_HEIGHT).toBeGreaterThan(UI_FONT_LINE_HEIGHT);

        const packs = readdirSync(join(APP_ROOT, 'public/i18n'))
            .filter(name => name.endsWith('.json'))
            .map(name => name.replace(/\.json$/, ''))
            .sort();
        expect(packs).toContain('en');
        const langs = selectors
            .map(selector => /^\.pmd-dialog-pane\s+h2\.title:lang\((\w+)\)$/.exec(selector)?.[1])
            .filter((lang): lang is string => lang !== undefined)
            .sort();
        expect(langs, 'every non-English pack, and not English').toEqual(
            packs.filter(pack => pack !== 'en'),
        );
        // The per-title opt-in, for English text with a fallback glyph.
        expect(selectors).toContain('.pmd-dialog-pane h2.title.fallback-face');
        expect(selectors).toHaveLength(langs.length + 1);
    });

    it('lets no dialog re-declare the heading line box', () => {
        // The global rules above are the only place it is stated. A dialog
        // component that sets its own line-height on the heading has either
        // copied the fallback override (which the global rule already
        // applies) or moved an English title off the game font's box.
        const files = dialogFiles().filter(name => name.endsWith('.component.ts'));
        expect(files.length, 'dialog components found').toBeGreaterThan(20);
        const offenders = files.filter(file =>
            innermostBlocks(read(file)).some(
                ([selector, body]) =>
                    /\.title(?![-\w])/.test(selector.split('*/').pop()!) &&
                    /line-height:/.test(body),
            ),
        );
        expect(offenders, 'line-height on a dialog heading; styles.scss owns it').toEqual([]);
    });

    it('gives every window title one size and weight, in styles.scss alone', () => {
        // Owner, 2027-01-01: 18px, bold. Before, each dialog chose, and there
        // were five looks (docs/audit/repeated-dialog-code.md, C).
        const rule = /app-pmd-dialog-frame \.frame-head :is\(\.frame-title, h2\.title\),\s*app-pmd-dialog-frame \.frame-body > h2\.title \{([^}]*)\}/.exec(
            globalStyles,
        )?.[1];
        expect(rule, 'the shared window title rule').toBeDefined();
        expect(rule).toMatch(/font-size: calc\(18px \* var\(--ui-font-scale, 1\)\);/);
        expect(rule).toMatch(/font-weight: bold;/);

        // Not window titles: the headings of Settings' sections, and the
        // pond's bar, which is a HUD strip beside its framed panels.
        const ownSize = [
            'src/app/features/fishing/ui/pond/pond-overlay.component.ts',
            'src/app/features/settings/ui/dialog/settings-dialog/settings-dialog.component.ts',
        ];
        const framed = appSourceFiles('src/app')
            .map(file => relative(APP_ROOT, file))
            .filter(file => file.endsWith('.component.ts'))
            .filter(file => read(file).includes('<app-pmd-dialog-frame') || file.endsWith('pmd-dialog-frame.component.ts'));
        expect(framed.length, 'framed components found').toBeGreaterThan(100);
        const offenders = framed.filter(file =>
            innermostBlocks(read(file)).some(
                ([selector, body]) =>
                    /\.(?:frame-)?title(?![-\w])[^,]*$/.test(selector.split('*/').pop()!.trim()) &&
                    /font-(?:size|weight):/.test(body),
            ),
        );
        expect(offenders.sort(), 'a title size or weight of its own; styles.scss owns both').toEqual(ownSize);
    });

    /** A component with a dialog frame, as `[path, source]`; a template of its own is its `.html`. */
    const framedSources = (): [string, string][] => {
        const found = appSourceFiles('src/app', { extensions: ['.ts', '.html'] })
            .map(file => relative(APP_ROOT, file))
            .filter(file => /\.component\.(?:ts|html)$/.test(file))
            .map((file): [string, string] => [file, read(file)])
            .filter(([, source]) => source.includes('<app-pmd-dialog-frame'));
        expect(found.length, 'framed components found').toBeGreaterThan(100);
        return found;
    };
    const dialogParts = read('src/styles/_dialog-parts.scss');

    it('gives every dialog one row of buttons at its foot, in _dialog-parts.scss alone', () => {
        // Owner, 2027-01-01: at the right, 8px apart. Before, 54 dialogs each
        // had a row, with 9 gaps and 3 sides (docs/audit/repeated-dialog-code.md, E).
        const rule = /app-pmd-dialog-frame \.frame-foot \.actions\.actions,\s*app-pmd-dialog-frame \.pmd-frame-foot-row\.actions\.actions \{([^}]*)\}/.exec(
            dialogParts,
        )?.[1];
        expect(rule, 'the shared button row rule').toBeDefined();
        for (const line of ['display: flex;', 'flex-flow: row wrap;', 'justify-content: flex-end;', 'gap: var(--ui-space-4);']) {
            expect(rule).toContain(line);
        }

        // A footer with a button in it writes `class="actions"`. Not these:
        const other: Record<string, string> = {
            'map-browser-dialog.component.ts': 'a dev tool',
            'music-page-dialog.component.html': 'a dev tool',
            'credits-roll-dialog.component.ts': 'the controls of a film, under its middle',
            'foreign-save-dialog.component.ts': 'answers under the columns of a table',
            'save-conflict-dialog.component.ts': 'answers under the columns of a table',
            'partner-select-dialog.component.ts': 'a wide button that says what it waits for',
            'starter-choice-dialog.component.ts': 'the question of the quiz, and its answers under it',
            'pit-tutor-dialog.component.ts': 'the purse, and Back beside it',
            'team-management-dialog.component.ts': 'the page rail, and the tools beside it',
            'wares-room-list-dialog.component.ts': 'the sum, and Buy beside it',
        };
        const without = framedSources().filter(([, source]) => {
            const slot = /<(\w[\w-]*)((?:[^<>"]|"[^"]*")*?\s(?:pmdDialogFooter|appPmdDialogFootRow)(?:[^<>"]|"[^"]*")*)>/g;
            return [...source.matchAll(slot)].some(({ 1: tag, 2: attributes, 0: open, index }) => {
                const tags = new RegExp(`<(/?)${tag}\\b`, 'g');
                tags.lastIndex = index + open.length;
                let depth = 1;
                let end = tags.exec(source);
                while (end && (depth += end[1] ? -1 : 1) > 0) end = tags.exec(source);
                const inside = source.slice(index + open.length, end?.index);
                return (tag === 'button' || inside.includes('libGameBtn')) && !/class="[^"]*\bactions\b/.test(attributes + inside);
            });
        });
        expect(without.map(([file]) => file.split('/').pop()).sort(), 'a footer whose buttons are not in an `.actions` row').toEqual(
            Object.keys(other).sort(),
        );
    });

    it('has one small print, and no dialog makes its own smaller or fainter', () => {
        // 112 variants before (docs/audit/repeated-dialog-code.md, B).
        const print = /\.pmd-small-print\.pmd-small-print \{([^}]*)\}/.exec(dialogParts)?.[1];
        expect(print).toMatch(/font-size: max\(var\(--ui-text-floor, 0px\), calc\(11px \* var\(--ui-font-scale, 1\)\)\);/);
        expect(print).toMatch(/line-height: 1\.35;/);
        expect(/\.pmd-small-print--soft \{\s*opacity: 0\.85;\s*\}/.test(dialogParts)).toBe(true);

        const offenders = framedSources().flatMap(([file, source]) => {
            const classes = new Set(
                [...source.matchAll(/class="([^"]*\bpmd-small-print\b[^"]*)"/g)]
                    .flatMap(match => match[1].split(/\s+/))
                    .filter(name => name && !name.startsWith('pmd-small-print')),
            );
            return innermostBlocks(source)
                .filter(([selector, body]) => {
                    const own = selector.split('*/').pop()!.trim().split(',').map(part => part.trim());
                    return own.some(part => /^\.[\w-]+$/.test(part) && classes.has(part.slice(1))) && /(?:font-size|line-height):/.test(body);
                })
                .map(([selector]) => `${file} ${selector.split('*/').pop()!.trim()}`);
        });
        expect(offenders, 'a size or line box on small print; _dialog-parts.scss owns both').toEqual([]);
    });

    it('asks how many with the one picker: a bare stepper is only for money', () => {
        const own = appSourceFiles('src/app/features')
            .map(file => relative(APP_ROOT, file))
            .filter(file => file.endsWith('.component.ts') && !file.includes('/wiki/') && !file.includes('/dev-tools/'))
            .filter(file => read(file).includes('<lib-game-stepper'));
        // The price of a listing, and the Poké taken out of the vault.
        expect(own.map(file => file.split('/').pop()).sort()).toEqual(['stall-counter.component.ts', 'vault-counter.component.ts']);
    });

    it('marks every English title the game font cannot draw, and only those', () => {
        // The half the language cannot key: an ENGLISH title with a fallback
        // glyph in it ("Team & Guild Register", the Luminous Spring's
        // sparkle, the Wardrobe's em dash). Those carry class="title
        // fallback-face" so the global rule reaches them; a title that is all
        // game font must not, because English titles keep UI_FONT_LINE_HEIGHT
        // exactly. Another one would otherwise be a silent regression the day
        // someone adds an emoji to a heading.
        //
        // Interpolations that are not `t('key')` (a dialog title passed in as
        // data, a species name) cannot be resolved here and are skipped; this
        // covers the literal and i18n-keyed text.
        const covered = uiFontCodepoints();
        const lookup = (key: string) => {
            const node = enNode(key);
            return typeof node === 'string' ? node : undefined;
        };

        const files = dialogFiles().filter(name => name.endsWith('.component.ts'));
        const unmarked: string[] = [];
        const needless: string[] = [];
        let marked = 0;
        for (const file of files) {
            const source = read(file);
            for (const [, classes, body] of source.matchAll(
                /<h2 class="(title(?: [^"]*)?)"[^>]*>([\s\S]*?)<\/h2>/g,
            )) {
                // An element inside the heading (the Guild Roll's emblem) is
                // markup, not drawn text: only its words are checked. So is
                // the block around one (the confirm dialog's `@if (...) {`).
                const strings = [
                    body
                        .replace(/\{\{[\s\S]*?\}\}/g, '')
                        .replace(/<[^>]*>/g, '')
                        .replace(/@(?:if|else|for|empty|switch|case|default)\b[^{}]*\{|\}/g, ''),
                ];
                for (const [, key] of body.matchAll(/t\('([^']+)'\)/g)) {
                    const value = lookup(key);
                    if (value !== undefined) strings.push(value);
                }
                const missing = strings.flatMap(text =>
                    [...text.trim()].filter(
                        character =>
                            !/\s/.test(character) && !covered.has(character.codePointAt(0)!),
                    ),
                );
                const fallbackFace = classes.split(' ').includes('fallback-face');
                if (fallbackFace) marked++;
                const text = JSON.stringify(strings.join(' ').trim());
                if (missing.length > 0 && !fallbackFace) {
                    unmarked.push(`${file}: ${text} -> ${missing}`);
                }
                if (missing.length === 0 && fallbackFace) needless.push(`${file}: ${text}`);
            }
        }
        expect(marked, 'the known English fallback titles').toBeGreaterThanOrEqual(3);
        expect(unmarked, 'English titles drawn by a fallback face need fallback-face').toEqual(
            [],
        );
        expect(needless, 'all-game-font titles keep UI_FONT_LINE_HEIGHT').toEqual([]);
    });

    describe('the canvas siblings', () => {
        // The one context with no geometric scale: every <app-*> mounted
        // beside the canvas and the HUD overlay rather than inside either.
        // --ui-font-scale resolves to the :root 1 out there, so a plain px
        // size, or the design-space `calc(13px * var(--ui-font-scale, 1))`
        // idiom, draws 1080p-sized text on every screen. The chat widget
        // shipped like that (playtest 2026-09-14), the move wheel with vmin
        // clamps (2026-09-21), and eight more surfaces until 2026-11-01,
        // because these checks used to name two siblings instead of reading
        // the mount points. Now a new sibling fails here until it magnifies.
        const MOUNTS = ['src/app/shell/phaser-game/phaser-game.component.html', 'src/app/app.component.html'];

        /**
         * Siblings that are knowingly not magnified by this app, each with the
         * reason. None today: the connection banner was here (ngx-ui's alert
         * banner, rem-sized) until it took the lib's game look on 2026-11-23,
         * whose notice is em-sized off the one magnified length its host sets.
         */
        const NOT_MAGNIFIED_HERE: Record<string, { template: string; why: string }> = {};

        interface Sibling {
            selector: string;
            file: string;
            template: string;
            css: string;
        }

        const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
        // A custom property ending in font-size (--lib-game-menu-font-size)
        // is a token, not a declaration of this element's size.
        const fontSizes = (css: string) =>
            [...stripComments(css).matchAll(/(?<![-\w])font-size:\s*([^;]+);/g)].map(([, value]) => value.trim());
        const magnified = (value: string) => /var\(--ui-magnification\b/.test(value);
        // Relative to the one magnified size: em, with at most a px floor
        // under it (`max(12px, 0.8em)`), or the HUD dock's text-floor token
        // (`max(var(--pmd-hud-text-floor, 12px), 0.8em)`, the chat widget's
        // sub-1em sizes).
        const relative = (value: string) =>
            value === 'inherit' ||
            (/\d(?:\.\d+)?em\b/.test(value) &&
                !/\d(?:px|rem|vmin|vmax|vw|vh)\b|--ui-font-scale/.test(
                    value.replace(/max\(\s*(?:[\d.]+px|var\(--pmd-hud-text-floor, 12px\))\s*,/g, 'max('),
                ));

        const componentFiles = appSourceFiles('src/app', { extensions: ['.component.ts'] })
            .map(file => relativePath(APP_ROOT, file));
        const bySelector = new Map<string, string>();
        for (const file of componentFiles) {
            const selector = /selector:\s*'([^']+)'/.exec(read(file))?.[1];
            if (selector) bySelector.set(selector, file);
        }

        function load(selector: string): Sibling {
            const file = bySelector.get(selector);
            if (!file) throw new Error(`no component declares selector '${selector}'`);
            const source = read(file);
            const dir = file.slice(0, file.lastIndexOf('/'));
            const templateUrl = /templateUrl:\s*'([^']+)'/.exec(source)?.[1];
            const template = templateUrl
                ? read(join(dir, templateUrl))
                : (/template:\s*(['`])([\s\S]*?)\1/.exec(source)?.[2] ?? '');
            const inline = [...source.matchAll(/styles:\s*(?:\[\s*)?`([\s\S]*?)`/g)].map(([, css]) => css);
            const urls = [...source.matchAll(/styleUrls?:\s*(?:\[\s*)?'([^']+)'/g)].map(([, url]) => read(join(dir, url)));
            return { selector, file, template: template.trim(), css: [...inline, ...urls].join('\n') };
        }

        /** The component is a pane: its own CSS, or the chrome its template opens with, zooms by the model. */
        function zoomed(sibling: Sibling, seen = new Set<string>()): boolean {
            if (/(?<![-\w])zoom:\s*var\(--ui-magnification\b/.test(stripComments(sibling.css))) return true;
            const chrome = /^<(app-[\w-]+)/.exec(sibling.template)?.[1];
            if (!chrome || seen.has(chrome)) return false;
            return zoomed(load(chrome), seen.add(chrome));
        }

        /**
         * Screen-space surfaces mounted INSIDE a sibling rather than on a
         * mount point, each carrying its own one magnified size: the 3D
         * views' prompt, sign and name label (owner 2026-11-20: "[E] Your
         * Door" in the room drew at the browser's 16px, a fifth of the
         * HUD's). The camp and the room are each a canvas sibling's child,
         * so the mount-point read never reached them.
         */
        const NESTED = ['app-view-3d-label'];

        const siblings = [
            ...new Set([
                ...MOUNTS.flatMap(mount => [...read(mount).matchAll(/<(app-[\w-]+)/g)].map(([, tag]) => tag)),
                ...NESTED,
            ]),
        ].map(selector => load(selector));

        it('reads every sibling off the two mount points', () => {
            // The parse is what the rest leans on: a regex that found nothing
            // would pass every check below.
            expect(siblings.length).toBeGreaterThanOrEqual(18);
            for (const name of ['app-chat-widget', 'app-dungeon-move-wheel', 'app-dungeon-item-wheel', 'app-boot-notice', 'app-pond-overlay']) {
                expect(siblings.map(sibling => sibling.selector)).toContain(name);
            }
        });

        it('magnifies every one of them from --ui-magnification, or zooms it', () => {
            const unmagnified: string[] = [];
            for (const sibling of siblings) {
                const exception = NOT_MAGNIFIED_HERE[sibling.selector];
                if (exception) {
                    // Pinned to the lib's banner alone, so the exception
                    // cannot quietly cover text of this app's own.
                    expect(sibling.template, exception.why).toBe(exception.template);
                    continue;
                }
                if (sibling.template === '') continue; // renders nothing
                // The design-space mount itself: the HUD's transform.
                if (/transform:\s*scale\(var\(--ui-scale\b/.test(sibling.css)) continue;
                if (zoomed(sibling)) continue;
                if (!fontSizes(sibling.css).some(magnified)) unmagnified.push(`${sibling.selector} (${sibling.file})`);
            }
            expect(unmagnified, 'siblings that draw text at a fixed size').toEqual([]);
        });

        it('sizes every other font in a magnified sibling off that one length', () => {
            // One magnified length and `em` off it, so the whole surface moves
            // with the player's setting. A px size beside it stays 1080p-sized;
            // a vmin/vw clamp ignores the setting and stops at its cap (the
            // move wheel's "very tiny on my screen"); --ui-font-scale is the
            // inert design-space hook.
            const fixed = siblings
                .filter(sibling => fontSizes(sibling.css).some(magnified) && !zoomed(sibling))
                .flatMap(sibling =>
                    fontSizes(sibling.css)
                        .filter(value => !magnified(value) && !relative(value))
                        .map(value => `${sibling.selector}: font-size: ${value}`),
                );
            expect(fixed).toEqual([]);
        });

        it('never zooms a sibling that magnifies its font size', () => {
            // Both at once would square the magnification. And a sibling that
            // docks against the safe area (the chat widget, the move wheel)
            // must not zoom at all: zoom multiplies env(), which nothing
            // undoes, and a safe-area inset is a physical device length.
            const both = siblings
                .filter(sibling => fontSizes(sibling.css).some(magnified))
                .filter(sibling => /(?<![-\w])zoom:/.test(stripComments(sibling.css)))
                .map(sibling => sibling.selector);
            expect(both).toEqual([]);
            for (const name of ['app-chat-widget', 'app-dungeon-move-wheel', 'app-dungeon-item-wheel']) {
                expect(siblings.find(sibling => sibling.selector === name)?.css).toMatch(/env\(safe-area-inset/);
            }
        });

        it('draws the two quick wheels from one layout, magnified the same way (#6105)', () => {
            // The item wheel looks, sits, sizes and magnifies exactly like
            // the move wheel because both take quick-wheel.scss whole: the
            // one magnified length, the safe-area gutter and the fade.
            const layout = stripComments(read('src/app/features/dungeon/ui/hud/quick-wheel.scss'));
            expect(layout).toMatch(/\.wheel\s*\{[^}]*font-size:\s*calc\(14px \* var\(--ui-magnification, 3\)\);/);
            for (const name of ['app-dungeon-move-wheel', 'app-dungeon-item-wheel']) {
                const wheel = siblings.find(sibling => sibling.selector === name)!;
                expect(read(wheel.file), name).toMatch(/styleUrls:\s*\['\.\/quick-wheel\.scss'\]/);
            }
        });

        it("holds the 3D views' label to the canvas-label floor and the player's text size, and mounts it in the camp's view", () => {
            const label = load('app-view-3d-label');
            const css = stripComments(label.css);
            // The host's one size: the HUD's 12px x --ui-magnification (which
            // carries the text size), never under the canvas-label floor.
            expect(css).toMatch(/font-size:\s*max\(var\(--view3d-label-floor, 14px\), var\(--pmd-hud-text-floor, 12px\), calc\(12px \* var\(--ui-magnification, 3\)\)\);/);
            // The floor is BALANCE.canvasTextMinCssPx times the preference, bound on the host.
            const source = read(label.file);
            expect(source).toMatch(/'\[style\.--view3d-label-floor\]': 'floor\(\)'/);
            expect(source).toMatch(/BALANCE\.canvasTextMinCssPx \* this\.ui\.scale\(\)/);
            // An explicit line box (screen space re-rounds `normal` at every size).
            expect(css).toMatch(/line-height:\s*1\.2;/);
            // Inside the editor's zoom: the same size through the zoom's inverse, never squared.
            expect(css).toMatch(/:host\(\.in-pane\)\s*\{\s*font-size:\s*calc\(max\([^;]*\) \* var\(--ui-dialog-zoom-inv, 0\.3333\)\);/);
            for (const view of ['app-camp-3d-view']) {
                const { template, css: viewCss } = load(view);
                expect(template, view).toMatch(/<app-view-3d-label class="prompt-chip" kind="prompt"/);
                // No hand-drawn chip of its own beside it.
                expect(template, view).not.toMatch(/<span class="prompt-chip/);
                expect(stripComments(viewCss), view).not.toMatch(/\.prompt-chip\s*\{/);
            }
        });

        it('draws the one 2D/3D toggle as a libGameBtn in the game font with its own line box (owner 2026-11-20)', () => {
            const toggle = load('app-view-3d-toggle');
            expect(toggle.template).toMatch(/<button type="button" libGameBtn/);
            const css = stripComments(toggle.css);
            expect(css).toMatch(/--lib-game-btn-font-family:\s*var\(--ui-font-family, 'Pokemon-MD', sans-serif\);/);
            expect(css).toMatch(/--lib-game-btn-line-height:\s*1\.25;/);
            // The tap floor: 44 real px, or what the zoomed row restates it as.
            expect(css).toMatch(/min-height:\s*var\(--view3d-toggle-min, 44px\);/);
            // The camp's walk host declares it in the dock, and nothing else draws one.
            const users = componentFiles.filter(file => read(file).includes('<app-view-3d-toggle'));
            expect(users.map(file => file.slice(file.lastIndexOf('/') + 1)).sort()).toEqual([
                'camp-3d-walk-host.component.ts',
            ]);
            const bespoke = componentFiles
                .filter(file => /\{\{\s*t\('story\.home\.view3d\.to-2d'\)\s*\}\}/.test(read(file)));
            expect(bespoke).toEqual([]);
        });

        it('gives the full view the pane zoom its content is authored for', () => {
            // What the pond and the home's 3D view pass on: their px sizes are
            // pane px, multiplied here.
            expect(stripComments(load('app-full-view').css)).toMatch(/zoom:\s*var\(--ui-magnification, 3\)/);
        });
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
            'src/app/shell/phaser-game/base-ui/base-ui-overlay.component.ts',
        );
        // The component publishes what the config computed; it must not clamp,
        // branch on device type, or otherwise reintroduce a per-chain floor.
        expect(component).not.toMatch(/Math\.max|Math\.min/);
        expect(component).toContain('computeUiScaleVars');
    });
});

/**
 * The target matrix — what each real device actually computes, and whether
 * the personality quiz's answer dock fits in the design box it computes.
 *
 * ## Why this lives with the magnification model
 *
 * Because the bug it guards spans both, and fixing either half alone leaves
 * it (the quiz overflowing on a portrait phone, reported 2026-09-22):
 *
 * - the LAYOUT half, `dock="above-description"` in
 *   menu-overlay.component.scss. It was an absolute box growing upward from
 *   `bottom: 24px` with nothing bounding the top, so on a box too short to
 *   hold it the answers left the top of the screen. Now it is a flex column
 *   like the default dock, and `.menu-region` scrolls rather than overflows.
 * - the MAGNIFICATION half, this file. A layout that scrolls is the safety
 *   valve, not the goal, so what the box computes decides whether the valve
 *   ever opens — and the same 2026-09-22 report asked for the box to grow on
 *   a 1440p/4K desktop, which `UI_OVERSIZE_TRACKING` is.
 *
 * The phone SIZE half of that report ("the UI font reads too large on
 * phones") is deliberately NOT here. It is not `MIN_UI_MAGNIFICATION` — on a
 * 360px screen the floor already computes 1.08, because the reflow cap binds
 * first — and lowering the cap's divisor, which is the lever that does move
 * it, drops every 24px-authored control in a `zoom`ed pane under SC 2.5.8 on
 * every phone up to 428px wide. `UI_REFLOW_WIDTH`'s doc has the numbers.
 * The precondition is converting those target sizes the way
 * `--lib-game-menu-item-min-height` converts the menu row's below.
 *
 * ## What "fits" means here, and why it is computed rather than guessed
 *
 * Every number below is read out of what SHIPS — the two stylesheets, the
 * shipped `.ttf`'s own metrics, and the shipped i18n packs' own questions —
 * so this is a measurement of the real layout rather than a restatement of
 * it. A padding value changed in the SCSS moves this spec's arithmetic; a
 * padding value changed in a spec constant would not, which is the failure
 * mode a hand-copied budget has.
 *
 * Two modelling choices worth knowing before reading a failure:
 *
 * - **The line box is Blink's `normal`**, `round(ascent x px) +
 *   round(descent x px)`, not `UI_FONT_LINE_HEIGHT`. Neither panel declares
 *   a line-height, and in DESIGN space it does not need to: the used font
 *   size is constant (24 x 3 design px at every viewport, because design
 *   space magnifies by `transform`), so the rounding happens once. That is
 *   also why declaring one here would be a restyle rather than a fix — see
 *   UI_FONT_LINE_HEIGHT's doc on what it does to text the game font cannot
 *   render. The English quiz is asserted to be game-font-only below, which
 *   is what makes this line box the right one for it; the es/ja packs are
 *   not (accents, kana) and are held to a conservative fallback-face box
 *   instead (FALLBACK_ASCENT_EM and its neighbours).
 * - **The container, not the viewport.** The HUD is scaled to the Phaser
 *   canvas container, which is locked to 16:9 (phaser-game.component.scss),
 *   so a 360x780 browser viewport gives a 360x202.5 container. A real touch
 *   phone in portrait is HARDER than this — the container is a
 *   device-aspect strip, ~360x166 — and there the quiz is expected to use
 *   the scroll valve. Fitting outright is asserted for the 16:9 case, which
 *   is what a plain narrow window and a Playwright run without touch
 *   emulation both produce.
 */
describe('UI magnification — the device matrix, and the quiz dock inside it', () => {
    const MENU_SCSS = read(
        'src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss',
    );
    const LIB_MENU_SCSS = read('libs/kit/ngx-ui/src/lib/styles/components/_game-menu.scss');

    /** One captured number out of a stylesheet, or a failing expectation. */
    const number1 = (source: string, pattern: RegExp, what: string): number => {
        const match = pattern.exec(source);
        expect(match?.[1], `${what} not found in the stylesheet`).toBeDefined();
        return Number(match![1]);
    };

    /**
     * The above-description dock's fixed costs, in DESIGN px, straight out
     * of the two stylesheets that draw it.
     */
    const fontLayout = read('src/styles/_font-layout.scss');
    const dock = {
        // .menu-overlay's own bottom inset. The TOP one is overridden to 0
        // for this dock (the column is bottom-packed), which is read
        // separately rather than assumed — if the override goes away, the
        // budget below has to grow by it.
        overlayPadBottom: number1(
            MENU_SCSS,
            /\.menu-overlay\s*\{[^}]*padding:\s*(\d+)px \d+px/,
            'menu overlay padding',
        ),
        overlayPadTop: number1(
            MENU_SCSS,
            /\.menu-overlay\.dock-above\s*\{[^}]*padding-top:\s*(\d+)/,
            'dock-above padding-top override',
        ),
        overlayPadX: number1(
            MENU_SCSS,
            /\.menu-overlay\s*\{[^}]*padding:\s*\d+px (\d+)px/,
            'menu overlay horizontal padding',
        ),
        gap: number1(
            MENU_SCSS,
            /\.menu-overlay\.dock-above \.dock\s*\{[^}]*gap:\s*(\d+)px/,
            'dock gap',
        ),
        maxWidth: number1(
            MENU_SCSS,
            /\.menu-overlay\.dock-above \.dock\s*\{[^}]*max-width:\s*(\d+)px/,
            'dock max-width',
        ),
        // The QUESTION box: the shared caption's HUD panel since 2026-11-20
        // (the line's width out of styles.scss, the padding from the shared
        // rule). The dock's own rule must not restate either, or these read
        // the wrong one: asserted in the HUD-panel test below.
        descriptionBorder: number1(
            read('src/styles.scss'),
            /--hud-panel-border:\s*(\d+)px solid/,
            'HUD panel border width',
        ),
        descriptionPadY: number1(
            MENU_SCSS,
            /\n\.menu-overlay-description\s*\{[^}]*padding:\s*(\d+)px \d+px/,
            'question padding',
        ),
        descriptionPadX: number1(
            MENU_SCSS,
            /\n\.menu-overlay-description\s*\{[^}]*padding:\s*\d+px (\d+)px/,
            'question horizontal padding',
        ),
        questionFont: number1(
            MENU_SCSS,
            /\.dock-above \.menu-overlay-description\s*\{[^}]*font-size:\s*calc\((\d+)px \* var\(--ui-font-scale/,
            'question font size',
        ),
        optionFont: number1(
            MENU_SCSS,
            /--lib-game-menu-font-size:\s*calc\((\d+)px \* var\(--ui-font-scale/,
            'option font size',
        ),
        optionPadY: number1(
            MENU_SCSS,
            /--lib-game-menu-item-padding:\s*(\d+)px/,
            'option padding',
        ),
        // SC 2.5.8, stated in CSS px and divided by the design scale.
        optionTargetPx: number1(
            MENU_SCSS,
            /--lib-game-menu-item-min-height:\s*calc\(([\d.]+)px \/ var\(--ui-scale/,
            'option min-height',
        ),
        // The options box, the main menu's and the quiz's answers alike
        // (2026-11-20 for the quiz, 2026-11-22 for the main menu): the HUD
        // line on lib-game-menu's host plus the lib's band inside it, which
        // the base .menu-overlay-menu rule sets.
        panelFrame:
            number1(read('src/styles.scss'), /--hud-panel-border:\s*(\d+)px solid/, 'HUD panel border width') +
            number1(
                MENU_SCSS,
                /\n\.menu-overlay-menu\s*\{[^}]*--lib-game-menu-border-width:\s*(\d+)px/,
                'options band',
            ),
    };

    const advances = uiFontAdvances();
    const covered = uiFontCodepoints();

    /**
     * A glyph the game font lacks, as the FALLBACK face draws it. Every
     * accented Spanish letter, every ¿ and ¡ and every kana is one: the
     * 80-codepoint face is ASCII, and styles.scss ships no second face (its
     * 'Press Start 2P' has no @font-face), so the OS's own sans-serif or
     * monospace draws them. Which face that is cannot be known here, so these
     * are the conservative end of the real candidates, not a measurement: a
     * full em per glyph (a kana's advance, and wider than any Latin fallback),
     * and Noto Sans CJK's hhea box, 1.16 + 0.288 em, the tallest of the
     * default CJK faces.
     */
    const FALLBACK_ADVANCE_EM = 1;
    const FALLBACK_ASCENT_EM = 1.16;
    const FALLBACK_DESCENT_EM = 0.288;

    const drawnByGameFont = (text: string) =>
        [...text].every(
            character => /\s/.test(character) || covered.has(character.codePointAt(0)!),
        );

    /**
     * Blink's `line-height: normal` for this face: the metrics rounded to
     * whole device px at the used size. See UI_FONT_LINE_HEIGHT's doc for
     * the derivation and for why design space is immune to the drift this
     * rounding causes in a zoomed pane.
     *
     * Given `text` with a fallback glyph in it, the line spans both faces'
     * inline boxes on one baseline, so it takes the taller ascent AND the
     * deeper descent.
     */
    function lineBox(fontPx: number, text = ''): number {
        const { view, tables } = readUiFont();
        const head = tables.get('head');
        const hhea = tables.get('hhea');
        if (head === undefined || hhea === undefined) throw new Error('head/hhea missing');
        const unitsPerEm = view.getUint16(head + 18);
        const ascent = view.getInt16(hhea + 4) / unitsPerEm;
        const descent = -view.getInt16(hhea + 6) / unitsPerEm;
        if (drawnByGameFont(text)) {
            return Math.round(ascent * fontPx) + Math.round(descent * fontPx);
        }
        return (
            Math.round(Math.max(ascent, FALLBACK_ASCENT_EM) * fontPx) +
            Math.round(Math.max(descent, FALLBACK_DESCENT_EM) * fontPx)
        );
    }

    const textWidth = (text: string, fontPx: number) =>
        [...text].reduce(
            (width, character) =>
                width + (advances.get(character.codePointAt(0)!) ?? FALLBACK_ADVANCE_EM),
            0,
        ) * fontPx;

    /** Greedy word wrap, the same shape a browser line-breaker uses. */
    function wrappedLines(text: string, fontPx: number, maxWidth: number): number {
        const space = textWidth(' ', fontPx);
        let lines = 1;
        let used = 0;
        for (const word of text.split(/\s+/).filter(Boolean)) {
            const width = textWidth(word, fontPx);
            if (used === 0) used = width;
            else if (used + space + width <= maxWidth) used += space + width;
            else {
                lines++;
                used = width;
            }
        }
        return lines;
    }

    /**
     * Every quiz question that ships, in every language that has them — all
     * three packs since es/ja were translated (2026-09-28). The loop is over
     * the packs rather than hard-coded to them, so a new pack's longer
     * strings wrap into this budget without anyone remembering that this
     * file exists.
     */
    const LOCALES = ['en', 'es', 'ja'] as const;
    const questions = LOCALES.flatMap(locale => {
        const bundle = JSON.parse(read(`public/i18n/${locale}.json`)) as {
            personality_quiz?: {
                questions?: Record<
                    string,
                    { title: string; options: Record<string, { text: string }> }
                >;
            };
        };
        return Object.values(bundle.personality_quiz?.questions ?? {}).map(question => ({
            locale,
            title: question.title,
            options: Object.keys(question.options).length,
            answers: Object.values(question.options).map(option => option.text),
        }));
    });

    it('asks at most four things at a time, in every language that has them', () => {
        // The ticket that produced this matrix said six. The pack says four,
        // and six is not reachable: a menu row's rendered height is floored
        // at SC 2.5.8's 24 CSS px, so six rows cost 144 CSS px of a portrait
        // phone's ~202px-tall canvas before the question is drawn at all.
        // Four is the number the layout is held to; anything more is what
        // .menu-region's scroll exists for.
        expect(questions.length).toBeGreaterThanOrEqual(64);
        const most = Math.max(...questions.map(question => question.options));
        expect(most).toBe(4);
    });

    it('asks its English questions in glyphs the game font actually has', () => {
        // The precondition of the EXACT line-box model above, for the one
        // pack it can hold for. es/ja cannot meet it (every accent and every
        // kana is outside this 80-codepoint face) and are measured with the
        // fallback model instead; this keeps an emoji or a curly quote from
        // moving an English question onto that model unnoticed.
        const missing = questions
            .filter(question => question.locale === 'en')
            .flatMap(question =>
                [...question.title].filter(
                    character => !/\s/.test(character) && !covered.has(character.codePointAt(0)!),
                ),
            );
        expect([...new Set(missing)]).toEqual([]);
    });

    /**
     * The five devices the 2026-09-22 report named, as browser viewports.
     * `magnification` is stated rather than derived so that a change to the
     * model has to be typed out here, at the sizes a human recognises.
     *
     * `fallbackScrolls` is stated the same way: on this device a pack drawn
     * by the fallback face (es, ja) needs .menu-region's scroll. On the phone
     * every fallback line is ~2.3x the game font's box, and es needs 923
     * design px of 563, ja 1238 (2026-09-28) — no rewording closes that. The
     * lever is sizing fallback text, which UI_FONT_LINE_HEIGHT's doc already
     * names as an open design decision. Flip this when it fits.
     */
    const MATRIX = [
        {
            name: '360x780 (phone, portrait)',
            w: 360,
            h: 780,
            magnification: 1.08,
            fallbackScrolls: true,
        },
        {
            name: '768x1024 (iPad, portrait)',
            w: 768,
            h: 1024,
            magnification: 1.3,
            fallbackScrolls: false,
        },
        {
            name: '1920x1080 (the design size)',
            w: 1920,
            h: 1080,
            magnification: 3,
            fallbackScrolls: false,
        },
        {
            name: '2560x1440',
            w: 2560,
            h: 1440,
            magnification: 3 * Math.sqrt(4 / 3),
            fallbackScrolls: false,
        },
        {
            name: '3840x2160 (4K)',
            w: 3840,
            h: 2160,
            magnification: 3 * Math.sqrt(2),
            fallbackScrolls: false,
        },
    ] as const;

    /** The 16:9 canvas container a browser viewport of this size produces. */
    const containerFor = (width: number, height: number) => {
        const aspect = UI_DESIGN_WIDTH / UI_DESIGN_HEIGHT;
        return width / height < aspect
            ? { width, height: width / aspect }
            : { width: height * aspect, height };
    };

    for (const { name, w, h, magnification, fallbackScrolls } of MATRIX) {
        describe(name, () => {
            const container = containerFor(w, h);
            const vars = computeUiScaleVars(container.width, container.height);
            const scale = num(vars, '--ui-scale');
            const box = { width: num(vars, '--ui-box-w'), height: num(vars, '--ui-box-h') };

            it('computes the magnification the model intends', () => {
                expect(dialogMagnification(vars)).toBeCloseTo(magnification, 6);
                expect(hudMagnification(vars)).toBeCloseTo(magnification, 6);
            });

            it('keeps the quiz answers a real tap target (SC 2.5.8)', () => {
                // Design px x --ui-scale is what the player's finger lands
                // on. Without --lib-game-menu-item-min-height the padded row
                // alone gives 62 x scale, which is 17.9 CSS px here.
                const padded = lineBox(dock.optionFont * UI_DESIGN_FONT_SCALE) + 2 * dock.optionPadY;
                const row = Math.max(padded, dock.optionTargetPx / scale);
                expect(row * scale).toBeGreaterThanOrEqual(24 - 1e-9);
            });

            // Per pack, because a pack is drawn by one face or the other:
            // its longest question and its tallest answer row, four times.
            it.each(LOCALES)(
                'fits the longest %s question and its four answers without scrolling',
                locale => {
                    const pack = questions.filter(question => question.locale === locale);
                    const fallback = pack.some(
                        ({ title, answers }) =>
                            !drawnByGameFont(title) || !answers.every(drawnByGameFont),
                    );
                    const dockWidth = Math.min(box.width - 2 * dock.overlayPadX, dock.maxWidth);
                    const questionWidth =
                        dockWidth - 2 * dock.descriptionBorder - 2 * dock.descriptionPadX;
                    const questionFontPx = dock.questionFont * UI_DESIGN_FONT_SCALE;
                    const question = Math.max(
                        ...pack.map(
                            ({ title }) =>
                                wrappedLines(title, questionFontPx, questionWidth) *
                                lineBox(questionFontPx, title),
                        ),
                    );
                    const questionLines = Math.max(
                        ...pack.map(({ title }) =>
                            wrappedLines(title, questionFontPx, questionWidth),
                        ),
                    );

                    const optionFontPx = dock.optionFont * UI_DESIGN_FONT_SCALE;
                    const row = Math.max(
                        ...pack
                            .flatMap(({ answers }) => answers)
                            .map(answer => lineBox(optionFontPx, answer) + 2 * dock.optionPadY),
                        dock.optionTargetPx / scale,
                    );
                    const answers = 2 * dock.panelFrame + 4 * row;

                    const needed =
                        dock.overlayPadTop +
                        dock.overlayPadBottom +
                        dock.gap +
                        2 * dock.descriptionBorder +
                        2 * dock.descriptionPadY +
                        question +
                        answers;
                    const why = `the ${locale} quiz needs ${Math.round(
                        needed,
                    )} design px of a ${Math.round(
                        box.height,
                    )}px box (up to ${questionLines} question lines at ${Math.round(
                        questionWidth,
                    )}px)`;
                    if (fallback && fallbackScrolls) {
                        // The stated exception above, held to the truth
                        // both ways: it goes red the day this pack fits.
                        expect(needed, `${why}; flip fallbackScrolls`).toBeGreaterThan(box.height);
                    } else {
                        expect(needed, why).toBeLessThanOrEqual(box.height);
                    }
                },
            );
        });
    }

    it('lays the above-description dock out so it cannot overflow either way', () => {
        // The layout half, as source text — jsdom has no flex layout, and
        // the numeric half above only proves the box is big ENOUGH, never
        // that a box too small degrades into a scroll instead of a clip.
        //
        // The three declarations that make that true, and the absolute
        // positioning whose return would undo all of them.
        expect(MENU_SCSS).toMatch(
            /\.menu-overlay\.dock-above \.dock\s*\{[^}]*display:\s*flex/,
        );
        expect(MENU_SCSS).toMatch(/\.menu-overlay\.dock-above \.dock\s*\{[^}]*min-height:\s*0/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*flex:\s*0 1 auto/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*min-height:\s*0/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*overflow-y:\s*auto/);
        expect(MENU_SCSS).not.toMatch(/\.dock-above[^{]*\{[^}]*position:\s*absolute/);
        // ...and `display: contents` on .menu-region, which was how the old
        // dock handed the menu to an absolute rule: it takes the region out
        // of the layout, and with it the shrink and the scroll.
        expect(MENU_SCSS).not.toMatch(/\.dock-above \.menu-region\s*\{[^}]*display:\s*contents/);
    });

    it('states the menu row’s target size in CSS px and converts, once', () => {
        // The bug this replaced was a fixed 62 design px row that cleared 24
        // CSS px at one viewport by 0.2px. The token is the lib's own
        // extension point (libs/kit/ngx-ui .../_game-menu.scss) rather than a
        // descendant selector reaching into the component, and it divides by
        // --ui-scale rather than restating a magnification of its own.
        expect(LIB_MENU_SCSS).toMatch(
            /min-height:\s*var\(--lib-game-menu-item-min-height,\s*24px\)/,
        );
        // 24 exactly, plus the sub-layout-unit slack the SCSS explains —
        // never a round number someone nudged upward to make a row fit.
        expect(dock.optionTargetPx).toBeGreaterThanOrEqual(24);
        expect(dock.optionTargetPx).toBeLessThan(25);
    });

    it('scrolls the main menu inside .menu-region on a portrait touch phone, never under the description', () => {
        // CI run 38493627717 (2026-10-14), ui-scale-probe "portrait phone,
        // 390x844": menu 9.36 -> 154.44 overlapped description 128.66 ->
        // 166.88 CSS px. The probe read .menu-overlay-menu, the LIST, which
        // keeps its full height inside the region's scroll; after the font
        // change (bbebe05bf) that list no longer fits the phone's column, so
        // .menu-region yields and scrolls exactly as designed, and the box
        // that is painted ends a gap above the description. fe846b568 moved
        // the probe onto the painted box. This is the column's arithmetic
        // for that phone, read out of what ships, so a stylesheet or font
        // change that leaves no room for a full option row goes red here
        // first instead of as a browser rect on CI.
        //
        // The container is the touch-portrait strip, not 16:9:
        // game-aspect.ts gameWidthForViewport() rounds 1080 x the
        // device aspect to an even width (2338 at 390x844) and the container
        // mirrors that aspect.
        const gameWidth = Math.round((1080 * (844 / 390)) / 2) * 2;
        const vars = computeUiScaleVars(390, (390 * 1080) / gameWidth);
        const scale = num(vars, '--ui-scale');
        const box = { width: num(vars, '--ui-box-w'), height: num(vars, '--ui-box-h') };

        // .menu-overlay: 24px top inset, the main menu's own 34px bottom
        // inset for the build-version plate (_font-layout.scss), the gap
        // between the two flex items.
        const padTop = dock.overlayPadBottom;
        const padBottom = number1(
            fontLayout,
            /app-main-menu-overlay \.menu-overlay\.menu-overlay\s*\{[^}]*padding-bottom:\s*(\d+)px/,
            'main menu bottom inset',
        );
        const gap = number1(MENU_SCSS, /\n\.menu-overlay\s*\{[^}]*gap:\s*(\d+)px/, 'menu overlay gap');
        const descriptionWidthFraction =
            number1(MENU_SCSS, /\n\.menu-overlay-description\s*\{[^}]*width:\s*(\d+)%/, 'description width') / 100;
        const descriptionFontPx =
            number1(
                MENU_SCSS,
                /\n\.menu-overlay-description\s*\{[^}]*font-size:\s*calc\((\d+)px \* var\(--ui-font-scale/,
                'description font size',
            ) * UI_DESIGN_FONT_SCALE;
        // The caption's frame: the HUD panel's line (its width out of
        // styles.scss) and the caption's own padding.
        const caption = {
            border: number1(
                read('src/styles.scss'),
                /--hud-panel-border:\s*(\d+)px solid/,
                'HUD panel border width',
            ),
            padY: number1(
                MENU_SCSS,
                /\n\.menu-overlay-description\s*\{[^}]*padding:\s*(\d+)px \d+px/,
                'caption padding',
            ),
            padX: number1(
                MENU_SCSS,
                /\n\.menu-overlay-description\s*\{[^}]*padding:\s*\d+px (\d+)px/,
                'caption horizontal padding',
            ),
        };
        expect(
            MENU_SCSS,
            'the caption draws the HUD border the width above is read from',
        ).toMatch(/\n\.menu-overlay-description\s*\{[^}]*border:\s*var\(--hud-panel-border\);/);

        // The three options (Play, Player Wiki, Settings: the Account row went
        // into Settings on 2026-11-28) and the caption each one puts in the
        // description panel, from the scene that opens the menu.
        const scene = read('src/app/shell/scenes/main-menu/main-menu.scene.ts');
        // Each caption is a pack key (title.menu.*_hint); measure its English row.
        const descriptions = [...scene.matchAll(/description:\s*this\.trans\.instant\('(title\.menu\.[^']+)'\)/g)].map(match =>
            enInstant(match[1]),
        );
        expect(descriptions.length, 'main menu option descriptions').toBe(3);

        const row = Math.max(
            lineBox(dock.optionFont * UI_DESIGN_FONT_SCALE) + 2 * dock.optionPadY,
            dock.optionTargetPx / scale,
        );
        const list = 2 * dock.panelFrame + descriptions.length * row;
        const column = box.height - padTop - padBottom;
        const textWidth =
            descriptionWidthFraction * (box.width - 2 * dock.overlayPadX) -
            2 * caption.border -
            2 * caption.padX;

        for (const line of descriptions) {
            const description =
                2 * caption.border +
                2 * caption.padY +
                wrappedLines(line, descriptionFontPx, textWidth) * lineBox(descriptionFontPx, line);
            const region = column - description - gap;
            const why =
                `"${line.slice(0, 24)}": region ${region.toFixed(1)} design px for a ` +
                `${row.toFixed(1)}px row (list ${list.toFixed(1)}, column ${column.toFixed(1)})`;
            // Every option can be scrolled WHOLLY into the painted region —
            // what the probe's focus walk asserts per row in the browser.
            expect(region, why).toBeGreaterThanOrEqual(row);
            // Under Pixel Operator the list did not fit and scrolled inside the
            // region. With the 0.625 em game face (2026-10-17) it fits, so the
            // region and the list paint the same rows; the probe keeps reading
            // the region, which is the painted box either way.
        }

        // The probe measures the painted box, not the scrolled list.
        const probe = read('e2e/tests/ui-scale-probe.spec.ts');
        expect(probe).toContain("menu: rect('.menu-region')");
        expect(probe).not.toContain("rect('.menu-overlay-menu')");
    });
});

/**
 * What the retired browser probes measured, as the formulas they measured.
 *
 * Seven Playwright specs used to boot the game at a list of viewports and
 * read a rendered number back — a font size, a rect, a box width — that was
 * decided by a declaration plus this model's arithmetic. The declaration is a
 * source fact and the arithmetic is `computeUiScaleVars`, so both are pinned
 * here; `e2e/tests/ui-scale-probe.spec.ts` keeps one desktop and one portrait
 * phone measurement to prove a real layout engine still honours them.
 */
describe('UI magnification — the formulas behind the retired browser probes', () => {
    /** Every declaration of `property` in a stylesheet, comments stripped. */
    const declarations = (source: string, property: string): string[] =>
        [
            ...source
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .matchAll(new RegExp(`[;{\\s]${property}:\\s*([^;]+);`, 'g')),
        ].map(match => match[1].trim());

    describe('the chat widget, a screen-space overlay sibling', () => {
        const widget = read('src/app/features/multiplayer/ui/chat/chat-widget.component.ts');
        // The channel menu is the widget's text too, in its own component (the
        // 12 kB style budget), sized off the same font through its pane.
        const menu = read('src/app/features/multiplayer/ui/chat/chat-channel-menu.component.ts');
        const styles = widget.slice(widget.indexOf('styles: [')) + menu.slice(menu.indexOf('styles: ['));
        const fontSizes = declarations(styles, 'font-size');
        const HOST_FONT =
            /^max\(var\(--pmd-hud-text-floor, 12px\),\s*calc\(12px \* var\(--ui-magnification, 3\)\)\)$/;
        /** `Xem`, or `max(<the floor>, Xem)` — a length relative to the host font. */
        const RELATIVE = /^(max\(var\(--pmd-hud-text-floor, 12px\),\s*)?([\d.]+)em\)?$/;

        /**
         * `--pmd-hud-text-floor` as styles.scss declares it: 12px, and on a
         * touch screen 12px of RENDERED text in the game font, whose
         * capitals stand 0.50em tall where a system sans's stand 0.69em.
         */
        const POINTER_FLOOR = 12;
        const TOUCH_FLOOR = (12 * 0.69) / 0.5;

        /** The host font's used size, in CSS px, at this magnification. */
        const hostPx = (magnification: number, floor = POINTER_FLOOR) => Math.max(floor, 12 * magnification);
        /** Every font-size but the host's own. */
        const relative = fontSizes.filter(value => !HOST_FONT.test(value));
        /** Every text's used size — each declaration resolved off the host. */
        const textPx = (magnification: number, floor = POINTER_FLOOR) =>
            relative.map(value => {
                const [, floored, em] = RELATIVE.exec(value)!;
                const px = Number(em) * hostPx(magnification, floor);
                return floored ? Math.max(floor, px) : px;
            });

        it('declares the floor once, 12px with a pointer and 12px rendered on touch', () => {
            const global = read('src/styles.scss').replace(/\/\/.*$/gm, '');
            expect(global).toMatch(/:root\s*\{[^}]*--pmd-hud-text-floor:\s*12px;/);
            const touch = /@media \(hover: none\) and \(pointer: coarse\) \{\s*:root\s*\{\s*--pmd-hud-text-floor:\s*calc\(12px \* ([\d.]+) \/ ([\d.]+)\);/.exec(
                global,
            );
            expect(touch, 'the touch floor').not.toBeNull();
            expect((12 * Number(touch![1])) / Number(touch![2])).toBeCloseTo(TOUCH_FLOOR, 10);
            // The dock's host reads the same token, so a panel resting in it
            // (whose font comes from the dock, not the widget) floors alike.
            const dock = read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');
            expect(declarations(dock.slice(dock.indexOf('styles: [')), 'font-size')).toEqual([
                'max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)))',
            ]);
        });

        it('holds every chat text at the touch floor on a phone, at every UI size', () => {
            // Hub audit 2026-11-06: "~9px at 360 wide", which is 12px of
            // Pokemon-MD read as a system face. 360-430px wide, both ways up.
            for (const [w, h] of [[360, 640], [390, 844], [430, 932], [844, 390], [932, 430]]) {
                for (const preference of UI_SCALE_PREF_STEPS) {
                    const magnification = num(computeUiScaleVars(w, h, preference), '--ui-magnification');
                    expect(hostPx(magnification, TOUCH_FLOOR)).toBeGreaterThanOrEqual(TOUCH_FLOOR);
                    for (const [i, px] of textPx(magnification, TOUCH_FLOOR).entries()) {
                        expect(px, `${relative[i]} at ${w}x${h} @ ${preference}x`).toBeGreaterThanOrEqual(TOUCH_FLOOR - 1e-9);
                    }
                }
            }
        });

        it('sizes every text off ONE magnified host font, in em', () => {
            // The 2026-09-14 bug was a `calc(13px * var(--ui-font-scale, 1))`
            // per text, each resolving the :root 1 out here. One px length
            // that reads the model, and em for the rest, is what makes every
            // text track the setting — a px size anywhere would sit still.
            expect(fontSizes.filter(value => HOST_FONT.test(value))).toHaveLength(1);
            for (const value of relative) {
                expect(value, `font-size: ${value} does not follow the host`).toMatch(RELATIVE);
            }
            expect(fontSizes.length, 'the audit found the widget styles').toBeGreaterThan(4);
        });

        it('lets the field and the log rows inherit it, not the UA default', () => {
            // Form controls do not inherit font by default; the field once
            // reached a `.chat-panel` with no size and drew the UA's 13px.
            for (const selector of ['.talk-input', '.line']) {
                const start = styles.indexOf(`\n            ${selector} {`);
                expect(start, `${selector} rule`).toBeGreaterThan(-1);
                const body = styles.slice(start, styles.indexOf('}', start));
                expect(body, selector).toMatch(/font:\s*inherit;/);
            }
        });

        it('is >= 12px and tracks the setting 1:1 on a 1440p monitor', () => {
            // What chat-widget-scale.spec measured at 2560x1440, at the
            // default and one notch up: nothing under 12px, and 1.5x the
            // setting is 1.5x every text (the old widget scored 1.0).
            const at1x = num(computeUiScaleVars(2560, 1440, 1), '--ui-magnification');
            const at15 = num(computeUiScaleVars(2560, 1440, 1.5), '--ui-magnification');
            expect(hostPx(at15) / hostPx(at1x)).toBeCloseTo(1.5, 10);
            const small = textPx(at1x);
            const large = textPx(at15);
            for (let i = 0; i < small.length; i++) {
                expect(small[i], relative[i]).toBeGreaterThanOrEqual(12);
                expect(large[i] / small[i], `${relative[i]} stopped tracking`).toBeCloseTo(1.5, 10);
            }
        });

        it('holds the 12px floor wherever the model publishes its flat floor', () => {
            // Every container from 434px wide up floors at MIN_UI_MAGNIFICATION
            // (see 'caps the floor at the width' above), and at the smallest
            // preference too. NARROWER than that the floor itself drops under
            // 1.3 and an unfloored `0.85em` lands under 12px (11.9 at 390px
            // wide) — a known gap, reported rather than asserted here.
            for (const { name, w, h } of VIEWPORTS.filter(v => v.w >= 434)) {
                for (const preference of UI_SCALE_PREF_STEPS) {
                    const magnification = num(computeUiScaleVars(w, h, preference), '--ui-magnification');
                    for (const px of textPx(magnification)) {
                        expect(px, `${name} @ ${preference}x`).toBeGreaterThanOrEqual(12);
                    }
                }
            }
        });

        /**
         * #6128: moved or resized, the panel leaves the dock (design space)
         * for screen space beside the canvas, and nothing scales it there.
         * It keeps the docked panel's lengths, in em off the one host font,
         * never a zoom (it would multiply env()) or a viewport-unit font; its
         * handles keep the 24px target floor.
         */
        it('keeps the moved panel on the host font: em lengths, no zoom, 24px handles', () => {
            const rule = (selector: string): string => {
                const start = styles.indexOf(`${selector} {`);
                expect(start, selector).toBeGreaterThan(-1);
                return styles.slice(start, styles.indexOf('}', start));
            };
            const floating = rule('.chat-panel.floating');
            expect(floating).not.toMatch(/zoom:/);
            expect(floating).not.toMatch(/\d(vw|vh|vmin|vmax)\b/);
            expect(floating).toMatch(/padding:\s*design-em\(/);
            // Its handles: the fold arrow's box, and the top-edge strip the
            // floating and the corner-docked panel share (.tabbed).
            expect(styles).toMatch(/\.log-fold,\s*\.log-handle \{/);
            const handle = rule('.log-handle');
            expect(handle).toMatch(/min-width:\s*max\(24px, 1\.1em\);/);
            expect(handle).toMatch(/min-height:\s*max\(24px, 1\.1em\);/);
            expect(styles).toMatch(/\.chat-panel\.tabbed \.log-handle \{[^}]*font-size:\s*max\(var\(--pmd-hud-text-floor, 12px\),\s*0\.72em\);/);
        });
    });

    it('caps every dialog frame at the real viewport, whatever width it asks for', () => {
        // mobile-dialogs.spec: a 440px dialog x the 1.3 pane zoom rendered at
        // 572 CSS px on a 390px phone. The cap is `--pmd-dialog-room-w x
        // --ui-dialog-zoom-inv` on the frame (96dvw, or less inside the
        // overlay gutter and a notch: the gutter test below), and 'undoes the
        // pane zoom exactly' above is what turns that into real px at every
        // magnification.
        const frame = read(
            'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts',
        );
        const width = new RegExp(
            `max-width:\\s*calc\\(var\\(--pmd-dialog-room-w, ${UI_DIALOG_WIDTH_FRACTION * 100}dvw\\) \\* var\\(--ui-dialog-zoom-inv, ([\\d.]+)\\)\\)`,
        ).exec(frame);
        expect(width, 'frame :host max-width cap').not.toBeNull();
        expect(frame).toMatch(
            new RegExp(
                `max-height:\\s*calc\\(var\\(--pmd-dialog-room-h, ${UI_DIALOG_HEIGHT_FRACTION * 100}dvh\\) \\* var\\(--ui-dialog-zoom-inv, [\\d.]+\\)\\)`,
            ),
        );
        // The pre-measurement fallback is the design size's own inverse.
        expect(Number(width![1])).toBeCloseTo(1 / UI_DESIGN_FONT_SCALE, 3);

        // max-width beats a consumer's `width`, but a min-width beats
        // max-width — so no dialog may demand more than the reflow width.
        const wide: string[] = [];
        for (const file of dialogFiles()) {
            if (!file.endsWith('.component.ts')) continue;
            for (const value of declarations(read(file), 'min-width')) {
                const px = /^(\d+(?:\.\d+)?)px$/.exec(value);
                if (px && Number(px[1]) > UI_REFLOW_WIDTH) wide.push(`${file}: min-width ${value}`);
            }
        }
        expect(wide).toEqual([]);
    });

    it('never sizes a dialog host against the viewport without undoing the pane zoom', () => {
        // The dialog container is sized to its host and centred in the pane
        // (styles.scss, the dialog gutter rule), so a host wider than the
        // room its frame is capped to spills off BOTH edges, and the left
        // half is unreachable. The map and story browsers asked for
        // `min(860px, 94vw)` and `min(960px, 94vw, --pmd-dialog-room-w)`:
        // inside a pane at zoom 2 both read as 1720 real px on a 1280px
        // screen, and the 2026-11-07 nightly could not click a row in either.
        // A viewport length or the room (real px) in a host width is
        // multiplied by --ui-dialog-zoom-inv, as the frame's own cap is,
        // unless the host is unscaled and pins that inverse to 1 itself
        // (the journal, opened `scaled: false`).
        const unscaled: string[] = [];
        for (const file of dialogFiles()) {
            if (!/\.component\.(ts|scss)$/.test(file)) continue;
            const source = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
            for (const host of source.matchAll(/:host\s*\{([^{}]*)\}/g)) {
                const body = host[1];
                if (/--ui-dialog-zoom-inv:\s*1\s*;/.test(body)) continue;
                for (const width of body.matchAll(/(?:^|[;\s])(?:max-)?width:\s*([^;]+);/g)) {
                    const value = width[1];
                    const viewport = /\d(?:dvw|svw|lvw|vw)\b|--pmd-dialog-room-w/.test(value);
                    if (viewport && !value.includes('--ui-dialog-zoom-inv')) unscaled.push(`${file}: ${value.trim()}`);
                }
            }
        }
        expect(unscaled).toEqual([]);
    });

    it('pads every dialog wrapper with the gutter and the safe area, over the CDK popover reset', () => {
        // Ticket #3749: the 16px gutter and env(safe-area-inset-*) padding
        // never reached a dialog. The CDK opens the wrapper as a popover and
        // injects `.cdk-overlay-popover { padding: 0 }` at runtime, AFTER
        // styles.scss, so a rule at (0,1,0) lost to it on order. Whatever
        // pads the wrapper has to outweigh it. The browser half (the computed
        // padding at 390x844 under simulated insets) is ui-scale-probe's
        // portrait phone.
        const css = read('src/styles.scss').replace(/\/\/.*$/gm, '');
        const rules = [...css.matchAll(/(^|\n)([^{}\n][^{}]*?)\{([^{}]*)/g)].map(m => ({
            selector: m[2].trim(),
            body: m[3],
        }));
        const gutter = rules.filter(r => /padding:\s*var\(--pmd-overlay-gutter-top\)/.test(r.body));
        expect(gutter.map(r => r.selector), 'one rule pads the dialog wrapper').toHaveLength(1);
        const popoverReset = specificity('.cdk-overlay-popover');
        expect(compareSpecificity(specificity(gutter[0].selector), popoverReset)).toBeGreaterThan(0);
        expect(gutter[0].selector).toMatch(/^\.cdk-global-overlay-wrapper/);
        // The story box pads to the touch deck's band instead, and still
        // outweighs the reset on its own.
        expect(gutter[0].selector).toContain(':not(:has(app-story-text-dialog))');
        const story = rules.find(r => r.selector === '.cdk-global-overlay-wrapper:has(app-story-text-dialog)');
        expect(story, 'the story wrapper rule').toBeDefined();
        expect(compareSpecificity(specificity(story!.selector), popoverReset)).toBeGreaterThan(0);

        // The gutter itself: 16px plus the side's inset; left and right are
        // capped at the frame's own margin, so a phone held upright keeps the
        // 320 authored px the magnification floor is derived from.
        const root = rules.find(r => r.selector === ':root' && r.body.includes('--pmd-overlay-gutter-top'));
        expect(root, ':root declares the gutter').toBeDefined();
        const decl = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(root!.body)?.[1].trim();
        const sideMargin = Math.round(((1 - UI_DIALOG_WIDTH_FRACTION) / 2) * 1e4) / 100;
        for (const side of ['top', 'bottom']) {
            expect(decl(`--pmd-overlay-gutter-${side}`)).toBe(
                `calc(${UI_OVERLAY_GUTTER_PX}px + env(safe-area-inset-${side}, 0px))`,
            );
        }
        for (const side of ['left', 'right']) {
            expect(decl(`--pmd-overlay-gutter-${side}`)).toBe(
                `calc(min(${UI_OVERLAY_GUTTER_PX}px, ${sideMargin}dvw) + env(safe-area-inset-${side}, 0px))`,
            );
        }
        // …and the room it leaves is the frame's cap, never more than the
        // two fractions the reflow and height budgets are measured against.
        expect(decl('--pmd-dialog-room-w')).toBe(
            `min(${UI_DIALOG_WIDTH_FRACTION * 100}dvw, 100dvw - var(--pmd-overlay-gutter-left) - var(--pmd-overlay-gutter-right))`,
        );
        expect(decl('--pmd-dialog-room-h')).toBe(
            `min(${UI_DIALOG_HEIGHT_FRACTION * 100}dvh, 100dvh - var(--pmd-overlay-gutter-top) - var(--pmd-overlay-gutter-bottom))`,
        );
        // Below 800px wide the side gutter IS the 96dvw cap's margin, so the
        // floor's arithmetic (UI_DIALOG_WIDTH_FRACTION x width) still holds
        // wherever the floor binds (under 434px).
        expect((2 * UI_OVERLAY_GUTTER_PX) / (1 - UI_DIALOG_WIDTH_FRACTION)).toBeCloseTo(800, 6);
    });

    it('lays the main menu out as one flex column the two panels cannot overlap in', () => {
        // main-menu-fit.spec: at 390x844 the options ran 21.7 -> 146.5 and the
        // description 64.9 -> 158.5 device px — two absolute boxes in a
        // 461-design-px box. The default dock's half of the layout (the
        // above-description dock's is pinned in the matrix block above).
        const menu = read('src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss');
        const rule = (selector: string) => {
            const start = menu.indexOf(`\n${selector} {`);
            expect(start, `${selector} rule`).toBeGreaterThan(-1);
            return menu.slice(start, menu.indexOf('\n}', start));
        };
        expect(rule('.menu-overlay')).toMatch(/display:\s*flex;/);
        expect(rule('.menu-overlay')).toMatch(/flex-direction:\s*column;/);
        // The default dock wrapper hands both panels to that column.
        expect(rule('.dock')).toMatch(/display:\s*contents;/);
        // The description never yields; the options region does, by scrolling.
        expect(rule('.menu-overlay-description')).toMatch(/flex:\s*0 0 auto;/);
        for (const selector of ['.menu-region', '.menu-overlay-menu', '.menu-overlay-description']) {
            expect(rule(selector), `${selector} must stay in flow`).not.toMatch(/position:\s*absolute/);
        }
    });

    it("fits the main menu's build-version plate inside the column's bottom inset", () => {
        // The plate hangs under the description panel instead of beside it
        // (on a portrait phone the margin beside it is narrower than the
        // string), so the two can only avoid each other vertically. Both
        // numbers are design px at EVERY viewport — the font multiplier is
        // the constant UI_DESIGN_FONT_SCALE, never the fit — so the
        // comparison holds for every screen and every UI-size preference.
        const menu = read('src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss');
        const plate = read(
            'src/app/shared/components/overlays/main-menu-overlay/main-menu-overlay.component.scss',
        );
        const rule = /\.build-version\s*\{([^}]*)\}/.exec(plate)?.[1] ?? '';
        expect(rule, '.build-version rule').not.toBe('');
        const inset = Number(/\.menu-overlay\s*\{[^}]*padding:\s*(\d+)px \d+px/.exec(menu)?.[1]);
        const fontPx = Number(/font-size:\s*calc\((\d+)px \* var\(--ui-font-scale/.exec(rule)?.[1]);
        const lineHeight = Number(/line-height:\s*([\d.]+);/.exec(rule)?.[1]);
        const padY = Number(/padding:\s*(\d+)px \d+px;/.exec(rule)?.[1]);
        expect(rule).toMatch(/bottom:\s*0;/);
        expect(lineHeight).toBe(UI_FONT_LINE_HEIGHT);

        const height = fontPx * UI_DESIGN_FONT_SCALE * lineHeight + 2 * padY;
        expect(height, `plate ${height}px vs inset ${inset}px`).toBeLessThan(inset);
        // ...and not by shrinking the text under the app's smallest caption
        // (the dialogs' hint lines are 10px too).
        expect(fontPx).toBeGreaterThanOrEqual(10);
    });

    it('lets the canvas fill its container, uncapped, so it stays the HUD box', () => {
        // proportional-rendering.spec's first catch: `max-width: 1920px` on
        // the canvas pinned it while the HUD (sized from the container) kept
        // growing, 640-1920px apart at 1440p/4K.
        const game = read('src/app/shell/phaser-game/phaser-game.component.scss');
        const canvas = /#game-container canvas\s*\{([^}]*)\}/.exec(game);
        expect(canvas, '#game-container canvas rule').not.toBeNull();
        expect(canvas![1]).toMatch(/width:\s*100%;/);
        expect(canvas![1]).toMatch(/height:\s*100%;/);
        // A DECLARATION capping a box; a media query's condition
        // (NARROW_PORTRAIT_QUERY's max-width) caps nothing.
        expect(game.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/max-(width|height):[^;{}()]*;/);
    });

    it('keeps the dungeon status panel readable on a portrait phone', () => {
        // mobile-dialogs.spec's HUD half: at the 390x180 portrait strip the
        // raw fit scale was 0.167 and the panel rendered 38px wide. The floor
        // makes its authored width a readable one. The leader block is a
        // row of the party panel since the 2026-11-04 rework (its own
        // min-width before), so the width is the panel's phone width.
        const frame = read('src/app/features/dungeon/ui/hud/_dungeon-hud-frame.scss');
        const minWidth = /\$phone-side-width:\s*(\d+)px/.exec(frame);
        expect(minWidth, '$phone-side-width').not.toBeNull();
        const scale = num(computeUiScaleVars(390, 180), '--ui-scale');
        expect(Number(minWidth![1]) * scale).toBeGreaterThan(60);
    });
});

describe('UI layout — the phone edge', () => {
    it('is one query, and the arithmetic twin the audits stage screens with agrees with it', () => {
        expect(UI_PHONE_LAYOUT_QUERY).toBe(
            `(max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px), (max-width: ${UI_PHONE_MAX_SHORT_SIDE_PX}px)`,
        );
        // Every phone either way up, and a window that small, is a phone;
        // the smallest desktop window this spec measures (960x540) is not.
        for (const [w, h] of [[480, 320], [800, 480], [844, 390], [926, 428], [320, 480], [390, 844], [1200, 480]]) {
            expect(isPhoneLayout(w, h), `${w}x${h}`).toBe(true);
        }
        for (const [w, h] of [[960, 540], [1280, 720], [1024, 768], [1920, 1080]]) {
            expect(isPhoneLayout(w, h), `${w}x${h}`).toBe(false);
        }
    });

    it('caps the compact story box at the fraction of the screen the camera assumes', () => {
        const dialog = read('src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts');
        const compact = /\.story-box\.compact\s*\{([^}]*)\}/.exec(dialog);
        expect(compact, '.story-box.compact rule').not.toBeNull();
        expect(compact![1]).toMatch(
            // …or the room the touch deck leaves (styles.scss), when less.
            new RegExp(
                `max-height:\\s*calc\\(min\\(${UI_PHONE_STORY_BOX_FRACTION * 100}dvh, var\\(--pmd-story-room-h, 100dvh\\)\\) ` +
                    `\\* var\\(--ui-dialog-zoom-inv, [\\d.]+\\)\\)`,
            ),
        );
    });
});

/**
 * Chrome vs text in a pane (owner, 2026-11-03, a 2560x1440 monitor: "220
 * pixels high for a button is a lot [...] The text size is fine, its the
 * padding/spacing all around that is an issue"). The pane still zooms by the
 * one magnification; `--ui-pane-chrome` is what chrome lengths multiply by so
 * they stop growing past UI_CHROME_MAX_MAGNIFICATION.
 */
describe('UI chrome sizing — text scales, chrome does not balloon', () => {
    const chromeMagnification = (vars: Record<string, string>) =>
        num(vars, '--ui-magnification') * num(vars, '--ui-pane-chrome');

    for (const { name, w, h } of VIEWPORTS) {
        it(`never magnifies chrome past the cap, nor past the text, on ${name}`, () => {
            const vars = computeUiScaleVars(w, h);
            const magnification = num(vars, '--ui-magnification');
            expect(num(vars, '--ui-pane-chrome')).toBeLessThanOrEqual(1);
            expect(chromeMagnification(vars)).toBeCloseTo(
                Math.min(magnification, UI_CHROME_MAX_MAGNIFICATION),
                10,
            );
        });
    }

    it('leaves phones and small windows exactly as they were', () => {
        for (const [w, h] of [[390, 844], [844, 390], [320, 480]]) {
            expect(num(computeUiScaleVars(w, h), '--ui-pane-chrome')).toBe(1);
        }
    });

    it('draws a 1440p pane’s 6px padding at 12 CSS px, not 21', () => {
        const vars = computeUiScaleVars(2560, 1440);
        expect(6 * chromeMagnification(vars)).toBeCloseTo(12, 6);
        expect(6 * num(vars, '--ui-magnification')).toBeGreaterThan(20);
    });

    it('keeps the chrome cap while the player asks for bigger text', () => {
        // SC 1.4.4: the preference still doubles the TEXT; chrome holds.
        const at1 = computeUiScaleVars(1920, 1080, 1);
        const at2 = computeUiScaleVars(1920, 1080, 2);
        expect(num(at2, '--ui-magnification')).toBeCloseTo(2 * num(at1, '--ui-magnification'), 6);
        expect(chromeMagnification(at2)).toBe(UI_CHROME_MAX_MAGNIFICATION);
    });

    describe('the CSS tokens', () => {
        const css = read('src/styles.scss');

        it('turns the published ratio into --ui-chrome in the zoomed contexts only', () => {
            expect(css).toMatch(/:root \{\s*--ui-chrome: 1;/);
            expect(css).toMatch(/\.overlay-wrapper \{[^}]*--ui-chrome: 1;/);
            expect(css).toMatch(/\.pmd-dialog-pane,\s*app-full-view \{\s*--ui-chrome: var\(--ui-pane-chrome, 1\);/);
        });

        it('states the target floors in REAL px, never times the magnification', () => {
            // A floor multiplied by the zoom is what made a 24px floor 83 CSS px.
            expect(css).toMatch(/--ui-target-min: calc\(24 \* var\(--ui-real-px\)\);/);
            expect(css).toMatch(/\.pmd-dialog-pane,\s*app-full-view \{[^}]*--ui-real-px: calc\(1px \* var\(--ui-dialog-zoom-inv/);
            const tokens = /:root,\s*\.overlay-wrapper,\s*\.pmd-dialog-pane,\s*app-full-view \{([^}]*)\}/.exec(css)?.[1] ?? '';
            expect(tokens).not.toMatch(/--ui-magnification\)/);
            expect(tokens).not.toMatch(/--ui-font-scale/);
        });

        it('declares the tokens on each context, so var() resolves there', () => {
            // A custom property's var()s resolve where it is DECLARED: a
            // token declared only at :root would carry the root's chrome (1)
            // into every pane.
            const tokens = /:root,\s*\.overlay-wrapper,\s*\.pmd-dialog-pane,\s*app-full-view \{([^}]*)\}/.exec(css)?.[1] ?? '';
            for (const token of ['--ui-space-3', '--ui-icon-cell', '--lib-game-ring-clearance', '--lib-game-ring-width']) {
                expect(tokens, token).toMatch(new RegExp(`${token}: calc\\([\\d.-]+px \\* var\\(--ui-chrome\\)\\);`));
            }
            expect(tokens).toContain('@include brand.declare-tokens();');
        });

        it('floors an icon-grid cell at the portrait in REAL px, never the chrome cap alone', () => {
            // iconGridMinCell is this expression; the two may not drift.
            const tokens = /:root,\s*\.overlay-wrapper,\s*\.pmd-dialog-pane,\s*app-full-view \{([^}]*)\}/.exec(css)?.[1] ?? '';
            const art = ICON_GRID_PORTRAIT_PX * ICON_GRID_PORTRAIT_UPSCALE;
            expect(tokens.replace(/\s+/g, ' ')).toContain(
                `--ui-icon-grid-min: max( var(--ui-icon-cell), calc(${art} * var(--ui-real-px) + 2 * var(--lib-game-ring-clearance)) );`,
            );
        });
    });
});

describe('UI phone floors — a finger\'s target and the smallest text, in a pane (hub audit 2026-11-06)', () => {
    /** styles.scss without its comments, on one line, so a rule reads as one string. */
    const css = read('src/styles.scss')
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\s+/g, ' ');

    it('raises --ui-target-min to a finger in a pane on a coarse pointer, and leaves the mouse at 24', () => {
        expect(css).toContain(
            '@media (pointer: coarse) { .pmd-dialog-pane, app-full-view { ' +
                `--ui-target-min: calc(${UI_TOUCH_TARGET_PX} * var(--ui-real-px)); ` +
                '--lib-game-btn-touch-target: var(--ui-target-min); ' +
                '--lib-game-range-min-height: var(--ui-target-min); ' +
                '--lib-game-scroll-strip-arrow-width: max(1.75em, var(--ui-target-min)); }',
        );
        // The context default is still SC 2.5.8's, so a mouse sees no change.
        expect(css).toContain('--ui-target-min: calc(24 * var(--ui-real-px));');
    });

    it('turns ngx-ui\'s button floor and the text floor off outside the panes', () => {
        // Design space and the siblings are sized to their own box; neither
        // floor is theirs (the audit measured dialogs).
        expect(css).toContain(':root, .overlay-wrapper { --lib-game-btn-touch-target: 0px; --ui-text-floor: 0px; }');
    });

    it('floors pane text on a phone-sized screen, by the one phone query', () => {
        expect(css).toContain(
            `@media ${UI_PHONE_LAYOUT_QUERY} { .pmd-dialog-pane, app-full-view { ` +
                `--ui-text-floor: calc(${UI_TEXT_FLOOR_PX} * var(--ui-real-px)); } }`,
        );
    });

    it('floors the native controls a pane holds besides the game\'s own', () => {
        // Text fields and selects beside the native-control rule they extend,
        // at its weight and after it, or they would lose to it.
        const native = css.indexOf("input:not([type='checkbox']):not([type='radio']):not([type='range']), select, textarea { line-height: 1.4;");
        const touch = css.indexOf('min-height: max(calc(1.4em + 10px), var(--ui-target-min));');
        expect(native).toBeGreaterThan(-1);
        expect(touch).toBeGreaterThan(native);
        expect(css).toMatch(/:where\(\.pmd-dialog-pane, app-full-view\) :where\(summary\) \{ min-height: var\(--ui-target-min\);/);
        expect(css).toMatch(/:where\(label:has\(input\[type='checkbox'\], input\[type='radio'\], \+ input\[type='checkbox'\], \+ input\[type='radio'\]\)\) \{ min-width: var\(--ui-target-min\); min-height: var\(--ui-target-min\);/);
    });

    it('states the game button\'s min-height as a length, which the touch floor\'s max() can compare', () => {
        // `max(0, 44px)` is invalid CSS: a bare 0 there dropped the floor
        // from every button while the tokens all looked right.
        expect(read('src/generated-colors.scss')).toContain("'--lib-game-btn-min-height': 0px,");
        expect(JSON.parse(read('src/brand.config.json')).game.button.minHeight).toBe('0px');
    });

    it('needs no floor for text authored at 12px and up, from a 360px phone', () => {
        // The sweep below floors what is under 12 authored px; 12 itself
        // draws 12.96 at a 360px phone's pane zoom, and more on any wider one.
        expect(12 * uiMagnificationFloor(360)).toBeGreaterThanOrEqual(UI_TEXT_FLOOR_PX);
    });

    /**
     * Every component that renders inside a dialog pane or the full view:
     * the dialogs, the shared pieces they are built from, and the overlays
     * a pane or the full view hosts. A new dialog under `dialog/` is swept
     * without being listed.
     */
    const PANE_STYLE_ROOTS = [
        ...DIALOG_DIRS,
        'src/app/shared/components/cursor-list',
        'src/app/shared/components/menu',
        'src/app/shared/components/item-icon',
        'src/app/shared/components/type-chip',
        'src/app/shared/components/type-icon',
        'src/app/shared/components/move-details',
        'src/app/shared/components/rank-badge',
        'src/app/shared/components/region-icon',
        'src/app/shared/components/registered-seal',
        'src/app/shared/components/species-art-note',
        'src/app/shared/components/pokemon-icon',
        'src/app/features/restaurant/ui/restaurant-lobby',
        'src/app/shared/components/scrollbar',
        'src/app/features/fishing/ui/pond',
        'src/app/shared/components/overlays/full-view',
        'src/app/features/restaurant/ui/day-card',
        'src/app/features/restaurant/ui/planning',
        'src/app/features/restaurant/ui/spinda-shop',
        'src/app/features/restaurant/ui/title',
        'src/app/features/home/ui/rooms',
    ];

    /** A font size that draws under the floor at a phone's pane zoom unless floored. */
    const underFloor = (value: string) => {
        const px = /^calc\((\d+(?:\.\d+)?)px \* var\(--ui-font-scale, 1\)\)$/.exec(value) ?? /^(\d+(?:\.\d+)?)px$/.exec(value);
        if (px) return Number(px[1]) < 12;
        if (/^0?\.\d+em$/.test(value)) return true;
        // The tab strip's size is an adopter's token (the Wares counter sets 11px).
        return value.startsWith('var(--pmd-tab-font-size,');
    };

    it('floors every small font size in a pane stylesheet at --ui-text-floor', () => {
        const files = PANE_STYLE_ROOTS.flatMap(root =>
            appSourceFiles(root, { extensions: ['.ts', '.scss'] })
                .map(file => relative(APP_ROOT, file)),
        );
        expect(files.length, 'pane stylesheets found').toBeGreaterThan(100);
        const offenders: string[] = [];
        let floored = 0;
        for (const file of files) {
            for (const [, value] of read(file).matchAll(/(?<![-\w])font-size:\s*([^;{}]+);/g)) {
                const size = value.trim();
                if (size.startsWith('max(var(--ui-text-floor, 0px), ')) {
                    floored++;
                    continue;
                }
                if (underFloor(size)) offenders.push(`${file}: font-size: ${size}`);
            }
        }
        expect(offenders, 'wrap it: max(var(--ui-text-floor, 0px), <size>)').toEqual([]);
        expect(floored, 'the sweep found the floored sizes').toBeGreaterThan(250);
    });
});

describe('UI text fields — 16px on a touch screen, so iOS never zooms the page (Discord #bugs, 2026-12-10)', () => {
    /** styles.scss without its comments, on one line, so a rule reads as one string. */
    const css = read('src/styles.scss')
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\s+/g, ' ');
    const MIN = UI_FIELD_FONT_MIN_PX;
    const FLOOR = `font-size: max(1em, ${MIN}px, calc(${MIN} * var(--ui-real-px, 1px))) !important;`;

    it('floors every text field, textarea and select on any coarse pointer, over a component\'s own size', () => {
        const notTypes = [...NON_TEXT_INPUT_TYPES].map(type => `[type='${type}']`).join(', ');
        expect(css).toContain(`@media (any-pointer: coarse) { input:not( ${notTypes} ), textarea, select { ${FLOOR} } }`);
    });

    it('is never under 16px, drawn or computed, at any pane zoom a phone can have', () => {
        // In a pane the authored floor is max(16, 16 / zoom) and the pane
        // draws it at that times the zoom. WebKit's focus check might read
        // either number; both must be 16 or more, down to a player who set
        // the text size under 1.
        for (const width of [320, 360, 390, 393, 430, 768, 1024, 1366]) {
            for (const preference of [0.5, 0.75, 1, 1.5, 2]) {
                const zoom = uiMagnificationFloor(width) * preference;
                const authored = Math.max(MIN, MIN / zoom);
                expect(authored, `${width}px x${preference}: computed`).toBeGreaterThanOrEqual(MIN);
                expect(authored * zoom, `${width}px x${preference}: drawn`).toBeGreaterThanOrEqual(MIN - 1e-9);
            }
        }
    });

    it('is declared once, after the touch target floor for the same fields', () => {
        expect(css.lastIndexOf(`font-size: max(1em, ${MIN}px`)).toBe(css.indexOf(FLOOR));
        expect(css.indexOf(FLOOR)).toBeGreaterThan(css.indexOf('min-height: max(calc(1.4em + 10px), var(--ui-target-min));'));
    });
});

describe('UI layout — the stacking scale (owner 2026-11-06: the hub clock over a character\'s line)', () => {
    const styles = read('src/styles.scss');
    const scale = new Map<string, number>(
        [...styles.matchAll(/^\s*--pmd-z-([a-z-]+):\s*(-?\d+);/gm)].map(m => [m[1], Number(m[2])]),
    );
    const z = (name: string) => {
        const value = scale.get(name);
        expect(value, `--pmd-z-${name}`).toBeDefined();
        return value!;
    };

    it('runs bottom to top in the order styles.scss documents, under CDK\'s dialogs', () => {
        const order = ['hud-readout', 'hud', 'intro', 'intro-skip', 'dock', 'hud-menu', 'touch-deck', 'wheel', 'banner', 'full-view', 'view-wheel', 'performance', 'screen-notice', 'room-curtain', 'connection', 'dev-tools', 'render-failure', 'boot-notice'];
        expect([...scale.keys()]).toEqual(order);
        for (let i = 1; i < order.length; i++) {
            expect(z(order[i]), `${order[i]} over ${order[i - 1]}`).toBeGreaterThan(z(order[i - 1]));
        }
        // CDK's overlay container, where every dialog (the story box too)
        // lives, is 1000 and comes later in the document than the app.
        expect(z('boot-notice')).toBeLessThanOrEqual(1000);
    });

    it('puts the Dev tools hub over every canvas sibling, the chat log included (owner 2026-11-14)', () => {
        const hub = read('src/app/features/dev-tools/ui/debug-menu/debug-menu.component.ts');
        expect(hub).toMatch(/z-index:\s*var\(--pmd-z-dev-tools\b/);
        expect(z('dev-tools')).toBeGreaterThan(z('dock'));
        // A sibling of the chat widget, never inside the HUD overlay, whose
        // host is a stacking context at --pmd-z-hud: in there no z-index
        // could lift it over the chat log.
        expect(read('src/app/shell/phaser-game/phaser-game.component.html')).toContain('<app-debug-menu>');
        expect(read('src/app/shell/phaser-game/base-ui/base-ui-overlay.component.html')).not.toContain('app-debug-menu');
    });

    it('puts the open dungeon menu over the log on a touch screen held sideways, under the touch buttons (2026-12-25)', () => {
        const scss = read('src/app/shell/phaser-game/phaser-game.component.scss');
        const sideways = scss.slice(scss.lastIndexOf('(orientation: landscape)'));
        expect(sideways).toMatch(/app-ui-overlay\.menu-open \{\s*z-index: var\(--pmd-z-hud-menu\);/);
        // There alone for the menu. The HUD's arrange mode is the other one up there, on any screen: it has a frame on the log (doc 116).
        expect(scss.match(/\.menu-open/g)).toHaveLength(1);
        expect(scss).toMatch(/app-ui-overlay\.arranging \{\s*z-index: var\(--pmd-z-hud-menu\);/);
        expect(scss.match(/--pmd-z-hud-menu/g)).toHaveLength(2);
        expect(read('src/app/shell/phaser-game/phaser-game.component.html')).toContain('[class.menu-open]="dungeon.groundMenuOpen()"');
    });

    it('puts the screen notice over the full views it is raised from, under the connection notice and every dialog (owner 2026-11-30)', () => {
        const notice = read('src/app/shared/components/overlays/screen-notice/screen-notice.component.ts');
        expect(notice).toMatch(/z-index:\s*var\(--pmd-z-screen-notice\);/);
        expect(z('screen-notice')).toBeGreaterThan(z('full-view'));
        expect(z('screen-notice')).toBeGreaterThan(z('dock'));
        expect(z('screen-notice')).toBeGreaterThan(z('touch-deck'));
        expect(z('screen-notice')).toBeLessThan(z('connection'));
    });

    it('puts the emote wheel over the pond it can open on, and back on its own rung over a map (doc 108 §4)', () => {
        const wheel = read('src/app/features/multiplayer/ui/emote-wheel/emote-wheel.component.ts');
        expect(wheel).toMatch(/\.wheel-backdrop \{[^}]*z-index:\s*var\(--pmd-z-wheel\);/);
        expect(wheel).toMatch(/\.wheel-backdrop\.over-view \{\s*z-index:\s*var\(--pmd-z-view-wheel\);/);
    });

    it('puts the performance overlay over the full views whose numbers it shows, under the notices and every dialog (owner 2026-12-21)', () => {
        const overlay = read('src/app/features/settings/ui/performance-overlay/performance-overlay.component.ts');
        expect(overlay).toMatch(/z-index:\s*var\(--pmd-z-performance\);/);
        expect(z('performance')).toBeGreaterThan(z('full-view'));
        expect(z('performance')).toBeLessThan(z('screen-notice'));
    });

    it('puts the connection notice over every scene and full view, under the dev tools and the dialogs (2026-11-23)', () => {
        // ngx-ui's banner defaults to the top of everything, which drew it
        // over a modal's buttons; the app hands it this rung instead.
        const banner = read('src/app/features/multiplayer/ui/connection-banner/connection-banner.component.ts');
        expect(banner).toMatch(/--lib-connection-health-banner-z:\s*var\(--pmd-z-connection\);/);
        expect(z('connection')).toBeGreaterThan(z('full-view'));
        expect(z('connection')).toBeLessThan(z('dev-tools'));
    });

    it('puts the hub clock on the bottom layer: every other piece of UI paints over it', () => {
        const clock = read('src/app/features/town/ui/hub-clock/hub-clock.component.ts');
        expect(clock).toMatch(/z-index:\s*var\(--pmd-z-hud-readout\);/);
        expect(Math.min(...scale.values())).toBe(z('hud-readout'));
    });

    it('leaves no literal z-index on a layer over the canvas', () => {
        const layers = [
            'src/app/shell/phaser-game/base-ui/base-ui-overlay.component.scss',
            'src/app/features/town/ui/hub-clock/hub-clock.component.ts',
            'src/app/shared/components/overlays/hud-dock/hud-dock.component.ts',
            'src/app/features/multiplayer/ui/chat/chat-widget.component.ts',
            'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts',
            'src/app/features/multiplayer/ui/emote-wheel/emote-wheel.component.ts',
            // Both quick wheels' layer (#6105): their shared stylesheet.
            'src/app/features/dungeon/ui/hud/quick-wheel.scss',
            'src/app/features/town/ui/gift-prompt/gift-prompt.component.ts',
            'src/app/features/multiplayer/ui/party-rejoin/party-rejoin-banner.component.ts',
            'src/app/features/dev-tools/ui/story-dev/story-dev-banner.component.ts',
            'src/app/shared/components/overlays/app-update/app-update-prompt.component.ts',
            'src/app/features/dev-tools/ui/map-preview/map-preview-banner.component.ts',
            'src/app/shared/components/overlays/transfer-notice/transfer-notice-banner.component.ts',
            'src/app/shared/components/overlays/full-view/full-view.component.ts',
            'src/app/shared/components/overlays/boot-notice/boot-notice.component.ts',
        ];
        for (const path of layers) {
            const source = read(path);
            // `auto` (the chat log handing its layer back) is not a number.
            expect(source, path).not.toMatch(/z-index:\s*-?\d/);
            expect(source, path).toMatch(/z-index:\s*var\(--pmd-z-[a-z-]+\)/);
        }
    });

    it('makes the clock compact on a phone, by the one phone query, and leaves the desktop panel as it was', () => {
        const geometry = read('src/app/features/town/ui/hub-clock/_hub-clock-geometry.scss');
        const query = /\$phone-query:\s*'([^']+)'/.exec(geometry);
        expect(query?.[1]).toBe(UI_PHONE_LAYOUT_QUERY);
        const [desktop, phone] = geometry.split('@media');
        const px = (block: string, name: string) => {
            const m = new RegExp(`--hub-clock-${name}:\\s*(\\d+)px;`).exec(block);
            expect(m, name).not.toBeNull();
            return Number(m![1]);
        };
        // The numbers it shipped with, everywhere but a phone.
        expect(px(desktop, 'time-px')).toBe(20);
        expect(px(desktop, 'label-px')).toBe(11);
        expect(px(desktop, 'phase-px')).toBe(16);
        expect(px(desktop, 'edge')).toBe(16);
        expect(px(desktop, 'pad-x')).toBe(12);
        for (const name of ['time-px', 'label-px', 'phase-px', 'edge', 'pad-x', 'gap', 'divider-px']) {
            expect(px(phone, name), name).toBeLessThan(px(desktop, name));
        }
        // The online badge under it reads the same box rather than a copy.
        const badge = read('src/app/features/town/ui/hub-online-badge/hub-online-badge.component.ts');
        expect(badge).toContain("@use '../hub-clock/hub-clock-geometry' as clock;");
        expect(badge).toMatch(/top:\s*calc\(var\(--hub-clock-edge\) \+ var\(--hub-clock-height\)/);
    });
});
