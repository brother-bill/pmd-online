import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The personality quiz's answer dock fits its design box.
 *
 * The report (2026-09-22): "Personality quiz on portrait mobile/iPad: options
 * overflow the panel."
 *
 * ## Why it happened here and not on the main menu
 *
 * The main menu had the same class of bug in the same component and was fixed
 * for the DEFAULT dock (the phone probe in `ui-scale-probe.spec.ts` is that
 * guard, with the flex column pinned in `ui-scale.config.spec.ts`). The quiz uses
 * `<app-menu-overlay dock="above-description">`, and that dock was
 * deliberately left absolutely positioned — the argument being that its two
 * panels are stacked by construction (the answers hang off the question's own
 * top edge) so they cannot overlap each other.
 *
 * That is true and it is only half of fitting. The pair grew UPWARD from
 * `bottom: 24px` with nothing bounding the top, so on a box too short to hold
 * it the answers left the top of the design box rather than landing on the
 * question. Clipped off the top and painted over each other are the same bug
 * with different debris, which is why this file asserts the same two things
 * the main-menu guard does — zero overlap AND every panel fully on screen —
 * rather than just the one that was reported.
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): the quiz
 * is what Play routes into on a save that has never completed it, and the
 * shared page is one that always has. One boot per viewport.
 *
 * This is DESIGN space (shared/config/ui-scale.config.ts): the box is the
 * Phaser canvas container divided by `--ui-scale`. A 360x780 browser viewport
 * gives a 360x202 16:9 container and a 1000x562 design box, against the 1080
 * the panels are authored for. `ui-scale.config.spec.ts` holds the arithmetic
 * (the longest shipped question plus four answers needs 534 of those 562
 * design px); what this file adds is that the real flex layout, the real font
 * and the real i18n strings agree with it.
 *
 * ## This spec has NOT been run (2026-09-22)
 *
 * Stated because the file reads like every other guard here and is not one
 * yet. It was written by a fleet agent job, which is exempt from the e2e step
 * (guidelines/PROJECT.md, Definition of Done step 5), and the one targeted
 * run it was allowed was spent before this file existed. Its claims are the
 * same ones `ui-scale.config.spec.ts` computes and passes on — so the numbers
 * are checked, the LAYOUT reaching them is not. Treat a first red here as
 * "the model missed something", not as flake, and read the design-box
 * arithmetic in that file before touching anything in this one.
 *
 * By hand:
 *
 *   cd apps/pmd-online/e2e && npx playwright test quiz-fit.spec.ts
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const VIEWPORTS = [
    // The reported one, and the tightest box in the matrix.
    { label: '360x780 portrait', width: 360, height: 780, touch: false },
    // The other half of the report. An iPad's long/short ratio clamps to
    // 16:9, so touch emulation gives the same container a window does.
    { label: '768x1024 iPad portrait', width: 768, height: 1024, touch: true },
    // No 1920x1080 case (dropped 2026-10-13, a cold boot of its own). It is
    // the design size, the one box every panel is authored for, and it is
    // wider AND taller in design px than the 360x780 phone's 1000x562, which
    // makes every assertion here strictly easier: less wrapping, more height,
    // bigger tap targets. `ui-scale.config.spec.ts` holds its arithmetic,
    // and `quiz.spec.ts` answers the desktop quiz through these options.
] as const;

async function reachTheQuiz(page: Page): Promise<void> {
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForSelector('app-root', { state: 'attached', timeout: 60_000 });
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 30_000 });
    // A fresh profile routes Play into the quiz (doc 09 §4).
    await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene',
        { timeout: 60_000 },
    );
    await expect(page.locator('app-personality-quiz-overlay lib-game-menu')).toBeVisible({
        timeout: 30_000,
    });
    // --ui-scale is published from a ResizeObserver callback that fires after
    // ngAfterViewInit; measuring before it lands reads the pre-measurement
    // fallbacks rather than the real layout.
    await page.waitForFunction(
        () => getComputedStyle(document.documentElement).getPropertyValue('--ui-scale') !== '',
        { timeout: 15_000 },
    );
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const res = await fetch(
                (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png'),
                { method: 'HEAD' },
            );
            return res.ok;
        } catch {
            return false;
        }
    });
}

