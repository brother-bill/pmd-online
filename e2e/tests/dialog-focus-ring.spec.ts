import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { bootToHub as bootSquare } from '../helpers/boot';

/**
 * Dialog selection is VISIBLE, not just audible (WCAG 2.2 AA — 2.4.7 Focus
 * Visible, 2.4.11 Focus Not Obscured).
 *
 * The reported bug: dialog buttons played the nav blip as the cursor moved
 * and painted nothing, so the player navigated by ear. Focus was landing
 * correctly the whole time — the ring was drawn and then clipped away.
 * `outline` paints OUTSIDE the border box, and a dialog is nested overflow
 * regions (`.frame-body`, plus whatever scroller the consumer nests in it),
 * so a ring at a positive offset on a control flush against a scroller's
 * padding box was cut off on every flush side. Controls with no ring of
 * their own fell back to Chrome's UA ring, which is drawn outward too and
 * met the same fate.
 *
 * jsdom cannot see any of that, which is why this lives here: these
 * assertions need a real layout engine. They are computed-style and
 * geometry, never a screenshot eyeball.
 *
 * Focus is walked the way the GAMEPAD walks it — `element.focus()` from a
 * plain script, with no key pressed anywhere in the test. One keypress puts
 * Chrome into keyboard modality, after which every later programmatic focus
 * inherits `:focus-visible` and the pad's actual situation stops being
 * reproduced. Do not add a `keyboard.press()` to warm this up.
 *
 * COLD BOOT, for that same reason: this file opts out of the shared page in
 * `helpers/fixtures.ts` because Chrome's modality is a property of the PAGE,
 * and one keypress anywhere in any earlier test on a shared page would poison
 * every assertion here. The boot itself is still the shared `bootToHub`.
 */

/** styles.scss: --pmd-gold. */
const GOLD = 'rgb(255, 215, 106)';

async function bootToHub(page: Page): Promise<void> {
    // The shared boot, which clicks Play rather than pressing Enter — see the
    // modality note above — and waits for the walker instead of the 2.5s
    // sleep this used to end on.
    await bootSquare(page);
}

/**
 * Walk the top pane's controls exactly as DialogService.moveFocus() does
 * (same selector, same visibility filter, same wrap), then report the
 * focused control's ring and whether anything on the way up would clip it.
 */
const PAD_STEP = () => {
    const pane = document.querySelector('.pmd-dialog-pane');
    if (!pane) return null;
    const items = Array.from(
        pane.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
    ).filter(el => el.offsetParent !== null && !el.classList.contains('cdk-visually-hidden'));
    if (items.length === 0) return null;

    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(index + 1 + items.length) % items.length];
    next.focus();

    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    const width = parseFloat(cs.outlineWidth);
    const offset = parseFloat(cs.outlineOffset);
    const rect = el.getBoundingClientRect();

    // The ring's own box. A negative offset pulls it inward, so this is a
    // sub-rect of the control and every ancestor clip is satisfied for free —
    // that is the property being asserted, measured rather than assumed.
    const ring = {
        left: rect.left - offset - width,
        top: rect.top - offset - width,
        right: rect.right + offset + width,
        bottom: rect.bottom + offset + width,
    };

    // Any ancestor that clips, and whether the ring survives it. Ancestors
    // clip to their PADDING box; getBoundingClientRect is the border box, so
    // subtract the borders.
    const clippedBy: string[] = [];
    let parent = el.parentElement;
    while (parent) {
        const pcs = getComputedStyle(parent);
        if (pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') {
            const pr = parent.getBoundingClientRect();
            const inner = {
                left: pr.left + parseFloat(pcs.borderLeftWidth),
                top: pr.top + parseFloat(pcs.borderTopWidth),
                right: pr.right - parseFloat(pcs.borderRightWidth),
                bottom: pr.bottom - parseFloat(pcs.borderBottomWidth),
            };
            // Half a device pixel of slack: the pane's `zoom` makes every one
            // of these numbers fractional.
            const eps = 0.5;
            if (
                ring.left < inner.left - eps ||
                ring.top < inner.top - eps ||
                ring.right > inner.right + eps ||
                ring.bottom > inner.bottom + eps
            ) {
                clippedBy.push(
                    `${parent.tagName.toLowerCase()}.${String(parent.className).split(' ')[0]}`,
                );
            }
        }
        parent = parent.parentElement;
    }

    return {
        label: (el.getAttribute('aria-label') || el.textContent || el.className || '')
            .trim()
            .slice(0, 32),
        tag: el.tagName.toLowerCase(),
        cls: String(el.className),
        focused: el.matches(':focus'),
        inPane: pane.contains(el),
        outlineStyle: cs.outlineStyle,
        outlineColor: cs.outlineColor,
        width,
        offset,
        clippedBy,
    };
};

/**
 * Three structurally different dialogs, picked for the shapes that broke:
 * - `log`   — tab strip over a nested `.tab-panel` scroller; its full-width
 *             rows are flush on three sides and painted NOTHING before.
 * - `party` — a horizontal tab strip inside `.frame-body`; the end tabs are
 *             flush left/right and lost that edge of the ring.
 * - `bank`  — text inputs, which is where the UA fallback ring showed up.
 */
const DIALOGS = ['log', 'party', 'bank'] as const;

for (const station of DIALOGS) {
    test(`${station}: every control the pad lands on is ringed, unclipped`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await bootToHub(page);

        await page.evaluate(s => (window as any).__pmdTestApi.openHubStation(s), station);
        await expect(page.locator('app-pmd-dialog-frame')).toBeVisible({ timeout: 15_000 });
        // Visible is not FOCUSED: the frame autofocuses its first control a
        // tick later, and the walk below starts from whatever has focus. Wait
        // for focus to be inside the frame rather than for 600ms.
        await expect
            .poll(
                () =>
                    page.evaluate(
                        () =>
                            !!document.activeElement?.closest('app-pmd-dialog-frame'),
                    ),
                { message: 'the dialog never took focus', timeout: 10_000 },
            )
            .toBe(true);

        const seen: string[] = [];
        // Enough steps to wrap past the end of any of these dialogs' rows.
        for (let step = 0; step < 8; step++) {
            const r = await page.evaluate(PAD_STEP);
            expect(r, `${station}: no focusable control in the pane`).not.toBeNull();
            const where = `${station} step ${step} → <${r!.tag} class="${r!.cls}"> "${r!.label}"`;

            // Focus really landed (this was never the broken half, and the
            // spec says so out loud so a regression here is not misread).
            expect(r!.focused, `${where}: focus did not land`).toBe(true);
            expect(r!.inPane, `${where}: focus escaped the dialog`).toBe(true);

            // …and the ring is actually painted, in the token colour.
            expect(r!.outlineStyle, `${where}: no outline style`).toBe('solid');
            expect(r!.outlineColor, `${where}: not the --pmd-gold token`).toBe(GOLD);
            expect(r!.width, `${where}: ring thinner than 2px`).toBeGreaterThanOrEqual(2);

            // …inside the border box, so nothing upstream can eat it.
            expect(r!.offset, `${where}: ring drawn outside the border box`).toBeLessThan(0);
            expect(
                r!.clippedBy,
                `${where}: ring clipped by ${r!.clippedBy.join(', ')}`,
            ).toEqual([]);

            seen.push(r!.label);
        }

        // The walk actually moved — otherwise the eight assertions above all
        // describe the same control and prove nothing about the dialog.
        expect(new Set(seen).size, `${station}: cursor never moved`).toBeGreaterThan(1);
    });
}
