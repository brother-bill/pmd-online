import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';
import type { Locator, Page } from '@playwright/test';

/**
 * Act 1 story systems (doc 15): the beach cold open (A1-1, `BeachIntroScene`)
 * is where Play lands once the quiz and the partner pick exist; reading it to
 * the end records `act1.awakening` and hands the player to the square, where
 * a virgin save goes straight into the lost-child plea, and the next Play
 * never goes back to the beach. The F3 debug menu resets story/progression/
 * levels on demand.
 *
 * Both tests run on the shared page (`helpers/fixtures.ts`). The cold open
 * is the FIRST thing Play does on a save that owes it, which is the thing
 * being asserted, so that test takes `game.freshSave`: a wipe and a reload
 * stand in for the cold boot it was until 2026-10-17, and the never-again
 * half is a second reload. It also carries what `tutorial-rescue.spec.ts`'s
 * own cold boot used to assert about the same arrangement — the beach hands
 * straight to the plea, before any home welcome. The F3 test decides nothing
 * a boot does: `environment.debugHooks` keeps F3 on in the e2e build, and
 * the fixture's `resetGame` puts back the story and progression it wipes.
 */

/**
 * Advance a story box by a line, and wait for the LINE rather than the clock.
 *
 * Each press either finishes the typing or moves on, so the state that says
 * the press landed is the box's own text — or the box going away. This
 * replaced `waitForTimeout(250)` between presses, which on a loaded box was
 * short enough to press into a line that had not started yet (the press is
 * then swallowed and the loop spends another round) and on an idle one was
 * pure waiting.
 */
async function advanceLine(page: Page, box: Locator, press: () => Promise<void>): Promise<void> {
    const line = await box.textContent().catch(() => null);
    await press();
    await expect
        .poll(
            async () =>
                !(await box.isVisible().catch(() => false)) ||
                (await box.textContent().catch(() => null)) !== line,
            { timeout: 5_000 },
        )
        .toBeTruthy();
}

test.describe.configure({ mode: 'serial' });

test.describe('act 1 beach cold open', () => {
    test('Play lands on the beach, reading it through records the beat, and the next Play is the square', async ({
        game,
    }) => {
        // Reads the whole scene through the real story box — five subtitles
        // and two dozen lines of banter, a press to finish each line's typing
        // and one to move on — then reloads to prove it never plays again.
        test.slow();
        await game.skipWithoutAssets();
        await game.freshSave(async page => {
            // Arrange: quiz + partner pick done, the cold open not yet played.
            // Only the real quiz/Partner writes prepare this save: no story
            // beats manufacture a home or bypass the virgin beach-to-plea
            // eligibility.
            await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
            await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));

            // Play goes to the beach, not the square
            await page.getByRole('option', { name: /^play$/i }).click();
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
                { timeout: 60_000 },
            );

            // The cold open's first subtitle is narration: no speaker, no face
            const dialog = page.locator('app-story-text-dialog');
            await expect(dialog).toBeVisible({ timeout: 60_000 });
            await expect(dialog).toContainText(/waves/i, { timeout: 30_000 });

            // Read it to the end: the scene hands over to the square by itself
            await expect(async () => {
                if (await dialog.isVisible()) {
                    await advanceLine(page, dialog, () => page.keyboard.press('Enter'));
                }
                expect(
                    await page.evaluate(() => (window as any).__pmdTestApi.currentScene()),
                ).toBe('HubWorldScene');
            }).toPass({ timeout: 180_000 });

            // …and on a virgin save the square goes straight into the
            // lost-child plea, before any home welcome (was the first test of
            // tutorial-rescue.spec.ts). Read up to its reply and no further:
            // advanceReadyLine returns on a choice, where Enter would pick one.
            const go = page.getByRole('button', { name: "Let's go.", exact: true });
            while (!(await go.isVisible())) await advanceReadyLine(page);
            await expect(go).toBeVisible();
            expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
            const record = await page.evaluate(async () => (window as any).__pmdTestApi.getStoryRecord());
            expect(record.beats['spine.act1.awakening']).toBe(true);
            for (const beat of ['act1.tutorial', 'home.arrival', 'square.plot']) expect(record.beats[`spine.${beat}`]).not.toBe(true);

            // The structured record has the beat and its flat mirror
            await page.waitForFunction(
                async () => {
                    const api = (window as any).__pmdTestApi;
                    const [record, flags] = await Promise.all([
                        api.getStoryRecord(),
                        api.getStoryFlags(),
                    ]);
                    return (
                        record?.beats?.['spine.act1.awakening'] === true &&
                        flags?.['act1-awakening'] === true
                    );
                },
                { timeout: 30_000 },
            );

            // A returning player: Play is the square, and the beach never starts.
            // Every scene the page stands in is noted a frame at a time, so a
            // beach that flashed past on the way would still be caught.
            await openApp(page);
            await page.evaluate(() => {
                const seen = new Set<string>();
                (window as any).__scenesSeen = seen;
                const note = () => {
                    seen.add((window as any).__pmdTestApi.currentScene());
                    requestAnimationFrame(note);
                };
                note();
            });
            await page.getByRole('option', { name: /^play$/i }).click();
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
                { timeout: 60_000 },
            );
            expect(await page.evaluate(() => [...(window as any).__scenesSeen])).not.toContain(
                'BeachIntroScene',
            );
        });
    });
});

test.describe('f3 debug menu', () => {
    test('toggles with F3 and resets story + progression', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Arrange some state to reset
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.markStoryBeat('act1.awakening');
            await api.markCleared('tiny-woods');
        });

        // The test API installs before the scene overlay mounts its document
        // key listener. Wait for that listener's component before sending F3.
        await expect(page.locator('app-debug-menu')).toBeAttached();
        await page.keyboard.press('F3');
        const panel = page.locator('.debug-panel');
        await expect(panel).toBeVisible();

        await page.getByRole('button', { name: /reset story — everything/i }).click();
        await expect(panel.locator('.debug-status')).toContainText('✔');
        await page.getByRole('button', { name: /reset dungeon progression/i }).click();

        await page.waitForFunction(
            async () => {
                const api = (window as any).__pmdTestApi;
                const [record, flags] = await Promise.all([
                    api.getStoryRecord(),
                    api.getStoryFlags(),
                ]);
                const beatsGone = !record || Object.keys(record.beats ?? {}).length === 0;
                const flagsGone = Object.keys(flags ?? {}).length === 0;
                return beatsGone && flagsGone && api.highestUnlockedIndex() === 1;
            },
            { timeout: 15_000 },
        );

        // F3 closes it again
        await page.keyboard.press('F3');
        await expect(panel).toBeHidden();
    });
});
