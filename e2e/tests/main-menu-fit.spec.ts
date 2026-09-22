import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The main menu fits its design box — at every size, and on a phone in
 * particular.
 *
 * The report (playtest 2026-09-21, a phone in portrait):
 *
 * > "The bottom dialog is overlapping with the menu panel in the main menu
 * > scene in mobile. It's odd that the scaling works like this on the main
 * > menu because the bulletin board and kecleon shop dialogs scale fine."
 *
 * Measured before the fix, at 390x844 with touch emulation: the options
 * panel ran 21.7 -> 146.5 device px down the screen and the description
 * panel 64.9 -> 158.5, an overlap of 11,775 px^2 — Player Wiki, Account and
 * Settings were painted over and neither readable nor tappable.
 *
 * ## Why it only happened there
 *
 * The main menu is DESIGN space (shared/config/ui-scale.config.ts): its box
 * is the Phaser canvas container divided by --ui-scale. A CDK dialog is
 * SCREEN space and gets the whole viewport, which is the whole of why the
 * shop "scales fine" and this did not. On a portrait phone the canvas is a
 * 390x180 strip and magnification sits at the legibility floor, so the box
 * is ~1000x461 design px — against the 1920x1080 the panels are authored
 * for. Two absolutely-positioned boxes (`top: 50px` and `bottom: 50px`) in
 * 461 design px of height do not clip, they overlap.
 *
 * ## What is actually asserted
 *
 * Not "the overlap is small" — zero, at four sizes, plus every option being
 * rendered at a legible size inside the panel. The layout is a flex column
 * now (menu-overlay.component.scss), so overlap is not a tuned-out case but
 * one the layout cannot express; this is the guard that it stays that way,
 * and that nothing reintroduces an absolute box for either panel.
 *
 * Fleet agent jobs are exempt from the e2e step (guidelines/PROJECT.md,
 * Definition of Done step 5) — CI runs it at deploy time. By hand:
 *
 *   cd apps/pmd-online/e2e && npx playwright test main-menu-fit.spec.ts
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): the
 * probe loops over viewports and the menu is measured as the app CAME UP at
 * each one — a resize after the fact is a different measurement.
 */

const VIEWPORTS = [
    // The reported one. Touch emulation on, because the phone canvas is a
    // device-aspect strip (--pmd-game-aspect) rather than the 16:9 box a
    // plain narrow window gets, and the strip is the harder case.
    { label: '390x844 portrait', width: 390, height: 844, touch: true },
    { label: '844x390 landscape', width: 844, height: 390, touch: true },
    { label: '1920x1080', width: 1920, height: 1080, touch: false },
    { label: '2560x1440', width: 2560, height: 1440, touch: false },
] as const;

/** Rendered rects of the two panels, in real screen px. */
async function panels(page: Page) {
    return page.evaluate(() => {
        const rect = (selector: string) => {
            const el = document.querySelector(selector);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
        };
        return {
            menu: rect('.menu-overlay-menu'),
            description: rect('.menu-overlay-description'),
            viewport: { width: window.innerWidth, height: window.innerHeight },
        };
    });
}

for (const vp of VIEWPORTS) {
    test.describe(`main menu panels (${vp.label})`, () => {
        test.use({ hasTouch: vp.touch, isMobile: vp.touch });

        // One test, not two, and one boot: every assertion here reads the
        // same settled main-menu layout, and booting Phaser twice per
        // viewport to ask two questions about it is what makes eight of
        // these contend for one server (four workers locally).
        test(`fit the design box (${vp.label})`, async ({ page }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(APP_URL, { waitUntil: 'load' });
            await page.waitForSelector('app-root', { state: 'attached', timeout: 60_000 });
            await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 30_000 });

            // The menu overlay is up as soon as the app boots — no quiz, no
            // roster, no CDN-hosted sprites, so this stays deterministic.
            await expect(page.locator('lib-game-menu')).toBeVisible({ timeout: 30_000 });
            // --ui-scale is published from a ResizeObserver callback that
            // fires after ngAfterViewInit; measuring before it lands reads
            // the pre-measurement fallbacks rather than the real layout.
            await page.waitForFunction(
                () =>
                    getComputedStyle(document.documentElement).getPropertyValue('--ui-scale') !==
                    '',
                { timeout: 15_000 },
            );
            // Not the default 5s: the options are rendered from the menu
            // controller once i18n has loaded, and four of these run in
            // parallel locally against one `ng serve`.
            await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({
                timeout: 30_000,
            });

            const { menu, description, viewport } = await panels(page);
            expect(menu, 'options panel not rendered').not.toBeNull();
            expect(description, 'description panel not rendered').not.toBeNull();

            // THE assertion. Rects in real screen px, so this is what the
            // player sees and not what the design box thinks.
            const overlapX = Math.min(menu!.right, description!.right) - Math.max(menu!.x, description!.x);
            const overlapY =
                Math.min(menu!.bottom, description!.bottom) - Math.max(menu!.y, description!.y);
            const overlapArea = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0;
            expect(
                overlapArea,
                `panels overlap by ${Math.round(overlapArea)} px^2 — ` +
                    `menu ${JSON.stringify(menu)} vs description ${JSON.stringify(description)}`,
            ).toBe(0);

            // Both fully on screen. The old layout failed the first check;
            // a naive "just move the description down" fix fails this one.
            for (const [name, box] of [
                ['options', menu!],
                ['description', description!],
            ] as const) {
                expect(box.x, `${name} runs off the left`).toBeGreaterThanOrEqual(-1);
                expect(box.y, `${name} runs off the top`).toBeGreaterThanOrEqual(-1);
                expect(
                    box.right,
                    `${name} runs off the right (${Math.round(box.right)} > ${viewport.width})`,
                ).toBeLessThanOrEqual(viewport.width + 1);
                expect(
                    box.bottom,
                    `${name} runs off the bottom (${Math.round(box.bottom)} > ${viewport.height})`,
                ).toBeLessThanOrEqual(viewport.height + 1);
            }

            const count = await page.getByRole('option').count();
            expect(count, 'main menu rendered no options').toBeGreaterThanOrEqual(4);

            // .menu-region can scroll (the safety valve for a long submenu on
            // a short box), so "rendered" is not "visible". At these four
            // sizes nothing should need it: every option must be inside the
            // scroll region's own box AND a real tap target.
            const clipped = await page.evaluate(() => {
                const region = document.querySelector('.menu-region');
                if (!region) return ['.menu-region missing'];
                const bounds = region.getBoundingClientRect();
                return [...document.querySelectorAll('[role="option"]')].flatMap(el => {
                    const r = el.getBoundingClientRect();
                    const label = (el.textContent ?? '').trim();
                    const problems: string[] = [];
                    if (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1) {
                        problems.push(`"${label}" is scrolled out of the options panel`);
                    }
                    // WCAG 2.2 SC 2.5.8: 24x24 CSS px minimum. The row height
                    // comes from --lib-game-menu-item-padding, which is the
                    // obvious place to buy height back on a short box — and
                    // buying it there spends the tap target.
                    if (r.height < 24) {
                        problems.push(`"${label}" is ${r.height.toFixed(1)}px tall (SC 2.5.8: 24)`);
                    }
                    return problems;
                });
            });
            expect(clipped, clipped.join('; ')).toEqual([]);
        });
    });
}

