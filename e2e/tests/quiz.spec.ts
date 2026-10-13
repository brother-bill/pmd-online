import { test, expect } from '@playwright/test';
import { assetsReachable, openApp } from '../helpers/boot';

/**
 * Personality quiz e2e (doc 11 §4): fresh profile → Play routes into the
 * quiz scene → answer the real DOM question menu → the quiz result becomes
 * the starter/leader → the first run ends on the beach, where the story
 * starts (doc 15 A1-1) → reload skips the quiz, and Play goes back to the
 * beach because the cold open was never read through. Reading it to the end
 * is `story-act1.spec.ts`'s.
 *
 * Requires the game asset CDN (menu/quiz art + audio, hub tileset); the
 * whole suite skips itself when assets are unreachable (e.g. CI without
 * the asset host).
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): the quiz
 * is what Play routes into on a save that has never completed it, and the
 * shared page is one that always has.
 */

 
// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.



test.describe('personality quiz through the real scenes', () => {
    test('fresh profile takes the quiz, gets a starter, and never sees it again', async ({
        page,
    }) => {
        await openApp(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Fresh profile: quiz pending, empty roster
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(
            false,
        );
        expect(await page.evaluate(() => (window as any).__pmdTestApi.getRoster())).toHaveLength(0);

        // Main menu is a DOM lib-game-menu — Play routes into the quiz (doc 09 §4)
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene',
            { timeout: 30_000 },
        );

        // Answer the questions through the real DOM menu: always pick the
        // first option. The quiz picks 10 random questions; after the last
        // answer the scene computes the nature and completes the quiz.
        const firstOption = page.locator('app-personality-quiz-overlay button').first();
        const question = page.locator('app-personality-quiz-overlay .menu-overlay-description');
        for (let i = 0; i < 30; i++) {
            if (await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())) {
                break;
            }
            // Different questions can have the same first answer ("Yes.").
            // Wait for the question itself, not the answer label, to advance.
            const asked = await question.textContent().catch(() => null);
            await firstOption.click({ timeout: 2000 }).catch(() => undefined);
            await expect
                .poll(
                    async () =>
                        (await question.textContent().catch(() => null)) !== asked ||
                        (await page.evaluate(() =>
                            (window as any).__pmdTestApi.isQuizCompleted(),
                        )),
                    { timeout: 5_000 },
                )
                .toBeTruthy();
        }
        await page.waitForFunction(() => (window as any).__pmdTestApi.isQuizCompleted(), {
            timeout: 15_000,
        });

        // The starter reveal (nature + species, 2 lines) plays first —
        // advance through it (each click completes typing, then advances)
        const reveal = page.locator('app-story-text-dialog .story-box');
        await expect(reveal).toBeVisible({ timeout: 15_000 });
        for (let i = 0; i < 8; i++) {
            if ((await reveal.count()) === 0) break;
            // Each click either finishes the typing or advances the line, so
            // the state to wait on is the line itself — the box's text, or the
            // box going away. A fixed 350ms was long enough for neither on a
            // loaded box and wasted on an idle one.
            const line = await reveal.textContent().catch(() => null);
            await reveal.click({ timeout: 1500 }).catch(() => undefined);
            await expect
                .poll(
                    async () =>
                        (await reveal.count()) === 0 ||
                        (await reveal.textContent().catch(() => null)) !== line,
                    { timeout: 5_000 },
                )
                .toBeTruthy();
        }

        // First quiz continues into the one-time partner pick (doc 13 §2),
        // and the choice is mandatory. That the starter is never offered is
        // partner-select-dialog.component.spec.ts's: the grid is paged, so
        // this page could only ever see the first page of cards.
        const partnerDialog = page.locator('app-partner-select-dialog');
        await expect(partnerDialog).toBeVisible({ timeout: 15_000 });
        const starter = (
            await page.evaluate(() => (window as any).__pmdTestApi.getRoster())
        ).find((r: { partySlot: number }) => r.partySlot === 0).species as string;
        await partnerDialog.locator('.card').first().click();
        await partnerDialog.getByRole('button', { name: /team up/i }).click();

        // The roster write is async — poll until the partner lands.
        // (NOT waitForFunction with an async predicate: the pending Promise
        // is itself truthy, so it would return before the write finishes.)
        await expect(async () => {
            const count = await page.evaluate(
                async () => (await (window as any).__pmdTestApi.getRoster()).length,
            );
            expect(count).toBe(2);
        }).toPass({ timeout: 15_000 });

        // Starter leads the roster; the partner fills the next party slot
        // (RxDB find order isn't guaranteed — match by slot, not index)
        const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(roster).toHaveLength(2);
        const leader = roster.find((r: { partySlot: number }) => r.partySlot === 0);
        const partner = roster.find((r: { partySlot: number }) => r.partySlot > 0);
        expect(leader.species).toBe(starter);
        expect(partner).toBeDefined(); // partner is in the party
        expect(partner.species).not.toBe(leader.species);
        const profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(profile.quizNature.length).toBeGreaterThan(0);

        // The first run hands off to the beach, and the cold open's first
        // subtitle comes up on black
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
            { timeout: 60_000 },
        );
        await expect(page.locator('app-story-text-dialog')).toContainText(/waves/i, {
            timeout: 30_000,
        });

        // Reload: quizCompletedAt persists, so Play skips the quiz entirely —
        // and lands on the beach again, because the cold open is still owed
        await openApp(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(
            true,
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
            { timeout: 60_000 },
        );
        await expect(page.locator('app-personality-quiz-overlay')).toHaveCount(0);
    });
});