for (const vp of VIEWPORTS) {
    test.describe(`quiz dock (${vp.label})`, () => {
        test.use({ hasTouch: vp.touch, isMobile: vp.touch });

        // One boot per viewport: every assertion below reads the same settled
        // layout, and booting Phaser again to ask a second question about it
        // is what makes these contend for one server.
        test(`question and answers both fit (${vp.label})`, async ({ page }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await reachTheQuiz(page);
            test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

            const measured = await page.evaluate(() => {
                const rect = (selector: string) => {
                    const el = document.querySelector(`app-personality-quiz-overlay ${selector}`);
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
                };
                return {
                    answers: rect('.menu-overlay-menu'),
                    question: rect('.menu-overlay-description'),
                    region: rect('.menu-region'),
                    viewport: { width: window.innerWidth, height: window.innerHeight },
                };
            });
            const { answers, question, region, viewport } = measured;
            expect(answers, 'answer panel not rendered').not.toBeNull();
            expect(question, 'question panel not rendered').not.toBeNull();

            // THE assertion, in real screen px: what the player sees, not what
            // the design box thinks.
            const overlapX = Math.min(answers!.right, question!.right) - Math.max(answers!.x, question!.x);
            const overlapY =
                Math.min(answers!.bottom, question!.bottom) - Math.max(answers!.y, question!.y);
            const overlapArea = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0;
            expect(
                overlapArea,
                `panels overlap by ${Math.round(overlapArea)} px^2 — ` +
                    `answers ${JSON.stringify(answers)} vs question ${JSON.stringify(question)}`,
            ).toBe(0);

            // ...and neither leaves the screen. This is the half the absolute
            // layout failed: the answer stack ran off the TOP.
            for (const [name, box] of [
                ['answers', answers!],
                ['question', question!],
            ] as const) {
                expect(box.x, `${name} run off the left`).toBeGreaterThanOrEqual(-1);
                expect(box.y, `${name} run off the top`).toBeGreaterThanOrEqual(-1);
                expect(
                    box.right,
                    `${name} run off the right (${Math.round(box.right)} > ${viewport.width})`,
                ).toBeLessThanOrEqual(viewport.width + 1);
                expect(
                    box.bottom,
                    `${name} run off the bottom (${Math.round(box.bottom)} > ${viewport.height})`,
                ).toBeLessThanOrEqual(viewport.height + 1);
            }

            // The answers ride the question's right edge — the
            // speaker-portrait-over-dialog shape the dock exists to draw.
            // Asserted because `align-self` is the one thing that survived the
            // rewrite as a declaration rather than as a positioning rule.
            expect(answers!.right).toBeLessThanOrEqual(question!.right + 1);
            expect(answers!.bottom).toBeLessThanOrEqual(question!.y + 1);

            const options = page.getByRole('option');
            const count = await options.count();
            // Every shipped question offers 2-4 answers (locked in
            // ui-scale.config.spec.ts against the i18n pack itself).
            expect(count, 'the quiz rendered no answers').toBeGreaterThanOrEqual(2);
            expect(count).toBeLessThanOrEqual(4);

            // .menu-region can scroll — the safety valve for a box too short
            // to hold the pair, which a real phone's device-aspect canvas
            // strip is. At these sizes nothing should need it: every
            // answer must be inside the scroll region AND a real tap target.
            expect(region, '.menu-region not rendered').not.toBeNull();
            const problems = await page.evaluate(() => {
                const scroller = document.querySelector('app-personality-quiz-overlay .menu-region');
                if (!scroller) return ['.menu-region missing'];
                const bounds = scroller.getBoundingClientRect();
                return [...document.querySelectorAll('[role="option"]')].flatMap(el => {
                    const r = el.getBoundingClientRect();
                    const label = (el.textContent ?? '').trim();
                    const found: string[] = [];
                    if (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1) {
                        found.push(`"${label}" is scrolled out of the answer panel`);
                    }
                    // WCAG 2.2 SC 2.5.8. The row height is design px x
                    // --ui-scale, so on a phone it is the
                    // --lib-game-menu-item-min-height conversion (not the
                    // item padding) that holds this up.
                    if (r.height < 24) {
                        found.push(`"${label}" is ${r.height.toFixed(1)}px tall (SC 2.5.8: 24)`);
                    }
                    return found;
                });
            });
            expect(problems, problems.join('; ')).toEqual([]);
        });
    });
}
