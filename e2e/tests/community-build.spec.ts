import type { Locator, Page } from '@playwright/test';
import { test, expect, communityContext, staysLocal, LOCAL_ASSET_PATH } from '../helpers/community-build';
import { describeAssetFailures } from '../helpers/node-asset-fetch';
import { waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { advanceReadyLine } from '../helpers/tutorial-story';

/**
 * The community build (`environment.community.ts`, `ng build --configuration
 * community`): the game anyone building the public repository gets, with no
 * api-time, no sign-in, no crash tracker, no Zosma and its assets from a local
 * folder. Its promise is that it plays fully offline and talks to nobody, so
 * this walks a new player's first minutes in it with every host but
 * localhost blocked, and asserts that not one request tried to leave.
 *
 * COLD BOOT, on a server and a browser of its own (`helpers/community-build.ts`):
 * the subject is a different BUILD, served from its own origin, in a Chromium
 * that resolves no host name but localhost. None of that can be the shared
 * page, which is the e2e build on 4201. The worker builds the community
 * bundle itself when it has none (`pnpm run e2e:build:community`), on the
 * worker's clock.
 *
 * The journey: boot to the main menu → Play on a fresh save is the
 * personality quiz, answered through the real menu → the starter reveal and
 * the partner pick → the beach cold open, read through to the plea → "Let's
 * go." onto the first floor, and one turn taken there. Then a reload: the
 * save kept on this device (IndexedDB) still has the quiz and the cold open,
 * and Settings says online features are not available instead of offering an
 * account. The quiz's layout, the cold open's lines and the floor's tutorial
 * are `quiz`, `story-act1` and `tutorial-rescue`'s; this asserts only that
 * the build gets through them on its own.
 *
 * What the page loaded from `/assets-local` is the regular e2e mirror's disk
 * copy, or for a file it lacks the CDN's, fetched by THIS process with Node's
 * own `fetch` (8 at a time, 3 retries with backoff, written back to that
 * disk: `helpers/node-asset-fetch.ts`), in either asset mode, never by the
 * page or through its context. A file still failing after its retries fails
 * the test by name.
 */

test.describe.configure({ mode: 'serial' });

/** The first floor's run, pinned as `tutorial-rescue` pins it: the same floor every time. */
const TUTORIAL_RUN_SEED = 1;

const api = <T>(page: Page, body: () => T | Promise<T>) => page.evaluate(body);

test('the community build plays a new game to the first floor with no request leaving the machine', async ({
    communityApp,
    isolatedBrowser,
}) => {
    // A cold boot, the whole quiz, the cold open read line by line, a floor,
    // and a reload: `quiz` and `story-act1`'s journeys back to back.
    test.slow();
    const { context, outbound } = await communityContext(isolatedBrowser);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('response', response => {
        if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
    });

    try {
        // Boot: the main menu, past the title (as every spec boots).
        await page.goto(`${communityApp.origin}/?title=0`);
        const play = page.getByRole('option', { name: /^play$/i });
        await expect(play).toBeVisible({ timeout: 60_000 });
        // No Account row in any build since 2026-11-28 (the account is
        // Settings' first section, which says why it is empty here).
        await expect(page.getByRole('option', { name: /^account$/i })).toHaveCount(0);

        // New game: Play on a fresh save is the quiz, answered for real.
        await play.click();
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene', undefined, {
            timeout: 60_000,
        });
        const firstOption = page.locator('app-personality-quiz-overlay button').first();
        const question = page.locator('app-personality-quiz-overlay .menu-overlay-description');
        for (let i = 0; i < 30; i++) {
            if (await api(page, () => (window as any).__pmdTestApi.isQuizCompleted())) break;
            const asked = await question.textContent().catch(() => null);
            await firstOption.click({ timeout: 2000 }).catch(() => undefined);
            await expect
                .poll(async () => (await question.textContent().catch(() => null)) !== asked ||
                    (await api(page, () => (window as any).__pmdTestApi.isQuizCompleted())), { timeout: 5_000 })
                .toBeTruthy();
        }
        // A Promise, so `expect.poll`: `waitForFunction` would pass on any answer.
        await expect
            .poll(() => api(page, () => (window as any).__pmdTestApi.isQuizCompleted()), { timeout: 15_000 })
            .toBe(true);

        // The nature, the starter choice (all three of its Pokémon, owner
        // 2026-12-02), who the player now is, then the one-time partner pick.
        const reveal = page.locator('app-story-text-dialog .story-box');
        const readUntil = async (next: Locator) => {
            for (let i = 0; i < 12; i++) {
                await expect.poll(async () => (await next.isVisible()) || (await reveal.isVisible()), { timeout: 15_000 })
                    .toBeTruthy();
                if (await next.isVisible()) return;
                const line = await reveal.textContent().catch(() => null);
                await reveal.click({ timeout: 1500 }).catch(() => undefined);
                await expect
                    .poll(async () => (await next.isVisible()) || (await reveal.count()) === 0 ||
                        (await reveal.textContent().catch(() => null)) !== line, { timeout: 5_000 })
                    .toBeTruthy();
            }
            await expect(next).toBeVisible();
        };
        const choice = page.locator('app-starter-choice-dialog');
        await readUntil(choice);
        await choice.locator('.card').first().click();
        await choice.getByRole('button', { name: /yes/i }).click();
        const partner = page.locator('app-partner-select-dialog');
        await readUntil(partner);
        await partner.locator('.card').first().click();
        await partner.getByRole('button', { name: /team up/i }).click();

        // The intro: the beach cold open, read to the plea's reply.
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene', undefined, {
            timeout: 60_000,
        });
        for (let lines = 0; (await advanceReadyLine(page)) !== 'choice'; lines++) {
            expect(lines, 'the cold open reached the plea\'s reply within 80 lines').toBeLessThan(80);
        }
        const go = page.getByRole('button', { name: "Let's go.", exact: true });
        await expect(go).toBeVisible();

        // The first dungeon floor, and one turn on it.
        await page.evaluate(seed => (window as any).__pmdTestApi.pinNextRunSeed(seed), TUTORIAL_RUN_SEED);
        await go.click();
        await waitForFloor(page, false);
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptReady(), undefined, { timeout: 60_000 });
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
        await takeTurn(page, () => page.keyboard.press('Space'));

        // Saved on this device: a reload still has the quiz and the cold open.
        await page.goto(`${communityApp.origin}/?title=0`);
        await expect(play).toBeVisible({ timeout: 60_000 });
        expect(await api(page, () => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);
        const record = await api(page, async () => (window as any).__pmdTestApi.getStoryRecord());
        expect(record?.beats?.['spine.act1.awakening']).toBe(true);

        // Settings: the account section says online features are not
        // available, and there is no sign-in method, Twitch, Minecraft or
        // Discord row (Bill's server is the hosted game's community).
        await page.getByRole('option', { name: /^settings$/i }).click();
        const settings = page.locator('app-settings-dialog');
        await settings.getByRole('tab', { name: 'Account', exact: true }).click();
        await expect(settings.locator('app-account-settings-section app-online-unavailable')).toContainText(
            /not available in this build/i,
        );
        await expect(settings.locator('app-minecraft-link-row')).toHaveCount(0);
        await expect(settings.locator('[data-testid="settings-discord-link"]')).toHaveCount(0);
        await page.keyboard.press('Escape');
    } catch (error) {
        // A step that failed because the test process could not fetch the
        // assets it serves says so, by file, rather than as the timeout or
        // missing element it caused.
        if (outbound.assetFailures.length > 0) {
            const step = error instanceof Error ? error.message.split('\n')[0] : String(error);
            throw new Error(`${describeAssetFailures(outbound.assetFailures)}\nThe step that failed with it: ${step}`);
        }
        throw error;
    } finally {
        // Already closed when the test ran out of time: that is not the failure.
        await context.close().catch(() => undefined);
    }

    // Every asset the page asked for was fetched for it.
    expect(outbound.assetFailures, describeAssetFailures(outbound.assetFailures)).toEqual([]);

    // Nothing tried to leave: no request, no WebSocket, not even a refused one.
    expect(outbound.attempts, 'requests that tried to leave the machine').toEqual([]);
    // …and nothing failed but asset files the CDN itself lacks (a 404 on
    // `/assets-local` is the CDN's content, the same in every build).
    expect(failedResponses.filter(line => !line.includes(`${LOCAL_ASSET_PATH}/`))).toEqual([]);
    expect(failedResponses.every(line => staysLocal(line.slice(line.indexOf(' ') + 1)))).toBe(true);
    expect(pageErrors, 'uncaught exceptions').toEqual([]);
    expect(consoleErrors.filter(text => !/^Failed to load resource/.test(text)), 'console errors').toEqual([]);
});
