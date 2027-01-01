import { test, expect } from '../helpers/fixtures';
import { advanceReadyLine } from '../helpers/tutorial-story';

/**
 * Act 1 story systems (doc 15): the beach cold open (A1-1, `BeachIntroScene`)
 * is where Play lands once the quiz and the partner pick exist; reading it to
 * its seam records `act1.awakening` and runs straight into the lost-child
 * plea on the same beach, with no square in between (owner, 2026-10-17:
 * beach → plea → run-off → tutorial B1F → … → rescue found → square). A
 * player who closes the game on the plea comes back to the plea alone: the
 * next Play never replays the cold open, and never shows the square. The
 * Dev tools hub (F3) resets story/progression/levels on demand.
 *
 * Both tests run on the shared page (`helpers/fixtures.ts`). The cold open
 * is the FIRST thing Play does on a save that owes it, which is the thing
 * being asserted, so that test takes `game.freshSave`: a wipe and a reload
 * stand in for the cold boot it was until 2026-10-17. The never-again half
 * is `freshSave`'s own closing reload, which keeps the save (it puts back
 * only localStorage): the test was 138s in CI run 39088928612 with a third
 * page load of its own here (2026-10-18). It ends on the beach, which a
 * reset leaves for the square (`BeachIntroScene.returnToDebugHub`). It also
 * carries what `tutorial-rescue.spec.ts`'s
 * own cold boot used to assert about the same arrangement — the beach hands
 * straight to the plea, before any home welcome. The F3 test decides nothing
 * a boot does: the e2e build is a non-production build, so `?dev` (added
 * with `history.replaceState`, no reload, and taken off again) is the whole
 * gate, and the fixture's `resetGame` puts back the story and progression it
 * wipes.
 */

test.describe.configure({ mode: 'serial' });

test.describe('act 1 beach cold open', () => {
    test('Play lands on the beach, the cold open runs into the plea there, and the next Play is the plea alone', { tag: '@smoke' }, async ({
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
                undefined,
                { timeout: 60_000 },
            );

            // The cold open's first subtitle is narration: no speaker, no face
            const dialog = page.locator('app-story-text-dialog');
            await expect(dialog).toBeVisible({ timeout: 60_000 });
            await expect(dialog).toContainText(/waves/i, { timeout: 30_000 });

            // Read it through: the cold open runs straight into the
            // lost-child plea, on the beach, before any home welcome (was the
            // first test of tutorial-rescue.spec.ts). Read up to its reply
            // and no further: advanceReadyLine returns on a choice, where
            // Enter would pick one.
            // No visibility read a line (2026-10-22): `advanceReadyLine`
            // answers 'choice' itself on the first reply, which is this one.
            const go = page.getByRole('button', { name: "Let's go.", exact: true });
            for (let lines = 0; (await advanceReadyLine(page)) !== 'choice'; lines++) {
                expect(lines, 'the cold open reached the plea\'s reply within 80 lines').toBeLessThan(80);
            }
            await expect(go).toBeVisible();
            await expect(dialog).toContainText(/Tiny Woods/i);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('BeachIntroScene');
            const record = await page.evaluate(async () => (window as any).__pmdTestApi.getStoryRecord());
            expect(record.beats['spine.act1.awakening']).toBe(true);
            for (const beat of ['act1.tutorial', 'home.arrival', 'square.plot']) expect(record.beats[`spine.${beat}`]).not.toBe(true);

            // The structured record has the beat and its flat mirror
            // (`expect.poll`, because the reads are Promises and
            // `waitForFunction` would pass on any answer).
            await expect
                .poll(
                    () => page.evaluate(async () => {
                        const api = (window as any).__pmdTestApi;
                        const [record, flags] = await Promise.all([
                            api.getStoryRecord(),
                            api.getStoryFlags(),
                        ]);
                        return {
                            beat: record?.beats?.['spine.act1.awakening'] === true,
                            flag: flags?.['act1-awakening'] === true,
                        };
                    }),
                    { timeout: 30_000 },
                )
                .toEqual({ beat: true, flag: true });
        });

        // Closed on the plea: `freshSave` has reloaded onto the main menu
        // over the same save, and Play goes back to the beach for the plea
        // alone. The cold open's waves never play again, and the square
        // never comes up on the way. Every scene the page stands in is
        // noted a frame at a time, so a square that flashed past on the
        // way would still be caught.
        const page = game.page;
        const dialog = page.locator('app-story-text-dialog');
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
            () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
            undefined,
            { timeout: 60_000 },
        );
        // The plea's first line is the first thing said: no subtitles.
        await expect(dialog).toBeVisible({ timeout: 60_000 });
        await expect(dialog).toContainText(/somebody help/i, { timeout: 30_000 });
        await expect(dialog).not.toContainText(/waves/i);
        expect(await page.evaluate(() => [...(window as any).__scenesSeen])).not.toContain(
            'HubWorldScene',
        );
    });
});

test.describe('f3 debug menu', () => {
    test('toggles with F3 and resets story + progression', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Arrange some state to reset, with Phaser's loop asleep (`arrange`):
        // 7s on the standing square on two pinned CPUs.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.completeQuiz('Docile', 'Charmander');
                await api.markStoryBeat('act1.awakening');
                await api.markCleared('tiny-woods');
            });
        });

        // The hub is behind the one developer gate: in this non-production
        // build that is the flag alone, read off the live URL on every press.
        await page.evaluate(() => {
            const url = new URL(window.location.href);
            url.searchParams.set('dev', '');
            history.replaceState(history.state, '', url);
        });
        try {
            // The test API installs before the scene overlay mounts its document
            // key listener. Wait for that listener's component before sending F3.
            await expect(page.locator('app-debug-menu')).toBeAttached();
            await page.keyboard.press('F3');
            const panel = page.locator('.debug-panel');
            await expect(panel).toBeVisible();

            await page.getByRole('button', { name: /reset story: everything/i }).click();
            await expect(panel.locator('.debug-status')).toContainText('✔');
            await panel.getByRole('tab', { name: /^player$/i }).click();
            await page.getByRole('button', { name: /reset dungeon progression/i }).click();

            await expect
                .poll(
                    () => page.evaluate(async () => {
                        const api = (window as any).__pmdTestApi;
                        const [record, flags] = await Promise.all([
                            api.getStoryRecord(),
                            api.getStoryFlags(),
                        ]);
                        return {
                            beats: Object.keys(record?.beats ?? {}),
                            flags: Object.keys(flags ?? {}),
                            unlocked: api.highestUnlockedIndex(),
                        };
                    }),
                    { timeout: 15_000 },
                )
                .toEqual({ beats: [], flags: [], unlocked: 1 });
            // F3 closes it again
            await page.keyboard.press('F3');
            await expect(panel).toBeHidden();
        } finally {
            await page.evaluate(() => {
                const url = new URL(window.location.href);
                url.searchParams.delete('dev');
                history.replaceState(history.state, '', url);
            });
        }
    });
});
